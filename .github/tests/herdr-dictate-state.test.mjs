import assert from "node:assert/strict";
import { test } from "node:test";
import { deliver, label, onCommand, otherLang } from "../../dot_config/herdr-app/mods/dictate/state.js";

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
  assert.equal(label("recording", "pl", 67), "● PL 1:07");
  assert.equal(label("working", "en", 0), "… EN");
});
test("deliver", () => {
  assert.equal(deliver("t7", "t7"), "paste");
  assert.equal(deliver("t7", "t8"), "clipboard");
  assert.equal(deliver(null, null), "clipboard");
});
