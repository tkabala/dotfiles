// The words dictation should know (~/.config/herdr-dictate/words.txt): add with Enter, remove
// with ×. The dictate mod opens it (ctrl-alt-w) with the terminal's selected word, or
// else a short clipboard text, filled in.
import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { checking, closeOverlay, home, props, readTextFile, setShared, theme, writeTextFile } from "herdr";
import { add, clean, parse, problem, remove, save } from "./words.js";

const FILE = () => `${home()}/.config/herdr-dictate/words.txt`;

export default class DictateWords extends View {
  init(_props, cx) {
    this.words = null; // not read yet
    this.note = props()?.copied ? { text: "From the clipboard: check it before you press Enter." } : null; // { text, bad }
    this.saving = Promise.resolve();
    this.text = props()?.word ?? "";
    this.input = InputState.new({ value: this.text, placeholder: "Add a word or name" });
    if (this.text) this.input.set_selected_range({ start: 0, end: this.text.length });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.note = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.words = parse(await readTextFile(FILE()));
      } catch {
        this.note = { text: "Can't read words.txt.", bad: true };
      }
      cx.notify();
    });
  }

  async close() {
    setShared("dictate.words", null);
  }

  setText(text) {
    this.input.set_value(text);
    this.text = text;
  }

  // One change at a time, in the order they were made.
  change(edit, done, cx) {
    cx.spawn(async (cx) => {
      const turn = this.saving.then(() => save(edit, () => readTextFile(FILE()), (text, old) => writeTextFile(FILE(), text, old)));
      this.saving = turn.catch(() => {});
      try {
        this.words = await turn;
        done();
      } catch {
        this.note = { text: "Couldn't save words.txt.", bad: true };
      }
      cx.notify();
    });
  }

  add(cx) {
    if (!this.words) return;
    const word = clean(this.text);
    const why = problem(this.words, word);
    if (why) {
      this.note = { text: why, bad: true };
      cx.notify();
      return;
    }
    this.change(add(word), () => {
      if (clean(this.text) === word) this.setText("");
      this.note = { text: `Added ${word}.` };
    }, cx);
  }

  remove(word, cx) {
    this.change(remove(word), () => {
      const free = !clean(this.text);
      if (free) this.setText(word);
      this.note = { text: free ? `Removed ${word}. Press Enter to put it back.` : `Removed ${word}.` };
      this.input.focus();
    }, cx);
  }

  render() {
    const t = theme();
    const words = [...(this.words ?? [])].reverse(); // a new one shows at the top
    return v_flex().id("dictate-words").track_focus(this.handle).w_full().min_h(0).p(18).gap(10)
      .bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        closeOverlay(props().overlay);
        cx.stop_propagation();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Dictation words"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(div().text_size(11.5).text_color(this.note?.bad ? t.blocked : t.dim)
        .child(this.note?.text ?? "Enter adds it. Used from the next dictation, and sent to Groq with it."))
      .child(v_flex().id("words").max_h(320).min_h(0).overflow_y_scrollbar()
        .children(words.map((word, i) =>
          h_flex().id(`word-${i}`).flex_none().items_center().px(8).py(4).rounded(6).hover((s) => s.bg(t.hover))
            .child(div().flex_1().min_w(0).child(word))
            .child(div().id(`remove-${i}`).flex_none().px(8).rounded(6).cursor_pointer().text_color(t.muted)
              .hover((s) => s.text_color(t.blocked)).on_click((_e, cx) => this.remove(word, cx)).child("×")))));
  }
}
