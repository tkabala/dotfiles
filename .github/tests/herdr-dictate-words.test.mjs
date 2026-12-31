import assert from "node:assert/strict";
import { test } from "node:test";
import { add, clean, parse, problem, remove, save } from "../../dot_config/herdr-app/mods/dictate-words/words.js";

test("parse and clean", () => {
  assert.deepEqual(parse("Herdr\n\n  Żółw \r\n"), ["Herdr", "Żółw"]);
  assert.deepEqual(parse(null), []);
  assert.equal(clean(" a\n\u0007b "), "a b");
});

test("problem", () => {
  assert.equal(problem(["Claude"], "Herdr"), null);
  assert.match(problem(["Claude"], "claude"), /^Claude is already/);
  assert.ok(problem([], ""));
  assert.ok(problem([], "x".repeat(61)));
});

test("save works on the file as it is now", async () => {
  let file = "a\nb";
  const read = async () => file;
  const write = async (text, old) => { assert.equal(old, file); file = text; };
  assert.deepEqual(await save(add("c"), read, write), ["a", "b", "c"]);
  assert.deepEqual(await save(remove("a"), read, write), ["b", "c"]);
  assert.equal(file, "b\nc\n");
  file = null; // no file yet
  await save(add("x"), read, write);
  assert.equal(file, "x\n");
});

test("save tries again once when the file just changed", async () => {
  let writes = 0;
  await save(add("x"), async () => "", async () => { if (++writes === 1) throw new Error("stale"); });
  assert.equal(writes, 2);
  await assert.rejects(save(add("x"), async () => "", async () => { throw new Error("disk"); }));
});
