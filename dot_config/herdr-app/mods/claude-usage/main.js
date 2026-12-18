// Claude subscription limits in the sidebar: the 5-hour session and the week (all
// models), each with a thin bar and when it resets. Anthropic is asked at most every
// 15 minutes (↻ or the palette's "Claude usage: refresh" asks now); the last good answer
// is kept in data/claude-usage.json. The token is only read, never refreshed: that's
// Claude Code's job, and doing it here would race it.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, nextCommand, setShared, shared, theme, window } from "herdr";
import { loginState, nextCache, shouldProbe, usageView } from "./usage.js";
import { configDir, loadCache, probe, readLogin, saveCache } from "./api.js";

const TICK_MS = 60 * 1000; // the "resets in" countdown, and a due probe
const COLLAPSED = 160; // narrower than this: the sidebar is a rail

export default class ClaudeUsage extends View {
  init(_props, cx) {
    this.cache = null;
    this.login = null; // { expiresAt, refreshExpiresAt }, without the token
    this.busy = false;
    this.width = 268;
    if (checking()) return;
    // A reload starts a new copy; the old copy's loops see the new token and stop.
    const token = `${Date.now()}-${Math.random()}`;
    setShared("claude-usage.loop", token);
    this.current = () => !this.closed && shared("claude-usage.loop") === token;
    cx.spawn(async (cx) => {
      this.dir = await configDir();
      this.cache = await loadCache();
      await this.tick(cx, false);
    });
    cx.timer.every(TICK_MS, (cx) => {
      if (this.current() && this.dir && window()?.visible !== false) cx.spawn(async (cx) => this.tick(cx, false));
    });
    cx.spawn(async (cx) => {
      while (this.current()) {
        const c = await nextCommand();
        if (!this.current()) break;
        if (c === "refresh" && this.dir) await this.tick(cx, true);
      }
    });
  }

  async close() {
    this.closed = true;
  }

  // Re-reads the sign-in when a probe is due or it isn't usable (Claude Code may have
  // refreshed it since), probes when due and the sign-in is live, and redraws.
  async tick(cx, force) {
    if (this.busy) return;
    this.busy = true;
    if (force) cx.notify();
    try {
      const due = shouldProbe(this.cache, Date.now(), force);
      if (due || loginState(this.login, Date.now()) !== "ok") {
        const login = await readLogin(this.dir, window()?.platform);
        this.login = login && { expiresAt: login.expiresAt, refreshExpiresAt: login.refreshExpiresAt };
        if (due && loginState(login, Date.now()) === "ok") {
          const result = await probe(login.token);
          if (!this.current()) return;
          this.cache = nextCache(this.cache, result, Date.now());
          await saveCache(this.cache);
        }
      }
    } finally {
      this.busy = false;
      if (!this.closed) cx.notify();
    }
  }

  render(cx) {
    const t = theme();
    const v = this.dir ? usageView(this.cache, loginState(this.login, Date.now()), Date.now()) : { rows: [], note: "", stale: false };
    const tone = (p) => (p >= 90 ? t.ansi1 : p >= 75 ? t.ansi3 : t.accent);
    const refresh = (_e, cx) => { if (this.dir) cx.spawn(async (cx) => this.tick(cx, true)); };
    const root = v_flex().id("root").size_full().overflow_hidden().text_size(12)
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });

    if (this.width < COLLAPSED) {
      const tip = [...v.rows.map((r) => `${r.label} ${r.percent}%${r.reset ? ` · ${r.reset}` : ""}`), v.note].filter(Boolean).join("\n");
      return root.items_center().justify_center().gap(2).child(
        v_flex().id("rail").items_center().gap(2).px(4).py(4).rounded(6).cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip(tip || "Claude usage").on_click(refresh)
          .opacity(v.stale ? 0.55 : 1)
          .children(v.rows.length ? v.rows.map((r) => div().text_size(11).text_color(tone(r.percent)).child(`${r.percent}%`))
            : [div().text_size(11).text_color(t.dim).child("–")]));
    }

    const head = h_flex().items_center().gap(6).pl(4)
      // A note (paused, "as of 13:40", an error) takes the title's place, so it fits the block.
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(v.note ? t.muted : t.dim).tooltip(v.note || "Claude subscription limits")
        .child(!v.note ? "Claude usage" : v.note.length <= 24 ? `Claude usage · ${v.note}` : v.note))
      .child(div().id("refresh").flex_none().p(4).rounded(5).cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Check now").on_click(refresh)
        .child(svg("mods/claude-usage/refresh.svg").size(12).when(this.busy, (s) => s.spin(900))));
    const rows = v.rows.map((r) => v_flex().gap(4).px(4)
      .child(h_flex().gap(6).items_baseline()
        .child(div().flex_none().text_color(t.foreground).child(`${r.label} ${r.percent}%`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.reset ? `· ${r.reset}` : "")))
      .child(div().w_full().h(3).rounded(2).bg(t.border)
        .child(div().h_full().rounded(2).bg(tone(r.percent)).w(`${r.percent}%`))));
    return root.px(10).py(6).gap(6)
      .child(head)
      .child(v_flex().gap(7).opacity(v.stale ? 0.55 : 1).children(rows));
  }
}
