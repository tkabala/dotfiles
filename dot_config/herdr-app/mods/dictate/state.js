// What dictation decides, without Herdr, so `node --test` can check it.
// phase: "idle" | "recording" | "working"

/** What a command (dictate.<command>) does now, or null for nothing. */
export function onCommand(phase, command) {
  if (command === "lang") return "lang";
  if (command === "toggle") return { idle: "start", recording: "stop" }[phase] ?? null;
  if (command === "cancel") return phase === "recording" ? "cancel" : null;
  if (command === "retry") return phase === "idle" ? "retry" : null;
  return null;
}

/** Polish until someone switches. */
export function otherLang(lang) {
  return lang === "en" ? "pl" : "en";
}

export function label(phase, lang, seconds) {
  const name = lang.toUpperCase();
  if (phase === "recording") return `● ${name} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return phase === "working" ? `… ${name}` : name;
}

/** Herdr pastes only into the focused terminal, so it must still be the one dictation started in. */
export function deliver(startTerminal, focusedTerminal) {
  return startTerminal && startTerminal === focusedTerminal ? "paste" : "clipboard";
}
