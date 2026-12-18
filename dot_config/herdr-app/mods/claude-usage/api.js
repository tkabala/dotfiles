// Claude Code's sign-in, Anthropic's usage endpoint and the cache file. The access token
// goes nowhere but the Authorization header: never shown, logged or written.
import { appHome, exec, home, readTextFile, writeTextFile } from "herdr";
import { parseCache, parseLogin, parseUsage } from "./usage.js";

const ENDPOINT = "https://api.anthropic.com/api/oauth/usage";
const TIMEOUT_S = 15;
const cachePath = () => `${appHome()}/data/claude-usage.json`;

/** Claude Code's config folder: $CLAUDE_CONFIG_DIR, else ~/.claude. */
export async function configDir() {
  try {
    const r = await exec("sh", ["-c", 'printf %s "$CLAUDE_CONFIG_DIR"'], { timeout: 5000 });
    if (r.code === 0 && r.stdout.trim()) return r.stdout.trim();
  } catch {}
  return `${home()}/.claude`;
}

/** The sign-in Claude Code keeps: <dir>/.credentials.json, or on macOS the login keychain. */
export async function readLogin(dir, platform) {
  try {
    let text = await readTextFile(`${dir}/.credentials.json`);
    if (!text && platform === "macos") {
      const r = await exec("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], { timeout: 5000 });
      text = r.code === 0 ? r.stdout : null;
    }
    return parseLogin(text);
  } catch {
    return null;
  }
}

// fetch has no timeout of its own and mods have no setTimeout: race it against a `sleep`.
const late = () => exec("sleep", [String(TIMEOUT_S)]).then(
  () => { throw new Error("timeout"); },
  () => new Promise(() => {}),
);

/** One probe: { usage } or { error: "rate" | "auth" | "network" | "invalid" | "HTTP <n>" }. */
export async function probe(token) {
  try {
    const r = await Promise.race([
      fetch(ENDPOINT, {
        headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" },
      }),
      late(),
    ]);
    if (r.status === 429) return { error: "rate" };
    if (r.status === 401 || r.status === 403) return { error: "auth" };
    if (!r.ok) return { error: `HTTP ${r.status}` };
    const usage = parseUsage(await r.json().catch(() => null));
    return usage ? { usage } : { error: "invalid" };
  } catch {
    return { error: "network" };
  }
}

let cacheText = null; // the file as last read or written: writeTextFile's snapshot

export async function loadCache() {
  cacheText = await readTextFile(cachePath()).catch(() => null);
  return parseCache(cacheText);
}

export async function saveCache(cache) {
  const text = JSON.stringify(cache);
  for (let i = 0; i < 2; i++) {
    try {
      await writeTextFile(cachePath(), text, cacheText);
      cacheText = text;
      return;
    } catch {
      cacheText = await readTextFile(cachePath()).catch(() => null); // changed under us: write over it
    }
  }
}
