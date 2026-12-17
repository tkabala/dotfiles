// Pure logic of the Herdr app's brzask mod (dot_config/herdr-app/mods/brzask/digest.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseConfig, readKey, isRead, pruneRead, counterView, dayLabel, profileLabel, firstUnread, openLink,
} from "../../dot_config/herdr-app/mods/brzask/digest.js";

const art = (id, extra = {}) => ({ id, opened_at: null, brief_opened_at: null, ...extra });
const day = (articles, extra = {}) => ({ date: "2026-12-17", today: "2026-12-17", articles, error: null, stale: false, ...extra });

test("parseConfig keeps profile order and strips the trailing slash", () =>
  assert.deepEqual(parseConfig('{"url":"https://b.dev/","profiles":{"main":"brz_a","hobby":"brz_b"}}'), {
    url: "https://b.dev",
    profiles: [{ slug: "main", token: "brz_a" }, { slug: "hobby", token: "brz_b" }],
  }));

test("parseConfig rejects missing, broken, non-http and token-less files", () => {
  assert.equal(parseConfig(null), null);
  assert.equal(parseConfig("{"), null);
  assert.equal(parseConfig('{"url":"ftp://x","profiles":{"a":"brz_1"}}'), null);
  assert.equal(parseConfig('{"url":"https://x","profiles":{"a":"nope"}}'), null);
});

test("parseConfig skips bad profiles and keeps good ones", () =>
  assert.deepEqual(parseConfig('{"url":"https://x","profiles":{"a":"nope","b":"brz_2"}}').profiles, [{ slug: "b", token: "brz_2" }]));

test("readKey joins slug and id", () => assert.equal(readKey("main", 5), "main:5"));

test("isRead: opened, brief opened, or marked in Herdr", () => {
  assert.equal(isRead("main", art(5, { opened_at: "x" }), []), true);
  assert.equal(isRead("main", art(5, { brief_opened_at: "x" }), []), true);
  assert.equal(isRead("main", art(5), ["main:5"]), true);
  assert.equal(isRead("main", art(5), ["hobby:5"]), false);
  assert.equal(isRead("main", art(5), []), false);
});

test("pruneRead keeps only keys of articles still shown", () =>
  assert.deepEqual(pruneRead(["main:1", "main:9", "hobby:2"], { main: day([art(1)]), hobby: day([art(2)]) }), ["main:1", "hobby:2"]));

test("counterView counts read out of shown per profile, in order", () =>
  assert.deepEqual(
    counterView(["main", "hobby"], { main: day([art(1, { opened_at: "x" }), art(2)]), hobby: day([art(3)]) }, []),
    { text: "☀ 1/2 · 0/1", allRead: false, stale: false }));

test("counterView shows ? for a refused token and keeps the other profile", () =>
  assert.equal(
    counterView(["main", "hobby"], { main: day([art(1, { opened_at: "x" }), art(2)]), hobby: day([], { error: "auth" }) }, []).text,
    "☀ 1/2 · ?"));

test("counterView shows – for a profile without a digest", () => {
  assert.equal(counterView(["main", "hobby"], { main: day([art(1)]) }, []).text, "☀ 0/1 · –");
  assert.equal(counterView(["main"], { main: day([], { date: null }) }, []).text, "☀ –");
});

test("counterView: allRead when everything is read, stale when any day is", () => {
  const v = counterView(["main", "hobby"], { main: day([art(1)]), hobby: day([art(2, { opened_at: "x" })], { stale: true }) }, ["main:1"]);
  assert.equal(v.allRead, true);
  assert.equal(v.stale, true);
});

test("counterView: nothing read yet is not allRead; no profiles → null", () => {
  assert.equal(counterView(["main"], { main: day([], { date: null }) }, []).allRead, false);
  assert.equal(counterView([], {}, []), null);
});

test("dayLabel: today, yesterday across a year, a date, or empty", () => {
  assert.equal(dayLabel("2026-12-17", "2026-12-17"), "today");
  assert.equal(dayLabel("2026-12-16", "2026-12-17"), "yesterday");
  assert.equal(dayLabel("2026-12-31", "2027-01-01"), "yesterday");
  assert.equal(dayLabel("2026-12-10", "2026-12-17"), "2026-12-10");
  assert.equal(dayLabel(null, "2026-12-17"), "");
});

test("firstUnread picks the first profile with something unread, else the first", () => {
  assert.equal(firstUnread(["main", "hobby"], { main: day([art(1, { opened_at: "x" })]), hobby: day([art(2)]) }, []), "hobby");
  assert.equal(firstUnread(["main", "hobby"], { main: day([art(1, { opened_at: "x" })]), hobby: day([]) }, []), "main");
});

test("openLink follows only brzask's own /open links", () => {
  assert.equal(openLink("https://b.dev", "/open?p=3&id=1&sig=x"), "https://b.dev/open?p=3&id=1&sig=x");
  for (const bad of ["https://evil.dev/open?x", "//evil.dev/open?x", "javascript:alert(1)", "", null])
    assert.equal(openLink("https://b.dev", bad), null, String(bad));
});

test("profileLabel capitalizes the slug", () => assert.equal(profileLabel("hobby"), "Hobby"));
