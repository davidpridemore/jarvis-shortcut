#!/usr/bin/env python3
""""Is everything OK?" for Jarvis: checks this Linux machine and prints a short spoken report.

Needs no extra rights. Checks, each skipped when it doesn't apply:
  - disks: any mounted disk 90% full or more (85% is mentioned as getting full)
  - memory: less than 10% available
  - failed systemd services (systemctl --failed)
  - Jellyfin: answers, API key works, a library scan or other task failed in the last two days, who is watching
  - Immich: answers at IMMICH_URL (only if ~/immich-app exists or IMMICH_URL is set)
  - NVIDIA GPU temperature (85 C or more)
  - a restart waiting after updates
  - your other Tailscale devices: which are online, which went offline (seen in the last 7 days)
Optional settings in status.env next to this file:
  IMMICH_URL=http://localhost:2283
  SKIP=tailscale,gpu          (names of checks to leave out)
  IGNORE_MOUNTS=/boot/efi     (mount points not to report)
"""
import calendar
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import jellyfin  # noqa: E402  (same folder: its settings and API helper)


def settings():
    cfg = {}
    try:
        with open(os.path.join(HERE, "status.env")) as f:
            for line in f:
                k, sep, v = line.strip().partition("=")
                if sep and not k.startswith("#"):
                    cfg[k.strip()] = v.strip()
    except FileNotFoundError:
        pass
    return cfg


CFG = settings()
SKIP = {s.strip().lower() for s in CFG.get("SKIP", "").split(",") if s.strip()}
host = os.uname().nodename
problems, notes = [], []


def run(cmd, timeout=10):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.stdout if r.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def spoken_mount(m):
    return "the system disk" if m == "/" else m.rstrip("/").rsplit("/", 1)[-1]


def disks():
    ignore = {m.strip() for m in CFG.get("IGNORE_MOUNTS", "").split(",") if m.strip()}
    out = run(["df", "-P", "-x", "tmpfs", "-x", "devtmpfs", "-x", "squashfs", "-x", "overlay", "-x", "efivarfs"])
    if out is None:
        return
    seen, top = set(), 0
    for line in out.splitlines()[1:]:
        parts = line.split(None, 5)
        if len(parts) < 6 or not parts[4].endswith("%"):
            continue
        dev, pct, mount = parts[0], int(parts[4][:-1]), parts[5]
        if mount in ignore or mount.startswith(("/snap", "/boot", "/run", "/var/lib/docker")) or dev in seen:
            continue
        seen.add(dev)
        top = max(top, pct)
        if pct >= 90:
            problems.append("%s is %d%% full" % (spoken_mount(mount), pct))
        elif pct >= 85:
            notes.append("%s is getting full, %d%%" % (spoken_mount(mount), pct))
    return top


def memory():
    info = {}
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                k, _, v = line.partition(":")
                info[k] = int(v.split()[0])
    except OSError:
        return
    if info.get("MemTotal") and info.get("MemAvailable", 0) * 10 < info["MemTotal"]:
        problems.append("memory is almost full")


def services():
    out = run(["systemctl", "--failed", "--no-legend", "--plain", "--type=service"])
    if not out:
        return
    names = [l.split()[0].removesuffix(".service") for l in out.splitlines() if l.strip()]
    if names:
        problems.append("%s failed: %s" % ("a service" if len(names) == 1 else "%d services" % len(names),
                                           ", ".join(names[:3])))


def jellyfin_check():
    if not os.path.exists(os.path.join(HERE, "jellyfin.env")):
        return None
    try:
        jellyfin.api("GET", "/System/Info/Public")
    except (urllib.error.URLError, OSError):
        problems.append("Jellyfin isn't answering")
        return False
    try:
        info = jellyfin.api("GET", "/System/Info") or {}
        if info.get("HasPendingRestart"):
            notes.append("Jellyfin wants a restart")
        since = time.time() - 2 * 86400
        failed = []
        for t in jellyfin.api("GET", "/ScheduledTasks", {"isHidden": "false"}) or []:
            res = t.get("LastExecutionResult") or {}
            if res.get("Status") == "Failed" and iso_time(res.get("EndTimeUtc")) >= since:
                failed.append(t.get("Name", "a task").lower())
        if failed:
            problems.append("Jellyfin's %s failed" % " and ".join(failed[:2]))
        watching = [s for s in jellyfin.api("GET", "/Sessions", {"activeWithinSeconds": "900"}) or []
                    if s.get("NowPlayingItem")]
        if watching:
            what = watching[0]["NowPlayingItem"].get("SeriesName") or watching[0]["NowPlayingItem"].get("Name", "")
            who = watching[0].get("UserName") or "someone"
            notes.append("%s is watching %s" % (who, what) if len(watching) == 1
                         else "%d streams are playing on Jellyfin" % len(watching))
    except urllib.error.HTTPError as e:
        problems.append("Jellyfin refuses the API key" if e.code == 401 else "Jellyfin gave error %d" % e.code)
    except (urllib.error.URLError, OSError, ValueError):
        problems.append("Jellyfin isn't answering properly")
    return True


def iso_time(s):
    if not s:
        return 0
    try:
        return calendar.timegm(time.strptime(s[:19], "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        return 0


def immich():
    url = CFG.get("IMMICH_URL")
    if not url:
        if not os.path.isdir(os.path.expanduser("~/immich-app")):
            return None
        url = "http://localhost:2283"
    try:
        with urllib.request.urlopen(url.rstrip("/") + "/api/server/ping", timeout=10) as r:
            r.read()
        return True
    except (urllib.error.URLError, OSError):
        problems.append("Immich isn't answering")
        return False


def gpu():
    if not shutil.which("nvidia-smi"):
        return
    out = run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"])
    if out and out.split()[0].isdigit() and int(out.split()[0]) >= 85:
        problems.append("the graphics card is at %s degrees" % out.split()[0])


def reboot():
    if os.path.exists("/var/run/reboot-required"):
        notes.append("it needs a restart for updates")


def tailscale():
    if not shutil.which("tailscale"):
        return
    out = run(["tailscale", "status", "--json"])
    if not out:
        problems.append("Tailscale isn't running")
        return
    try:
        st = json.loads(out)
    except ValueError:
        return
    if st.get("BackendState") not in (None, "Running"):
        problems.append("Tailscale is %s" % str(st.get("BackendState")).lower())
        return
    me = (st.get("Self") or {}).get("UserID")
    week = time.time() - 7 * 86400
    online, offline = [], []
    for p in (st.get("Peer") or {}).values():
        if me is not None and p.get("UserID") != me:
            continue  # shared-in devices of other people
        name = (p.get("HostName") or p.get("DNSName", "").split(".")[0]).lower()
        if not name or (p.get("OS") or "").lower() in ("ios", "android"):
            continue  # the phone asking is online anyway
        if p.get("Online"):
            online.append(name)
        elif iso_time(p.get("LastSeen")) >= week:
            offline.append(name)
    if online:
        notes.append(join(online) + (" is" if len(online) == 1 else " are") + " online")
    if offline:
        notes.append(join(offline) + (" is" if len(offline) == 1 else " are") + " off or asleep")


def join(items):
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def main():
    checks = {"disks": disks, "memory": memory, "services": services, "gpu": gpu, "reboot": reboot}
    top = None
    for name, fn in checks.items():
        if name not in SKIP:
            r = fn()
            if name == "disks":
                top = r
    up = []
    if "jellyfin" not in SKIP and jellyfin_check():
        up.append("Jellyfin")
    if "immich" not in SKIP and immich():
        up.append("Immich")
    if "tailscale" not in SKIP:
        tailscale()

    if problems:
        count = "One problem" if len(problems) == 1 else "%d problems" % len(problems)
        text = "%s on %s: %s. Everything else is fine." % (count, host, join(problems))
    else:
        good = [join(up) + (" is" if len(up) == 1 else " are") + " up"] if up else []
        if top is not None:
            good.append("the fullest disk is at %d%%" % top)
        text = "Everything's fine on %s" % host + (": " + join(good) if good else "") + "."
    if notes:
        n = join(notes)
        text += " " + n[0].upper() + n[1:] + "."
    print(text)


if __name__ == "__main__":
    main()
