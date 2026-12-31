import assert from "node:assert/strict";
import { test } from "node:test";
import { deliver, label, onCommand, otherLang, selectedWord, wordOrNothing } from "../../dot_config/herdr-app/mods/dictate/state.js";

test("toggle", () => {
  assert.equal(onCommand("idle", "toggle"), "start");
  assert.equal(onCommand("recording", "toggle"), "stop");
});
test("toggle while working", () => assert.equal(onCommand("working", "toggle"), null));
test("cancel and retry only when they make sense", () => {
  assert.equal(onCommand("recording", "cancel"), "cancel");
  assert.equal(onCommand("idle", "cancel"), null);
  assert.equal(onCommand("idle", "retry"), "retry");
  assert.equal(onCommand("recording", "retry"), null);
});
test("unknown commands do nothing", () => assert.equal(onCommand("idle", "focus"), null));
test("language switches in every phase", () => {
  for (const p of ["idle", "recording", "working"]) assert.equal(onCommand(p, "lang"), "lang");
  assert.equal(otherLang("pl"), "en");
  assert.equal(otherLang("en"), "pl");
  assert.equal(otherLang(undefined), "en"); // first run counts as Polish
});
test("label", () => {
  assert.equal(label("idle", "pl", 0), "PL");
  assert.equal(label("recording", "pl", 67, true), "● PL 1:07");
  assert.equal(label("recording", "pl", 1, false), "◌ PL 0:01"); // the microphone isn't on yet
  assert.equal(label("working", "en", 0), "… EN");
});
test("deliver", () => {
  assert.equal(deliver("t7", "t7"), "paste");
  assert.equal(deliver("t7", "t8"), "clipboard");
  assert.equal(deliver(null, null), "clipboard");
});
test("selected word", () => {
  const row = (text, wrapped = false) => ({ wrapped, cells: [...text].map((c) => ({ text: c === " " ? "" : c, wide: false })) });
  const screen = [row("see my-config ok"), row("long-na", true), row("me here")];
  const read = (from, count) => ({ rows: screen.slice(from, from + count) });
  const pick = (r1, c1, r2, c2) => selectedWord({ start: { row: r1, col: c1 }, end: { row: r2, col: c2 } }, read);
  assert.equal(pick(0, 4, 0, 12), "my-config");
  assert.equal(pick(0, 12, 0, 4), "my-config"); // dragged backwards
  assert.equal(pick(1, 0, 2, 1), "long-name"); // wrapped
  assert.equal(pick(0, 4, 1, 3), ""); // two lines
  assert.equal(pick(0, 4, 2, 1), "");
  assert.equal(selectedWord(null, read), "");
  assert.equal(selectedWord({ start: { row: 0, col: 0 }, end: { row: 0, col: 1 } }, () => null), "");
});
test("a clipboard text that could be a word", () => {
  assert.equal(wordOrNothing(" my-config\n"), "my-config");
  for (const no of [undefined, "", "a\nb", "12 345", "x".repeat(61)]) assert.equal(wordOrNothing(no), "");
});
