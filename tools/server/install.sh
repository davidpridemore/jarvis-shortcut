#!/usr/bin/env bash
# Makes this Linux machine Jarvis' prompt and update server, reachable only over Tailscale.
#   bash install.sh "ssh-ed25519 AAAA... jarvis-publish"   (the key tools/publish.js printed on your PC)
# Run it as your normal user. It needs no sudo.
set -euo pipefail
key="${1:-}"
if [[ ! "$key" =~ ^ssh-(ed25519|rsa)\ [A-Za-z0-9+/=]+ ]]; then
  echo 'Usage: bash install.sh "ssh-ed25519 AAAA... jarvis-publish"  (the key tools/publish.js printed)'; exit 1
fi
[[ $EUID -ne 0 ]] || { echo "Run this as your normal user, without sudo."; exit 1; }
command -v tailscale >/dev/null || { echo "Tailscale isn't installed here."; exit 1; }
src="$(cd "$(dirname "$0")" && pwd)"
dest="$HOME/jarvis-www"

# 1. the scripts (the files they serve live next to them)
mkdir -p "$dest"
cp "$src/serve.py" "$src/receive.sh" "$dest/"
chmod 755 "$dest/serve.py" "$dest/receive.sh"
echo "Scripts copied to $dest"

# 2. the publish key: it may only run receive.sh (no shell, no forwarding)
mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
touch "$HOME/.ssh/authorized_keys"; chmod 600 "$HOME/.ssh/authorized_keys"
body="$(awk '{print $2}' <<<"$key")"
grep -v -F "$body" "$HOME/.ssh/authorized_keys" > "$HOME/.ssh/authorized_keys.new" || true
echo "command=\"$dest/receive.sh\",restrict $key" >> "$HOME/.ssh/authorized_keys.new"
chmod 600 "$HOME/.ssh/authorized_keys.new"   # sshd ignores the file if others can write it (umask 002)
mv "$HOME/.ssh/authorized_keys.new" "$HOME/.ssh/authorized_keys"
echo "Publish key added, limited to $dest/receive.sh"

# 3. keep the server running: cron starts it every minute; it quits at once if it's already running
mkdir -p "$HOME/.local/state"
log="$HOME/.local/state/jarvis-serve.log"
{ crontab -l 2>/dev/null | grep -v -F "$dest/serve.py" || true
  echo "* * * * * $dest/serve.py >> $log 2>&1"
} | crontab -
pkill -f "$dest/serve.py" 2>/dev/null || true   # restart with the new copy
nohup "$dest/serve.py" >> "$log" 2>&1 &
sleep 2
ip="$(tailscale ip -4 | head -n1)"
echo
if curl -fsS -o /dev/null "http://$ip:8765/jarvis.json" 2>/dev/null; then
  echo "Serving http://$ip:8765/jarvis.json"
else
  echo "The server runs on http://$ip:8765 (it has nothing to serve until you publish from your PC)."
fi
echo "Put this in src/sync.local.txt on your PC: http://$ip:8765/jarvis.json"
