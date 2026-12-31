// The word list behind the window, without Herdr, so `node --test` can check it.
// words.txt: one word (or name) per line, read by dictate.py at every dictation.

export const MAX_LENGTH = 60;

/** One tidy line: pasted or selected text can hold newlines and control characters. */
export const clean = (text) => (text ?? "").replace(/[\s\p{Cc}]+/gu, " ").trim();

export const parse = (text) => (text ?? "").split("\n").map(clean).filter(Boolean);

const same = (a) => (b) => a.toLowerCase() === b.toLowerCase();

/** Why this can't be added, or null. */
export function problem(words, word) {
  if (!word) return "Type a word first.";
  if (word.length > MAX_LENGTH) return `Keep it under ${MAX_LENGTH} characters.`;
  const there = words.find(same(word));
  return there ? `${there} is already on the list.` : null;
}

const format = (words) => words.map((w) => `${w}\n`).join("");
export const add = (word) => (words) => (words.some(same(word)) ? words : [...words, word]);
export const remove = (word) => (words) => words.filter((w) => w !== word);

/** Changes the file as it is now, not as the window last saw it. Resolves with the new words. */
export async function save(change, read, write) {
  for (let left = 1; ; left--) {
    const text = await read();
    const words = change(parse(text));
    try {
      await write(format(words), text);
      return words;
    } catch (e) {
      if (!left) throw e; // someone else changed it just now: once more
    }
  }
}
