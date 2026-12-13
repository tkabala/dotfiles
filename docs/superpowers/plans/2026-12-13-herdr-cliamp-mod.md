# Herdr cliamp mod Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr app mod `cliamp` that shows now playing with ⏮ ⏯ ⏭ at the right of the tab bar, opens cliamp in a floating window, takes four keys, and ships with cliamp itself through these dotfiles.

**Architecture:** One mod folder. `format.js` holds the pure logic (tested with `node --test`); `cliamp.js` wraps the cliamp and hc calls; `main.js` is the strip view, its update loop and its commands. cliamp runs in a background hc terminal named `cliamp`; the player is an overlay window whose layout is that terminal. A cloned layout `mine` puts the strip next to the tab bar.

**Tech Stack:** Herdr app mods (gpui-kit JS, `herdr` module; truth is `~/.config/herdr-app/gpui-kit.d.ts`, `herdr.d.ts`, `AGENTS.md`), herdr-core `hc`, cliamp v2.5+, chezmoi, mise, Node 24 (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-13-herdr-cliamp-mod-design.md`

## Global Constraints
- cliamp always starts as `cliamp --provider navidrome`; no source picker.
- Keys (global section): `ctrl-alt-m` player, `ctrl-alt-space` play/pause, `ctrl-alt-.` next, `ctrl-alt-,` previous.
- Palette titles: "Music: open player", "Music: play/pause", "Music: next", "Music: previous".
- Strip text: `♪ Artist – Title` playing, `⏸ Artist – Title` paused, at most 40 characters (39 + `…`), nothing when not playing/paused or no title.
- Player window: `kind: "window"`, `key: "cliamp"`, about 760×420.
- No animation timers; while the Herdr window is hidden (`window()?.visible === false`), poll no faster than every 5 s; fallback poll 3 s.
- Guard process starts with `checking()`; never keep a `cx`; theme colors only.
- Don't edit shipped mods or `layouts/main.json`. Never track `~/.config/cliamp/config.toml`.
- Edit files in the chezmoi source (`dot_config/herdr-app/...`) and `chezmoi apply` them; Herdr hot-reloads.

## Review Focus
- cliamp already running outside the mod (started by hand in some terminal): the strip shows it, and `ctrl-alt-m` shows *that* terminal; a second cliamp is never started (a second instance takes over the IPC socket and orphans the first). → Task 3, `findCliampTerminal` test.
- Away from home (Navidrome unreachable) or cliamp not installed: strip stays empty, no error toasts, the loop backs off instead of spinning. → Task 3, manual check with `PATH` lacking cliamp; Task 2 `parseState` tests for empty/garbage output.
- Titles with Polish diacritics, emoji, missing artist, empty title: truncation counts characters, not UTF-16 units; missing parts are skipped. → Task 2 tests.
- Player closed by something other than our toggle (cliamp quit with `q`, a layout switch): the next `ctrl-alt-m` opens the player on the first press. → Task 3, manual check.
- cliamp's event stream firing on every playback tick: the strip redraws only when its text or state changes. → Task 3, `sameView` test and manual check.

---

### Task 1: cliamp from mise

**Files:**
- Modify: `dot_config/mise/config.toml.tmpl` (`[tools]`, beside `lazygit`)
- Modify: `README.md` (the tools list)

- [ ] **Step 1:** Add `"github:bjarneo/cliamp" = "latest"` to `[tools]` (all machines; minimal machines already ignore everything). If mise installs the binary under its asset name, use `{ version = "latest", bin = "cliamp" }`.
- [ ] **Step 2:** `rm ~/.local/bin/cliamp && chezmoi apply ~/.config/mise/config.toml && mise install`
- [ ] **Step 3:** Verify: `command -v cliamp` points into mise's installs/shims and `cliamp --version` prints `cliamp version v2.5.0` (or newer).
- [ ] **Step 4:** README: one line that cliamp comes from mise and each machine runs `cliamp setup` once for Navidrome (its config holds the password and isn't tracked).
- [ ] **Step 5:** Commit `mise: install cliamp`.

### Task 2: pure formatting logic, tested

**Files:**
- Create: `dot_config/herdr-app/mods/cliamp/format.js` (no imports)
- Create: `.github/tests/herdr-cliamp-format.test.mjs` (chezmoi ignores dot-prefixed source dirs)
- Modify: `.github/workflows/test.yml` (a `unit` job: `actions/checkout`, `actions/setup-node` 24, `node --test .github/tests/`)

**Interfaces:**
- Produces: `parseState(stdout: string) -> object | null` (the `snapshot` of `cliamp remote state` JSON when `ok`; null on empty, non-JSON or `ok: false`)
- Produces: `nowPlaying(snapshot: object | null) -> { icon: "♪" | "⏸", text: string } | null`
- Produces: `sameView(a, b) -> boolean` (equal icon and text, both-null equal)

- [ ] **Step 1: Write the failing tests**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseState, nowPlaying, sameView } from "../../dot_config/herdr-app/mods/cliamp/format.js";

const snap = (state, track) => ({ state, track });
test("playing shows artist – title", () =>
  assert.deepEqual(nowPlaying(snap("playing", { artist: "Kult", title: "Arahja" })), { icon: "♪", text: "Kult – Arahja" }));
test("paused uses ⏸", () => assert.equal(nowPlaying(snap("paused", { title: "Cicha noc" })).icon, "⏸"));
test("missing artist is skipped", () => assert.equal(nowPlaying(snap("playing", { artist: "", title: "Lulajże" })).text, "Lulajże"));
test("stopped, no track, empty title → null", () => {
  assert.equal(nowPlaying(snap("stopped", { title: "x" })), null);
  assert.equal(nowPlaying(snap("playing", undefined)), null);
  assert.equal(nowPlaying(snap("playing", { artist: "A", title: "" })), null);
  assert.equal(nowPlaying(null), null);
});
test("truncates to 40 characters by code point", () => {
  const t = nowPlaying(snap("playing", { title: "Święta 🎄 ".repeat(8) })).text;
  assert.equal(Array.from(t).length, 40);
  assert.ok(t.endsWith("…"));
});
test("parseState", () => {
  assert.deepEqual(parseState('{"ok":true,"snapshot":{"state":"stopped"}}'), { state: "stopped" });
  assert.equal(parseState(""), null);
  assert.equal(parseState("dial tcp: no route"), null);
  assert.equal(parseState('{"ok":false}'), null);
});
test("sameView", () => {
  assert.ok(sameView(null, null));
  assert.ok(sameView({ icon: "♪", text: "a" }, { icon: "♪", text: "a" }));
  assert.ok(!sameView({ icon: "♪", text: "a" }, { icon: "⏸", text: "a" }));
  assert.ok(!sameView(null, { icon: "♪", text: "a" }));
});
```

- [ ] **Step 2:** Run `node --test .github/tests/` → FAIL (module not found).
- [ ] **Step 3:** Implement the three exports in `format.js` (ES module, plain JS, `Array.from` for length).
- [ ] **Step 4:** Run `node --test .github/tests/` → all pass.
- [ ] **Step 5:** Commit `herdr-app: cliamp mod formatting, with tests` (format.js, test, workflow).

### Task 3: the mod (strip, player, commands)

**Files:**
- Create: `dot_config/herdr-app/mods/cliamp/mod.json`
- Create: `dot_config/herdr-app/mods/cliamp/cliamp.js`
- Create: `dot_config/herdr-app/mods/cliamp/main.js`
- Modify: `.chezmoiignore` (add `.config/herdr-app/mods/*/jsconfig.json` and `.config/herdr-app/mods/*/*.d.ts`)
- Test: `.github/tests/herdr-cliamp-format.test.mjs` (add `findCliampTerminal` tests; put that function in `format.js` so it stays import-free)

**Interfaces:**
- Consumes: `parseState`, `nowPlaying`, `sameView` from `./format.js`
- Produces (format.js): `findCliampTerminal(terminals: object[]) -> object | null`: the live terminal named `cliamp`; else any live terminal whose `argv` or `foreground.argv` has an element matching `/(^|\/)cliamp$/`; else null
- Produces (cliamp.js): `readState() -> Promise<object|null>` (`exec("cliamp", ["remote","state"], {timeout: 3000})` → `parseState`; null if exec rejects); `waitForChange() -> Promise<boolean>` (`exec("sh", ["-c", "timeout 30 cliamp remote events runtime.state | head -n 1"], {timeout: 35000})`; true if a line came, false otherwise); `control(cmd: "toggle"|"next"|"prev") -> Promise<void>`; `ensureTerminal() -> Promise<string>` (address of `findCliampTerminal(terminals())`, else `hc(["rm","cliamp"])` ignoring errors, then `hc(["run","--bg","--json","--name","cliamp","--","cliamp","--provider","navidrome"])` and its `address`)
- Produces (mod commands, via `nextCommand()`): `player`, `toggle`, `next`, `prev`, so `cliamp.player` etc. work from keys and the palette.

- [ ] **Step 1: Write the failing `findCliampTerminal` tests**: named `cliamp` live wins over others; a live `{argv: ["/home/x/.local/share/mise/installs/.../cliamp", "--provider", "navidrome"]}` with no name is found; `{foreground: {argv: ["cliamp"]}}` is found; a finished (`state: "finished"`) `cliamp` is ignored; `[]` → null; `argv: ["cliamped"]` → null.
- [ ] **Step 2:** `node --test .github/tests/` → the new tests FAIL.
- [ ] **Step 3:** Implement `findCliampTerminal` in `format.js`; tests pass.
- [ ] **Step 4:** `mod.json`: `"place": "none"`, `"title": "Music"`, and `"palette"` with the four Global Constraints titles, commands `cliamp.player`, `cliamp.toggle`, `cliamp.next`, `cliamp.prev`, `"words": "cliamp navidrome music"`.
- [ ] **Step 5:** `cliamp.js`: the four functions above.
- [ ] **Step 6:** `main.js`: `View` whose `init` returns early under `checking()`; otherwise spawns (a) a command loop over `nextCommand()` and (b) the update loop: `readState` → `nowPlaying` → `cx.notify()` only when `!sameView`; then `waitForChange()`; if it returned false quickly or cliamp isn't running, wait with `exec("sleep", ["3"])` (`"5"` while `window()?.visible === false`). Render: right-aligned `h_flex` of the text (truncate, theme `foreground`; `muted` when paused) and three small ⏮ ⏯ ⏭ buttons (hover `raised`); empty `div()` when `nowPlaying` is null. Clicking the text runs the `player` action. After any control, re-read state at once.
- [ ] **Step 7:** `player` action: if `shared("cliamp.player")` holds an id, `closeOverlay` it, clear it, and stop. Else `ensureTerminal()` and `openOverlay({ kind: "window", key: "cliamp", width: 760, height: 420, layout: <one terminal block for that address, in the form AGENTS.md "Layouts" gives> })`, and store the id. Make sure a stale id (overlay already gone: cliamp quit, layout switch) doesn't swallow a press: check what `closeOverlay` does with an unknown id, and clear the id when the cliamp terminal isn't live or the layout changed (`shared("layout")` stored with the id).
- [ ] **Step 8:** `.chezmoiignore` entries; `chezmoi apply ~/.config/herdr-app/mods/cliamp`.
- [ ] **Step 9:** Verify: `herdr-app check ~/.config/herdr-app/mods/cliamp` exits 0; `herdr-app status` shows no mod error; `chezmoi managed | grep herdr-app` lists only `format.js`, `cliamp.js`, `main.js`, `mod.json` (no `jsconfig.json`/`.d.ts`).
- [ ] **Step 10:** Commit `herdr-app: cliamp mod` (mod files, test additions, `.chezmoiignore`).

### Task 4: layout `mine`, keys, and checking it in the app

**Files:**
- Create: `dot_config/herdr-app/layouts/mine.json`
- Create: `dot_config/herdr-app/keys.json`
- Modify: `README.md` (a "Herdr app" part of the herdr-core section)

**Interfaces:**
- Consumes: mod `cliamp` and its commands from Task 3.

- [ ] **Step 1:** `herdr-app do layout.clone '{"name":"main","as":"mine"}'` (it also shows it). In `~/.config/herdr-app/layouts/mine.json` replace the `tabs` block (`content.mod: "sheet-tabs"`, `size.px: 46`) with a `row` `tabs-row` of the same size holding the `tabs` block (flexible) and a block `music` (`size.px: 320`, `content.mod: "cliamp"`); keep `window_drag` as the original had. Check `layout.error` stays absent.
- [ ] **Step 2:** `chezmoi add ~/.config/herdr-app/layouts/mine.json`.
- [ ] **Step 3:** `keys.json`: copy the current `~/.config/herdr-app/keys.json` into the source and add to `global`: `"ctrl-alt-m": "cliamp.player"`, `"ctrl-alt-space": "cliamp.toggle"`, `"ctrl-alt-period"` / `"ctrl-alt-comma"` (whatever spelling `keys.json` accepts for `.` and `,`; confirm with `keys.error`) → `cliamp.next` / `cliamp.prev`. `chezmoi apply ~/.config/herdr-app/keys.json`; no `keys.error`.
- [ ] **Step 4: Manual check in the app** (take `herdr-app shot` where useful):
  - cliamp not running: strip empty; `ctrl-alt-m` opens the player with your Navidrome playlists; load "Synthwave"; strip shows `♪ …` within ~2 s.
  - `ctrl-alt-space` pauses (`⏸`, muted), again resumes; `ctrl-alt-.` / `ctrl-alt-,` change track; buttons do the same; palette "Music: next" works.
  - `ctrl-alt-m` hides the player and music keeps playing; again shows it in the same place.
  - Each Review Focus line: quit cliamp with `q` then `ctrl-alt-m` opens on the first press; start `cliamp` by hand in a tab, then `ctrl-alt-m` shows that one (`hc ls` shows only one cliamp); watch `top` for a minute while playing: no sustained CPU from herdr-app; with cliamp off `PATH`, nothing errors.
- [ ] **Step 5:** README: the Herdr app part says `mine` is the tracked layout (switch once on a new machine with `ctrl-shift-l` or `herdr-app do layout.switch '{"name":"mine"}'`), lists the four keys, and that a tracked `keys.json` no longer gets new default shortcuts on upgrade.
- [ ] **Step 6:** Commit `herdr-app: layout with the music strip, and cliamp keys`.
