#!/usr/bin/env bash
# Lets Jarvis run a few commands on this Linux machine over SSH.
#   bash install.sh "ssh-ed25519 AAAA... (the public key from the Shortcuts app)"
# Run it as your normal user, not with sudo. It asks for your password once, to allow shutdown and Jellyfin start/stop.
set -euo pipefail
key="${1:-}"
if [[ ! "$key" =~ ^ssh-(ed25519|rsa)\ [A-Za-z0-9+/=]+ ]]; then
  echo 'Usage: bash install.sh "ssh-ed25519 AAAA..."  (the public key from the Shortcuts app)'; exit 1
fi
[[ $EUID -ne 0 ]] || { echo "Run this as your normal user, without sudo."; exit 1; }
src="$(cd "$(dirname "$0")" && pwd)"
dest="$HOME/jarvis"

# 1. the scripts
mkdir -p "$dest/commands"
cp "$src/run.sh" "$src/jellyfin.py" "$src/status.py" "$src/update.sh" "$dest/"
cp "$src"/commands/* "$dest/commands/"
chmod 755 "$dest/run.sh" "$dest/jellyfin.py" "$dest/status.py" "$dest/update.sh" "$dest"/commands/*
echo "Scripts copied to $dest"

# 2. the key: it may only run run.sh, nothing else (no shell, no forwarding)
mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
touch "$HOME/.ssh/authorized_keys"; chmod 600 "$HOME/.ssh/authorized_keys"
body="$(awk '{print $2}' <<<"$key")"
grep -v -F "$body" "$HOME/.ssh/authorized_keys" > "$HOME/.ssh/authorized_keys.new" || true
echo "command=\"$dest/run.sh\",restrict $key" >> "$HOME/.ssh/authorized_keys.new"
chmod 600 "$HOME/.ssh/authorized_keys.new"   # sshd ignores the file if others can write it (umask 002)
mv "$HOME/.ssh/authorized_keys.new" "$HOME/.ssh/authorized_keys"
echo "Key added, limited to $dest/run.sh"

# 3. Jellyfin settings
runs_as=systemd
if ! systemctl list-unit-files jellyfin.service >/dev/null 2>&1 && command -v docker >/dev/null && docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx jellyfin; then
  runs_as=docker
fi
if [[ ! -f "$dest/jellyfin.env" ]]; then
  read -rp "Jellyfin address [http://localhost:8096]: " url
  echo "Make an API key in Jellyfin: Dashboard > API Keys > +, name it Jarvis."
  read -rsp "Paste the Jellyfin API key (hidden): " jkey; echo
  umask 077
  printf 'JELLYFIN_URL=%s\nJELLYFIN_KEY=%s\nJELLYFIN_RUNS_AS=%s\nJELLYFIN_CONTAINER=jellyfin\n' "${url:-http://localhost:8096}" "$jkey" "$runs_as" > "$dest/jellyfin.env"
  echo "Jellyfin settings saved in $dest/jellyfin.env (runs as: $runs_as)"
fi

# 4. where "send my photos to ..." saves them
if [[ ! -f "$dest/photos.env" ]]; then
  read -rp "Folder for photos sent from the phone [$HOME/Pictures/Jarvis]: " pdir
  printf 'PHOTOS_DIR=%s\n' "${pdir:-$HOME/Pictures/Jarvis}" > "$dest/photos.env"
  echo "Photos from the phone go to ${pdir:-$HOME/Pictures/Jarvis} (change it in $dest/photos.env)"
fi

# 5. allow exactly these commands without a password
rules="$USER ALL=(root) NOPASSWD: /usr/sbin/shutdown -h now, /usr/sbin/shutdown -r now, /usr/sbin/shutdown -h +[0-9]*, /usr/sbin/shutdown -r +[0-9]*, /usr/sbin/shutdown -c, /usr/bin/systemctl stop jellyfin, /usr/bin/systemctl start jellyfin"
tmp="$(mktemp)"; echo "$rules" > "$tmp"
if sudo visudo -cf "$tmp" >/dev/null; then
  sudo install -m 440 -o root -g root "$tmp" "/etc/sudoers.d/jarvis-$USER"
  echo "Allowed: shutdown, restart, cancel either, start/stop Jellyfin"
else
  echo "Couldn't add the sudo rule; shutdown and Jellyfin start/stop won't work."
fi
rm -f "$tmp"

# 6. nightly update: new and changed commands arrive without running this again
url="$(git -C "$src" remote get-url origin 2>/dev/null || true)"
[[ "$url" == https://* ]] && printf 'REPO_URL=%s\n' "$url" > "$dest/update.env"
# only releases signed with this key are used; kept here, so a change on GitHub can't swap it
[[ -s "$dest/allowed_signers" ]] || cp "$(dirname "$src")/allowed_signers" "$dest/allowed_signers"
mkdir -p "$HOME/.local/state"
log="$HOME/.local/state/jarvis-update.log"
{ crontab -l 2>/dev/null | grep -v -F "$dest/update.sh" || true
  echo "17 4 * * * $dest/update.sh > $log 2>&1"
  echo "@reboot sleep 300; $dest/update.sh > $log 2>&1"
} | crontab -
echo "Updates itself every night at 4:17 and after a restart (log: $log)"

# 5b. Wake-on-LAN: which computers "wake" may turn on (name=network address of their wired adapter)
if [[ ! -f "$dest/wake.env" ]]; then
  printf '# computers Jarvis can wake from here, one per line, e.g.\n# gaming-pc=aa:bb:cc:dd:ee:ff\n' > "$dest/wake.env"
fi

echo
echo "Done. Test it: SSH_ORIGINAL_COMMAND=list $dest/run.sh"
echo "On the phone, this machine's address is: $USER@$(hostname)"
