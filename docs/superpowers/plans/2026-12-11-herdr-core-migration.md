# herdr → herdr-core Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the herdr TUI with herdr-core (`hc`) in the dotfiles, on this laptop and on mikrus, and remove herdr.

**Architecture:** chezmoi installs hc through its official installer, and a daily `hc-update-check` keeps it current. zsh autostarts the `hc` picker over SSH only. Each machine is then cleaned of herdr by hand.

**Tech Stack:** chezmoi templates, zsh, bash, Lua (nvim).

**Spec:** `docs/superpowers/specs/2026-12-11-herdr-core-migration-design.md`

## Global Constraints
- Installer: `curl -fsSL https://releases.herdr.dev/core/install.sh | sh`. Update manifest: `https://releases.herdr.dev/core/latest.json`, with `"version"` as its first key.
- Variables: `HC_NO_AUTOSTART`, `HC_UPDATE_INTERVAL` (default 86400). Inside hc, `HC_TERMINAL_ID` is set.
- Minimal machines get nothing (the existing `.chezmoiignore` `**` already covers run scripts).

## Review Focus
- A shell without network: `hc-update-check` must never block more than ~4s or print errors (curl max-time 4, silent).
- SSH with a command (`ssh mikrus ls`, scp, the phone app's `hc connect`) is non-interactive, so autostart must not fire. Guard on `-o interactive`.
- A shell inside an hc terminal (`HC_TERMINAL_ID` set) must not nest hc.
- Leaving the `hc` picker (ctrl+\ or quit) returns to the login shell, not a logout. Same as herdr today.
- A machine where hc is already installed: the install script is a no-op.

---

### Task 1: Install and update hc via chezmoi
**Files:**
- Create: `run_onchange_before_15-install-herdr-core.sh.tmpl` (runs the installer only if `$HOME/.local/bin/herdr-core` is missing; not executable when not needed)
- Create: `private_dot_local/private_bin/executable_hc-update-check` (port of herdr-update-check: no channel; compares `hc --version` (`hc X`) with the manifest version and runs `hc update`. It may run inside hc too, since updating keeps terminals alive.)
- Delete: `private_dot_local/private_bin/executable_herdr-update-check`
- Modify: `.chezmoiexternal.toml.tmpl` (drop the herdr block, and its mention in the mise comment)
- Modify: `.chezmoiignore` (drop the herdr block)
- Modify: `.chezmoiremove` (add `.local/bin/herdr`, `.local/bin/herdr-update-check`, `.config/herdr/config.toml`)

- [ ] Verify: `chezmoi execute-template < .chezmoiignore`, `bash -n` on both scripts, `chezmoi diff` shows only the intended changes
- [ ] Commit

### Task 2: Shell, nvim and config cleanup
**Files:**
- Modify: `dot_zshrc` (autostart block: `-o interactive`, `-n $SSH_CONNECTION`, `-z $HC_TERMINAL_ID`, `-z $HC_NO_AUTOSTART`, not vscode/JetBrains, `$+commands[hc]` → `hc-update-check; hc`; also the PATH comment "every herdr pane")
- Modify: `dot_config/zsh/10-env.zsh` (drop the FORCE_HYPERLINK herdr lines), `20-tools.zsh` (drop herdr completion), `30-aliases.zsh` (drop the hermes alias)
- Delete: `dot_config/herdr/`
- Modify: `dot_config/nvim/lua/config/remote_clipboard.lua` (`in_hc = vim.env.HC_TERMINAL_ID ~= nil`, renamed from `in_herdr`)
- Modify: `.github/scripts/test-apply.sh:94` (`HC_NO_AUTOSTART=1`), `README.md` (install bullet and herdr section → hc section)

- [ ] Verify: `zsh -n` on each, `grep -rniI herdr --exclude-dir=.git --exclude-dir=docs .` returns only intended lines; `HC_NO_AUTOSTART=1 zsh -i -c true` is clean
- [ ] Commit, push

### Task 3: Laptop
- [ ] `chezmoi apply`; install the app: `curl -fsSL https://releases.herdr.dev/app/install.sh | sh`; `hc --version`
- [ ] `hc machine add mikrus`; `hc ls --on mikrus` works
- [ ] `herdr integration uninstall claude` (and any other installed); `herdr server stop`; remove `~/.local/bin/herdr`, `~/.config/herdr`, `~/.local/state/herdr`, `~/.claude/hooks/herdr-agent-state.sh` if left over
- [ ] Verify: `grep -i herdr ~/.claude/settings.json` empty; no `herdr` processes

### Task 4: mikrus
- [ ] `herdr integration uninstall claude opencode hermes` (each separately); `herdr server stop`; kill the herdr client running in hc t3
- [ ] `chezmoi update` (binary at `~/.local/bin/chezmoi`); remove the herdr binary, `~/.config/herdr`, `~/.local/state/herdr`
- [ ] Verify: `ssh mikrus` opens the hc picker; `ssh mikrus true` doesn't; `hc ls` still shows t3; no herdr processes; herdr references gone from `~/.claude/settings.json` and `~/.hermes/config.yaml`
