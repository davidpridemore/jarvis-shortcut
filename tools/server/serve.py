#!/usr/bin/env python3
"""Serves Jarvis' prompt and newest build to your phone, on your Tailscale address only.

Files come from ~/jarvis-www (jarvis.json and Jarvis.shortcut, put there by receive.sh).
Started by cron every minute; a lock keeps it to one copy, so it comes back after a restart or a crash.
"""
import fcntl, ipaddress, os, subprocess, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

WWW = os.path.expanduser("~/jarvis-www")
PORT = int(os.environ.get("JARVIS_PORT", "8765"))
FILES = {"/jarvis.json": "application/json; charset=utf-8", "/Jarvis.shortcut": "application/octet-stream"}
TAILNET = [ipaddress.ip_network("100.64.0.0/10"), ipaddress.ip_network("fd7a:115c:a1e0::/48")]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WWW, **kw)

    def _allowed(self):
        ip = ipaddress.ip_address(self.client_address[0].removeprefix("::ffff:"))
        return any(ip in n for n in TAILNET) or ip.is_loopback

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if not self._allowed() or path not in FILES:
            self.send_error(404)
            return
        try:
            with open(os.path.join(WWW, path.lstrip("/")), "rb") as f:
                body = f.read()
        except OSError:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", FILES[path])
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if path.endswith(".shortcut"):
            self.send_header("Content-Disposition", 'attachment; filename="Jarvis.shortcut"')
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        self.send_error(405)

    def log_message(self, fmt, *args):
        pass  # the phone asks on every run; don't fill a log with it


def tailscale_ip():
    out = subprocess.run(["tailscale", "ip", "-4"], capture_output=True, text=True, timeout=10).stdout.split()
    return out[0] if out else None


def main():
    os.makedirs(WWW, exist_ok=True)
    lock = open(os.path.join(WWW, ".serve.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return 0  # already running
    ip = tailscale_ip()
    if not ip:
        print("no Tailscale address yet; cron tries again in a minute", file=sys.stderr)
        return 1
    print(f"serving {WWW} on http://{ip}:{PORT}/jarvis.json", file=sys.stderr)
    ThreadingHTTPServer((ip, PORT), Handler).serve_forever()


if __name__ == "__main__":
    sys.exit(main())
