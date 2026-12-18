// Pure logic of the Claude usage mod: no herdr imports, so .github/tests can run it in node.
// Data: Anthropic's OAuth usage endpoint (the one Claude Code's /usage reads), with Claude
// Code's own sign-in. `utilization` is already a percent (/usage shows its floor);
// `resets_at` is an ISO time.

export const PROBE_EVERY_MS = 15 * 60 * 1000; // the endpoint rate-limits readily
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The sign-in from Claude Code's credentials JSON: { token, expiresAt, refreshExpiresAt }, or null. */
export function parseLogin(text) {
  try {
    const o = JSON.parse(text ?? "")?.claudeAiOauth;
    if (!o || typeof o.accessToken !== "string" || !o.accessToken) return null;
    const ms = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    return { token: o.accessToken, expiresAt: ms(o.expiresAt), refreshExpiresAt: ms(o.refreshTokenExpiresAt) };
  } catch {
    return null;
  }
}

/** "ok", "paused" (access token lapsed: Claude Code mints a new one when it runs), "expired"
 *  (the refresh token lapsed too: sign in again) or "missing". Never refreshed here: that
 *  would race Claude Code's own refresh. */
export function loginState(login, now) {
  if (!login) return "missing";
  if (login.expiresAt > 0 && login.expiresAt <= now) {
    return login.refreshExpiresAt > 0 && login.refreshExpiresAt <= now ? "expired" : "paused";
  }
  return "ok";
}

/** { session, week } from the endpoint's answer, each { utilization, resets_at } or null
 *  (no window open). Null when it isn't a usage answer at all. */
export function parseUsage(payload) {
  if (!payload || typeof payload !== "object" || !("five_hour" in payload || "seven_day" in payload)) return null;
  const bucket = (b) => {
    const u = Number(b?.utilization);
    if (b?.utilization == null || !Number.isFinite(u) || u < 0) return null;
    const r = Date.parse(b.resets_at ?? "");
    return { utilization: u, resets_at: Number.isFinite(r) ? new Date(r).toISOString() : null };
  };
  return { session: bucket(payload.five_hour), week: bucket(payload.seven_day) };
}

export const shouldProbe = (cache, now, force = false) =>
  force || !cache?.probedAt || now - cache.probedAt >= PROBE_EVERY_MS;

/** The cache after a probe: { usage, fetchedAt } from the last good answer, and when and
 *  how the last probe went ({ probedAt, error }). */
export function nextCache(prev, result, now) {
  if (result.usage) return { usage: result.usage, fetchedAt: now, probedAt: now, error: null };
  return { usage: prev?.usage ?? null, fetchedAt: prev?.fetchedAt ?? 0, probedAt: now, error: result.error };
}

/** A cache file's text, or null when it isn't one. */
export function parseCache(text) {
  try {
    const c = JSON.parse(text ?? "");
    return c && typeof c === "object" && typeof c.probedAt === "number" ? c : null;
  } catch {
    return null;
  }
}

const pad = (n) => String(n).padStart(2, "0");
export const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** "resets in 2h10m" within a day, else "resets Mon 09:00" (local time); "" once passed. */
export function resetText(iso, now) {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at) || at <= now) return "";
  const mins = Math.ceil((at - now) / 60000);
  if (mins < 24 * 60) return `resets in ${mins >= 60 ? `${Math.floor(mins / 60)}h${pad(mins % 60)}m` : `${mins}m`}`;
  return `resets ${DAYS[new Date(at).getDay()]} ${clock(at)}`;
}

const ERRORS = {
  auth: "sign-in refused, start Claude Code",
  network: "can't reach Anthropic",
  invalid: "unexpected answer from Anthropic",
};

/** What the block shows: { rows: [{ label, percent, reset }], note, stale }. */
export function usageView(cache, state, now) {
  const usage = cache?.usage;
  const row = (label, b) => {
    const passed = !b || !b.resets_at || Date.parse(b.resets_at) <= now; // a passed window is 0%
    return { label, percent: passed ? 0 : Math.min(100, Math.floor(b.utilization)), reset: passed ? "" : resetText(b.resets_at, now) };
  };
  const rows = usage ? [row("Session", usage.session), row("Week", usage.week)] : [];
  const asOf = usage && cache.fetchedAt ? `as of ${clock(cache.fetchedAt)}` : "";
  const old = !usage || now - (cache.fetchedAt ?? 0) >= PROBE_EVERY_MS;
  if (state === "missing") return { rows, note: "not signed in, run claude auth login", stale: true };
  if (state === "expired") return { rows, note: "sign-in expired, run claude auth login", stale: true };
  if (state === "paused") return { rows, note: "paused, start Claude Code to refresh", stale: true };
  const err = cache?.error;
  if (!err) return { rows, note: usage ? "" : "checking…", stale: false };
  if (err === "rate") {
    // A 429 only says "ask later": numbers from the last 15 minutes still describe the account.
    if (!old) return { rows, note: "", stale: false };
    return { rows, note: usage ? asOf : "rate-limited, try again later", stale: !!usage };
  }
  const msg = ERRORS[err] ?? `Anthropic answered ${err}`;
  return { rows, note: old && asOf ? `${msg} · ${asOf}` : msg, stale: old };
}
