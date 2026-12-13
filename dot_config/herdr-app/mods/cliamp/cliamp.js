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

/** Waits up to 30 s for cliamp's next state change. False when it isn't running or nothing changed. */
export async function waitForChange() {
  try {
    const r = await sh('"$c" remote state >/dev/null 2>&1 || exit 1; timeout 30 "$c" remote events runtime.state | head -n 1', 35000);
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

/** The address of the terminal running cliamp, starting cliamp (Navidrome) if none is. */
export async function ensureTerminal() {
  const running = findCliampTerminal(terminals());
  if (running) return running.address;
  await hc(["rm", "cliamp"]).catch(() => null); // a finished one would hold the name
  const r = await hc(["run", "--bg", "--json", "--no-parent", "--name", "cliamp", "--",
    "sh", "-c", RESOLVE + 'exec "$c" --provider navidrome']);
  return JSON.parse(r.stdout).address;
}
