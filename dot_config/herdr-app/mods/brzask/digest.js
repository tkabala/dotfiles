// What the brzask counter and reader show, from the digest days the API returned.
// No imports: tested with node --test (.github/tests/herdr-brzask-digest.test.mjs).
//
// A Day is { date, today, articles, error, stale }: `date` the digest shown (null when the
// profile has none yet), `today` the server's date, `error` null | "auth" | "network",
// `stale` true when the last load failed and these are older numbers.

/** { url, profiles: [{ slug, token }] } from ~/.config/brzask/herdr.json, or null. */
export function parseConfig(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw.url !== "string" || !/^https?:\/\/[^/]/.test(raw.url)) return null;
  const profiles = Object.entries(raw.profiles ?? {})
    .filter(([slug, token]) => slug && typeof token === "string" && token.startsWith("brz_"))
    .map(([slug, token]) => ({ slug, token }));
  return profiles.length ? { url: raw.url.replace(/\/+$/, ""), profiles } : null;
}

/** The key an article read in Herdr is kept under in shared state. */
export const readKey = (slug, id) => `${slug}:${id}`;

/** Opened, its brief viewed, or marked read in Herdr. */
export const isRead = (slug, article, readKeys) =>
  !!(article.opened_at || article.brief_opened_at || readKeys.includes(readKey(slug, article.id)));

/** The read keys of articles still shown, so the list doesn't grow day after day. */
export function pruneRead(readKeys, days) {
  const shown = new Set();
  for (const [slug, d] of Object.entries(days)) for (const a of d?.articles ?? []) shown.add(readKey(slug, a.id));
  return readKeys.filter((k) => shown.has(k));
}

/** The tab-bar text ("☀ 2/7 · 0/7"), whether everything is read, and whether it's stale. */
export function counterView(order, days, readKeys) {
  if (!order.length) return null;
  let read = 0, total = 0, stale = false;
  const parts = order.map((slug) => {
    const d = days[slug];
    stale ||= !!d?.stale;
    if (d?.error === "auth") return "?";
    if (!d?.date) return "–";
    const r = d.articles.filter((a) => isRead(slug, a, readKeys)).length;
    read += r;
    total += d.articles.length;
    return `${r}/${d.articles.length}`;
  });
  return { text: `☀ ${parts.join(" · ")}`, allRead: total > 0 && read === total, stale };
}

const utcDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

/** "today", "yesterday", else the date itself; "" without a date. */
export function dayLabel(date, today) {
  if (!date) return "";
  const diff = utcDay(today) - utcDay(date);
  return diff === 0 ? "today" : diff === 1 ? "yesterday" : date;
}

export const profileLabel = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1);

/** The first profile with an unread article, else the first profile. */
export const firstUnread = (order, days, readKeys) =>
  order.find((slug) => (days[slug]?.articles ?? []).some((a) => !isRead(slug, a, readKeys))) ?? order[0];

/** The full link for an article's signed open_url; null for anything but brzask's own /open. */
export const openLink = (url, openUrl) =>
  typeof openUrl === "string" && openUrl.startsWith("/open?") ? url + openUrl : null;
