#!/usr/bin/env python3
"""Jellyfin commands for Jarvis. Prints one short sentence for Jarvis to read out.

Settings in jellyfin.env next to this file (written by install.sh):
  JELLYFIN_URL=http://localhost:8096
  JELLYFIN_KEY=...            (Dashboard > API Keys)
  JELLYFIN_RUNS_AS=systemd    (or docker)
  JELLYFIN_CONTAINER=jellyfin (docker only)
"""
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))


def settings():
    cfg = {"JELLYFIN_URL": "http://localhost:8096", "JELLYFIN_RUNS_AS": "systemd", "JELLYFIN_CONTAINER": "jellyfin"}
    try:
        with open(os.path.join(HERE, "jellyfin.env")) as f:
            for line in f:
                k, sep, v = line.strip().partition("=")
                if sep and not k.startswith("#"):
                    cfg[k.strip()] = v.strip()
    except FileNotFoundError:
        pass
    return cfg


CFG = settings()
WAIT = 8  # seconds to wait for Jellyfin to stop or start before answering


def api(method, path, query=None, body=None):
    url = CFG["JELLYFIN_URL"].rstrip("/") + path
    if query:
        url += "?" + urllib.parse.urlencode(query)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", 'MediaBrowser Token="%s"' % CFG.get("JELLYFIN_KEY", ""))
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read()
    return json.loads(raw) if raw.strip() else None


def service(verb):
    if CFG["JELLYFIN_RUNS_AS"] == "docker":
        cmd = ["docker", verb, CFG["JELLYFIN_CONTAINER"]]
    else:
        cmd = ["sudo", "-n", "/usr/bin/systemctl", verb, "jellyfin"]
    # systemctl waits until Jellyfin is really down, which can take long, and the phone hangs silently for all of it.
    # So answer after a few seconds; in its own session, the command goes on after this script ends.
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        ok = p.wait(timeout=WAIT) == 0
    except subprocess.TimeoutExpired:
        return "Jellyfin is still %s. Give it a minute." % ("stopping" if verb == "stop" else "starting")
    if verb == "stop":
        return "Jellyfin is stopped." if ok else "I couldn't stop Jellyfin."
    return "Jellyfin is starting." if ok else "I couldn't start Jellyfin."


def scan():
    api("POST", "/Library/Refresh")
    return "Scanning the Jellyfin libraries."


def metadata():
    # fills in missing metadata and images; titles and details you edited yourself stay as they are
    folders = api("GET", "/Library/VirtualFolders") or []
    for lib in folders:
        api("POST", "/Items/%s/Refresh" % lib["ItemId"], {
            "metadataRefreshMode": "FullRefresh", "imageRefreshMode": "FullRefresh",
            "replaceAllMetadata": "false", "replaceAllImages": "false"})
    return "Updating the metadata for %d %s." % (len(folders), "library" if len(folders) == 1 else "libraries")


def identify(arg):
    lines = (arg.splitlines() + ["", "", ""])[:3]
    now, right, year = (s.strip() for s in lines)
    if not now or not right:
        return "Tell me which title is wrong and what it should be."
    found = (api("GET", "/Items", {"searchTerm": now, "includeItemTypes": "Movie,Series",
                                   "recursive": "true", "limit": "10", "fields": "ProductionYear"}) or {}).get("Items", [])
    if not found:
        return "I couldn't find %s in Jellyfin." % now
    item = next((i for i in found if i["Name"].lower() == now.lower()), found[0])
    kind = "Movie" if item["Type"] == "Movie" else "Series"
    info = {"Name": right}
    if year.isdigit():
        info["Year"] = int(year)
    results = api("POST", "/Items/RemoteSearch/" + kind, body={"ItemId": item["Id"], "SearchInfo": info}) or []
    if not results:
        return "I couldn't find %s online." % right
    best = next((r for r in results if r.get("Name", "").lower() == right.lower()), results[0])
    api("POST", "/Items/RemoteSearch/Apply/" + item["Id"], {"replaceAllImages": "true"}, body=best)
    y = best.get("ProductionYear")
    return "Done. %s is now %s%s." % (item["Name"], best.get("Name", right), ", from %s" % y if y else "")


def playing():
    """What's playing right now: who, what (show and episode), on which device, paused or not."""
    sessions = [s for s in api("GET", "/Sessions", {"activeWithinSeconds": "900"}) or [] if s.get("NowPlayingItem")]
    if not sessions:
        return "Nothing is playing on Jellyfin."
    parts = []
    for s in sessions[:4]:
        it = s["NowPlayingItem"]
        if it.get("SeriesName"):
            what = it["SeriesName"]
            if it.get("ParentIndexNumber") is not None and it.get("IndexNumber") is not None:
                what += ", season %d episode %d" % (it["ParentIndexNumber"], it["IndexNumber"])
            if it.get("Name"):
                what += ", " + it["Name"]
        else:
            what = it.get("Name", "something")
            if it.get("ProductionYear"):
                what += " (%d)" % it["ProductionYear"]
        who = s.get("UserName") or "Someone"
        where = s.get("DeviceName") or s.get("Client") or ""
        paused = (s.get("PlayState") or {}).get("IsPaused")
        line = "%s is %s %s" % (who, "paused on" if paused else "watching", what)
        if where:
            line += " on " + where
        pos, total = (s.get("PlayState") or {}).get("PositionTicks"), it.get("RunTimeTicks")
        if pos and total:
            left = int((total - pos) / 600000000)
            if left > 0:
                line += ", %d minutes left" % left
        parts.append(line + ".")
    if len(sessions) > 4:
        parts.append("And %d more." % (len(sessions) - 4))
    return " ".join(parts)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    arg = sys.argv[2] if len(sys.argv) > 2 else ""
    try:
        if cmd in ("stop", "start"):
            print(service(cmd))
        elif cmd == "scan":
            print(scan())
        elif cmd == "metadata":
            print(metadata())
        elif cmd == "identify":
            print(identify(arg))
        elif cmd == "playing":
            print(playing())
        else:
            print("Unknown Jellyfin command.")
    except urllib.error.HTTPError as e:
        print("Jellyfin said no: error %d." % e.code + (" Check the API key." if e.code == 401 else ""))
    except (urllib.error.URLError, OSError):
        print("I can't reach Jellyfin. Is it running?")


if __name__ == "__main__":
    main()
