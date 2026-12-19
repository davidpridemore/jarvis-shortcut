#!/usr/bin/env bash
# The publish key (tools/publish.js on your PC) may only run this script (see install.sh).
# It reads a tar with jarvis.json and, optionally, Jarvis.shortcut on stdin, checks them and puts them in ~/jarvis-www.
set -euo pipefail
www="$HOME/jarvis-www"
mkdir -p "$www"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
# GNU tar keeps every file inside $tmp (it drops leading / and refuses ..); only the two names below are used
head -c 50000000 | tar -x -C "$tmp" --no-same-owner --no-same-permissions -f - || { echo "couldn't read what was sent, nothing changed"; exit 1; }
[[ -f "$tmp/jarvis.json" && ! -L "$tmp/jarvis.json" ]] || { echo "no jarvis.json received, nothing changed"; exit 1; }
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert isinstance(d.get("prompt"),str) and d["prompt"]' "$tmp/jarvis.json" 2>/dev/null \
  || { echo "jarvis.json isn't valid, nothing changed"; exit 1; }
if [[ -f "$tmp/Jarvis.shortcut" && ! -L "$tmp/Jarvis.shortcut" ]]; then
  [[ "$(head -c 4 "$tmp/Jarvis.shortcut")" == AEA1 ]] || { echo "Jarvis.shortcut isn't signed, nothing changed"; exit 1; }
  install -m 644 "$tmp/Jarvis.shortcut" "$www/Jarvis.shortcut.new" && mv -f "$www/Jarvis.shortcut.new" "$www/Jarvis.shortcut"
fi
install -m 644 "$tmp/jarvis.json" "$www/jarvis.json.new" && mv -f "$www/jarvis.json.new" "$www/jarvis.json"
echo "published: $(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print("build", d.get("build","?"), "|", len(d["prompt"]), "chars of prompt")' "$www/jarvis.json")"
