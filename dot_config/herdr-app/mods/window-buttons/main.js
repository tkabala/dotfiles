// Minimize, maximize and close, for a window without a system title bar ("titlebar": "none")
// where Herdr asks the layout to draw them (window().buttons: Linux and Windows, not macOS).
// It sits in the block at the window's right edge; sheet-tabs-mine shows that block only
// when the buttons are wanted, so elsewhere it takes no room.
import { div, svg, View } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, theme, window } from "herdr";

// Bottom-aligned like the tab bar's buttons, so they line up with the tabs.
const TAB_HEIGHT = 35;

export default class WindowButtons extends View {
  render() {
    const t = theme(), w = window();
    if (!w?.buttons) return div().size_full();
    const windows = w.platform === "windows";
    const size = windows ? 28 : 22;
    const button = (id, icon, label, action) => div().id(id).size(size).flex_none().flex().items_center().justify_center()
      .rounded(windows ? 6 : size / 2).when(!windows, el => el.bg(t.raised)).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).accessibility_label(label).tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(svg(`mods/tabs/win-${icon}.svg`).size(windows ? 16 : 14));
    return h_flex().size_full().justify_end().items_end().pr(12)
      .child(h_flex().h(TAB_HEIGHT).items_center().gap(8)
        .child(button("minimize", "min", "Minimize", () => run("window.minimize")))
        .child(button("maximize", w.maximized ? "restore" : "max", w.maximized ? "Restore" : "Maximize", () => run("window.maximize")))
        .child(button("close-window", "close", "Close window", () => run("window.close"))));
  }
}
