# Migrate from herdr TUI to herdr-core (hc) and the Herdr app

## Why
The herdr team is moving from the herdr TUI to herdr-core (`hc`) and the Herdr
desktop and phone apps. The phone app already talks to hc on mikrus. The TUI
can't be migrated to hc (they run separate servers and don't share sessions), so it goes.

## Goals
- Every machine on these dotfiles gets hc instead of the herdr TUI, kept up to date.
- An SSH login lands in the `hc` picker. Local terminals stay plain shells, with the desktop app as the local interface.
- herdr is fully removed: binary, config, state and agent integrations.

## Non-goals
- Carrying TUI sessions over (no import exists; mikrus has no agents to lose).
- Replacing the cliamp plugin bindings (hc has no plugins).
- Touching 192.168.88.10 or `work` now; they switch on their next `chezmoi apply`.

## Approaches
- **Chosen:** install hc with its official installer from a chezmoi run script when missing. Keep it current with a daily `hc-update-check` that runs `hc update`, which keeps running terminals alive.
- **Rejected:** a chezmoi file download like herdr's. hc's download links include the version number and it ships as a tarball, so there's no stable link to the latest build.
- **Rejected:** autostarting hc in every interactive shell. Locally the desktop app is the interface, so only SSH logins autostart.

## Design
- `run_onchange_before_…`/run script: if `~/.local/bin/herdr-core` is missing, run `curl -fsSL https://releases.herdr.dev/core/install.sh | sh` (not on minimal machines).
- `dot_zshrc`: when interactive, over SSH (`SSH_CONNECTION`), not inside hc (`HC_TERMINAL_ID` unset), not an IDE terminal and `HC_NO_AUTOSTART` unset, run `hc-update-check` and then `hc`.
- `hc-update-check` replaces `herdr-update-check`: the same daily throttle (`HC_UPDATE_INTERVAL`, `--force`), comparing against `https://releases.herdr.dev/core/latest.json`.
- Remove: the herdr external and ignore entry, `dot_config/herdr`, herdr completions, and the `TERM_PROGRAM == herdr` workarounds (FORCE_HYPERLINK, the hermes alias).
- `.chezmoiremove`: `.local/bin/herdr`, `.local/bin/herdr-update-check`, `.config/herdr/config.toml`.
- nvim remote clipboard: detect `HC_TERMINAL_ID` instead of herdr.
- Update the README and the CI test (`HC_NO_AUTOSTART`).
- Machines: this laptop gets the Herdr app (which brings hc) and `hc machine add mikrus`. On mikrus, `chezmoi update`. On both: `herdr integration uninstall` for each integration, stop the herdr server, then delete the herdr binary and state.

## Left to the builder
The exact run-script name and order, and README wording.
