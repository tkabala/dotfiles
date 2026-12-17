# Herdr brzask mod Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr app mod `brzask` that counts today's read articles per profile in the tab bar and opens a window to read each article's brief, recording the read in brzask.

**Architecture:** One mod folder, like `mods/cliamp/`. `digest.js` holds the pure logic (no imports, tested with `node --test`); `api.js` wraps the brzask HTTP calls with `fetch`; `main.js` is one View in two parts: the counter (the layout block, default) and the reader (an overlay window, `props().part === "reader"`). Both read and write shared state (`shared`/`setShared`), so the counter updates when the reader marks something read. Only the counter copy listens to `nextCommand()`.

**Tech Stack:** Herdr app mods (gpui-kit JS, `herdr` module; truth is `~/.config/herdr-app/gpui-kit.d.ts`, `herdr.d.ts`, `AGENTS.md`), brzask HTTP API v1, chezmoi, Node 24 (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-17-herdr-brzask-mod-design.md`

## Global Constraints
- Server and tokens come only from `~/.config/brzask/herdr.json` (`{"url": "...", "profiles": {"<slug>": "brz_…"}}`, profile order = file order). Never track it; never log tokens.
- Requests: `Authorization: Bearer <token>` to `<url>/api/v1/profiles/<slug>/…`. Endpoints: `GET digests/today`, `GET digests?limit=1`, `GET digests/<date>`, `GET articles/<id>/brief`, `POST articles/<id>/brief-open`.
- Counter text: `☀ ` + one `read/total` per profile joined by ` · ` (e.g. `☀ 2/7 · 0/7`); `?` for a profile whose token is refused (401); `–` for a profile with no digest yet. Muted text when every profile is fully read; dimmed when the last load failed (stale).
- Read = `opened_at` or `brief_opened_at` set, or marked read in Herdr (kept in shared `brzask.read`, so a refresh before the server records brief views doesn't un-tick it).
- Reader: `openOverlay({ kind: "window", key: "brzask", mod: "brzask", props: { part: "reader" }, width: 640, height: 600 })`. Esc closes it; ← or Backspace goes from a brief back to the list.
- Key: `"ctrl-alt-n": "brzask.reader"` (global). Palette: `{ "title": "News: today's digest", "command": "brzask.reader", "words": "brzask news digest" }`.
- Refresh: at start, when the reader opens, on ⟳, and every 30 min (`cx.timer.every(1800000, …)`) only while `window()?.visible !== false`.
- Third-party text (titles, sources, topics, briefs) is plain text only. The only links opened are `<url>` + an `open_url` starting with `/open?`.
- Guard network and timers with `checking()`; never keep a `cx`; theme colors only (`theme()`).
- Edit in the chezmoi source (`dot_config/herdr-app/…`, `.chezmoitemplates/herdr-app/…`) and `chezmoi apply`; Herdr hot-reloads. Don't edit shipped mods or `layouts/main.json`.

## Review Focus
- Before 07:00 (today's digest is empty): counter and reader show the newest day with a digest, labelled "yesterday" (or its date). → Task 2 `dayLabel` tests; the fallback in Task 3's `loadDay` is reviewed by reading (it can't be triggered on demand after 07:00).
- Reading a brief while production still answers 403 to `brief-open`: the row stays ticked after ⟳ and after a Herdr restart. → Task 2 `isRead`/`pruneRead` tests; Task 4 manual check.
- One token revoked, the other fine: only that profile shows `?`; the other counts on. → Task 2 `counterView` test.
- Offline, or the laptop wakes from sleep: last numbers stay, dimmed; no toasts; no request storm (only the 30-min timer and explicit opens). → Task 2 `counterView` stale test; Task 3 manual check with the network off.
- A crafted `open_url` (`https://evil…`, `javascript:`, `//evil`): never opened. → Task 2 `openLink` tests.

---

### Task 1: Spike: `fetch` from a mod reaches brzask with a token

Throwaway; nothing committed. Answers whether `api.js` uses `fetch` (expected: AGENTS.md says network access is unrestricted) or `curl` through `exec`.

**Files:**
- Create (temporary): `~/.config/herdr-app/mods/brzask-spike/mod.json` (`{"place": "none", "title": "spike"}`), `main.js`

- [ ] **Step 1:** `main.js`: a View that in `init` (unless `checking()`) reads `~/.config/brzask/herdr.json` with `readTextFile`, calls `fetch(url + "/api/v1/profiles/main/digests/today", { headers: { Authorization: "Bearer " + token } })`, and renders the status and `articles.length` (or the thrown error) as text. Check `ShellFetchResponse` in `gpui-kit.d.ts` for the status field and `json()`.
- [ ] **Step 2:** `herdr-app check ~/.config/herdr-app/mods/brzask-spike` exits 0.
- [ ] **Step 3:** `herdr-app do mod.open '{"name":"brzask-spike"}'`, then `herdr-app shot /tmp/claude-1000/s/048485776384/scratchpad/spike.png` and look: expected `200 7`.
- [ ] **Step 4:** Also try a `POST` to `articles/<id>/brief-open` (expect 403 on 0.5.0) to confirm `method` works. Record the result in the Task 3 notes.
- [ ] **Step 5:** `herdr-app do overlay.close` and `rm -r ~/.config/herdr-app/mods/brzask-spike`. If `fetch` failed, Task 3's `api.js` uses `exec("curl", ["-s", "-w", "\n%{http_code}", "-H", "Authorization: Bearer …", url], { timeout: 15000 })` instead, with the same exports.

### Task 2: Pure digest logic, tested

**Files:**
- Create: `dot_config/herdr-app/mods/brzask/digest.js` (no imports)
- Create: `.github/tests/herdr-brzask-digest.test.mjs`

**Interfaces:**
- Produces: `Day = { date: string|null, today: string, articles: Article[], error: null|"auth"|"network", stale: boolean }` (Article as the API returns it).
- Produces: `parseConfig(text: string|null) -> { url: string, profiles: { slug: string, token: string }[] } | null` — null on missing/invalid JSON, a `url` not `http(s)://`, or no profile with a `brz_` token; strips trailing `/` from `url`; keeps file order; skips bad entries.
- Produces: `readKey(slug: string, id: number) -> string` = `` `${slug}:${id}` ``.
- Produces: `isRead(slug, article, readKeys: string[]) -> boolean`.
- Produces: `pruneRead(readKeys: string[], days: Record<string, Day>) -> string[]` — keeps keys of articles present in `days`.
- Produces: `counterView(order: string[], days: Record<string, Day|undefined>, readKeys) -> { text: string, allRead: boolean, stale: boolean } | null` — null when `order` is empty.
- Produces: `dayLabel(date: string|null, today: string) -> string` — `"today"`, `"yesterday"`, else `date`; `""` for null.
- Produces: `profileLabel(slug) -> string` (first letter upper-cased).
- Produces: `firstUnread(order, days, readKeys) -> string` — first slug with an unread article, else `order[0]`.
- Produces: `openLink(url: string, openUrl: string) -> string | null` — `url + openUrl` only when `openUrl` starts with `/open?`.

- [ ] **Step 1: Write the failing tests** (`node:test`, `assert/strict`, import from `../../dot_config/herdr-app/mods/brzask/digest.js`; a helper `art(id, extra)` builds `{ id, opened_at: null, brief_opened_at: null, ...extra }`, `day(articles, extra)` builds a Day with `date: "2026-12-17", today: "2026-12-17", error: null, stale: false`):
  - `parseConfig` keeps order and strips slash: `'{"url":"https://b.dev/","profiles":{"main":"brz_a","hobby":"brz_b"}}'` → `{ url: "https://b.dev", profiles: [{slug:"main",token:"brz_a"},{slug:"hobby",token:"brz_b"}] }`.
  - `parseConfig` → null for `null`, `"{"`, `'{"url":"ftp://x","profiles":{"a":"brz_1"}}'`, `'{"url":"https://x","profiles":{"a":"nope"}}'`.
  - `isRead`: true for `opened_at` set, for `brief_opened_at` set, and for `readKeys` containing `"main:5"` with both null; false otherwise.
  - `pruneRead(["main:1","main:9","hobby:2"], { main: day([art(1)]), hobby: day([art(2)]) })` → `["main:1","hobby:2"]`.
  - `counterView(["main","hobby"], { main: day([art(1,{opened_at:"x"}), art(2)]), hobby: day([art(3)]) }, [])` → `{ text: "☀ 1/2 · 0/1", allRead: false, stale: false }`.
  - one profile refused: `hobby: { ...day([]), error: "auth" }` → text `"☀ 1/2 · ?"`.
  - missing day or `date: null` → `–` in that place.
  - all read → `allRead: true`; any day with `stale: true` → `stale: true`.
  - `counterView([], {}, [])` → `null`.
  - `dayLabel("2026-12-17","2026-12-17")` → `"today"`; `("2026-12-16","2026-12-17")` → `"yesterday"`; `("2026-12-31","2027-01-01")` → `"yesterday"`; `("2026-12-10","2026-12-17")` → `"2026-12-10"`; `(null, …)` → `""`.
  - `firstUnread(["main","hobby"], { main: day([art(1,{opened_at:"x"})]), hobby: day([art(2)]) }, [])` → `"hobby"`; all read → `"main"`.
  - `openLink("https://b.dev", "/open?p=3&id=1&sig=x")` → `"https://b.dev/open?p=3&id=1&sig=x"`; → null for `"https://evil.dev/open?x"`, `"//evil.dev/open?x"`, `"javascript:alert(1)"`, `""`.
  - `profileLabel("hobby")` → `"Hobby"`.
- [ ] **Step 2:** `node --test .github/tests/herdr-brzask-digest.test.mjs` → FAIL (module not found).
- [ ] **Step 3:** Implement the exports in `digest.js` (header comment as in `cliamp/format.js`). `dayLabel` compares dates as UTC days (`Date.UTC` from the `YYYY-MM-DD` parts).
- [ ] **Step 4:** `node --test '.github/tests/*.test.mjs'` → all pass.
- [ ] **Step 5:** Commit `herdr-app brzask: digest logic` (paths only).

### Task 3: The mod: API calls, counter, reader

**Files:**
- Create: `dot_config/herdr-app/mods/brzask/mod.json`, `api.js`, `main.js`
- Modify: `README.md` (Herdr app section, after `mods/cliamp/`)

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces (`api.js`, imports `fetch` global or `exec` per Task 1):
  - `loadDay(url: string, p: {slug, token}) -> Promise<Day>` — `digests/today`; if it has no articles, `digests?limit=1` → `items[0].date` → `digests/<date>` (`today` stays the date from `digests/today`); none at all → `{ date: null, … articles: [] }`. 401 → `{ error: "auth" }`; any other failure → `{ error: "network" }` (articles `[]`). Timeout 15 s.
  - `loadBrief(url, p, id: number) -> Promise<object|null>` — null on 404 or failure.
  - `recordBriefOpen(url, p, id) -> Promise<boolean>` — true on 2xx; never throws.
- Produces (shared state): `brzask.days: Record<slug, Day>`, `brzask.read: string[]`, `brzask.loading: boolean`.

- [ ] **Step 1:** `mod.json`: `{ "place": "none", "title": "News", "palette": [ the entry from Global Constraints ] }`.
- [ ] **Step 2:** `api.js` as above, with a module comment naming the endpoints.
- [ ] **Step 3:** `main.js` shared refresh: `refreshAll(cfg)` loads every profile in parallel; a profile whose load ends in `"network"` keeps its previous Day with `stale: true`; `"auth"` replaces it. Then `setShared("brzask.days", …)` and `setShared("brzask.read", pruneRead(…))`. A `brzask.loading` flag stops two refreshes running at once.
- [ ] **Step 4:** Counter part (default): in `init`, unless `checking()`: read config once (`readTextFile(home() + "/.config/brzask/herdr.json")`), `refreshAll`, `cx.timer.every(1800000, …)` skipping while `window()?.visible === false`, and a `nextCommand()` loop handling `"reader"` → toggle the reader overlay (keep its id as cliamp keeps `this.player`; `closeOverlay` when open). Use cliamp's loop-token pattern (`setShared("brzask.loop", token)`) so a reload stops the old copy's loops. Render: nothing when `parseConfig` is null; otherwise `counterView(...)` text, right-aligned like the cliamp strip, `t.muted` when `allRead`, reduced opacity when `stale`, click → toggle the reader.
- [ ] **Step 5:** Reader part (`props().part === "reader"`): on open, `refreshAll` and select `firstUnread`. List view: profile tabs (`profileLabel` + `read/total`), the day label when not `"today"`, ⟳ and ✕ (`closeOverlay(props().overlay)`); 7 rows: position, ✓ when `isRead`, title, source name; second line topic · `why_it_matters`, truncated; read rows dimmed. Click a row → brief view: fetch `loadBrief` (cache per `slug:id` in the instance), add `readKey` to `brzask.read` at once, then `recordBriefOpen` (result ignored). Brief view: ←, "<Profile> · n of 7", **Open original ↗**, title, source, `gist`, `points` as bullets, `caveats` prefixed `⚠`, `chapters` (title and time) when present. No brief → `summary` and `why_it_matters`, without marking read. Open original → `cx.open_url(openLink(...))` only when non-null, then mark read. Text comes in as plain strings in `div().child(string)`, never through a markdown/link element. `on_key_down`: Escape closes the overlay; Backspace/← in brief view goes back. Stop propagation on controls' mouse down so clicks don't drag the window.
- [ ] **Step 6:** `chezmoi apply ~/.config/herdr-app/mods/brzask`; `herdr-app check ~/.config/herdr-app/mods/brzask` exits 0; `herdr-app status` shows no mod error; `chezmoi managed | grep mods/brzask` lists only `api.js`, `digest.js`, `main.js`, `mod.json`.
- [ ] **Step 7:** Manual, before the layout block exists: `herdr-app do tab.new '{"mod":"brzask","props":{"part":"reader"}}'` shows the reader in a tab; check the list for both profiles and one brief with `herdr-app shot /tmp/claude-1000/s/048485776384/scratchpad/reader.png`, then close that tab.
- [ ] **Step 8:** Network-off check: block the host (`nmcli networking off` or unplug), press ⟳: no toast, list stays, counter dims. Back on: ⟳ restores.
- [ ] **Step 9:** README: one bullet for `mods/brzask/` — what the counter and reader show, `ctrl-alt-n`, the palette entry, and how to make `~/.config/brzask/herdr.json` on a new machine (`docker compose exec -T api brzask tokens create herdr-<slug> --scope read --user tomek --profile <slug>` in `/root/snippets/brzask` on the VPS; file mode 600; the format from Global Constraints). Mention that reads are recorded once brzask lets read tokens record a brief view.
- [ ] **Step 10:** Commit `herdr-app: brzask mod, today's digest and briefs` (paths only).

### Task 4: Layout block, key, and checking it in the app

**Files:**
- Modify: `.chezmoitemplates/herdr-app/layouts/mine.json` (the `tabs-row` row)
- Modify: `.chezmoitemplates/herdr-app/keys.json` (`global`)

- [ ] **Step 1:** In `tabs-row`, between `tabs` and `music`, add `{ "id": "news", "type": "block", "size": { "px": 130 }, "window_drag": true, "content": { "mod": "brzask" } }`.
- [ ] **Step 2:** In `global` of keys.json, add `"ctrl-alt-n": "brzask.reader"`.
- [ ] **Step 3:** `node --test '.github/tests/*.test.mjs'` → all pass (the template tests render both files).
- [ ] **Step 4:** `chezmoi apply ~/.config/herdr-app/layouts/mine.json ~/.config/herdr-app/keys.json`; `herdr-app status` shows no layout or `keys.error`.
- [ ] **Step 5:** In the app: the counter shows e.g. `☀ 0/7 · 0/7` left of the music strip; `herdr-app shot` to confirm. `herdr-app do brzask.reader` opens the reader; again closes it. Read one brief: its row ticks and the counter goes up at once; ⟳ keeps the tick (production answers 403 to `brief-open` until upgraded); restart the Herdr window: still ticked. Open original opens the browser on the article.
- [ ] **Step 6:** With `~/.config/brzask/herdr.json` moved away temporarily: no counter, no errors in `herdr-app status`. Put it back.
- [ ] **Step 7:** Commit `herdr-app: brzask counter in the tab bar, ctrl-alt-n` (paths only).
