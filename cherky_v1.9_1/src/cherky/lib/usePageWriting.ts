import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PageData } from "./markdown";
import { caretLineTop, feedTarget, Glide, setMirrorText } from "./pageFeed";

type FeedReason = "input" | "caret" | "viewport";

interface Options {
  pageId: string;
  page: PageData | null;
  areaRef: RefObject<HTMLTextAreaElement | null>;
  mirrorRef: RefObject<HTMLDivElement | null>;
  onDismissControls: () => void;
}

export interface PagePosition {
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
  top: number;
  left: number;
}

const BOTTOM_ROOM = 12;

export function usePageWriting({ pageId, page, areaRef, mirrorRef, onDismissControls }: Options) {
  const [caretPosition, setCaretPosition] = useState(page?.text.length ?? 0);
  const [bottomRoom, setBottomRoom] = useState(BOTTOM_ROOM);
  const latest = useRef({ page, onDismissControls, bottomRoom });
  latest.current = { page, onDismissControls, bottomRoom };
  const glide = useRef<Glide | null>(null);
  const frame = useRef(0);
  const pending = useRef<FeedReason | null>(null);
  const editing = useRef(false);
  const selection = useRef({ start: -1, end: -1 });
  const uiPosition = useRef<(PagePosition & { until: number }) | null>(null);

  const capture = (): PagePosition | null => {
    const ta = areaRef.current;
    return ta ? { start: ta.selectionStart, end: ta.selectionEnd, direction: ta.selectionDirection, top: ta.scrollTop, left: ta.scrollLeft } : null;
  };

  const stop = () => {
    glide.current?.stop();
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pending.current = null;
  };

  const pause = () => {
    stop();
    editing.current = false;
  };

  const resume = () => {
    editing.current = true;
    uiPosition.current = null;
  };

  const restoreUiScroll = () => {
    const ta = areaRef.current;
    const position = uiPosition.current;
    if (!ta || !position || performance.now() > position.until) return;
    ta.scrollTop = position.top;
    ta.scrollLeft = position.left;
  };

  const feed = () => {
    frame.current = 0;
    const reason = pending.current;
    pending.current = null;
    const ta = areaRef.current;
    const mirror = mirrorRef.current;
    const current = latest.current;
    if (!reason || !editing.current || !ta || !mirror || !current.page || document.activeElement !== ta) return;

    const css = getComputedStyle(ta);
    const lineH = parseFloat(css.lineHeight) || current.page.fontSize * 1.7;
    const paddingTop = parseFloat(css.paddingTop) || 0;
    mirror.style.width = `${ta.clientWidth - (parseFloat(css.paddingLeft) || 0) - (parseFloat(css.paddingRight) || 0)}px`;
    setMirrorText(mirror, ta.value);
    const at = ta.selectionDirection === "backward" ? ta.selectionStart : ta.selectionEnd;
    const lineTop = caretLineTop(mirror, at, lineH, paddingTop);
    if (lineTop === null) return;

    const below = Math.max(0, paddingTop + mirror.offsetHeight - lineTop - lineH);
    const wantedRoom = Math.max(BOTTOM_ROOM, ta.clientHeight * 0.5 - below);
    const more = Math.max(0, wantedRoom - current.bottomRoom);
    if (more > 1) setBottomRoom(wantedRoom);
    const topInset = parseFloat(getComputedStyle(document.querySelector("[data-page-frame]") ?? ta).height) || 0;
    const target = feedTarget({
      lineTop,
      lineH,
      viewH: ta.clientHeight,
      scrollTop: ta.scrollTop,
      maxScroll: Math.max(0, ta.scrollHeight - ta.clientHeight + more),
      topInset: Math.min(topInset + 8, ta.clientHeight / 3),
      writing: true,
    });
    if (target !== null) {
      glide.current ??= new Glide();
      glide.current.to(ta, target);
    }
  };

  const feedRef = useRef(feed);
  feedRef.current = feed;

  const requestFeed = (reason: FeedReason) => {
    if (!editing.current) return;
    pending.current = reason;
    if (!frame.current) frame.current = requestAnimationFrame(() => feedRef.current());
  };

  const syncSelection = () => {
    const ta = areaRef.current;
    if (!ta || document.activeElement !== ta) return;
    const changed = selection.current.start !== ta.selectionStart || selection.current.end !== ta.selectionEnd;
    selection.current = { start: ta.selectionStart, end: ta.selectionEnd };
    setCaretPosition(ta.selectionDirection === "backward" ? ta.selectionStart : ta.selectionEnd);
    if (changed && editing.current) requestFeed("caret");
    else if (!editing.current) restoreUiScroll();
  };

  const onInput = () => {
    resume();
    syncSelection();
    requestFeed("input");
    latest.current.onDismissControls();
  };

  const handlers = useRef({ requestFeed, syncSelection, capture, stop, pause, resume, restoreUiScroll });
  handlers.current = { requestFeed, syncSelection, capture, stop, pause, resume, restoreUiScroll };

  useLayoutEffect(() => {
    handlers.current.pause();
    uiPosition.current = null;
    selection.current = { start: -1, end: -1 };
    setBottomRoom(BOTTOM_ROOM);
    setCaretPosition(latest.current.page?.text.length ?? 0);
  }, [pageId]);

  useLayoutEffect(() => {
    if (!editing.current) handlers.current.restoreUiScroll();
  }, [page?.text, page?.fontSize]);

  useLayoutEffect(() => {
    const ta = areaRef.current;
    if (!ta) return;
    const restorations = new Set<number>();
    const restoreAfterFocus = () => {
      handlers.current.restoreUiScroll();
      queueMicrotask(() => handlers.current.restoreUiScroll());
      const id = requestAnimationFrame(() => {
        restorations.delete(id);
        handlers.current.restoreUiScroll();
      });
      restorations.add(id);
    };

    const pointer = (e: PointerEvent) => {
      handlers.current.stop();
      const el = e.target as Element | null;
      if (!el?.closest("[data-page-controls]")) latest.current.onDismissControls();
      if (e.target === ta) {
        handlers.current.resume();
        return;
      }
      handlers.current.pause();
      const position = handlers.current.capture();
      uiPosition.current = position ? { ...position, until: performance.now() + 900 } : null;
      // Buttons keep the keyboard without refocusing an off-screen caret.
      if (document.activeElement === ta && el?.closest("button, [role='slider']") && e.cancelable) e.preventDefault();
    };

    const click = (e: Event) => {
      if (e.target === ta) return;
      handlers.current.pause();
      if (!uiPosition.current) {
        const position = handlers.current.capture();
        uiPosition.current = position ? { ...position, until: performance.now() + 900 } : null;
      }
    };

    const key = (e: KeyboardEvent) => {
      if (e.target !== ta || ["Tab", "Escape", "PageUp", "PageDown"].includes(e.key)) {
        handlers.current.pause();
        const position = handlers.current.capture();
        uiPosition.current = position ? { ...position, until: performance.now() + 900 } : null;
        return;
      }
      handlers.current.resume();
    };

    const focus = (e: FocusEvent) => {
      if (e.target === ta) {
        if (editing.current) handlers.current.requestFeed("caret");
        else restoreAfterFocus();
      }
    };

    const reading = () => {
      uiPosition.current = null;
      handlers.current.pause();
      latest.current.onDismissControls();
    };
    const scroll = () => latest.current.onDismissControls();
    const select = () => handlers.current.syncSelection();
    const go = (e: Event) => {
      const mirror = mirrorRef.current;
      const pos = Number((e as CustomEvent).detail);
      if (!mirror || !Number.isFinite(pos)) return;
      reading();
      const at = Math.max(0, Math.min(ta.value.length, pos));
      setMirrorText(mirror, ta.value);
      const css = getComputedStyle(ta);
      mirror.style.width = `${ta.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)}px`;
      const lineTop = caretLineTop(mirror, at, parseFloat(css.lineHeight), parseFloat(css.paddingTop));
      ta.setSelectionRange(at, at);
      ta.scrollTop = Math.max(0, (lineTop ?? 0) - ta.clientHeight / 3);
      setCaretPosition(at);
    };

    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("selectionchange", select);
    document.addEventListener("focusin", focus, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("wheel", reading, { passive: true, capture: true });
    ta.addEventListener("touchmove", reading, { passive: true });
    ta.addEventListener("select", select);
    window.addEventListener("cherky:page-go", go);
    const observer = new ResizeObserver(() => handlers.current.requestFeed("viewport"));
    observer.observe(ta);

    return () => {
      handlers.current.stop();
      restorations.forEach(cancelAnimationFrame);
      observer.disconnect();
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("selectionchange", select);
      document.removeEventListener("focusin", focus, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("wheel", reading, true);
      ta.removeEventListener("touchmove", reading);
      ta.removeEventListener("select", select);
      window.removeEventListener("cherky:page-go", go);
    };
  }, [areaRef, mirrorRef]);

  const restore = (position: PagePosition, focus: boolean) => {
    pause();
    const ta = areaRef.current;
    if (!ta) return;
    uiPosition.current = { ...position, until: performance.now() + 900 };
    if (focus) ta.focus({ preventScroll: true });
    ta.setSelectionRange(position.start, position.end, position.direction);
    restoreUiScroll();
    setCaretPosition(position.end);
  };

  const onViewportResize = () => {
    if (editing.current) requestFeed("viewport");
    else restoreUiScroll();
  };

  return { caretPosition, bottomRoom, capture, restore, pause, onInput, onViewportResize };
}