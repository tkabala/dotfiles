// The Herdr app's keys.json and layouts/mine.json templates: mods linked into
// ~/.config/herdr-app/mods/ from elsewhere may bring keys and a layout block.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../..");
const HAS_CHEZMOI = spawnSync("chezmoi", ["--version"]).status === 0;
const KEYS = "dot_config/herdr-app/keys.json.tmpl";
const LAYOUT = "dot_config/herdr-app/layouts/mine.json.tmpl";
const trackedKeys = () => readFileSync(join(REPO, ".chezmoitemplates/herdr-app/keys.json"), "utf8");
const trackedLayout = () => readFileSync(join(REPO, ".chezmoitemplates/herdr-app/layouts/mine.json"), "utf8");

// Renders a template against a temporary destination holding `mods`:
// { name: { "mod.json": "...", "keys.json": "...", "layout.json": "..." } }.
function render(template, mods) {
  const dest = mkdtempSync(join(tmpdir(), "herdr-mods-"));
  for (const [name, files] of Object.entries(mods)) {
    const dir = join(dest, ".config/herdr-app/mods", name);
    // A string is a plain file directly in mods/ (a stray README, .DS_Store).
    if (typeof files === "string") {
      mkdirSync(dirname(dir), { recursive: true });
      writeFileSync(dir, files);
      continue;
    }
    mkdirSync(dir, { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  }
  const config = join(dest, "chezmoi.toml");
  writeFileSync(config, "");
  const r = spawnSync(
    "chezmoi",
    ["execute-template", "--config", config, "--source", REPO, "--destination", dest],
    { input: readFileSync(join(REPO, template), "utf8"), encoding: "utf8" },
  );
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const plain = { example: { "mod.json": "{}" } };
const opts = { skip: !HAS_CHEZMOI && "chezmoi not installed" };

test("keys: no extras is the tracked file", opts, () => {
  const r = render(KEYS, plain);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, trackedKeys());
});

test("keys: a mod's key is added", opts, () => {
  const r = render(KEYS, { example: { "mod.json": "{}", "keys.json": '{"global":{"ctrl-shift-f12":"mod.open:example"}}' } });
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const tracked = JSON.parse(trackedKeys());
  assert.equal(out.global["ctrl-shift-f12"], "mod.open:example");
  assert.deepEqual(out.terminal, tracked.terminal);
  for (const [k, v] of Object.entries(tracked.global)) assert.equal(out.global[k], v);
});

test("keys: tracked binding wins", opts, () => {
  const r = render(KEYS, { example: { "keys.json": '{"global":{"alt-1":"mod.open:example"}}' } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).global["alt-1"], "space.select:1");
});

test("keys: bad JSON fails", opts, () => {
  assert.notEqual(render(KEYS, { example: { "keys.json": "{" } }).code, 0);
});

const block = (id) => ({ id, type: "block", size: { px: 300 }, content: { mod: id } });
const layoutMod = (id, into = "right") => ({ "mod.json": "{}", "layout.json": JSON.stringify({ into, block: block(id) }) });

test("layout: no extras is the tracked file", opts, () => {
  const r = render(LAYOUT, plain);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, trackedLayout());
});

const findNode = (node, id) =>
  node?.id === id ? node : (node?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null;

test("layout: tracked window buttons sit at the end of the tab bar's row, hidden", () => {
  const tracked = JSON.parse(trackedLayout());
  const row = findNode(tracked, "tabs-row");
  assert.equal(row.children.at(-1).id, "window-buttons");
  assert.equal(row.children.at(-1).hidden, true);
  assert.equal(findNode(tracked, "tabs").content.mod, "sheet-tabs-mine");
});

test("layout: right block appended to root, with the window buttons on top", opts, () => {
  const r = render(LAYOUT, { example: layoutMod("example") });
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const tracked = JSON.parse(trackedLayout());
  assert.equal(out.children.length, tracked.children.length + 1);

  // The tab bar's row loses its window buttons, nothing else.
  const trackedRow = findNode(tracked, "tabs-row");
  const buttons = trackedRow.children.at(-1);
  trackedRow.children = trackedRow.children.slice(0, -1);
  assert.deepEqual(out.children.slice(0, -1), tracked.children);

  // The block keeps its width on a column whose top row, as tall as the tab bar's, holds them.
  const edge = out.children.at(-1);
  assert.equal(edge.id, "example-edge");
  assert.equal(edge.type, "column");
  assert.deepEqual(edge.size, block("example").size);
  const [top, inner] = edge.children;
  assert.equal(top.id, "window-buttons");
  assert.equal(top.hidden, true);
  assert.deepEqual(top.size, trackedRow.size);
  assert.deepEqual(top.children, [{ ...buttons, id: "window-buttons-block", size: { weight: 1 }, hidden: undefined }]
    .map(({ hidden, ...rest }) => rest));
  assert.deepEqual(inner, { ...block("example"), size: { weight: 1 } });

  assert.deepEqual(out.cloned_from, tracked.cloned_from);
  assert.deepEqual(out.options, tracked.options);
});

test("layout: a right block's width limits move to the column", opts, () => {
  const limited = { ...block("example"), min: 240, max: 560 };
  const r = render(LAYOUT, { example: { "mod.json": "{}", "layout.json": JSON.stringify({ into: "right", block: limited }) } });
  assert.equal(r.code, 0, r.stderr);
  const edge = JSON.parse(r.stdout).children.at(-1);
  assert.equal(edge.min, 240);
  assert.equal(edge.max, 560);
  // Inside the column they would limit the height.
  assert.deepEqual(edge.children[1], { ...block("example"), size: { weight: 1 } });
});

test("layout: unknown slot ignored", opts, () => {
  const r = render(LAYOUT, { example: layoutMod("example", "nowhere") });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, trackedLayout());
});

test("layout: two mods in name order", opts, () => {
  const r = render(LAYOUT, { "b-example": layoutMod("b-example"), "a-example": layoutMod("a-example") });
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.children.slice(-2).map((c) => c.id), ["a-example", "b-example-edge"]);
  assert.deepEqual(out.children.at(-2), block("a-example"));
  assert.equal(JSON.stringify(out).split('"id":"window-buttons"').length, 2, "one window-buttons node");
});

test("a plain file in mods/ is skipped", opts, () => {
  const mods = { ".DS_Store": "x", example: { "keys.json": '{"global":{"ctrl-shift-f12":"mod.open:example"}}' } };
  const keys = render(KEYS, mods);
  assert.equal(keys.code, 0, keys.stderr);
  assert.equal(JSON.parse(keys.stdout).global["ctrl-shift-f12"], "mod.open:example");
  const layout = render(LAYOUT, { ".DS_Store": "x" });
  assert.equal(layout.code, 0, layout.stderr);
  assert.equal(layout.stdout, trackedLayout());
});
