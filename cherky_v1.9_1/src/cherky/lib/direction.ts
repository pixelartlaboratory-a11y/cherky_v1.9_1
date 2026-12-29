// Each line of a page follows its own writing, independently of the interface.
//
// It follows what is being written — and, while nothing has been written yet, the keyboard — and never the language of the interface.
// A web page cannot read which language a phone's keyboard is set to; what it can see is the letters the keyboard types. So "the
// keyboard's language" is the script of the last letter that was typed with it: it is remembered here (also between visits), it takes
// over the moment another keyboard types its first letter, and it decides the side of the caret on a page that has no letters yet.

export type Dir = "ltr" | "rtl";

const KEY = "cherky:page-keyboard";

/** the blocks of the right-to-left scripts: Hebrew, Arabic (with Farsi), Syriac, Thaana, N'Ko … and their presentation forms */
const RTL_SCRIPTS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const LETTER = /\p{L}/u;

/** the direction one character asks for: its script's when it is a letter (or an explicit mark); null = it asks for nothing (digits, spaces, punctuation …) */
export function strongDir(ch: string): Dir | null {
  if (ch === "\u200F") return "rtl";
  if (ch === "\u200E") return "ltr";
  if (!LETTER.test(ch)) return null;
  return RTL_SCRIPTS.test(ch) ? "rtl" : "ltr";
}

/** the direction of the first letter of a text (null = it has none yet) */
export function firstStrong(text: string): Dir | null {
  for (const ch of text) {
    const d = strongDir(ch);
    if (d) return d;
  }
  return null;
}

/** the direction of the last letter of a text (what was typed last) */
export function lastStrong(text: string): Dir | null {
  let out: Dir | null = null;
  for (const ch of text) out = strongDir(ch) ?? out;
  return out;
}

const load = (): Dir => {
  try {
    return localStorage.getItem(KEY) === "rtl" ? "rtl" : "ltr";
  } catch {
    return "ltr";
  }
};

/** the script of the keyboard as it was last used on a page (left to right until a right-to-left letter has been typed) */
let keyboard: Dir = typeof localStorage === "undefined" ? "ltr" : load();

export const keyboardDir = (): Dir => keyboard;

export function setKeyboardDir(d: Dir) {
  if (d === keyboard) return;
  keyboard = d;
  try {
    localStorage.setItem(KEY, d);
  } catch {
    /* ignore */
  }
}

/**
 * The direction a page is written in: that of its first letter — the way `dir="auto"` reads a text — and, while it has none (an empty
 * page, or only digits and signs), that of the keyboard that is in use.
 */
export const pageDirection = (text: string): Dir => firstStrong(text) ?? keyboard;

/** The active line supplies the caret's direction; other lines are resolved by unicode-bidi: plaintext. */
export function lineDirection(text: string, caret = text.length): Dir {
  const at = Math.max(0, Math.min(text.length, caret));
  const start = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at);
  return pageDirection(text.slice(start, end === -1 ? text.length : end));
}

/** the typing events that come from a keyboard (a paste, a drop or a correction say nothing about it) */
const TYPED = /^(insertText|insertCompositionText|insertFromComposition)$/;

/** a change of a text box: if it was typed with a keyboard, the script of its last letter is the script of the keyboard */
export function noteTyping(e: Event) {
  const ie = e as InputEvent;
  if (!ie.data || !TYPED.test(ie.inputType ?? "")) return;
  const d = lastStrong(ie.data);
  if (d) setKeyboardDir(d);
}
