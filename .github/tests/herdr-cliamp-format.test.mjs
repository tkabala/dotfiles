// Pure logic of the Herdr app's cliamp mod (dot_config/herdr-app/mods/cliamp/format.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseState, nowPlaying, sameView, findCliampTerminal } from "../../dot_config/herdr-app/mods/cliamp/format.js";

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
  assert.deepEqual(parseState('{"revision":1,"player":{"state":"stopped"},"track":null}'), { state: "stopped", track: null });
  assert.deepEqual(
    parseState('{"player":{"state":"playing"},"track":{"title":"Down Pitch","artist":"Ketsa","stream":true}}'),
    { state: "playing", track: { title: "Down Pitch", artist: "Ketsa", stream: true } });
  assert.equal(parseState('{"ok":true,"snapshot":{"state":"stopped"}}'), null); // cliamp 2's shape
  assert.equal(parseState(""), null);
  assert.equal(parseState("dial tcp: no route"), null);
  assert.equal(parseState('{"ok":false}'), null);
  assert.equal(parseState("null"), null);
});

test("sameView", () => {
  assert.ok(sameView(null, null));
  assert.ok(sameView({ icon: "♪", text: "a" }, { icon: "♪", text: "a" }));
  assert.ok(!sameView({ icon: "♪", text: "a" }, { icon: "⏸", text: "a" }));
  assert.ok(!sameView(null, { icon: "♪", text: "a" }));
});

const live = (t) => ({ state: "live", ...t });

test("findCliampTerminal prefers the one named cliamp", () => {
  const named = live({ address: "t2", name: "cliamp", argv: null });
  assert.equal(findCliampTerminal([live({ address: "t1", argv: ["cliamp"] }), named]), named);
});

test("findCliampTerminal finds a cliamp started by hand, by argv or foreground", () => {
  const byArgv = live({ address: "t3", argv: ["/home/x/.local/share/mise/installs/github-bjarneo-cliamp/2.5.0/cliamp", "--provider", "navidrome"] });
  assert.equal(findCliampTerminal([live({ address: "t1", argv: ["zsh"] }), byArgv]), byArgv);
  const byForeground = live({ address: "t4", argv: ["zsh"], foreground: { argv: ["cliamp"] } });
  assert.equal(findCliampTerminal([byForeground]), byForeground);
});

test("findCliampTerminal ignores finished terminals and look-alikes", () => {
  assert.equal(findCliampTerminal([{ state: "finished", name: "cliamp", argv: ["cliamp"] }]), null);
  assert.equal(findCliampTerminal([live({ argv: ["cliamped"] })]), null);
  assert.equal(findCliampTerminal([]), null);
});

test("findCliampTerminal ignores terminals on other machines", () => {
  assert.equal(findCliampTerminal([live({ address: "omarchy/t6", name: "cliamp", argv: ["cliamp"] })]), null);
  const local = live({ address: "t9", argv: ["cliamp"] });
  assert.equal(findCliampTerminal([live({ address: "mikrus/t5", name: "cliamp" }), local]), local);
});

test("findCliampTerminal only looks at the program, not its arguments", () => {
  assert.equal(findCliampTerminal([live({ address: "t1", argv: ["nvim", "/home/x/.config/herdr-app/mods/cliamp"] })]), null);
  assert.equal(findCliampTerminal([live({ address: "t2", argv: ["zsh"], foreground: { argv: ["man", "cliamp"] } })]), null);
});
