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

export function label(phase, lang, seconds, live) {
  const name = lang.toUpperCase();
  if (phase === "recording") return `${live ? "●" : "◌"} ${name} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return phase === "working" ? `… ${name}` : name;
}

/** Herdr pastes only into the focused terminal, so it must still be the one dictation started in. */
export function deliver(startTerminal, focusedTerminal) {
  return startTerminal && startTerminal === focusedTerminal ? "paste" : "clipboard";
}

/** The selected text of a terminal when it could be a word for the list, else "". */
export function selectedWord(selection, readRows) {
  if (!selection) return "";
  let { start: a, end: b } = selection;
  if (b.row < a.row || (b.row === a.row && b.col < a.col)) [a, b] = [b, a];
  if (b.row - a.row > 1) return "";
  const rows = readRows(a.row, b.row - a.row + 1)?.rows ?? [];
  if (rows.length !== b.row - a.row + 1 || (rows.length === 2 && !rows[0].wrapped)) return "";
  let text = "";
  rows.forEach((row, i) => {
    let col = 0;
    for (const cell of row.cells) {
      const inside = (i > 0 || col >= a.col) && (i < rows.length - 1 || col <= b.col);
      if (inside) text += cell.text || " ";
      col += cell.wide ? 2 : 1;
    }
  });
  return wordOrNothing(text);
}

/** One short line with a letter in it, else "". */
export function wordOrNothing(text) {
  const word = (text ?? "").trim();
  return word.length <= 60 && !/\p{Cc}/u.test(word) && /\p{L}/u.test(word) ? word : "";
}
