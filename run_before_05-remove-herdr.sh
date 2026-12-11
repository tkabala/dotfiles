#!/bin/bash
# herdr-core replaced the herdr TUI. While herdr is still installed, remove its
# agent integrations (hooks in Claude, opencode, Hermes...), stop its server and
# delete its state. This runs before .chezmoiremove deletes the binary, which
# these steps need. Does nothing once herdr is gone.
set -uo pipefail

herdr="$HOME/.local/bin/herdr"
[ -x "$herdr" ] || exit 0

if [ -n "${HERDR_ENV:-}" ]; then
  echo "herdr is being removed, which stops its server and this shell with it." >&2
  echo "Run chezmoi apply again from a terminal outside herdr." >&2
  exit 1
fi

# "claude: installed (...)" / "opencode: outdated (v11 < v13) (...)"
"$herdr" integration status 2>/dev/null \
  | sed -nE 's/^([a-z0-9-]+)( \(experimental\))?: (installed|outdated).*/\1/p' \
  | while read -r integration; do
      "$herdr" integration uninstall "$integration" || true
    done
"$herdr" server stop >/dev/null 2>&1 || true
rm -rf "$HOME/.config/herdr" "${XDG_STATE_HOME:-$HOME/.local/state}/herdr" \
  "${XDG_CACHE_HOME:-$HOME/.cache}/herdr-update-check"
echo "herdr removed (integrations, server, state); chezmoi deletes the binary next."
