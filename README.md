# dotfiles

Personal dotfiles managed with [chezmoi](https://www.chezmoi.io/).

Linux only: Debian, Ubuntu and their derivatives (apt) and Arch and its derivatives (pacman).
Other distros get the dotfiles but not the packages.

## Restore on a new machine

### 1. Install chezmoi and apply in one step

```sh
sh -c "$(curl -fsLS get.chezmoi.io)" -- -b ~/.local/bin init --apply tkabala
```

This installs chezmoi to `~/.local/bin`, clones `github.com/tkabala/dotfiles`
into `~/.local/share/chezmoi`, and applies the dotfiles to your home directory.

On first apply it also:

- installs `zsh`, `git`, `curl`, `jq`, `git-delta`, `eza`, `fzf`, `zoxide`, `ripgrep`, `fd`, `bat`,
  a C compiler, `neovim` and `starship` (both except apt) and the distro's command-not-found
  handler (`pkgfile` or `command-not-found`) (apt / pacman),
  and sets zsh as the login shell — `run_onchange_before_10-install-packages.sh.tmpl`
  (may prompt for your sudo password). The package list lives in
  `.chezmoidata/packages.toml`; edit it and `chezmoi apply` to install new packages.
- clones [oh-my-zsh](https://ohmyz.sh/) into `~/.oh-my-zsh` — `.chezmoiexternal.toml`
  (don't run the oh-my-zsh installer; it would overwrite `~/.zshrc`), plus the
  `zsh-autosuggestions` and `zsh-syntax-highlighting` plugins into
  `~/.local/share/oh-my-zsh-custom/plugins` (`ZSH_CUSTOM`)
- installs [herdr-core](https://herdr.dev/core) (`hc`) into `~/.local/bin` if missing,
  with its official installer — `run_onchange_before_15-install-herdr-core.sh.tmpl`
  (its release URLs carry the version, so a chezmoi external can't track the latest)
- removes the herdr TUI that hc replaced, if it's still there — `run_before_05-remove-herdr.sh.tmpl`
  uninstalls its agent integrations, stops its server and deletes its state, then
  `.chezmoiremove` deletes the binary. Run that apply from outside herdr.
- installs [mise](https://mise.jdx.dev) into `~/.local/bin` if no `mise` is installed
  yet (Debian/Ubuntu don't package it) — a chezmoi external, ignored once a mise exists; `mise
  self-update` keeps it current. A distro-packaged mise (Arch) is left alone.
  The global tool list, `~/.config/mise/config.toml`, is tracked too (as
  `dot_config/mise/config.toml.tmpl`), and `run_onchange_after_20-mise-install.sh.tmpl`
  runs `mise install` whenever it changes. It holds `gh`, node, go, uv and the rest on every
  machine, plus neovim and [starship](https://starship.rs) on Debian/Ubuntu (too old /
  not packaged there). Work machines also get java (Corretto 21), maven, kubectl, helm, aws-cli, govc,
  vault, `glab` and playwright-cli. `mise up` updates them. Among them is
  [cliamp](https://github.com/bjarneo/cliamp), the music player: run `cliamp setup` once
  per machine to choose its source (Navidrome, radio, local files…). Its `~/.config/cliamp/config.toml` holds the password and cliamp
  rewrites it, so it isn't tracked. `~/.zshrc` activates
  mise before oh-my-zsh, so the `gh` and `glab` plugins set up their completions.
  `mise use -g` edits the file in your home directory, not the repo: copy the change
  into `dot_config/mise/config.toml.tmpl` so other machines get it.
- the starship prompt config is `~/.config/starship.toml`, starship's
  [Tokyo Night](https://starship.rs/presets/tokyo-night) preset (needs a Nerd Font).
- the LazyVim config in `~/.config/nvim` is tracked except
  `lazy-lock.json` and the desktop's theme plugin files; `lazyvim.json` is only created if missing.
- writes `~/.ssh/authorized_keys` from your GitHub public keys
  (`github.com/tkabala.keys`) — `private_dot_ssh/private_authorized_keys.tmpl`.
  This happens on every machine, so all your devices can SSH into each other.
  The file is fully replaced on each apply, so keys added by hand are lost:
  GitHub is the single place to add or revoke a device's key, followed by
  `chezmoi apply` on each machine. Keys only one machine should accept (e.g. a
  server's root key) go in that machine's untracked `~/.ssh/authorized_keys.local`,
  which is appended — not on GitHub, which would let them into every machine.

The first prompt, "Minimal install", is for servers and containers: see below.

### Servers and containers (minimal install)

A minimal install manages only `~/.ssh/authorized_keys` (GitHub keys plus
`authorized_keys.local`): no packages, no shell change, no oh-my-zsh/mise/hc, no
other dotfiles (`.chezmoiignore` ignores everything else, scripts included). As root:

```sh
sh -c "$(curl -fsLS get.chezmoi.io)" -- -b /usr/local/bin init --apply \
  --promptBool "Minimal install (only SSH authorized_keys)=true" tkabala
# keep keys in sync with GitHub daily
echo '17 4 * * * root /usr/local/bin/chezmoi update --force >/dev/null' > /etc/cron.d/chezmoi
```

chezmoi has git built in, so the machine doesn't need git.

On a **Proxmox VE** host, `/root/.ssh/authorized_keys` is a symlink to
`/etc/pve/priv/authorized_keys`, and `pveproxy` (via `pvecm updatecerts`) merges a
regular file there back into it on every start. So on PVE (detected by
`/usr/bin/pmxcfs`) chezmoi leaves the symlink alone and
`run_after_30-pve-authorized-keys.sh.tmpl` writes the keys into
`/etc/pve/priv/authorized_keys` instead. That file holds the node's own `root@<node>`
key: put it, and other servers' keys, in `/root/.ssh/authorized_keys.local` before
the first apply. In a cluster the file is shared by all nodes, so each node's
`authorized_keys.local` must list every node's root key.

### 2. Or step by step

Install chezmoi (pick one):

```sh
sh -c "$(curl -fsLS get.chezmoi.io)" -- -b ~/.local/bin   # generic
sudo pacman -S chezmoi                                     # Arch
```

Initialize from this repo, review, and apply:

```sh
chezmoi init git@github.com:tkabala/dotfiles.git   # or: chezmoi init tkabala
chezmoi diff                                       # preview changes
chezmoi apply -v                                   # write files to ~
```

## Machine-local overrides

This repo is public, so per-machine settings live in untracked files that chezmoi
doesn't manage:

- `~/.config/zsh/*-local.zsh` (e.g. `60-local.zsh`) — per-machine env, aliases, `PATH`
  and tool init. `~/.zshrc` sources `~/.config/zsh/*.zsh` in name order, so pick a
  number above the managed `10-`–`40-` files to load after them. The directory isn't
  `exact_`, so chezmoi leaves unmanaged files in it alone.
- `~/.bashrc.local` — per-machine env vars and tool setup for bash, sourced at the
  top of `~/.bashrc`. bash is only Claude Code's shell (see `CLAUDE_CODE_SHELL`
  below), so the managed `~/.bashrc` is minimal: it puts `~/.local/bin` on `PATH`
  and, under Claude Code, switches mise to shims (the Bash tool's own PATH comes from
  the SessionStart hook below).
- `~/.gitconfig.local` — per-machine git settings (credential helpers, etc.),
  included at the end of `~/.gitconfig` so it overrides the repo's settings.
  Git skips the include if the file is missing.
- `~/.ssh/config.local` — per-machine SSH hosts and overrides, included at the top
  of `~/.ssh/config` (ssh uses the first value it finds, so it wins over the repo's
  `Host *` defaults). SSH skips the include if the file is missing. The managed
  `Host *` sends `LC_ALL=C.UTF-8` so servers without the client's locale (e.g.
  `en_GB.UTF-8`, forwarded by the system's `SendEnv LANG LC_*`) don't print
  locale warnings.

`~/.ssh/authorized_keys` is not a local override: it's managed on every machine
(see above).

When applying to an existing machine for the first time, back up the dotfiles it
already has (including `~/.ssh/authorized_keys`) and run `chezmoi diff` before
`chezmoi apply`.

## herdr-core (hc)

[herdr-core](https://herdr.dev/core) (`hc`) keeps terminals and agents running,
and the [Herdr](https://herdr.dev) desktop and phone apps attach to them (the
phone over SSH). It replaced the herdr TUI here.

- Over SSH, new interactive zsh shells open the `hc` terminal picker (not inside an
  hc terminal, VS Code or JetBrains terminals, or without a terminal); `ctrl+\` detaches back to the shell.
  Local shells stay plain: use the Herdr app there (`curl -fsSL
  https://releases.herdr.dev/app/install.sh | sh`, a desktop session only).
- Every interactive shell runs `~/.local/bin/hc-update-check` in the background: at most
  once a day it checks for a new release and runs `hc update`, which keeps running
  terminals alive.
- `HC_NO_AUTOSTART=1` — an SSH login without hc
- `HC_UPDATE_INTERVAL=<seconds>` — change how often to check (default 86400)
- `hc-update-check --force` — check now

hc's own settings, `~/.config/herdr-core/config.toml`, aren't tracked.

### Herdr app

Of `~/.config/herdr-app`, only these are tracked; Herdr writes the rest itself (its
shipped mods and layouts, state, the `jsconfig.json`/`*.d.ts` it puts in every mod folder):

- `layouts/mine.json`: a clone of the shipped `main` layout with the music strip beside the
  tab bar; edit it in `.chezmoitemplates/herdr-app/layouts/mine.json` (the template adds
  blocks from local mods, below). On a new machine, switch to it once: `ctrl-shift-l`, or
  `herdr-app do layout.switch '{"name":"mine"}'`.
- `mods/cliamp/`: the strip shows what [cliamp](https://github.com/bjarneo/cliamp) is playing
  (`♪`/`⏸ Artist – Title`) with ⏮ ⏯ ⏭; clicking the title (or `ctrl-alt-m`) opens cliamp in a dialog with the keyboard: pick a song
  without the mouse; `ctrl-alt-m` or a click beside it closes it.
  cliamp runs in an hc terminal named `cliamp` with the machine's default source, so hiding the dialog keeps the
  music going. A cliamp started by hand is reused, never doubled.
  Keys: `ctrl-alt-m` player, `ctrl-alt-space` play/pause, `ctrl-alt-.` next, `ctrl-alt-,`
  previous; also "Music: …" in the palette. Its logic is tested by
  `node --test '.github/tests/*.test.mjs'`; check the mod with
  `herdr-app check ~/.config/herdr-app/mods/cliamp`.
- `mods/brzask/`: today's [brzask](https://github.com/tkabala/brzask) digest. Beside the tab
  bar, `☀ 2/7 · 0/7` counts what's read out of the 7 per profile (`?`: the token was refused;
  dimmed: brzask couldn't be reached). Clicking it, `ctrl-alt-n` or "News: today's digest"
  in the palette opens a window listing the picks; an article shows its brief (gist, points,
  caveats), and **Open original ↗** opens it in the browser through brzask, which counts it
  as read. Before 07:00 it shows the newest digest there is. Reading a brief counts too: a
  read token may record a brief view (brzask after 0.5.0).
  It reads `~/.config/brzask/herdr.json` (not tracked, mode 600), one read token per profile:
  `{"url": "https://brzask.mikrus.dev", "profiles": {"main": "brz_…", "hobby": "brz_…"}}`.
  Make the tokens on the VPS, in `/root/snippets/brzask`:
  `docker compose exec -T api brzask tokens create herdr-<slug> --scope read --user tomek --profile <slug>`
  (names must be unique: on a second machine add its name, e.g. `herdr-main-mac`).
  Without the file nothing shows. Check the mod with `herdr-app check ~/.config/herdr-app/mods/brzask`.
- `mods/claude-usage/`: Claude subscription limits at the bottom of the sidebar, without
  opening Claude Code: `Session 42% · resets in 2h10m` and `Week 61% · resets Mon 09:00`,
  each with a thin bar (yellow from 75%, red from 90%; a folded sidebar shows just the two
  percents). It asks Anthropic's usage endpoint with Claude Code's own sign-in
  (`$CLAUDE_CONFIG_DIR` or `~/.claude/.credentials.json`; on a Mac without that file, the
  keychain), at most every 15 minutes; ↻ or "Claude usage: refresh" in the palette asks now.
  The last answer is kept in `~/.config/herdr-app/data/claude-usage.json` (numbers only, no
  token). It never refreshes the token itself: when it has lapsed the last numbers stay,
  marked "paused, start Claude Code to refresh"; "sign-in expired" means `claude auth login`.
  Rate-limited checks keep the last numbers (`as of 13:40` once they're over 15 minutes old).
  Logic in `usage.js`, tested like cliamp; check with
  `herdr-app check ~/.config/herdr-app/mods/claude-usage`.
- `mods/dictate/`: dictation in Polish or English. Speech is transcribed and grammar-checked by
  Groq, then put on the clipboard and typed into the terminal you started in (only the clipboard
  if you've moved to another); it never presses Enter. **Recordings and their text are sent to
  Groq.** A recording is deleted from this computer after transcription; one that failed stays in
  `$XDG_RUNTIME_DIR/herdr-dictate` until you retry it, dictate something else or log out.
  `ctrl-space` or a click on the mic starts and stops (stops by itself after 5 minutes);
  speak after the beep, when `◌` turns into `●` (a Bluetooth headset needs a second). A lower
  beep means it stopped, two rising ones that the text is in, two falling ones a problem.
  Media players that are playing (MPRIS) are paused while it records, then resumed; with a Bluetooth
  headset that takes a few seconds, until it's back from its microphone to music.
  `ctrl-shift-space` switches the language, also while recording, a right-click cancels;
  "Dictation: retry last" in the palette sends a failed recording again.
  Needs `python3`, `busctl` and PipeWire's `pw-record`, `pw-play` and `pw-dump` (not installed by these dotfiles), and a Groq API
  key in `~/.config/herdr-dictate/groq-key` (not tracked, mode 600). To save it without putting it in the
  shell history, run this, paste the key and press Enter:
  `mkdir -p ~/.config/herdr-dictate; (umask 077; read -rs KEY; printf '%s' "$KEY" > ~/.config/herdr-dictate/groq-key)`.
  Names it gets wrong go in `words.txt` beside it (not tracked), one per line: `ctrl-alt-w` opens
  the list in a window (`mods/dictate-words/`) with the terminal's selected word filled in, or else a
  short clipboard text (Claude Code's own selection only reaches the clipboard). Tested like cliamp, plus
  `python3 .github/tests/herdr-dictate.test.py`; check with
  `herdr-app check ~/.config/herdr-app/mods/dictate`.
- `mods/sheet-side-mine/`: my copy of Herdr's sidebar mod, used only for the Spaces list in
  `mine.json` (the agents list stays on the shipped `sheet-side`). Changes: drag machine
  headers to sort machines (saved as `machines.order`), a bigger new-space button, and no
  folding of machines. Herdr updates don't reach this copy: diff it against
  `mods/sheet-side/` after a Herdr release. Order logic is in `order.js`, tested like cliamp.
- `mods/sheet-tabs-mine/` and `mods/window-buttons/`: my copy of Herdr's tab bar mod, without
  the minimize/maximize/close buttons it draws at its own right end (on Linux without a
  system title bar, e.g. GNOME), which put them mid-window once blocks sit to its right.
  `window-buttons` draws them in a block at the window's right edge instead: the end of the
  tab bar's row, or on top of a local mod's `right` block (below). The block is hidden in
  `mine.json`; `sheet-tabs-mine` shows it only where Herdr wants the buttons drawn. Diff the
  copy against `mods/sheet-tabs/` after a Herdr release.
- `keys.json`: edit it in `.chezmoitemplates/herdr-app/keys.json`. Herdr stops updating a
  keys file you've edited, so new default shortcuts from Herdr releases have to be added
  there by hand.
- `settings.json`: zoom, fonts, sounds, terminal scroll speed.

#### Local mods

A mod that isn't in these dotfiles (a folder or symlink put into
`~/.config/herdr-app/mods/` by something else) can bring its own keys and a place in
`mine.json`. Two optional files in its folder, picked up at the next `chezmoi apply`:

- `keys.json`: `{"global": {"ctrl-shift-f12": "mod.open:example"}}`, added to `keys.json`.
  A key the tracked file already binds keeps the tracked binding.
- `layout.json`: `{"into": "right", "block": {"id": "example", "type": "block", "size":
  {"px": 300}, "content": {"mod": "example"}}}`. Slot `right` appends the block to the
  layout's root row, the far right of the window; other slots are ignored. The last such block
  gets a row as tall as the tab bar's on top, and the window buttons move there.

With no such files both come out exactly as tracked. The templates are tested by
`.github/tests/herdr-local-mods.test.mjs`. Herdr can also save a structure change into
`mine.json` itself (`layout.set` on a personal layout): copy such a change into
`.chezmoitemplates/herdr-app/layouts/mine.json` by hand, leaving out the local mods'
blocks (`chezmoi re-add` skips templates, so it won't copy them for you).

## Claude Code status line

`~/.claude/statusline.sh` draws Claude Code's status line as three full-width, lualine-style
rows: pills hug the left and right edges and the gap between is filled with a bar. Left/right:
hostname, directory, worktree, clean/dirty, branch, +/- lines, ahead/behind | open PR/MR as a link;
session name, time running, model, fast mode, thinking effort | context bar; prompt-cache
countdown, hit ratio and misses | 5-hour/weekly usage with reset times. Needs `jq`, `git` and
a Nerd Font (pills carry icons). Colors are ANSI palette indices, so the bar follows the terminal's color
scheme. Width comes from `$COLUMNS` or the terminal's tty (120 if neither is found);
`STATUSLINE_MARGIN` (default 4, since Claude Code truncates rows wider than its status area) leaves columns free at the right edge. The PR/MR and cache
figures come from Claude Code itself, so the PR segment needs `gh` or `glab` logged in.
On narrow screens (under `STATUSLINE_NARROW` columns, default 100: a phone over ssh, a split
pane) the hostname, session name and context bar are left out, and rows that still don't fit
wrap: pills move onto extra rows instead of being cut off, and a pill wider than the whole
screen is shortened with `…`.

`dot_claude/modify_private_settings.json` sets only these keys in `~/.claude/settings.json`
and leaves the rest of the file to Claude Code:

- `statusLine`: this status line (an old `subagentStatusLine` entry is removed, since Claude
  Code no longer supports it)
- `theme`: `custom:tokyo-night`, from `~/.claude/themes/tokyo-night.json`
- `showTurnDuration`: the "Cooked for 1m 6s" line after each response, on every machine
- `awaySummaryEnabled: false`: no session recap when you come back after 5+ minutes away
- `idleCompaction: false`: a long conversation isn't compacted while the session sits idle
- `env.CLAUDE_CODE_SHELL=/bin/bash`: Claude's commands run in bash, not zsh, so `~/.bashrc` sets up their shell
- `env.DISABLE_AUTOUPDATER=1`: Claude Code comes from mise, `mise up claude` updates it
- `env.FORCE_AUTOUPDATE_PLUGINS=1`: plugins still auto-update, which `DISABLE_AUTOUPDATER` would otherwise stop
- `env.CLAUDE_CODE_PLUGIN_DIRS`: loads the mods in `~/.claude/mods` in every session
- `hooks.SessionStart`: `~/.claude/hooks/mise-shims-path.sh`, added next to any other
  SessionStart hooks. Claude Code puts its launch PATH back after `~/.bashrc` runs, so
  the hook writes a PATH with mise's shims in place of its tool dirs to
  `$CLAUDE_ENV_FILE`; a project's `mise.toml` then picks the tool versions

### Mods

`dot_claude/mods/` holds Claude Code mods (plugins of function hooks), each loaded from its
folder through `CLAUDE_CODE_PLUGIN_DIRS`; a new mod also needs its folder added there.

- `usage-planner`: gives Claude a `usage_limits` tool reporting the Pro/Max 5-hour and weekly
  usage windows (percent used, time to reset, learned cost per turn, turns left), and sends
  it a note when a window first crosses 60/80/90% (5-hour) or 50/75/90% (weekly), with a
  toast for you. Thresholds are `THRESHOLDS` in `hooks/register.ts`; tests run with
  `claude plugin test ~/.claude/mods/usage-planner`.
- `cache-keepalive`: keeps prompt caches from expiring while work runs. 50 minutes after a
  main-session turn it sends "what's the status of the task?" (inside the 1-hour cache TTL),
  at most 3 times in a row with no activity (your prompt, a subagent or background task
  waking the main session, or a /loop firing). If the cache has already expired, e.g. after
  the laptop slept, it sends nothing. Tests run with
  `claude plugin test ~/.claude/mods/cache-keepalive`. Subagents are never messaged (a warm woke
  agents that had already reported and made them resend it); a busy subagent whose cache
  runs out mid-command gets a one-time toast (long command or hang).
  `/keepalive on|off|status`.

- Preview: `echo '{"cwd":"'$PWD'"}' | ~/.claude/statusline.sh`

### Skills

`dot_claude/skills/` holds Claude Code skills, installed to `~/.claude/skills/` (skills
already there that aren't in the repo are left alone).

- `bye`: end-of-session wrap-up, run with `/bye`. Checks that work is committed and pushed,
  that nothing the session started is still running or left behind, and what's still open;
  proposes a "start here next time" memory note and lessons for the project's `CLAUDE.md`
  or docs. It reports first and only commits, pushes, cleans up or writes after you approve.
  In a project with its own end-of-session skill, it runs that one instead.

## Testing

`.github/workflows/test.yml` applies the dotfiles to fresh Debian 13, Ubuntu 26.04
(as a work machine) and Arch containers on every push
and weekly, then checks that zsh starts cleanly with all the tools —
`.github/scripts/test-apply.sh`. To run one locally:

```sh
docker run --rm -v "$PWD:/src:ro" -e GITHUB_TOKEN="$(gh auth token)" debian:13 \
  /src/.github/scripts/test-apply.sh false   # true: as a work machine
```

## Updating

```sh
chezmoi update -v          # pull latest changes and apply
chezmoi add ~/.somefile    # start tracking a new file
chezmoi cd                 # open a shell in the source directory
chezmoi apply -R           # also force-refresh externals (git pull oh-my-zsh and its plugins)
chezmoi merge ~/.somefile  # file changed both here and in the repo: merge in nvim -d
chezmoi upgrade            # update chezmoi itself
```

`run_once_` scripts run once per machine; `run_onchange_` scripts re-run whenever
their rendered content changes (for the package script: when the package list changes).
To re-run them: `chezmoi state delete-bucket --bucket=scriptState` (run_once)
and `chezmoi state delete-bucket --bucket=entryState` (run_onchange).
