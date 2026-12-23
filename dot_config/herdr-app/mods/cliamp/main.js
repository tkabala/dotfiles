// Now playing in cliamp, at the right of the tab bar, with ⏮ ⏯ ⏭; clicking the
// title (or ctrl-alt-m) shows cliamp itself in a dialog that has the keyboard. cliamp
// runs in its own hc terminal, so closing the dialog leaves the music playing.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, nextCommand, notify, openOverlay, setShared, shared, terminals, theme, window } from "herdr";
import { findCliampTerminal, nowPlaying, sameView } from "./format.js";
import { readState, waitForChange, control, ensureTerminal } from "./cliamp.js";

// Resolves true after s seconds, false if it couldn't wait (then a loop must stop, not spin).
const sleep = (s) => exec("sleep", [String(s)]).then(() => true, () => false);
const IDLE_PROBE_MS = 30 * 1000;

export default class Cliamp extends View {
  init(_props, cx) {
    this.view = null;
    this.player = null; // the player dialog's id and terminal; overlays don't outlive this copy
    if (checking()) return;
    // A reload starts a new copy; the old copy's loops see the new token and stop.
    const token = `${Date.now()}-${Math.random()}`;
    setShared("cliamp.loop", token);
    this.current = () => !this.closed && shared("cliamp.loop") === token;
    cx.spawn(async (cx) => {
      while (this.current()) {
        const c = await nextCommand();
        if (!this.current()) break;
        try {
          if (c === "player") await this.togglePlayer();
          else await this.act(c, cx);
        } catch {}
      }
    });
    cx.spawn(async (cx) => {
      // Each probe runs a shell and mise's shim: while cliamp is off, probe every 30 s,
      // or at once when a cliamp terminal shows up in Herdr (the player dialog started one).
      let probeAt = 0;
      while (this.current()) {
        if (this.running || Date.now() >= probeAt || findCliampTerminal(terminals())) {
          await this.refresh(cx);
          probeAt = Date.now() + IDLE_PROBE_MS;
        }
        const ok = window()?.visible === false ? await sleep(5)
          : this.running ? (await waitForChange()) || (await sleep(3))
          : await sleep(3);
        if (!ok && !(await sleep(3))) break;
      }
    });
  }

  async close() {
    this.closed = true;
  }

  async refresh(cx) {
    const state = await readState();
    this.running = state !== null;
    const v = nowPlaying(state);
    if (!sameView(v, this.view) && this.current()) {
      this.view = v;
      cx.notify();
    }
  }

  async act(cmd, cx) {
    await control(cmd);
    await this.refresh(cx);
  }

  async togglePlayer() {
    // A click beside the dialog closes it without telling us: it's open while its terminal
    // has the keyboard in an overlay (focused() reports that with no pane).
    const f = focused();
    if (this.player && f?.pane === null && f.terminal === this.player.terminal) {
      closeOverlay(this.player.id);
      this.player = null;
      return;
    }
    const terminal = await ensureTerminal();
    if (!terminal) {
      notify({ title: "cliamp is running outside Herdr", body: "Control it from the strip, or quit it to open it here.", level: "info" });
      return;
    }
    // A dialog takes the keyboard when it opens; a window doesn't, and pane.focus can't reach it.
    // Esc goes to cliamp (Back); ctrl-alt-m or a click beside it closes it.
    const id = openOverlay({
      kind: "dialog", width: 760, height: 420,
      layout: { id: "cliamp-player", type: "block", content: { terminal } },
    });
    this.player = { id, terminal };
  }

  render(cx) {
    const t = theme();
    const v = this.view;
    const root = h_flex().id("root").size_full().items_center().justify_end().gap(2).px(10).pt(10); // pt: level with the tabs
    if (!v) return root;
    // Own SVG icons: the UI font has no ⏮⏯⏭, and the fallback font draws them small and low.
    const button = (id, icon, cmd) =>
      div().id(id).flex_none().p(5).rounded(6).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => cx.spawn(async (cx) => this.act(cmd, cx)))
        .child(svg(`mods/cliamp/${icon}.svg`).size(14));
    return root.text_size(12)
      .child(
        div().id("title").min_w(0).truncate().px(6).py(2).rounded(6).cursor_pointer()
          .text_color(v.icon === "♪" ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => cx.spawn(async () => this.togglePlayer().catch(() => null)))
          .child(`${v.icon} ${v.text}`))
      .child(button("prev", "prev", "prev"))
      .child(button("toggle", v.icon === "♪" ? "pause" : "play", "toggle"))
      .child(button("next", "next", "next"));
  }
}
