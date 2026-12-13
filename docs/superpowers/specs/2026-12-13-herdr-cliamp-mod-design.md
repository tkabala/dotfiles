# A cliamp mod for the Herdr app, synced through the dotfiles

## Why
The herdr TUI had the herdr-cliamp plugin: now playing at the right of the tab
bar, prefix keys for play/pause/next/prev, and a floating player that kept
playing when hidden. The TUI is gone (herdr-core migration, 2026-12-11) and hc
has no plugins, but the Herdr app has mods. Bring the same thing back as our own
mod, for music from the Navidrome server at 192.168.88.10:4533, on every desktop
machine on these dotfiles.

## Goals
- See what's playing and control it without leaving the current terminal.
- Open cliamp itself in a floating window; hiding the window keeps the music going.
- The mod, the layout that shows it and its keys come from the dotfiles; cliamp is installed by them.

## Non-goals
- A source picker: it's always `cliamp --provider navidrome`. Playlists and browsing stay in cliamp's own UI.
- Redrawing cliamp's player natively (vinyl, equalizer, ...).
- Tracking cliamp's config: it holds the Navidrome password and cliamp rewrites it (shuffle, repeat, browse sort).
- Sharing it on herdr.dev/mods.

## Anti-goals
- Battery drain: no animation timers, and polling only gently and only while something is shown.
- Taking keys from programs: only unused `ctrl-alt-*` combos.
- Editing Herdr's shipped mods or the shipped `main` layout.

## Approaches
- **Chosen: our own small mod.** A tab-bar strip plus a window that shows the
  cliamp terminal, with cliamp's TUI as the player. Little code, and every
  cliamp feature (Navidrome browser, ratings, search) works because it's cliamp itself.
- **Rejected: felixfisher/herdr-cliamp.** It's built around a source picker we
  don't need, it's in Chinese, and it redraws a player of its own beside cliamp's.
- **Rejected: a natively drawn player.** It would mean reimplementing playlists and
  browsing that cliamp already has.

## Design
**What you see**
- At the right end of the tab bar: `♪ Artist – Title` (`⏸` when paused,
  truncated) and ⏮ ⏯ ⏭ buttons, in theme colors. Nothing when cliamp isn't running.
- Clicking the title toggles the player window: a Herdr overlay `kind: "window"`
  with a `layout` holding the cliamp terminal block (`key: "cliamp"`, so it
  reopens where it was dropped). About 760×420.
- If cliamp isn't running, opening the player starts it first.

**Keys and palette**
- In the `global` section of `keys.json`: `ctrl-alt-m` toggles the player, `ctrl-alt-space` play/pause,
  `ctrl-alt-.` next, `ctrl-alt-,` previous. They're mod commands, so a shown
  copy (the tab-bar strip) handles them.
- Palette entries: "Music: open player", "Music: play/pause", "Music: next", "Music: previous".

**How it works**
- cliamp runs in a background hc terminal (`hc run --bg`, labelled e.g.
  `app=cliamp`), not in a tab. The mod finds it by that label and starts it with
  `cliamp --provider navidrome` when it's missing. Closing the window leaves it running.
- Controls are `cliamp toggle|next|prev`; state comes from `cliamp remote state` (JSON snapshot).
- Updates: `exec` returns only when a program ends, so the mod can't stream
  `cliamp remote events`. Instead it waits for the next event in a short-lived
  command (for example the first line of `remote events`, with a timeout), then
  re-reads the state. If that doesn't work, it falls back to polling every 3 s.
  It pauses while the Herdr window is hidden. After a button press it re-reads at once.
- Herdr's `herdr-app check` must pass: guard starting processes with `checking()`.

**Layout**
- Clone the shipped `main` layout into our own (e.g. `layouts/tomek.json`, with
  `layout.clone`). Put the tab bar in a row next to a block for the mod, and switch
  to that layout.

**Dotfiles (chezmoi)**
- cliamp through mise: `"github:bjarneo/cliamp" = "latest"` in `dot_config/mise/config.toml.tmpl`.
  Remove the hand-installed `~/.local/bin/cliamp` here so only one cliamp is on PATH.
- Track under `dot_config/herdr-app/`: the mod folder, our layout, `keys.json`.
  Since Herdr stops updating a `keys.json` you've edited, new default shortcuts must be added by hand.
- `.chezmoiignore`: the files Herdr writes into mod folders (`mods/*/jsconfig.json`,
  `mods/*/*.d.ts`). The minimal-machine rule already skips everything on servers.
- Not tracked: `~/.config/cliamp/config.toml`. Each machine runs `cliamp setup`
  once. The README says so.
- On a machine where the layout is new, the person switches to it once (or the
  dotfiles can set it; builder's call after checking how the app records the
  shown layout).

## Constraints
- The Navidrome server is on the LAN: away from home cliamp starts but can't
  reach it, and the strip shows nothing.
- Mods: no `setTimeout`, never keep a `cx`, animate natively, theme colors
  (see `~/.config/herdr-app/AGENTS.md`).

## Left to the builder
The mod's name and file split, label names, exact sizes and colors, how the
next-event wait is built, and README wording.
