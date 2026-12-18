// Talking to cliamp and to the hc terminal it runs in.
import { exec, hc, terminals } from "herdr";
import { parseState, findCliampTerminal } from "./format.js";

// Neither the app nor the hc server sees mise's PATH: use mise's shim, else cliamp on PATH.
const RESOLVE = 'c="${MISE_DATA_DIR:-$HOME/.local/share/mise}/shims/cliamp"; [ -x "$c" ] || c=cliamp; ';
const sh = (script, timeout) => exec("sh", ["-c", RESOLVE + script], { timeout });

/** cliamp's state snapshot, or null when it isn't running or answering. */
export async function readState() {
  try {
    const r = await sh('exec "$c" remote state', 3000);
    return r.code === 0 ? parseState(r.stdout) : null;
  } catch {
    return null;
  }
}

/** Waits up to 30 s for cliamp's next state change. False when it isn't running or nothing changed.
 *  The first event is the retained current state: skipped, or this would return at once. */
export async function waitForChange() {
  try {
    // events runs until killed: read its first real change from a fifo, then stop it.
    const r = await sh(
      '"$c" remote state >/dev/null 2>&1 || exit 1; f=$(mktemp -u); mkfifo "$f" || exit 1; ' +
      'timeout 30 "$c" remote events state >"$f" & p=$!; ' +
      'grep -m 1 -v \'"retained":true\' <"$f"; r=$?; kill $p 2>/dev/null; rm -f "$f"; exit $r',
      35000);
    return r.code === 0 && r.stdout.trim() !== "";
  } catch {
    return false;
  }
}

/** Runs a player control: "toggle", "next" or "prev". */
export async function control(cmd) {
  if (!["toggle", "next", "prev"].includes(cmd)) return;
  try {
    await sh(`exec "$c" ${cmd}`, 5000);
  } catch {}
}

/** The address of the terminal running cliamp, starting cliamp if none is running
 *  (with this machine's own default source, from `cliamp setup`).
 *  Null when it can't: cliamp already runs outside Herdr (a second one would take over its
 *  control socket and orphan the first), or hc failed. */
export async function ensureTerminal() {
  const running = findCliampTerminal(terminals());
  if (running) return running.address;
  if (await readState()) return null;
  const r = await hc(["run", "--bg", "--json", "--no-parent", "--name", "cliamp", "--",
    "sh", "-c", RESOLVE + 'exec "$c"']);
  if (r.code !== 0) return null;
  try {
    return JSON.parse(r.stdout).address ?? null;
  } catch {
    return null;
  }
}
