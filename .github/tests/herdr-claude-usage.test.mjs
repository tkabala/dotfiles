// Pure logic of the Herdr app's Claude usage mod (dot_config/herdr-app/mods/claude-usage/usage.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROBE_EVERY_MS, parseLogin, loginState, parseUsage, shouldProbe, nextCache, parseCache, resetText, usageView, clock,
} from "../../dot_config/herdr-app/mods/claude-usage/usage.js";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const MIN = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const usage = (s, w) => ({ session: s, week: w });
const win = (utilization, at) => ({ utilization, resets_at: iso(at) });

test("parseLogin reads the token and both expiries", () => {
  const text = JSON.stringify({ claudeAiOauth: { accessToken: "sk-x", expiresAt: 5, refreshTokenExpiresAt: 9 } });
  assert.deepEqual(parseLogin(text), { token: "sk-x", expiresAt: 5, refreshExpiresAt: 9 });
  assert.equal(parseLogin(null), null);
  assert.equal(parseLogin("{"), null);
  assert.equal(parseLogin('{"claudeAiOauth":{}}'), null);
});

test("loginState: ok, paused (access lapsed), expired (refresh lapsed too), missing", () => {
  assert.equal(loginState(null, NOW), "missing");
  assert.equal(loginState({ expiresAt: NOW + 1, refreshExpiresAt: NOW + 2 }, NOW), "ok");
  assert.equal(loginState({ expiresAt: NOW - 1, refreshExpiresAt: NOW + 2 }, NOW), "paused");
  assert.equal(loginState({ expiresAt: NOW - 1, refreshExpiresAt: 0 }, NOW), "paused");
  assert.equal(loginState({ expiresAt: NOW - 2, refreshExpiresAt: NOW - 1 }, NOW), "expired");
});

test("parseUsage keeps five_hour and seven_day only", () => {
  const p = parseUsage({
    five_hour: { utilization: 42.7, resets_at: "2026-12-18T16:00:00+00:00" },
    seven_day: { utilization: 61, resets_at: "2026-12-22T11:00:00+00:00" },
    seven_day_opus: { utilization: 99 },
  });
  assert.deepEqual(p, usage({ utilization: 42.7, resets_at: "2026-12-18T16:00:00.000Z" }, { utilization: 61, resets_at: "2026-12-22T11:00:00.000Z" }));
  assert.deepEqual(parseUsage({ five_hour: null, seven_day: { utilization: 3, resets_at: null } }), usage(null, { utilization: 3, resets_at: null }));
  assert.equal(parseUsage({ error: "x" }), null);
  assert.equal(parseUsage(null), null);
});

test("shouldProbe: at most every 15 minutes, unless forced", () => {
  assert.equal(shouldProbe(null, NOW), true);
  assert.equal(shouldProbe({ probedAt: NOW - 14 * MIN }, NOW), false);
  assert.equal(shouldProbe({ probedAt: NOW - 14 * MIN }, NOW, true), true);
  assert.equal(shouldProbe({ probedAt: NOW - PROBE_EVERY_MS }, NOW), true);
});

test("nextCache keeps the last good answer through a failed probe", () => {
  const u = usage(win(1, NOW + MIN), win(2, NOW + MIN));
  const good = nextCache(null, { usage: u }, NOW);
  assert.deepEqual(good, { usage: u, fetchedAt: NOW, probedAt: NOW, error: null });
  assert.deepEqual(nextCache(good, { error: "rate" }, NOW + MIN), { usage: u, fetchedAt: NOW, probedAt: NOW + MIN, error: "rate" });
  assert.equal(parseCache(JSON.stringify(good)).fetchedAt, NOW);
  assert.equal(parseCache("nope"), null);
});

test("resetText: in h/m within a day, else weekday and local time; empty once passed", () => {
  assert.equal(resetText(iso(NOW + 130 * MIN), NOW), "resets in 2h10m");
  assert.equal(resetText(iso(NOW + 125 * MIN), NOW), "resets in 2h05m");
  assert.equal(resetText(iso(NOW + 9 * MIN + 1), NOW), "resets in 10m");
  const later = NOW + 4 * 24 * 60 * MIN;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(later).getDay()];
  assert.equal(resetText(iso(later), NOW), `resets ${day} ${clock(later)}`);
  assert.equal(resetText(iso(NOW - 1), NOW), "");
});

test("usageView: floors the percent and zeroes a passed window", () => {
  const cache = nextCache(null, { usage: usage(win(42.9, NOW - 1), win(61.2, NOW + 130 * MIN)) }, NOW);
  assert.deepEqual(usageView(cache, "ok", NOW), {
    rows: [{ label: "Session", percent: 0, reset: "" }, { label: "Week", percent: 61, reset: "resets in 2h10m" }],
    note: "", stale: false,
  });
});

test("usageView: paused and expired sign-ins keep the last numbers", () => {
  const cache = nextCache(null, { usage: usage(win(5, NOW + MIN), win(6, NOW + MIN)) }, NOW);
  const paused = usageView(cache, "paused", NOW);
  assert.equal(paused.rows.length, 2);
  assert.equal(paused.note, "paused, start Claude Code to refresh");
  assert.equal(usageView(cache, "expired", NOW).note, "sign-in expired, run claude auth login");
});

test("usageView: a 429 is current under 15 minutes, then 'as of HH:MM'", () => {
  const u = usage(win(5, NOW + 99 * MIN), win(6, NOW + 99 * MIN));
  const fresh = nextCache(nextCache(null, { usage: u }, NOW), { error: "rate" }, NOW + 5 * MIN);
  assert.deepEqual([usageView(fresh, "ok", NOW + 5 * MIN).note, usageView(fresh, "ok", NOW + 5 * MIN).stale], ["", false]);
  const old = usageView(fresh, "ok", NOW + 20 * MIN);
  assert.deepEqual([old.note, old.stale], [`as of ${clock(NOW)}`, true]);
});

test("usageView: other errors are one short line", () => {
  const u = usage(win(5, NOW + 99 * MIN), win(6, NOW + 99 * MIN));
  const c = nextCache(nextCache(null, { usage: u }, NOW), { error: "HTTP 500" }, NOW + 20 * MIN);
  assert.equal(usageView(c, "ok", NOW + 20 * MIN).note, `Anthropic answered HTTP 500 · as of ${clock(NOW)}`);
  assert.equal(usageView(nextCache(null, { error: "network" }, NOW), "ok", NOW).note, "can't reach Anthropic");
});
