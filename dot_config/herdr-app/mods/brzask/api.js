// The brzask API, with a profile's read token: under <url>/api/v1/profiles/<slug>/,
// GET digests/today, digests?limit=1, digests/<date>, articles/<id>/brief and
// POST articles/<id>/brief-open. The token never leaves the Authorization header.

import { exec } from "herdr";

const TIMEOUT_S = 15;

// fetch has no timeout of its own and mods have no setTimeout: race it against a
// `sleep`, so a dead network can't hang a refresh.
const late = () => exec("sleep", [String(TIMEOUT_S)]).then(
  () => { throw new Error("timeout"); },
  () => new Promise(() => {}), // can't sleep: leave it to fetch
);

function call(url, p, path, method = "GET") {
  const req = fetch(`${url}/api/v1/profiles/${encodeURIComponent(p.slug)}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${p.token}`, Accept: "application/json" },
  });
  return Promise.race([req, late()]);
}

/** Today's digest, or the newest one before it; { error } when it can't be read. */
export async function loadDay(url, p) {
  const base = { date: null, today: "", articles: [], error: null, stale: false };
  try {
    const r = await call(url, p, "digests/today");
    if (r.status === 401) return { ...base, error: "auth" };
    if (!r.ok) return { ...base, error: "network" };
    const today = await r.json();
    if (today.articles?.length) return { ...base, date: today.date, today: today.date, articles: today.articles };
    const list = await call(url, p, "digests?limit=1");
    if (!list.ok) return { ...base, error: list.status === 401 ? "auth" : "network" };
    const date = (await list.json()).items?.[0]?.date;
    if (!date) return { ...base, today: today.date };
    const d = await call(url, p, `digests/${date}`);
    if (!d.ok) return { ...base, error: d.status === 401 ? "auth" : "network" };
    return { ...base, date, today: today.date, articles: (await d.json()).articles ?? [] };
  } catch {
    return { ...base, error: "network" };
  }
}

/** An article's brief, or null (none written, or unreachable). */
export async function loadBrief(url, p, id) {
  try {
    const r = await call(url, p, `articles/${id}/brief`);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** Records that the brief was viewed (it counts as reading). True when brzask took it. */
export async function recordBriefOpen(url, p, id) {
  try {
    return (await call(url, p, `articles/${id}/brief-open`, "POST")).ok;
  } catch {
    return false;
  }
}
