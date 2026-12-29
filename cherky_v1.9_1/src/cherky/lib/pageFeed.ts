// The page's typewriter feed — the twin of the board's camera rule (Engine.followCaret) for the one scroll container a
// page has: its text box. The maths is kept apart from the DOM, so the rule can be read (and tested) on its own.

/** Keep the active writing line at the center of the visible area, above the keyboard. */
export const FEED_BIAS = 0;
/** how long the glide takes to settle (ms) — the time the board's camera takes while writing (Engine.viewTau = 200) */
export const FEED_TAU = 200;
/** a move that is not worth a glide (px) */
const STILL = 0.5;

export interface Feed {
  /** content px: where the line being written on begins (the coordinate the text box's scrollTop measures) */
  lineTop: number;
  /** that line's height (px) */
  lineH: number;
  /** the height of the text box's own view (its clientHeight: under the toolbar, above the keyboard) */
  viewH: number;
  /** where the text box is scrolled to now */
  scrollTop: number;
  /** the farthest the text box can be scrolled (scrollHeight - clientHeight, never below 0) */
  maxScroll: number;
  /** fixed header coverage at the top of the textarea */
  topInset?: number;
  /** an explicit editing or caret gesture, never a button press or a passive selection event */
  writing: boolean;
}

/**
 * WHERE THE PAGE IS FED TO — the one rule for the text box's scroll while a page is being written on. It has no memory:
 * where it puts the line depends only on where the line is now.
 *   1. When the line being written on passes the MIDDLE of what can be seen, the page is fed up
 *      until the line is back on that line — so there is always room below it for what is coming next, and the writing
 *      creeps up a line at a time. Above that line the page stays exactly where it is.
 *   2. The line being written on always stays in what can be seen: you cannot write what you cannot see — a keyboard
 *      that took the lower part of the screen away, an arrow key that walked off the top, a text box that grew.
 * Returns the scrollTop the text box is to glide to, or null when the page is already right (nothing is moved then).
 */
export function feedTarget(f: Feed): number | null {
  if (!f.writing || f.maxScroll <= 0 || f.viewH <= 0) return null;
  const rest = f.viewH * (0.5 + FEED_BIAS);
  const bottom = f.lineTop + f.lineH;
  let target = f.scrollTop;
  // Follow active writing only; passive UI interactions are rejected above.
  if (f.writing && bottom > f.scrollTop + rest) target = bottom - rest;
  // 2. the line itself stays in what can be seen (the least move that brings it back: a look around is not a reason to move)
  if (bottom > f.scrollTop + f.viewH) target = Math.max(target, bottom - f.viewH);
  else if (f.lineTop < f.scrollTop + (f.topInset ?? 0)) target = Math.min(target, f.lineTop - (f.topInset ?? 0));
  target = Math.min(f.maxScroll, Math.max(0, target));
  return Math.abs(target - f.scrollTop) < STILL ? null : target;
}

/** the text a mirror of a text box holds: the text, and a zero-width space the caret can stand in past the last letter */
const mirrorText = (text: string) => text + "\u200b";

/** puts `text` in `mirror` as one text node (kerning and letter joining stay as they are in the text box) */
export function setMirrorText(mirror: HTMLElement, text: string) {
  const z = mirrorText(text);
  const node = mirror.firstChild;
  if (node && node.nodeType === 3) {
    if (node.nodeValue !== z) node.nodeValue = z;
  } else {
    mirror.textContent = z;
  }
}

/**
 * WHERE THE CARET'S LINE IS (content px, measured from the top of the text box's padding box — the same coordinate its
 * scrollTop is in), read off `mirror`, an invisible twin of the text box that wraps the text exactly as the text box
 * does. A collapsed caret has no box of its own, so the letter after it and the letter before it are tried as well; the
 * line is then taken from the line grid the text box's fixed line-height lays the text on.
 */
export function caretLineTop(mirror: HTMLElement, index: number, lineH: number, padTop: number): number | null {
  const node = mirror.firstChild;
  if (!node || node.nodeType !== 3 || !node.nodeValue || lineH <= 0) return null;
  const len = node.nodeValue.length;
  const at = Math.min(Math.max(0, Math.floor(index)), len);
  const range = document.createRange();
  const box = (a: number, b: number): DOMRect | null => {
    try {
      range.setStart(node, a);
      range.setEnd(node, b);
    } catch {
      return null;
    }
    const rs = range.getClientRects();
    const r = rs.length ? rs[0] : range.getBoundingClientRect();
    return r && (r.height > 0 || r.width > 0) ? r : null;
  };
  const base = mirror.getBoundingClientRect();
  let r = box(at, at); // the caret itself, where a browser that says where it stands puts it
  if (!r) r = box(at, Math.min(at + 1, len)); // the letter after it (the caret has just come from before it)
  if (!r && at > 0) r = box(at - 1, at); // the letter before it (the caret has just come from after it)
  if (!r) return padTop;
  const mid = r.top - base.top + r.height / 2; // where the letter's own box sits on the line
  const line = Math.max(0, Math.round(mid / lineH - 0.5));
  return line * lineH + padTop;
}

/**
 * THE GLIDE — the page's scroll moves the way the board's view does: every frame it goes a fraction of the way that is
 * left (an exponential ease, the time constant of the board's camera while writing), so a new line is carried up softly
 * instead of jumping, and a glide that is re-aimed while it is on its way simply turns towards its new target. A person
 * who takes the scroll over — a wheel, a finger, a scroll key — stops it where it is: between one letter and the next,
 * the scroll is theirs. (Reduced motion is honoured: the page then goes where it is going at once.)
 */
export class Glide {
  private el: HTMLElement | null = null;
  private target = 0;
  private raf = 0;
  private last = 0;
  private readonly still = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /** the person took the scroll over, or the text box is going away: the glide stops where it is */
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.el = null;
  }

  /** is a glide on its way right now? (the page's chrome ignores the scrolls the feed itself makes) */
  get running(): boolean {
    return this.raf !== 0;
  }

  /** glide `el`'s scrollTop to `to` (as far as the element can go by then — it may be given more room on the way) */
  to(el: HTMLElement, to: number) {
    this.el = el;
    this.target = to;
    if (this.still) {
      el.scrollTop = Math.max(0, Math.min(to, el.scrollHeight - el.clientHeight));
      return;
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number) => {
    this.raf = 0;
    const el = this.el;
    if (!el) return;
    const dt = Math.min(64, Math.max(1, now - this.last));
    this.last = now;
    // (the far it can go is read on every frame: the room below the writing can grow while the glide is on its way)
    const goal = Math.max(0, Math.min(this.target, el.scrollHeight - el.clientHeight));
    const k = 1 - Math.exp(-dt / FEED_TAU);
    const cur = el.scrollTop;
    const next = cur + (goal - cur) * k;
    el.scrollTop = Math.abs(goal - next) < STILL ? goal : next;
    // Some engines quantize scrollTop. Keep the final sub-pixel steps from stalling the glide.
    if (el.scrollTop === cur && Math.abs(goal - cur) > STILL) {
      el.scrollTop = cur + Math.sign(goal - cur) * Math.min(1, Math.abs(goal - cur));
    }
    if (Math.abs(goal - el.scrollTop) > STILL) this.raf = requestAnimationFrame(this.step);
  };
}
