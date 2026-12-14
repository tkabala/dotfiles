# Herdr app: keys and layout blocks from local mods — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Execution:** inline: two small, tightly coupled tasks sharing one rendering helper.

**Goal:** Mods linked into `~/.config/herdr-app/mods/` from outside these dotfiles can bring their own key bindings and a layout block; `chezmoi apply` merges them into the tracked `keys.json` and `layouts/mine.json`.

**Architecture:** The tracked JSON moves to `.chezmoitemplates/herdr-app/` (plain JSON, not deployed). `keys.json.tmpl` and `layouts/mine.json.tmpl` `include` it, look at every entry of `<destDir>/.config/herdr-app/mods/*` (chezmoi's `glob` lists a symlinked folder but doesn't descend into it; `stat`/`include` on `<entry>/keys.json` follow it), and merge. With nothing to merge they print the included file unchanged, byte for byte.

**Tech Stack:** chezmoi templates (sprig `fromJson`, `toPrettyJson`, `set`, `append`, `hasKey`), Node 24 `node --test`.

**Spec (inline):**
- A mod folder may hold `keys.json`: `{"global": {"<key>": "<action>"}}`. Entries are added to the rendered `keys.json`'s `global`; a key the tracked file binds keeps the tracked binding.
- A mod folder may hold `layout.json`: `{"into": "<slot>", "block": {...}}`. Slots the layout offers: `right` = appended to the layout root's `children` (the far right of the window). Unknown slot: ignored.
- No mod with those files → output identical to today's files.

## Global Constraints
- Public repo: nothing about any particular local mod. Fixtures and README examples use the mod name `example`.
- `toPrettyJson` (2-space indent, sorted keys) only when something was merged.
- macOS rule in `.chezmoiignore` for `.config/herdr-app/keys.json` keeps working (it matches the target path).
- Mods are visited in `glob` order (sorted by name), so output is stable.

## Review Focus
- A mod's `keys.json` or `layout.json` that isn't valid JSON: chezmoi apply fails with the template error naming the file (acceptable; no silent skip). Test asserts a non-zero exit.
- A mod folder with only `mod.json` (Herdr's shipped mods, cliamp): no effect. Covered by the "no extras" test, which has such a folder.
- A key bound in the tracked file and in a mod: tracked wins.
- Two mods with `right` blocks: both appended, in name order.
- `.chezmoi.destDir` other than `$HOME` (the test's temp dir): templates must use `.chezmoi.destDir`, never `~` or `.chezmoi.homeDir`.

---

### Task 1: keys.json from tracked keys plus mods' keys

**Files:**
- Move: `dot_config/herdr-app/keys.json` → `.chezmoitemplates/herdr-app/keys.json` (content unchanged)
- Create: `dot_config/herdr-app/keys.json.tmpl`
- Create: `.github/tests/herdr-local-mods.test.mjs`
- Modify: `.github/workflows/test.yml` (unit job installs chezmoi: `sh -c "$(curl -fsLS get.chezmoi.io)" -- -b "$HOME/.local/bin"` and adds it to `PATH`)

**Interfaces:**
- Produces: test helper `render(target, mods)` in the test file: makes a temp dest dir, writes `mods` (`{name: {"mod.json": ..., "keys.json": ..., "layout.json": ...}}`) under `<tmp>/.config/herdr-app/mods/`, runs `chezmoi execute-template --source <repo> --destination <tmp>` on the template source file, returns `{code, stdout, stderr}`.

- [ ] **Step 1: tests** in `herdr-local-mods.test.mjs` (skip the file when `chezmoi` isn't on PATH):
  - `keys: no extras is the tracked file` — mods `{example: {"mod.json": "{}"}}`; stdout === contents of `.chezmoitemplates/herdr-app/keys.json`.
  - `keys: a mod's key is added` — `example/keys.json` = `{"global":{"ctrl-shift-F12":"mod.open:example"}}`; `JSON.parse(stdout).global["ctrl-shift-F12"] === "mod.open:example"`, and every tracked global and terminal entry is still there.
  - `keys: tracked binding wins` — mod binds `alt-1` to `mod.open:example`; result `alt-1` === `space.select:1`.
  - `keys: bad JSON fails` — `keys.json` = `{`; `code !== 0`.
- [ ] **Step 2:** `node --test .github/tests/herdr-local-mods.test.mjs` → FAIL (template missing).
- [ ] **Step 3:** `git mv` the file; write `keys.json.tmpl`: `$base := include ".chezmoitemplates/herdr-app/keys.json"`; for each `glob (joinPath .chezmoi.destDir ".config/herdr-app/mods/*")` with `stat (joinPath . "keys.json")`, collect its `global` into `$extra` unless `hasKey $tracked.global`; if `$extra` empty print `$base` verbatim (mind `{{-` trimming so no newline is added or lost), else `set` the merged `global` and `toPrettyJson`.
- [ ] **Step 4:** tests PASS; `chezmoi diff ~/.config/herdr-app/keys.json` on this machine shows only what linked mods add.
- [ ] **Step 5:** commit `herdr-app: keys.json merges key bindings from linked mods`.

### Task 2: layouts/mine.json with mods' blocks in the `right` slot, README

**Files:**
- Move: `dot_config/herdr-app/layouts/mine.json` → `.chezmoitemplates/herdr-app/layouts/mine.json`
- Create: `dot_config/herdr-app/layouts/mine.json.tmpl`
- Modify: `.github/tests/herdr-local-mods.test.mjs`, `README.md` ("Herdr app" section)

**Interfaces:**
- Consumes: `render(target, mods)` from Task 1.

- [ ] **Step 1: tests:**
  - `layout: no extras is the tracked file` — stdout === tracked `mine.json`.
  - `layout: right block appended to root` — `example/layout.json` = `{"into":"right","block":{"id":"example","type":"block","size":{"px":300},"content":{"mod":"example"}}}`; `JSON.parse(stdout).children.at(-1).id === "example"`, `children.length` = tracked + 1, `cloned_from` and `options` deep-equal the tracked ones.
  - `layout: unknown slot ignored` — `into: "nowhere"`; stdout === tracked file.
  - `layout: two mods in name order` — `a-example`, `b-example` both `right`; last two child ids in that order.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** `git mv`; write `mine.json.tmpl` like Task 1: collect `block`s whose `into` is `right`, `append` them to `children`, `toPrettyJson`; verbatim when none.
- [ ] **Step 4:** tests PASS; `node --test '.github/tests/*.test.mjs'` all PASS; `chezmoi apply --dry-run --verbose ~/.config/herdr-app` on a machine without linked extras shows no change.
- [ ] **Step 5:** README: tracked files now live in `.chezmoitemplates/herdr-app/` (edit there); the `keys.json`/`layout.json` convention with the `example` mod; slot `right`; extras apply at the next `chezmoi apply`; if Herdr saves a structure change into `mine.json` (`layout.set` on a personal layout), copy it into `.chezmoitemplates/herdr-app/layouts/mine.json` by hand without the mods' blocks (`chezmoi re-add` skips templates).
- [ ] **Step 6:** commit `herdr-app: mine.json takes layout blocks from linked mods; README`; push `main`; check the GitHub `test` workflow is green (`gh run watch`).
