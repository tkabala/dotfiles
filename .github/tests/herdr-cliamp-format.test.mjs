// Pure logic of the Herdr app's cliamp mod (dot_config/herdr-app/mods/cliamp/format.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseState, nowPlaying, sameView } from "../../dot_config/herdr-app/mods/cliamp/format.js";

const snap = (state, track) => ({ state, track });

test("playing shows artist – title", () =>
  assert.deepEqual(nowPlaying(snap("playing", { artist: "Kult", title: "Arahja" })), { icon: "♪", text: "Kult – Arahja" }));

test("paused uses ⏸", () => assert.equal(nowPlaying(snap("paused", { title: "Cicha noc" })).icon, "⏸"));

test("missing artist is skipped", () =>
  assert.equal(nowPlaying(snap("playing", { artist: "", title: "Lulajże" })).text, "Lulajże"));

test("stopped, no track, empty title → null", () => {
  assert.equal(nowPlaying(snap("stopped", { title: "x" })), null);
  assert.equal(nowPlaying(snap("playing", undefined)), null);
  assert.equal(nowPlaying(snap("playing", { artist: "A", title: "" })), null);
  assert.equal(nowPlaying(null), null);
});

test("truncates to 40 characters by code point", () => {
  const t = nowPlaying(snap("playing", { title: "Święta 🎄 ".repeat(8) })).text;
  assert.equal(Array.from(t).length, 40);
  assert.ok(t.endsWith("…"));
});

test("parseState", () => {
  assert.deepEqual(parseState('{"ok":true,"snapshot":{"state":"stopped"}}'), { state: "stopped" });
  assert.equal(parseState(""), null);
  assert.equal(parseState("dial tcp: no route"), null);
  assert.equal(parseState('{"ok":false}'), null);
});

test("sameView", () => {
  assert.ok(sameView(null, null));
  assert.ok(sameView({ icon: "♪", text: "a" }, { icon: "♪", text: "a" }));
  assert.ok(!sameView({ icon: "♪", text: "a" }, { icon: "⏸", text: "a" }));
  assert.ok(!sameView(null, { icon: "♪", text: "a" }));
});
