// Today's brzask digest: a counter in the tab bar ("☀ 2/7 · 0/7", read out of shown per
// profile) and, on click or ctrl-alt-n, a reader window with each article's brief.
// One View in two parts: the counter (the layout block) and the reader (an overlay with
// props { part: "reader" }). Both keep the digest in shared state, so a brief read in the
// reader ticks the counter at once. Titles, briefs and sources are third-party text: shown
// as plain text only, and the only links opened are brzask's own /open ones.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, home, nextCommand, openOverlay, props, readTextFile, setShared, shared, theme, window } from "herdr";
import { counterView, dayLabel, firstUnread, isRead, openLink, parseConfig, profileLabel, pruneRead, readKey } from "./digest.js";
import { loadBrief, loadDay, recordBriefOpen } from "./api.js";

const DAYS = "brzask.days"; // { <slug>: Day }
const READ = "brzask.read"; // ["<slug>:<id>"]: read in Herdr, ticked before the next refresh shows it
const READER = "brzask.reader"; // the open reader's overlay id, or null
const REFRESH_MS = 30 * 60 * 1000;

const loadConfig = async () => parseConfig(await readTextFile(`${home()}/.config/brzask/herdr.json`));
const days = () => shared(DAYS) ?? {};
const readKeys = () => shared(READ) ?? [];
const order = (cfg) => cfg.profiles.map((p) => p.slug);

// One refresh at a time across both copies (module code is shared by copies). A reload can
// strand a refresh's fetches for ever, so one older than STUCK_MS no longer blocks the next.
const STUCK_MS = 30000;
let running = null; // { promise, since }
function refreshAll(cfg) {
  if (running && Date.now() - running.since < STUCK_MS) return running.promise;
  const mine = { since: Date.now() };
  mine.promise = (async () => {
    try {
      const prev = days();
      const loaded = await Promise.all(cfg.profiles.map((p) => loadDay(cfg.url, p)));
      const next = {};
      cfg.profiles.forEach((p, i) => {
        // Offline: keep the last numbers, marked stale. A refused token replaces them.
        next[p.slug] = loaded[i].error === "network" && prev[p.slug]?.date ? { ...prev[p.slug], stale: true } : loaded[i];
      });
      setShared(DAYS, next);
      setShared(READ, pruneRead(readKeys(), next));
    } finally {
      if (running === mine) running = null;
    }
  })();
  running = mine;
  return mine.promise;
}

function markRead(slug, id) {
  const keys = readKeys();
  if (!keys.includes(readKey(slug, id))) setShared(READ, [...keys, readKey(slug, id)]);
}

function toggleReader() {
  const open = shared(READER);
  if (open) {
    closeOverlay(open);
    setShared(READER, null);
  } else {
    setShared(READER, openOverlay({ kind: "window", key: "brzask", mod: "brzask", props: { part: "reader" }, width: 640, height: 600 }));
  }
}

// Clicks on controls mustn't start dragging the reader window.
const noDrag = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default class Brzask extends View {
  init(_props, cx) {
    this.reader = props()?.part === "reader";
    this.cfg = undefined; // undefined: not read yet; null: no usable tokens file
    if (this.reader) return this.initReader(cx);
    if (checking()) return;
    setShared(READER, null); // reader windows don't outlive a start
    // A reload starts a new copy; the old copy's loops see the new token and stop.
    const token = `${Date.now()}-${Math.random()}`;
    setShared("brzask.loop", token);
    this.current = () => !this.closed && shared("brzask.loop") === token;
    cx.spawn(async (cx) => {
      this.cfg = await loadConfig();
      cx.notify();
      if (this.cfg) await refreshAll(this.cfg);
    });
    cx.timer.every(REFRESH_MS, () => {
      if (this.current() && this.cfg && window()?.visible !== false) refreshAll(this.cfg);
    });
    cx.spawn(async () => {
      while (this.current()) {
        const c = await nextCommand();
        if (!this.current()) break;
        if (c === "reader" && this.cfg) toggleReader();
      }
    });
  }

  async close() {
    this.closed = true;
    if (this.reader) setShared(READER, null);
  }

  render(cx) {
    return this.reader ? this.renderReader(cx) : this.renderCounter();
  }

  renderCounter() {
    const t = theme();
    const root = h_flex().id("root").size_full().items_center().justify_end().px(6).pt(10); // pt: level with the tabs
    const v = this.cfg && counterView(order(this.cfg), days(), readKeys());
    if (!v) return root;
    return root.text_size(12).child(
      div().id("count").flex_none().px(6).py(2).rounded(6).cursor_pointer()
        .text_color(v.allRead ? t.muted : t.foreground).opacity(v.stale ? 0.5 : 1)
        .hover((s) => s.bg(t.hover))
        .on_click(() => toggleReader())
        .child(v.text));
  }

  // ---- reader ----

  initReader(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.slug = null; // the profile tab shown
    this.open = null; // { slug, id }: the article whose brief is shown
    this.briefs = new Map(); // readKey -> brief | null (none) | "loading"
    this.loading = false;
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.cfg = await loadConfig();
      if (this.cfg) this.slug = firstUnread(order(this.cfg), days(), readKeys());
      cx.notify();
      if (this.cfg) await this.reload(cx);
    });
  }

  async reload(cx) {
    this.loading = true;
    for (const [k, b] of this.briefs) if (b === null) this.briefs.delete(k); // try missing ones again
    cx.notify();
    await refreshAll(this.cfg);
    this.loading = false;
    cx.notify();
  }

  profile(slug) {
    return this.cfg.profiles.find((p) => p.slug === slug);
  }

  showBrief(slug, a, cx) {
    this.open = { slug, id: a.id };
    const key = readKey(slug, a.id);
    if (!this.briefs.has(key)) {
      this.briefs.set(key, "loading");
      cx.spawn(async (cx) => {
        const b = a.has_brief ? await loadBrief(this.cfg.url, this.profile(slug), a.id) : null;
        this.briefs.set(key, b);
        if (b) {
          markRead(slug, a.id);
          recordBriefOpen(this.cfg.url, this.profile(slug), a.id); // a read token may record it (brzask ADR 0030)
        }
        cx.notify();
      });
    } else if (this.briefs.get(key)) {
      markRead(slug, a.id);
    }
    cx.notify();
  }

  openOriginal(slug, a, cx) {
    const link = openLink(this.cfg.url, a.open_url);
    if (!link) return;
    cx.open_url(link);
    markRead(slug, a.id);
  }

  renderReader(cx) {
    const t = theme();
    const root = v_flex().id("reader").track_focus(this.handle).size_full().min_h(0).p(14).gap(10).rounded(8)
      .bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (this.open && (e.key === "backspace" || e.key === "left")) this.open = null;
        else return;
        cx.stop_propagation();
        cx.notify();
      });
    const button = (id, label, onClick) => noDrag(
      div().id(id).flex_none().px(8).py(3).rounded(6).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(onClick).child(label));
    const icon = (name) => svg(`mods/brzask/${name}.svg`).size(14);
    const close = button("close", icon("close"), () => closeOverlay(props().overlay));

    if (this.cfg === undefined) return root;
    if (!this.cfg) {
      return root.child(h_flex().justify_end().child(close)).child(div().text_color(t.muted)
        .child("No usable ~/.config/brzask/herdr.json on this machine: see the Herdr app part of the dotfiles README."));
    }
    const all = days();
    const day = all[this.slug] ?? { articles: [] };
    const article = this.open && (all[this.open.slug]?.articles ?? []).find((a) => a.id === this.open.id);
    if (article) return root.child(this.renderBrief(cx, t, button, close, this.open.slug, day, article));
    this.open = null;
    return root.child(this.renderTabs(cx, t, button, close, all, day, icon)).child(this.renderList(cx, t, day));
  }

  renderTabs(cx, t, button, close, all, day, icon) {
    const keys = readKeys();
    const tabs = order(this.cfg).map((slug) => {
      const d = all[slug];
      const count = d?.error === "auth" ? "?" : d?.date ? `${d.articles.filter((a) => isRead(slug, a, keys)).length}/${d.articles.length}` : "–";
      const on = slug === this.slug;
      return noDrag(div().id(`tab-${slug}`).flex_none().px(10).py(4).rounded(6).cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, (s) => s.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.slug = slug; cx.notify(); })
        .child(`${profileLabel(slug)} ${count}`));
    });
    const label = dayLabel(day.date, day.today);
    return h_flex().items_center().gap(4).children(tabs).child(div().flex_1())
      .when(!!label && label !== "today", (s) => s.child(div().text_size(12).text_color(t.dim).child(label)))
      .child(button("refresh", this.loading ? "…" : icon("refresh"), (_e, cx) => cx.spawn(async (cx) => this.reload(cx))))
      .child(close);
  }

  renderList(cx, t, day) {
    const body = v_flex().id("list").flex_1().min_h(0).gap(2).overflow_y_scrollbar();
    const slug = this.slug;
    if (day.error === "auth") return body.child(div().text_color(t.muted).child(`The ${profileLabel(slug)} token was refused. Make a new one: see the dotfiles README.`));
    if (day.error === "network") return body.child(div().text_color(t.muted).child("Can't reach brzask right now."));
    if (!day.date) return body.child(div().text_color(t.muted).child(this.loading ? "Loading…" : "No digest yet."));
    const keys = readKeys();
    return body.children(day.articles.map((a) => {
      const read = isRead(slug, a, keys);
      const second = [a.topic, a.why_it_matters].filter(Boolean).join(" · ");
      return noDrag(v_flex().id(`a-${a.id}`).px(8).py(6).rounded(6).cursor_pointer().opacity(read ? 0.55 : 1)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.showBrief(slug, a, cx))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_none().w(16).text_color(t.dim).child(String(a.position ?? "")))
          .child(div().flex_1().min_w(0).truncate().font_weight(600).child(`${read ? "✓ " : ""}${a.title ?? ""}`))
          .child(div().flex_none().max_w(170).truncate().text_size(12).text_color(t.dim).child(a.source?.name ?? "")))
        .child(div().pl(24).truncate().text_size(12).text_color(t.muted).child(second)));
    }));
  }

  renderBrief(cx, t, button, close, slug, day, a) {
    const brief = this.briefs.get(readKey(slug, a.id));
    const total = day.articles?.length ?? 0;
    const head = h_flex().items_center().gap(6)
      .child(button("back", "←", (_e, cx) => { this.open = null; cx.notify(); }))
      .child(div().text_size(12).text_color(t.dim).child(`${profileLabel(slug)} · ${a.position ?? "?"} of ${total}`))
      .child(div().flex_1())
      .when(!!openLink(this.cfg.url, a.open_url), (s) => s.child(button("original", "Open original ↗", (_e, cx) => this.openOriginal(slug, a, cx))))
      .child(close);
    const section = (items, mark) => v_flex().gap(4).children(items.map((x, i) =>
      h_flex().items_start().gap(6).child(div().flex_none().text_color(t.dim).child(mark)).child(div().flex_1().min_w(0).child(String(x)))));
    const body = v_flex().id("brief").flex_1().min_h(0).gap(10).overflow_y_scrollbar()
      .child(div().text_size(16).font_weight(600).child(a.title ?? ""))
      .child(div().text_size(12).text_color(t.dim).child([a.source?.name, a.topic].filter(Boolean).join(" · ")));
    if (brief === "loading") return v_flex().size_full().min_h(0).gap(10).child(head).child(body.child(div().text_color(t.muted).child("Loading the brief…")));
    if (brief) {
      body.child(div().child(brief.gist ?? ""));
      if (brief.points?.length) body.child(section(brief.points, "•"));
      if (brief.caveats?.length) body.child(v_flex().gap(4).text_color(t.muted).child(section(brief.caveats, "⚠")));
      if (brief.chapters?.length) {
        body.child(v_flex().gap(2).children(brief.chapters.map((c, i) => {
          const link = openLink(this.cfg.url, c.open_url);
          return noDrag(h_flex().id(`ch-${i}`).gap(8).px(4).rounded(4).when(!!link, (s) => s.cursor_pointer().hover((h) => h.bg(t.hover))
            .on_click((_e, cx) => { cx.open_url(link); markRead(slug, a.id); }))
            .child(div().flex_none().w(44).text_color(t.dim).child(clock(c.start ?? 0)))
            .child(div().flex_1().min_w(0).child(c.title ?? "")));
        })));
      }
    } else {
      if (a.summary) body.child(div().child(a.summary));
      if (a.why_it_matters) body.child(div().text_color(t.muted).child(`Why it matters: ${a.why_it_matters}`));
    }
    return v_flex().size_full().min_h(0).gap(10).child(head).child(body);
  }
}
