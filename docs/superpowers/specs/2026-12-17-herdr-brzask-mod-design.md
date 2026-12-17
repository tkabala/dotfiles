# A brzask mod for the Herdr app: today's 7 and their briefs

## Why
brzask (https://brzask.mikrus.dev) picks 7 articles a day for each of two
profiles, `main` and `hobby`. The daily habit is: look at the 7, read their
briefs (gist, key points, caveats), and only sometimes open the original. Do
that inside the Herdr app, between agent runs, instead of in a browser tab.
Reading a brief must still count as reading (brzask ADR 0025), since opens are
the only signal brzask learns from (ADR 0011).

## Goals
- See at a glance how much of today's digest is read, per profile.
- Read each article's brief inside Herdr; open the original in the browser when wanted.
- What's read in Herdr is recorded in brzask, as in its web app.
- The mod, its layout block and keys come from the dotfiles, on every desktop machine.

## Non-goals
- Anything beyond reading: no conversation, deep dives, search, sources or interests.
- Past days (except as the fallback before today's digest exists, below).
- More than the profiles listed in the tokens file.
- Sharing it on herdr.dev/mods.

## Anti-goals
- Battery drain: no timers while the window is hidden; a handful of requests an hour at most.
- Secrets in the repo: tokens never go into the dotfiles.
- Third-party text acting as anything but text: titles, briefs and source names are
  written by feeds and a model (brzask ADR 0023). Show them as plain text only, never as
  markup or links; the only links followed are brzask's own `open_url`.
- Taking keys from programs: only an unused `ctrl-alt-*` combo.

## Constraints (found)
- **Access.** Production sits behind nginx basic auth. Since 2026-12-17 nginx lets a
  request with `Authorization: Bearer brz_…` through on `/api/` and `/mcp` only
  (`/etc/nginx/sites-available/brzask.mikrus.dev.conf`; repo copy in `/root/snippets/brzask/nginx/`).
  `/open` needs no login (signed links).
- **Tokens.** One `read` token per profile (a token reaches one profile): `herdr-main`,
  `herdr-hobby`, user `tomek`. Stored per machine in `~/.config/brzask/herdr.json` (mode 600):
  ```json
  { "url": "https://brzask.mikrus.dev", "profiles": { "main": "brz_…", "hobby": "brz_…" } }
  ```
- **Recording a brief view.** `POST /api/v1/profiles/{slug}/articles/{id}/brief-open`
  answers 403 to a `read` token in brzask 0.5.0. A brzask change letting read tokens
  record it is in progress (separate session in ~/Projects/brzask); production gets it
  when the VPS is upgraded. Until then the call fails and the mod ignores that.
- **API used** (all under `/api/v1/profiles/{slug}`):
  - `GET /digests/today` → `{date, articles[]}`; each article has `id`, `title`, `source.name`,
    `topic`, `summary`, `why_it_matters`, `open_url` (relative, signed), `opened_at`,
    `has_brief`, `brief_opened_at`, `position`. Empty `articles` until the digest runs (07:00 Europe/Warsaw).
  - `GET /digests` → days with a digest, newest first; `GET /digests/{date}`.
  - `GET /articles/{id}/brief` → `gist` (paragraph), `points[]`, `caveats[]`, `chapters[]`
    (videos), `basis`; 404 when none.
- **Herdr mod API.** `fetch(url, {method, headers, body})` exists in the mod runtime, with a
  mention of a `capabilities.network` policy that no shipped mod declares. `cx.open_url`
  opens an http(s) URL in the system browser. `openOverlay({kind: "window", mod, props, key})`
  shows a mod in a draggable window; Esc goes to the mod. `readTextFile`, `home()`,
  `checking()`, `nextCommand()`, `window().visible`, `theme()` as the cliamp mod uses them.

## Approaches
- **Chosen: a tab-bar counter plus a floating reader window**, like the cliamp strip and
  player. Seven items is a short visit: open, read, close; nothing takes width the rest
  of the time.
- **Rejected: a tab in the right-side panel** (beside Files and Changes). It can stay
  open beside work, but takes width from the terminals, and a daily read doesn't need to stay open.
- **Rejected for recording reads: a `write` token.** It would work today but could mute
  sources, edit interests and pause the digest. Chosen instead: let `read` tokens record
  a brief view in brzask itself (see Constraints).
- **Rejected for recording reads: not recording them.** brzask's picks would drift as it
  stops seeing reads.

## Design

**Tab-bar counter.** A block in the tab row, left of the music strip: `☀ 2/7 · 0/7`,
read out of shown, one number per profile in the tokens file's order. An article counts
as read when `opened_at` or `brief_opened_at` is set (or it was read in this window since
the last refresh). Muted text when everything is read. Clicking it opens the reader.
Nothing is drawn when the tokens file is missing or unreadable; when the server can't be
reached, the last numbers stay, dimmed. A profile whose token is refused (401) shows `?`,
and its tab in the reader says the token stopped working (builder's call, from the review).

**Reader window** (`kind: "window"`, `key: "brzask"`, about 640×600).
```
 [ Main 2/7 ]  Hobby 0/7                                ⟳   ✕
 1  Title of the article                              Source
    Topic · why it matters, one line
 2  ✓ A read article, dimmed                          Source
 …
```
- A tab per profile, the first with something unread selected on open.
- Clicking a row shows its brief in the same window; ← (or Backspace) returns to the list.
```
 ← Main · 3 of 7                                Open original ↗
 Title of the article                                 Source
 Gist paragraph…
 • point   • point   …
 ⚠ caveat  ⚠ caveat
```
- No brief (`has_brief` false or 404): the summary and "why it matters" instead. Reading
  that isn't recorded (brzask has no view to record for it); only Open original counts, as in the web app.
- Showing a brief marks the row read at once and sends `brief-open` (errors ignored).
- **Open original ↗** opens `url + open_url` in the browser (that records an open) and marks the row read.
- Before today's digest exists, the window shows the newest day that has one, titled
  with its date ("yesterday" when it is). The counter follows the same day.
- Esc closes the window; ⟳ refreshes.

**Keys and palette.** `ctrl-alt-n` toggles the reader (global section of `keys.json`).
Palette: "News: today's digest".

**Refreshing.** On start, when the reader opens, on ⟳, and every 30 minutes while the
Herdr window is visible. Briefs are fetched when shown and kept for the day.

**Dotfiles (chezmoi).** `dot_config/herdr-app/mods/brzask/` (mod.json, main.js, pure
logic in a separate file), the block in `.chezmoitemplates/herdr-app/layouts/mine.json`'s
tab row, the key in `.chezmoitemplates/herdr-app/keys.json`. Node tests for the pure
logic in `.github/tests/`, like `herdr-cliamp-format.test.mjs`. The README tells how to make the
tokens file on a new machine (`brzask tokens create herdr-<slug> --scope read --user tomek
--profile <slug>` on the VPS).

## Left to the builder
- First, a spike: does `fetch` reach the server with the `Authorization` header from a mod,
  and does it need a `capabilities.network` entry? If it can't, use `curl` through `exec`
  as the cliamp mod uses its program.
- How the window and the counter share state (one copy of the mod in two places; `shared`/
  `setShared` as cliamp uses for its loop token, or the window asking the counter).
- Profile labels: the slug capitalized unless `GET /me` names are easy.
- Widths, spacing and colors from `theme()`; how long a point may run before it wraps.
- Video `chapters`: list them under the points with their times, or leave them out.
