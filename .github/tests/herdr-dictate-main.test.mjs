// Runs main.js with stand-ins for Herdr's modules.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const herdr = (globalThis.herdr = { calls: [], notes: [], runs: [], sounds: [], reply: () => ({ status: "ok" }) });
const stubs = {
  "gpui-kit": "export class View {} export const div = null, svg = null;",
  "gpui-base": "export const h_flex = null;",
  herdr: `const h = globalThis.herdr, values = {};
    export const appHome = () => "/app", checking = () => false, theme = () => ({});
    export const focused = () => ({ terminal: "t1" });
    export const nextCommand = () => new Promise(() => {});
    export const notify = (n) => { h.notes.push(n); };
    export const closeOverlay = () => {}, openOverlay = () => "o1", terminalRows = () => null;
    export const run = (c) => { h.runs.push(c); };
    export const shared = (k) => values[k], setShared = (k, v) => { values[k] = v; };
    export const exec = async (_c, args) => { (args[1] === "sound" ? h.sounds : h.calls).push(args[1] === "sound" ? args[2] : args[1]); return { stdout: JSON.stringify(h.reply(args[1])) }; };`,
};
registerHooks({
  resolve: (name, context, next) =>
    name in stubs ? { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true } : next(name, context),
});
const { default: Dictate } = await import("../../dot_config/herdr-app/mods/dictate/main.js");

const settle = () => new Promise((r) => setTimeout(r, 20));
const cx = { notify() {}, write_to_clipboard(text) { cx.wrote = text; }, read_from_clipboard: () => cx.wrote, sleep: () => new Promise((r) => setTimeout(r, 5)), spawn: (body) => body(cx) };
function open(reply) {
  herdr.calls.length = herdr.notes.length = herdr.runs.length = herdr.sounds.length = 0;
  herdr.reply = reply;
  const mod = new Dictate();
  mod.init({}, cx);
  return mod;
}
const works = (command) => ({ status: { start: "recording", ready: "ready", cancel: "cancelled" }[command] ?? "silence" });

test("closing while recording turns the microphone off", async () => {
  const mod = open(works);
  mod.act("toggle", cx);
  await settle();
  await mod.close();
  assert.deepEqual(herdr.calls, ["cancel", "start", "ready", "cancel"]);
});

test("closing right after the press waits for the recorder, then turns it off", async () => {
  const mod = open(works);
  mod.act("toggle", cx);
  await mod.close();
  assert.deepEqual(herdr.calls, ["cancel", "start", "cancel"]);
});

test("closing otherwise runs nothing", async () => {
  const mod = open(works);
  await settle();
  await mod.close();
  assert.deepEqual(herdr.calls, ["cancel"]);
});

test("a script that didn't finish can be retried", async () => {
  const mod = open((command) => { if (command === "stop") throw new Error("timed out"); return works(command); });
  mod.act("toggle", cx);
  await settle();
  mod.act("toggle", cx);
  await settle();
  assert.deepEqual(herdr.notes.map((n) => n.action), [{ name: "dictate.retry" }]);
});

test("each recording waits for the microphone again", async () => {
  let microphone = "ready";
  const mod = open((command) => (command === "ready" ? { status: microphone } : works(command)));
  mod.act("toggle", cx);
  assert.equal(mod.live, false);
  await settle();
  assert.equal(mod.live, true);
  mod.act("cancel", cx);
  microphone = "waiting";
  mod.act("toggle", cx);
  await settle();
  assert.equal(mod.live, false);
  await mod.close();
});

async function dictateOnce(result) {
  const mod = open((command) => (command === "stop" ? result : works(command)));
  mod.act("toggle", cx);
  await settle();
  mod.act("toggle", cx);
  await new Promise((r) => setTimeout(r, 60));
}

test("pastes once the clipboard holds the text", async () => {
  const read = cx.read_from_clipboard;
  let reads = 0;
  cx.read_from_clipboard = () => (++reads < 2 ? "older" : cx.wrote);
  await dictateOnce({ status: "ok", text: "Hi.", corrected: true });
  assert.deepEqual([herdr.runs, herdr.sounds, reads], [["terminal.paste"], ["done"], 2]);
  cx.read_from_clipboard = () => "older";
  await dictateOnce({ status: "ok", text: "Hi.", corrected: true });
  cx.read_from_clipboard = read;
  assert.deepEqual([herdr.runs, herdr.sounds, herdr.notes.length], [[], ["problem"], 1]);
});

test("silence and errors have a sound", async () => {
  await dictateOnce({ status: "silence" });
  assert.deepEqual(herdr.sounds, ["problem"]);
  await dictateOnce({ status: "error", message: "No.", retry: true });
  assert.deepEqual(herdr.sounds, ["problem"]);
});
