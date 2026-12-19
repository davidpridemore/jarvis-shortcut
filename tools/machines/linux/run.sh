#!/usr/bin/env bash
# Jarvis' SSH key may only run this script (see install.sh): it runs one script from commands/ by name.
# The phone sends "<command> <argument as base64>", so the argument never reaches a shell unquoted.
set -uo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
read -r cmd b64 extra <<<"${SSH_ORIGINAL_COMMAND:-}"
cmd="${cmd:-}"; b64="${b64:-}"; extra="${extra:-}"

if [[ ! "$cmd" =~ ^[a-z0-9-]+$ || -n "$extra" || ! "$b64" =~ ^[A-Za-z0-9+/=]*$ ]]; then
  echo "That command isn't allowed."; exit 0
fi
if [[ "$cmd" == list ]]; then
  ls "$dir/commands" | grep -v '^_'; exit 0
fi
if [[ ! -x "$dir/commands/$cmd" ]]; then
  echo "This machine has no command called ${cmd//-/ }."; exit 0
fi
arg="$(printf '%s' "$b64" | base64 -d 2>/dev/null)"
exec "$dir/commands/$cmd" "$arg"
