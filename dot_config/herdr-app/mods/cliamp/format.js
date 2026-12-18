// What the cliamp strip shows, from cliamp's state. No imports: tested with
// node --test (.github/tests/herdr-cliamp-format.test.mjs).

const MAX = 40;

/** { state, track } from `cliamp remote state` output (cliamp 3), or null (not running, not JSON). */
export function parseState(stdout) {
  try {
    const r = JSON.parse(stdout);
    const state = r?.player?.state;
    return typeof state === "string" ? { state, track: r.track ?? null } : null;
  } catch {
    return null;
  }
}

/** { icon, text } for a playing or paused track with a title, else null. */
export function nowPlaying(snapshot) {
  const state = snapshot?.state;
  if (state !== "playing" && state !== "paused") return null;
  const title = snapshot.track?.title;
  if (!title) return null;
  const chars = Array.from([snapshot.track.artist, title].filter(Boolean).join(" – "));
  const text = chars.length > MAX ? chars.slice(0, MAX - 1).join("") + "…" : chars.join("");
  return { icon: state === "playing" ? "♪" : "⏸", text };
}

/** Whether two nowPlaying() results draw the same. */
export function sameView(a, b) {
  return a === b || (!!a && !!b && a.icon === b.icon && a.text === b.text);
}

// The program only (a mise shim execs the real binary, so its path ends in /cliamp too).
const isCliamp = (argv) => /(^|\/)cliamp$/.test(String(argv?.[0] ?? ""));
// Terminals on other machines have addresses like "omarchy/t6": their cliamp plays over there.
const isLocal = (t) => !String(t.address ?? "").includes("/");

/** The live local terminal running cliamp: ours (named cliamp) first, else one started by hand. */
export function findCliampTerminal(terminals) {
  const live = terminals.filter((t) => t.state === "live" && isLocal(t));
  return (
    live.find((t) => t.name === "cliamp") ??
    live.find((t) => isCliamp(t.argv) || isCliamp(t.foreground?.argv)) ??
    null
  );
}
