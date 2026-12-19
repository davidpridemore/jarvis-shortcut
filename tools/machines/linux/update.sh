#!/usr/bin/env bash
# Keeps ~/jarvis up to date with the main branch on GitHub. install.sh runs it every night from cron.
# It only copies scripts. A change to the sudo rules (new shutdown or Jellyfin commands) still needs install.sh.
set -euo pipefail
# all in one function: bash reads it whole before running, so copying a new update.sh over this one is safe
main() {
dest="$HOME/jarvis"
repo="https://github.com/davidpridemore/jarvis-shortcut.git"
[[ -f "$dest/update.env" ]] && . "$dest/update.env"   # REPO_URL=, written by install.sh
repo="${REPO_URL:-$repo}"
src="$HOME/.local/share/jarvis-src"   # a clone of its own, so your working copy is never touched

exec 9>"$dest/.update.lock"; flock -n 9 || { echo "already running"; exit 0; }
echo "$(date '+%F %T') updating from $repo"
if [[ ! -d "$src/.git" ]]; then
  git clone --quiet --depth 1 --branch main "$repo" "$src"
else
  git -C "$src" fetch --quiet --depth 1 origin main
  git -C "$src" reset --quiet --hard FETCH_HEAD
fi
from="$src/tools/machines/linux"
[[ -f "$from/run.sh" && -d "$from/commands" ]] || { echo "unexpected repo layout, nothing changed"; exit 1; }

cp "$from/run.sh" "$from/jellyfin.py" "$from/status.py" "$from/update.sh" "$dest/"
cp "$from"/commands/* "$dest/commands/"
# commands removed from the repo are removed here too
for f in "$dest"/commands/*; do
  [[ -e "$from/commands/$(basename "$f")" ]] || rm -f "$f"
done
chmod 755 "$dest/run.sh" "$dest/jellyfin.py" "$dest/status.py" "$dest/update.sh" "$dest"/commands/*
echo "now at $(git -C "$src" log -1 --format='%h %s')"
}
main "$@"; exit
