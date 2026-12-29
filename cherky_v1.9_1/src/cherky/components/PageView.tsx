import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { Engine } from "../lib/engine";
import { CARD_COLORS, COLORS, FONT_SNAPS, MAX_FONT, MIN_FONT, VIVID_COLORS, contrastWith, textColorFor } from "../lib/theme";
import { lineDirection, noteTyping } from "../lib/direction";
import { t, useLang } from "../lib/i18n";
import { metrics, safe, useCompact } from "../lib/ui";
import { usePageViewport } from "../lib/pageViewport";
import { usePageWriting, type PagePosition } from "../lib/usePageWriting";
import { PieSlices } from "./ColorWheel";

interface Props {
  engine: Engine;
  onChange: () => void;
  onCopy: () => void;
  onDelete: () => void;
  controlsHidden: boolean;
  onControlsHiddenChange: (hidden: boolean, by?: "manual" | "scroll") => void;
  onOpenPanel?: () => void;
}

export const pageInk = (color: string) => textColorFor(color);

const PAGE_LINE_HEIGHT = 1.7;
const keepFocus = (e: MouseEvent) => e.preventDefault();
const icon = (children: ReactNode, size: number, strokeWidth = 1.8) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

interface SliderProps {
  value: number;
  ink: string;
  panel: string;
  length: number;
  thickness: number;
  top: string;
  right: string;
  onValue: (value: number) => void;
  onSnap: () => void;
}

function PageFontSlider({ value, ink, panel, length, thickness, top, right, onValue, onSnap }: SliderProps) {
  const box = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const latched = useRef<number | null>(null);
  const inset = 14;
  const track = length - 2 * inset;
  const at = (n: number) => ((n - MIN_FONT) / (MAX_FONT - MIN_FONT)) * track;
  const x = inset + at(value);

  const apply = (clientX: number) => {
    const px = Math.max(0, Math.min(track, clientX - (box.current?.getBoundingClientRect().left ?? 0) - inset));
    const nearest = FONT_SNAPS.reduce((a, b) => Math.abs(at(a) - px) <= Math.abs(at(b) - px) ? a : b);
    const distance = px - at(nearest);
    const snapped = Math.abs(distance) <= 3;
    if (snapped && latched.current !== nearest) onSnap();
    latched.current = snapped ? nearest : null;
    onValue(snapped ? nearest : MIN_FONT + (px / track) * (MAX_FONT - MIN_FONT));
  };

  return (
    <div
      ref={box}
      data-ui
      data-page-font
      role="slider"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label={t("Text size")}
      aria-valuemin={MIN_FONT}
      aria-valuemax={MAX_FONT}
      aria-valuenow={Math.round(value)}
      aria-valuetext={`${Math.round(value)}px`}
      className="page-pop-in absolute touch-none select-none rounded-full"
      style={{ right, top, width: length, height: thickness, border: `1.5px solid ${ink}`, background: panel, color: ink, cursor: "ew-resize", zIndex: 5 }}
      onMouseDown={keepFocus}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = e.pointerId;
        apply(e.clientX);
      }}
      onPointerMove={(e) => { if (pointer.current === e.pointerId) apply(e.clientX); }}
      onPointerUp={() => { pointer.current = null; latched.current = null; }}
      onPointerCancel={() => { pointer.current = null; latched.current = null; }}
      onLostPointerCapture={() => { pointer.current = null; }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 3 : 1;
        const next = e.key === "Home" ? MIN_FONT : e.key === "End" ? MAX_FONT : ["ArrowRight", "ArrowUp"].includes(e.key) ? value + step : ["ArrowLeft", "ArrowDown"].includes(e.key) ? value - step : null;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        onValue(Math.min(MAX_FONT, Math.max(MIN_FONT, next)));
      }}
    >
      <span aria-hidden className="pointer-events-none absolute rounded-full" style={{ left: inset, top: "50%", marginTop: -1, width: track, height: 2, background: ink, opacity: 0.22 }} />
      <span aria-hidden className="pointer-events-none absolute rounded-full" style={{ left: inset, top: "50%", marginTop: -1, width: at(value), height: 2, background: ink, opacity: 0.8 }} />
      {FONT_SNAPS.map((n) => (
        <span key={n} aria-hidden className="pointer-events-none absolute rounded-full" style={{ left: inset + at(n) - 2.5, top: "50%", marginTop: -2.5, width: 5, height: 5, background: ink, boxShadow: `0 0 0 2px ${panel}`, opacity: n <= value ? 1 : 0.5 }} />
      ))}
      <span aria-hidden className="pointer-events-none absolute rounded-full" style={{ left: x - 8, top: "50%", marginTop: -8, width: 16, height: 16, background: ink, boxShadow: `0 0 0 3px ${panel}` }} />
    </div>
  );
}

export default function PageView({ engine, onChange, onCopy, onDelete, controlsHidden, onControlsHiddenChange, onOpenPanel }: Props) {
  useLang();
  const compact = useCompact();
  const u = metrics(compact);
  const sa = safe(u.edge);
  const page = engine.page;
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [barOpen, setBarOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const [bright, setBright] = useState(false);
  const [sizing, setSizing] = useState(false);
  const hiddenFocus = useRef(false);
  const revealPosition = useRef<PagePosition | null>(null);
  const swipe = useRef<{ x: number; y: number; time: number } | null>(null);

  const closeMenu = useCallback(() => {
    setBarOpen(false);
    setAsking(false);
    setPicking(false);
    setSizing(false);
  }, []);

  const writing = usePageWriting({ pageId: engine.boardId, page, areaRef, mirrorRef, onDismissControls: closeMenu });
  const { width: viewportWidth } = usePageViewport(writing.onViewportResize);

  useEffect(() => { if (controlsHidden) closeMenu(); }, [controlsHidden, closeMenu]);

  useEffect(() => {
    if (!barOpen) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeMenu();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [barOpen, closeMenu]);

  const reveal = () => {
    const position = revealPosition.current ?? writing.capture();
    onControlsHiddenChange(false, "manual");
    if (position) writing.restore(position, hiddenFocus.current);
    revealPosition.current = null;
    hiddenFocus.current = false;
  };

  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  useEffect(() => {
    if (!controlsHidden) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      revealRef.current();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [controlsHidden]);

  if (!page) return null;

  const fill = page.color;
  const ink = pageInk(fill);
  const appInk = engine.dark ? COLORS.card : COLORS.umber;
  const panel = engine.dark ? "#26262a" : "#ffffff";
  const barInk = contrastWith([fill]);
  const dir = lineDirection(page.text, writing.caretPosition);
  const btn = u.btn;
  const ic = compact ? 18 : 20;
  const toggleTop = `calc(${sa.top} + ${3 * (btn + u.gap)}px)`;
  const barRight = `calc(${sa.right} + ${btn + u.gap}px)`;
  const popTop = `calc(${toggleTop} + ${btn + 12}px)`;
  const availableWidth = viewportWidth - 2 * u.edge - btn - u.gap;
  const palette = bright ? VIVID_COLORS : CARD_COLORS;
  const colourGap = compact ? 10 : 12;
  const swatch = Math.min(compact ? 26 : 30, (availableWidth - palette.length * colourGap) / (palette.length + 1));
  const textTop = "env(safe-area-inset-top)";
  const overTop = `max(0px, calc(${sa.top} - env(safe-area-inset-top)))`;
  const headerH = `calc(${overTop} + ${2 * btn + u.gap + 10}px)`;
  const textPadTop = `calc(${headerH} + ${4 + 3 * page.fontSize * PAGE_LINE_HEIGHT}px)`;
  const side = `max(${compact ? 22 : 32}px, env(safe-area-inset-left))`;
  const sideR = `max(${compact ? 22 : 32}px, env(safe-area-inset-right))`;
  const ring: CSSProperties = { width: btn, height: btn, background: panel, color: appInk, border: `1.5px solid ${appInk}` };
  const bt = "page-round flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95";
  const textStyle: CSSProperties = { fontSize: page.fontSize, lineHeight: PAGE_LINE_HEIGHT, textAlign: "start", unicodeBidi: "plaintext", fontFamily: '"Inter", "Estedad", ui-sans-serif, system-ui, sans-serif' };
  const rootStyle = { background: fill, color: ink, top: "var(--vv-top, 0px)", height: "var(--page-vh, 100dvh)", "--page-sel": ink === COLORS.ink ? "rgba(23,23,25,0.2)" : "rgba(216,213,204,0.3)" } as CSSProperties;

  return (
    <div
      data-ui
      data-page
      data-page-dir={dir}
      data-controls-hidden={controlsHidden}
      className="fixed inset-x-0 z-[40]"
      style={rootStyle}
      onPointerDownCapture={(e) => {
        if (!controlsHidden) return;
        revealPosition.current = writing.capture();
        if (e.pointerType === "mouse") e.preventDefault();
      }}
      onPointerCancelCapture={() => { revealPosition.current = null; }}
      onMouseDownCapture={(e) => { if (controlsHidden) e.preventDefault(); }}
      onClickCapture={(e) => {
        if (!controlsHidden) return;
        e.preventDefault();
        e.stopPropagation();
        reveal();
      }}
      onTouchStart={(e) => {
        const target = e.target as Element;
        const ta = areaRef.current;
        if (e.touches.length !== 1 || target.closest("button, [data-page-controls]") || (ta && ta.selectionStart !== ta.selectionEnd)) {
          swipe.current = null;
          return;
        }
        swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, time: performance.now() };
      }}
      onTouchEnd={(e) => {
        const from = swipe.current;
        swipe.current = null;
        if (!from || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - from.x;
        const dy = e.changedTouches[0].clientY - from.y;
        if (dx >= 64 && Math.abs(dy) <= dx * 0.55 && performance.now() - from.time <= 900) {
          writing.pause();
          closeMenu();
          onOpenPanel?.();
        }
      }}
      onTouchCancel={() => { swipe.current = null; }}
      onWheel={(e) => e.stopPropagation()}
    >
      <textarea
        ref={areaRef}
        data-page-text
        aria-label={t("Page")}
        dir={dir}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="sentences"
        value={page.text}
        onChange={(e) => {
          noteTyping(e.nativeEvent);
          engine.setPageText(e.target.value);
          writing.onInput();
          onChange();
        }}
        className="page-text page-in absolute m-0 block resize-none border-0 bg-transparent outline-none"
        style={{ ...textStyle, left: 0, right: 0, top: textTop, bottom: sa.bottom, paddingLeft: side, paddingRight: sideR, paddingTop: textPadTop, paddingBottom: writing.bottomRoom, color: ink, caretColor: ink, overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y", WebkitUserSelect: "text", userSelect: "text", overflowAnchor: "none" }}
      />

      <div
        ref={mirrorRef}
        aria-hidden
        data-page-mirror
        dir={dir}
        style={{ ...textStyle, position: "absolute", left: side, right: sideR, top: textTop, visibility: "hidden", pointerEvents: "none", whiteSpace: "pre-wrap", overflowWrap: "break-word" }}
      >
        {page.text + "\u200b"}
      </div>

      <div
        aria-hidden
        data-page-frame
        data-away={controlsHidden}
        className="pointer-events-none absolute inset-x-0 top-0"
        style={{ height: `calc(${sa.top} + ${btn + u.gap / 2 + 2}px)`, background: fill, zIndex: 2 }}
      />

      <div data-page-controls data-away={controlsHidden} inert={controlsHidden} className="absolute inset-x-0 top-0 h-0">
        <button
          type="button"
          data-ui
          data-page-toggle
          aria-label={t("Page buttons")}
          title={t("Page buttons")}
          aria-expanded={barOpen}
          aria-controls={barOpen ? menuId : undefined}
          onMouseDown={keepFocus}
          onClick={() => {
            if (barOpen) closeMenu();
            else setBarOpen(true);
          }}
          className={`${bt} absolute`}
          style={{ ...ring, right: sa.right, top: toggleTop, background: barOpen ? appInk : panel, color: barOpen ? panel : appInk, zIndex: 5 }}
        >
          {icon(barOpen ? <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /> : <><circle cx="8" cy="8" r="1.7" fill="currentColor" /><circle cx="16" cy="8" r="1.7" fill="currentColor" /><circle cx="8" cy="16" r="1.7" fill="currentColor" /><circle cx="16" cy="16" r="1.7" fill="currentColor" /></>, ic, 2)}
        </button>

        {barOpen && (
          <div
            id={menuId}
            data-ui
            data-page-bar
            role="toolbar"
            aria-label={t("Page")}
            aria-orientation="horizontal"
            dir="ltr"
            className="page-toolbar page-bar-in absolute flex items-center"
            style={{ right: barRight, top: toggleTop, gap: u.gap, height: btn, background: fill, borderRadius: 999, boxShadow: `0 0 0 5px ${fill}`, zIndex: 5 }}
          >
            {asking ? (
              <>
                <button type="button" data-page-action="no" aria-label={t("Cancel")} title={t("Cancel")} onMouseDown={keepFocus} onClick={() => setAsking(false)} className={bt} style={ring}>
                  {icon(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />, ic, 2)}
                </button>
                <button type="button" data-page-action="yes" aria-label={t("Confirm delete")} title={t("Confirm delete")} onMouseDown={keepFocus} onClick={() => { closeMenu(); onDelete(); }} className={bt} style={ring}>
                  {icon(<path d="M5 12.5l4.5 4.5L19 7.5" />, ic, 2)}
                </button>
              </>
            ) : (
              <>
                <button type="button" data-page-action="font" aria-label={t("Text size")} title={t("Text size")} aria-expanded={sizing} onMouseDown={keepFocus} onClick={() => { setPicking(false); setSizing((open) => !open); }} className={bt} style={ring}>
                  {icon(<path d="M5 19.5L12 4.5l7 15M8 14.2h8" />, ic, 2)}
                </button>
                <button type="button" data-page-action="color" aria-label={t("Change colour")} title={t("Change colour")} aria-expanded={picking} onMouseDown={keepFocus} onClick={() => { setSizing(false); setBright(false); setPicking((open) => !open); }} className={bt} style={ring}>
                  {icon(<path d="M12 3.2c3.5 4.3 5.8 7.4 5.8 10.4a5.8 5.8 0 0 1-11.6 0c0-3 2.3-6.1 5.8-10.4z" />, ic)}
                </button>
                <button type="button" data-page-action="copy" aria-label={t("Copy the text")} title={t("Copy the text")} onMouseDown={keepFocus} onClick={() => { closeMenu(); onCopy(); }} className={bt} style={ring}>
                  {icon(<><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3" /><path d="M15.5 8.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v5.5a3 3 0 0 0 3 3h1.5" /></>, ic)}
                </button>
                <button type="button" data-page-action="trash" aria-label={t("Delete")} title={t("Delete")} onMouseDown={keepFocus} onClick={() => { setPicking(false); setSizing(false); setAsking(true); }} className={bt} style={ring}>
                  {icon(<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" />, ic)}
                </button>
              </>
            )}
          </div>
        )}

        {barOpen && asking && (
          <div role="alert" className="page-pop-in absolute text-[12px] font-medium" style={{ right: barRight, top: popTop, maxWidth: availableWidth, color: appInk, zIndex: 5 }}>
            {t("Delete this page?")}
          </div>
        )}

        {barOpen && picking && !asking && (
          <div data-ui data-page-colors role="group" aria-label={t("Change colour")} dir="ltr" className="page-pop-in absolute flex items-center" style={{ right: barRight, top: popTop, gap: colourGap, background: fill, borderRadius: 999, boxShadow: `0 0 0 5px ${fill}`, zIndex: 5 }}>
            {palette.map((color) => (
              <button
                key={`${bright}${color}`}
                type="button"
                data-page-colour={color}
                aria-label={t("Colour {color}", { color })}
                title={t("Colour {color}", { color })}
                aria-pressed={fill === color}
                onMouseDown={keepFocus}
                onClick={() => { engine.setPageColor(color); if (!bright) setPicking(false); onChange(); }}
                className="hit-pad relative shrink-0 cursor-pointer rounded-full transition-shadow"
                style={{ position: "relative", width: swatch, height: swatch, background: color, boxShadow: `inset 0 0 0 1px rgba(71,68,64,0.4), 0 0 0 2px ${fill}${fill === color ? `, 0 0 0 4px ${barInk}` : ""}` }}
              />
            ))}
            <button type="button" data-page-wheel aria-label={bright ? t("Back to the usual colours") : t("Bright colours")} title={bright ? t("Back to the usual colours") : t("Bright colours")} aria-pressed={bright} onMouseDown={keepFocus} onClick={() => setBright((on) => !on)} className="hit-pad relative shrink-0 cursor-pointer overflow-hidden rounded-full" style={{ position: "relative", width: swatch, height: swatch, boxShadow: `inset 0 0 0 1px rgba(71,68,64,0.4), 0 0 0 2px ${fill}${bright ? `, 0 0 0 4px ${barInk}` : ""}` }}>
              <PieSlices colors={bright ? CARD_COLORS : VIVID_COLORS} size={swatch} />
            </button>
          </div>
        )}

        {barOpen && sizing && !asking && (
          <PageFontSlider value={page.fontSize} ink={appInk} panel={panel} length={Math.min(240, availableWidth)} thickness={compact ? 30 : 34} top={popTop} right={barRight} onValue={(value) => { engine.setPageFont(value); onChange(); }} onSnap={() => engine.sound?.("snap")} />
        )}
      </div>

      {!controlsHidden && (
        <>
          <button
            type="button"
            data-ui
            data-page-top
            aria-label={t("Scroll to top")}
            title={t("Scroll to top")}
            onMouseDown={keepFocus}
            onClick={() => {
              writing.pause();
              areaRef.current?.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
            }}
            className={`${bt} page-in absolute`}
            style={{ ...ring, right: sa.right, bottom: sa.bottom, zIndex: 5 }}
          >
            {icon(<path d="M6 14.5l6-6 6 6" />, ic, 1.9)}
          </button>
          <button
            type="button"
            data-ui
            data-page-action="hide"
            aria-label={t("Hide controls")}
            title={t("Hide controls")}
            onMouseDown={keepFocus}
            onClick={() => {
              closeMenu();
              writing.pause();
              hiddenFocus.current = document.activeElement === areaRef.current;
              const active = document.activeElement;
              if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur();
              onControlsHiddenChange(true, "manual");
            }}
            className={`${bt} page-in absolute`}
            style={{ ...ring, right: sa.right, bottom: `calc(${sa.bottom} + ${btn + u.gap}px)`, zIndex: 5 }}
          >
            {icon(<path d="M9.88 9.88a3 3 0 0 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-3 3.88M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M3 3l18 18" />, ic)}
          </button>
        </>
      )}

      {controlsHidden && <button type="button" data-page-reveal aria-label={t("Show controls")} className="sr-only" onClick={reveal} />}
    </div>
  );
}