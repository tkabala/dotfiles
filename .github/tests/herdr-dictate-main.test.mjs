// Runs main.js with stand-ins for Herdr's modules.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const herdr = (globalThis.herdr = { calls: [], notes: [], reply: () => ({ status: "ok" }) });
const stubs = {
  "gpui-kit": "export class View {} export const div = null, svg = null;",
  "gpui-base": "export const h_flex = null;",
  herdr: `const h = globalThis.herdr, values = {};
    export const appHome = () => "/app", checking = () => false, theme = () => ({});
    export const focused = () => ({ terminal: "t1" });
    export const nextCommand = () => new Promise(() => {});
    export const notify = (n) => { h.notes.push(n); };
    export const run = () => {};
    export const shared = (k) => values[k], setShared = (k, v) => { values[k] = v; };
    export const exec = async (_c, args) => { h.calls.push(args[1]); return { stdout: JSON.stringify(h.reply(args[1])) }; };`,
};
registerHooks({
  resolve: (name, context, next) =>
    name in stubs ? { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true } : next(name, context),
});
const { default: Dictate } = await import("../../dot_config/herdr-app/mods/dictate/main.js");

const settle = () => new Promise((r) => setTimeout(r, 20));
const cx = { notify() {}, write_to_clipboard() {}, sleep: () => new Promise((r) => setTimeout(r, 5)), spawn: (body) => body(cx) };
function open(reply) {
  herdr.calls.length = herdr.notes.length = 0;
  herdr.reply = reply;
  const mod = new Dictate();
  mod.init({}, cx);
  return mod;
}
const works = (command) => ({ status: { start: "recording", cancel: "cancelled" }[command] ?? "silence" });

test("closing while recording turns the microphone off", async () => {
  const mod = open(works);
  mod.act("toggle", cx);
  await settle();
  await mod.close();
  assert.deepEqual(herdr.calls, ["cancel", "start", "cancel"]);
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
