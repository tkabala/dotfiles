// Dictation: ctrl-space (or a click) starts and stops, ctrl-shift-space switches Polish
// and English, a right-click cancels. dictate.py records and asks Groq; the text goes to
// the clipboard and, without Enter, into the terminal dictation started in.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, nextCommand, notify, openOverlay, run, setShared, shared, terminalRows, theme } from "herdr";
import { deliver, label, onCommand, otherLang, selectedWord, wordOrNothing } from "./state.js";

const MAX_SECONDS = 300; // dictate.py's limit too
const lang = () => (shared("dictate.lang") === "en" ? "en" : "pl");

async function dictate(...args) {
  try {
    const r = await exec("python3", [`${appHome()}/mods/dictate/dictate.py`, ...args], { timeout: 180000 }); // Groq gets 135 s
    return JSON.parse(r.stdout);
  } catch {
    return { status: "error", message: "The dictation script didn't finish.", retry: args[0] === "stop" || args[0] === "retry" };
  }
}

// The dictate-words mod's window; pressing the key again closes it.
function toggleWords(cx) {
  const open = shared("dictate.words");
  setShared("dictate.words", null);
  if (open) return closeOverlay(open);
  const f = focused();
  const selected = f?.terminal ? selectedWord(f.selection, (from, count) => terminalRows(f.terminal, from, count)) : "";
  // Claude Code handles the mouse itself: what's selected there reaches only the clipboard.
  const word = selected || wordOrNothing(cx.read_from_clipboard());
  setShared("dictate.words", openOverlay({ mod: "dictate-words", kind: "dialog", width: 420, props: { word, copied: !selected && !!word } }));
}

export default class Dictate extends View {
  init(_props, cx) {
    this.phase = "idle";
    this.seconds = 0;
    this.live = false; // the microphone is on: a Bluetooth headset takes a second
    this.take = 0; // goes up with each recording, so an old clock stops
    if (checking()) return;
    setShared("dictate.words", null);
    // A reload starts a new copy; the old copy's loop sees the new token and stops.
    const token = `${Date.now()}-${Math.random()}`;
    setShared("dictate.loop", token);
    // A reload may have left the microphone on.
    this.started = dictate("cancel");
    cx.spawn(async (cx) => {
      while (shared("dictate.loop") === token) {
        const command = await nextCommand();
        if (shared("dictate.loop") !== token) break;
        if (command === "words") toggleWords(cx);
        else this.act(command, cx);
      }
    });
  }

  // Herdr quits, or a layout without this block takes over: the microphone must not stay on.
  async close() {
    if (this.phase !== "recording") return;
    this.phase = "idle";
    await this.started; // done already, unless the key was pressed just now
    await dictate("cancel");
  }

  // Changes the phase before anything waits, so a second press can't start twice.
  act(command, cx) {
    const action = onCommand(this.phase, command);
    if (action === "lang") setShared("dictate.lang", otherLang(lang()));
    else if (action === "start") this.start(cx);
    else if (action === "cancel") this.cancel(cx);
    else if (action) this.finish(action, cx);
    cx.notify();
  }

  start(cx) {
    this.phase = "recording";
    this.seconds = 0;
    this.live = false;
    this.terminal = focused()?.terminal ?? null;
    const take = ++this.take;
    const ready = this.started;
    this.started = ready.then(() => dictate("start"));
    cx.spawn(async (cx) => {
      const r = await this.started;
      if (r.status !== "recording") {
        if (this.phase !== "recording" || this.take !== take) return; // finish() reports it
        this.phase = "idle";
        notify({ title: "Dictation failed", body: r.message, level: "error" });
        cx.notify();
        return;
      }
      const began = Date.now();
      const current = () => this.phase === "recording" && this.take === take;
      if (current()) cx.spawn(async (cx) => {
        const r = await dictate("ready"); // beeps
        if (r.status !== "ready" || !current()) return;
        this.live = true;
        cx.notify();
      });
      while (current()) {
        await cx.sleep(250);
        if (!current()) break;
        const seconds = Math.floor((Date.now() - began) / 1000);
        if (seconds === this.seconds) continue;
        this.seconds = seconds;
        if (seconds >= MAX_SECONDS) this.act("toggle", cx);
        cx.notify();
      }
    });
  }

  cancel(cx) {
    this.phase = "idle";
    const ready = this.started;
    this.started = ready.then(() => dictate("cancel"));
    cx.notify();
  }

  finish(action, cx) {
    this.phase = "working";
    if (action === "retry") this.terminal = focused()?.terminal ?? null;
    const spoken = lang();
    cx.spawn(async (cx) => {
      await this.started;
      const r = await dictate(action, "--lang", spoken);
      this.phase = "idle";
      cx.notify();
      await this.show(r, cx);
    });
  }

  async show(r, cx) {
    if (r.status === "silence") {
      dictate("sound", "problem");
      notify({ title: "Nothing heard", body: "Check the microphone if you were speaking.", level: "info" });
      return;
    }
    if (r.status !== "ok") {
      dictate("sound", "problem");
      notify({ title: "Dictation failed", body: r.message, level: "error", ...(r.retry && { action: { name: "dictate.retry" } }) });
      return;
    }
    const text = `${r.text} `;
    cx.write_to_clipboard(text);
    const copied = await this.copied(text, cx);
    const here = deliver(this.terminal, focused()?.terminal ?? null) === "paste";
    if (copied && here) run("terminal.paste");
    else if (here) notify({ title: "Dictation wasn't pasted", body: "The clipboard didn't answer. Try pasting it yourself.", level: "warning" });
    else notify({ title: "Dictation is on the clipboard", body: "You moved to another terminal, so it wasn't pasted.", level: "info" });
    dictate("sound", copied && here ? "done" : "problem");
    if (!r.corrected) notify({ title: "Grammar check failed", body: "This is the uncorrected text.", level: "warning" });
  }

  // Right after a copy Herdr can still see the previous owner's clipboard. Reading that hangs
  // for 4 s and pastes nothing, so give the new text a moment to arrive.
  async copied(text, cx) {
    for (let i = 0; i < 3; i++) {
      await cx.sleep(200);
      if (cx.read_from_clipboard() === text) return true;
    }
    return false;
  }

  render(_cx) {
    const t = theme();
    const color = { idle: t.muted, recording: t.blocked, working: t.working }[this.phase];
    return h_flex().id("root").size_full().items_center().justify_end().px(10).pt(10).text_size(12) // pt: level with the tabs
      .child(
        h_flex().id("mic").flex_none().items_center().gap(4).px(6).py(3).rounded(6).cursor_pointer().text_color(color)
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // the bar drags the window
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.act("cancel", cx); })
          .on_click((_e, cx) => this.act("toggle", cx))
          .when(this.phase === "idle", (el) => el.child(svg("mods/dictate/mic.svg").size(14)))
          .child(div().child(label(this.phase, lang(), this.seconds, this.live))));
  }
}
