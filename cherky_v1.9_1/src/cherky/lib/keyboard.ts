// A phone's own keyboard: where it begins, and how much of the screen it covers. There is one way to ask, used by everything that has to
// keep a card clear of it. Two sources are read, and the higher edge wins:
//   · the visual viewport — what Safari on an iPhone and Chrome on Android shrink when the keyboard comes up;
//   · the VirtualKeyboard API (Chrome / Android, and the app's web view) — its own rectangle, when the page asked to be overlaid.
// A change of the visible page smaller than KB_MIN is the browser's own bars (the address bar sliding away …), not a keyboard.

/** how tall a keyboard has to be (px) to count */
const KB_MIN = 110;

type VirtualKeyboard = { boundingRect: { top: number; height: number } };
const virtualKeyboard = (): VirtualKeyboard | undefined =>
  typeof navigator === "undefined" ? undefined : (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard;

/** where the keyboard begins, in page pixels from the top of the screen — the bottom of the screen when there is no keyboard */
export function keyboardTop(): number {
  if (typeof window === "undefined") return 0;
  let top = window.innerHeight;
  const vv = window.visualViewport;
  // (a page that has been pinch-zoomed has a visual viewport that is smaller for that reason: it says nothing about a keyboard)
  if (vv && !(vv.scale > 1.05)) {
    const bottom = vv.offsetTop + vv.height;
    if (window.innerHeight - bottom > KB_MIN) top = Math.min(top, bottom);
  }
  const r = virtualKeyboard()?.boundingRect;
  if (r && r.height > KB_MIN) top = Math.min(top, r.top);
  return top;
}

/** how much of the screen the keyboard covers (0 = none) */
export const keyboardHeight = (): number => (typeof window === "undefined" ? 0 : Math.max(0, window.innerHeight - keyboardTop()));

/** the least a keyboard has to cover (px) to count for the page's button bar — a short keyboard, or only the bar of suggestions over a hardware keyboard, hides a button just as well */
const INSET_MIN = 24;

/**
 * How much of the bottom of a fixed layer — `layerHeight` is its height, the page's own — the on-screen keyboard covers (px; 0 = none).
 * This is what a button bar fixed to the bottom of that layer has to be lifted by to stand over the keyboard.
 *   · The keyboard covers the layer when the browser shrinks only the VISUAL viewport (Chrome on Android, Safari on an iPhone): the
 *     covered part is what lies under the visual viewport — counted from its offset, because Safari also scrolls it.
 *   · Where the browser resizes the layer itself (a web view that resizes with the keyboard), nothing is covered: a fixed bar is
 *     already over the keyboard, and lifting it again would put it too high.
 *   · The VirtualKeyboard API, when the page asked to be overlaid, reports its own rectangle.
 */
export function keyboardInset(layerHeight: number = typeof window === "undefined" ? 0 : window.innerHeight): number {
  if (typeof window === "undefined") return 0;
  let inset = 0;
  const vv = window.visualViewport;
  // (a page that has been pinch-zoomed has a visual viewport that is smaller for that reason: it says nothing about a keyboard)
  if (vv && !(vv.scale > 1.05)) inset = layerHeight - (vv.offsetTop + vv.height);
  const r = virtualKeyboard()?.boundingRect;
  if (r && r.height > 0) inset = Math.max(inset, layerHeight - r.top);
  return inset >= INSET_MIN ? Math.round(inset) : 0;
}
