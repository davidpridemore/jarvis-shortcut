#!/usr/bin/env bash
# Keeps ~/jarvis up to date with the signed "machines" tag on GitHub. install.sh runs it every night from cron.
# It only uses a tag signed by a key in ~/jarvis/allowed_signers (made by `npm run release:machines` on your PC),
# so a push to GitHub alone, even from a hacked account, changes nothing here.
# It only copies scripts. A change to the sudo rules (new shutdown or Jellyfin commands) still needs install.sh.
set -euo pipefail
# all in one function: bash reads it whole before running, so copying a new update.sh over this one is safe
main() {
dest="$HOME/jarvis"
repo="https://github.com/davidpridemore/jarvis-shortcut.git"
[[ -f "$dest/update.env" ]] && . "$dest/update.env"   # REPO_URL=, written by install.sh
repo="${REPO_URL:-$repo}"
src="$HOME/.local/share/jarvis-src"   # a clone of its own, so your working copy is never touched
signers="$dest/allowed_signers"       # written once by install.sh, never by this script
stamp="$dest/.update-tagdate"         # date of the last tag used, so an older signed tag can't roll things back

exec 9>"$dest/.update.lock"; flock -n 9 || { echo "already running"; exit 0; }
echo "$(date '+%F %T') updating from $repo"
[[ -s "$signers" ]] || { echo "no $signers, nothing changed"; exit 1; }
if [[ ! -d "$src/.git" ]]; then
  git init --quiet "$src"; git -C "$src" remote add origin "$repo"
fi
git -C "$src" remote set-url origin "$repo"
if ! git -C "$src" fetch --quiet --depth 1 --no-tags origin '+refs/tags/machines:refs/tags/machines' 2>/dev/null; then
  echo "couldn't get the machines tag (none made yet, or offline), nothing changed"; exit 0
fi
if ! git -C "$src" -c gpg.ssh.allowedSignersFile="$signers" verify-tag machines; then
  echo "the machines tag is NOT signed by an allowed key, nothing changed"; exit 1
fi
tagdate="$(git -C "$src" for-each-ref --format='%(taggerdate:unix)' refs/tags/machines)"
if [[ -f "$stamp" && "$tagdate" -lt "$(cat "$stamp")" ]]; then
  echo "the machines tag is older than the one in use, nothing changed"; exit 1
fi
git -C "$src" -c advice.detachedHead=false checkout --quiet --force --detach 'refs/tags/machines^{commit}'
git -C "$src" clean --quiet -fdx
from="$src/tools/machines/linux"
[[ -f "$from/run.sh" && -d "$from/commands" ]] || { echo "unexpected repo layout, nothing changed"; exit 1; }

cp "$from/run.sh" "$from/jellyfin.py" "$from/status.py" "$from/update.sh" "$dest/"
cp "$from"/commands/* "$dest/commands/"
# commands removed from the repo are removed here too
for f in "$dest"/commands/*; do
  [[ -e "$from/commands/$(basename "$f")" ]] || rm -f "$f"
done
chmod 755 "$dest/run.sh" "$dest/jellyfin.py" "$dest/status.py" "$dest/update.sh" "$dest"/commands/*
echo "$tagdate" > "$stamp"
echo "now at $(git -C "$src" log -1 --format='%h %s')"
}
main "$@"; exit
