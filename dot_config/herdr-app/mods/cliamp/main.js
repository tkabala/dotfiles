// Now playing in cliamp, at the right of the tab bar, with ⏮ ⏯ ⏭; clicking the
// title (or ctrl-alt-m) shows cliamp itself in a floating window. cliamp runs in
// its own hc terminal, so closing the window leaves the music playing.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, exec, nextCommand, openOverlay, setShared, shared, terminals, theme, window } from "herdr";
import { nowPlaying, sameView, findCliampTerminal } from "./format.js";
import { readState, waitForChange, control, ensureTerminal } from "./cliamp.js";

const sleep = (s) => exec("sleep", [String(s)]).catch(() => null);

export default class Cliamp extends View {
  init(_props, cx) {
    this.view = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "player") await this.togglePlayer();
        else await this.act(c, cx);
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        await this.refresh(cx);
        if (window()?.visible === false) await sleep(5);
        else if (!(await waitForChange())) await sleep(3);
      }
    });
  }

  async refresh(cx) {
    const v = nowPlaying(await readState());
    if (!sameView(v, this.view)) {
      this.view = v;
      cx.notify();
    }
  }

  async act(cmd, cx) {
    await control(cmd);
    await this.refresh(cx);
  }

  async togglePlayer() {
    const open = shared("cliamp.player");
    // A window gone with its terminal (cliamp quit) or with a layout switch must not eat a press.
    if (open && open.layout === shared("layout") && findCliampTerminal(terminals())) {
      closeOverlay(open.id);
      setShared("cliamp.player", null);
      return;
    }
    const terminal = await ensureTerminal();
    const id = openOverlay({
      kind: "window", key: "cliamp", width: 760, height: 420,
      layout: { id: "cliamp-player", type: "block", content: { terminal } },
    });
    // pane.focus can't reach a terminal in an overlay: a click on the window gives it the keyboard.
    setShared("cliamp.player", { id, layout: shared("layout") });
  }

  render(cx) {
    const t = theme();
    const v = this.view;
    const root = h_flex().id("root").size_full().items_center().justify_end().gap(2).px(10).pt(10); // pt: level with the tabs
    if (!v) return root;
    const button = (id, glyph, cmd) =>
      div().id(id).flex_none().px(6).py(2).rounded(6).cursor_pointer().text_size(15).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => cx.spawn(async (cx) => this.act(cmd, cx)))
        .child(glyph);
    return root.text_size(12)
      .child(
        div().id("title").min_w(0).truncate().px(6).py(2).rounded(6).cursor_pointer()
          .text_color(v.icon === "♪" ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => cx.spawn(async () => this.togglePlayer()))
          .child(`${v.icon} ${v.text}`))
      .child(button("prev", "⏮", "prev"))
      .child(button("toggle", v.icon === "♪" ? "⏸" : "▶", "toggle"))
      .child(button("next", "⏭", "next"));
  }
}
