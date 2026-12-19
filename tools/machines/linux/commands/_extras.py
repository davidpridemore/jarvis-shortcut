#!/usr/bin/env python3
"""Helpers for the disk, temperature, downloads and wake commands; each prints one or two sentences to read out.

The name starts with "_" so run.sh never runs it as a command itself. Needs no extra rights.
wake reads ~/jarvis/wake.env, one computer per line:  windows-main=aa:bb:cc:dd:ee:ff
"""
import glob
import os
import re
import shutil
import socket
import subprocess
import sys
import time

HOST = socket.gethostname()
HOME = os.path.expanduser("~")
JARVIS = os.path.join(HOME, "jarvis")


def run(cmd, timeout=10):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.stdout if r.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def spoken(items):
    items = list(items)
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def size(b):
    gb = b / 1024 ** 3
    if gb < 1:
        return "%d megabytes" % (b // 1024 ** 2)
    if gb >= 1000:
        return "%.1f terabytes" % (gb / 1024)
    return ("%.0f gigabytes" if gb >= 10 else "%.1f gigabytes") % gb


def disk(_arg):
    out = run(["df", "-P", "-B1", "-x", "tmpfs", "-x", "devtmpfs", "-x", "squashfs", "-x", "overlay", "-x", "efivarfs"])
    if out is None:
        return "I couldn't read the disks."
    seen, rows = set(), []
    for line in out.splitlines()[1:]:
        p = line.split(None, 5)
        if len(p) < 6 or not p[4].endswith("%"):
            continue
        dev, avail, pct, mount = p[0], int(p[3]), int(p[4][:-1]), p[5]
        if mount.startswith(("/snap", "/boot", "/run", "/var/lib/docker")) or dev in seen:
            continue
        seen.add(dev)
        name = "the system disk" if mount == "/" else mount.rstrip("/").rsplit("/", 1)[-1]
        rows.append((pct, "%s has %s free, %d%% full" % (name, size(avail), pct)))
    rows.sort(reverse=True)
    return "On %s, %s." % (HOST, spoken(r[1] for r in rows))


def read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return ""


def temperature(_arg):
    cpu = gpu = None
    for d in glob.glob("/sys/class/hwmon/hwmon*"):
        name = read(d + "/name")
        temps = {}
        for t in glob.glob(d + "/temp*_input"):
            label = read(t.replace("_input", "_label")) or os.path.basename(t)
            try:
                temps[label] = int(read(t)) / 1000
            except ValueError:
                pass
        if not temps:
            continue
        if name in ("k10temp", "zenpower"):
            cpu = temps.get("Tctl") or temps.get("Tdie") or max(temps.values())
        elif name == "coretemp":
            cpu = next((v for k, v in temps.items() if k.startswith("Package")), max(temps.values()))
        elif name == "amdgpu" and gpu is None:
            gpu = temps.get("edge") or max(temps.values())
    if gpu is None and shutil.which("nvidia-smi"):
        out = run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"])
        if out and out.split()[0].isdigit():
            gpu = int(out.split()[0])
    parts = []
    if cpu is not None:
        parts.append("the CPU is at %d degrees" % round(cpu))
    if gpu is not None:
        parts.append("the graphics card at %d" % round(gpu))
    load = os.getloadavg()[0] / (os.cpu_count() or 1)
    parts.append("CPU load is %d%%" % min(100, round(load * 100)))
    text = "On %s, %s." % (HOST, spoken(parts))
    if cpu is not None or gpu is not None:
        text += " All in Celsius."
    return text


PARTIAL = (".crdownload", ".part", ".partial", ".download")


def steam_games():
    """(busy, waiting) lists from Steam's appmanifest files."""
    roots = [os.path.join(HOME, p) for p in (".local/share/Steam", ".steam/steam", ".var/app/com.valvesoftware.Steam/.local/share/Steam")]
    libs = set()
    for r in roots:
        if os.path.isdir(os.path.join(r, "steamapps")):
            libs.add(os.path.realpath(os.path.join(r, "steamapps")))
            vdf = read(os.path.join(r, "steamapps", "libraryfolders.vdf"))
            for p in re.findall(r'"path"\s+"([^"]+)"', vdf):
                libs.add(os.path.realpath(os.path.join(p.replace("\\\\", "\\"), "steamapps")))
    busy, waiting, seen = [], [], set()
    for lib in libs:
        for m in glob.glob(os.path.join(lib, "appmanifest_*.acf")):
            acf = read(m)
            get = lambda k: (re.search(r'"%s"\s+"([^"]*)"' % k, acf) or [None, ""])[1]
            app, name = get("appid"), get("name")
            try:
                flags = int(get("StateFlags") or 0)
            except ValueError:
                continue
            if not name or flags == 4 or app in seen:
                continue
            seen.add(app)
            total, done = int(get("BytesToDownload") or 0), int(get("BytesDownloaded") or 0)
            pct = " (%d%% downloaded)" % (100 * done // total) if total else ""
            if flags & (256 | 1024 | 524288 | 1048576 | 2097152 | 4194304):
                busy.append("Steam is updating %s%s" % (name, pct))
            elif flags & (2 | 512):
                waiting.append("%s has an update waiting%s" % (name, pct))
    return busy, waiting


def downloads(_arg):
    folder = os.path.join(HOME, "Downloads")
    out = run(["xdg-user-dir", "DOWNLOAD"])
    if out and os.path.isdir(out.strip()):
        folder = out.strip()
    now = time.time()
    partial, recent = [], []
    try:
        for e in os.scandir(folder):
            if not e.is_file():
                continue
            if e.name.endswith(PARTIAL):
                partial.append(e)
            elif now - e.stat().st_mtime < 3 * 3600 and not e.name.endswith(".tmp"):
                recent.append(e)
    except OSError:
        pass
    busy, waiting = steam_games()
    active = [e for e in partial if now - e.stat().st_mtime < 120]
    if len(active) == 1:
        busy.insert(0, "a browser download is still running")
    elif active:
        busy.insert(0, "%d browser downloads are still running" % len(active))
    stalled = len(partial) - len(active)
    if stalled:
        waiting.append("one browser download stopped before it finished" if stalled == 1 else "%d browser downloads stopped before they finished" % stalled)
    if busy:
        text = "Not yet. On %s, %s." % (HOST, spoken(busy))
    else:
        text = "Yes, nothing is downloading on %s." % HOST
        if recent:
            text += " The newest file in Downloads is %s." % max(recent, key=lambda e: e.stat().st_mtime).name
    if waiting:
        w = spoken(waiting)
        text += " " + w[0].upper() + w[1:] + "."
    return text


def wake(arg):
    """Wake-on-LAN: sends the magic packet for a computer in wake.env to this machine's local network."""
    want = (arg.strip().splitlines() or [""])[-1].strip().lower()
    cfg = os.path.join(JARVIS, "wake.env")
    macs = {}
    for line in read(cfg).splitlines():
        k, sep, v = line.strip().partition("=")
        if sep and not k.startswith("#") and re.fullmatch(r"([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}", v.strip()):
            macs[k.strip().lower()] = v.strip()
    if not macs:
        return ("I don't know any computer's network address yet. On %s, add a line like windows-main=aa:bb:cc:dd:ee:ff "
                "to %s." % (HOST, cfg))
    # the exact name, else one that contains the word I said (windows for windows-main), else the only one there is
    name = want if want in macs else next((k for k in macs if want and (want in k or k in want)), None)
    if name is None and len(macs) == 1:
        name = next(iter(macs))
    if name is None:
        return "I can only wake %s." % spoken(sorted(macs))
    mac = bytes.fromhex(re.sub("[:-]", "", macs[name]))
    packet = b"\xff" * 6 + mac * 16
    targets = {"255.255.255.255"}
    out = run(["ip", "-4", "-o", "addr", "show", "scope", "global"]) or ""
    for b in re.findall(r"\bbrd (\d+\.\d+\.\d+\.\d+)", out):
        targets.add(b)
    sent = 0
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for t in targets:
            for port in (9, 7):
                try:
                    s.sendto(packet, (t, port))
                    sent += 1
                except OSError:
                    pass
    if not sent:
        return "I couldn't send the wake-up signal from %s." % HOST
    return "Sent the wake-up signal to %s. It usually takes about half a minute to come up." % name


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    arg = sys.argv[2] if len(sys.argv) > 2 else ""
    fn = {"disk": disk, "temperature": temperature, "downloads": downloads, "wake": wake}.get(cmd)
    print(fn(arg) if fn else "Unknown helper command.")
