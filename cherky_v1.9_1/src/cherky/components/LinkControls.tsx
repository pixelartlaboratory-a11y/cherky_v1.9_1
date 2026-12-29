import type React from "react";
import type { Engine } from "../lib/engine";
import { haptic } from "../lib/haptics";
import { t } from "../lib/i18n";
import type { LinkHandle } from "../lib/links";
import { CARD_COLORS, COLORS, contrastWith } from "../lib/theme";
import ColorWheel from "./ColorWheel";

interface Props {
  engine: Engine;
  onChange: () => void;
  /**
   * The floating "new card" button of an arrow that was let go on empty board was tapped: the app makes the card (the engine does the
   * linking) and, on a phone, opens it for writing — the same way every other new card is made. Returns nothing; it re-renders itself.
   */
  onNewCard?: () => void;
  /** for world-space dots */
  view?: { zoom: number; panX: number; panY: number };
}

const sw = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

/**
 * Everything of the linking that is touched:
 *
 *  · the four DOTS — one in the middle of each edge of the card / group that has just been tapped, the same size as the small colour
 *    circles. Each is ONE plain circle in the colour of the selection line round that card (gold on a dark card, clay on any other). A
 *    finger put on a dot and moved pulls an arrow out of it. Over another card / group the dot of its NEAREST edge shows, in that card's
 *    own selection colour: the arrow snaps to it, and letting go there joins the two.
 *  · the BUTTON BAR of a line that has been tapped: delete · colour · thickness · dashed. It is made like the bar of a card: round buttons filled with
 *    the colour of what they belong to (the line), the colour button a drop, and the colours the very colours of a card — and the colour wheel.
 *
 * Like the round buttons round a card they are `data-ui` — the board's own touch handling leaves them alone — and they are drawn above
 * everything of the board (the lines themselves are the layer UNDER everything: see LinkLayer).
 */
export default function LinkControls({ engine, onChange, onNewCard }: Props) {
  const handles = engine.linkHandles();
  const bar = engine.linkBar();
  const ghost = engine.linkDraftGhost();
  const dark = engine.dark;
  const ground = dark ? "#171719" : "#ffffff";

  const down = (e: React.PointerEvent<HTMLDivElement>, h: LinkHandle) => {
    if (h.kind !== "source" || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!engine.beginLink(h.side, e.clientX, e.clientY)) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    haptic(14);
    onChange();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!engine.linkDrag) return;
    e.stopPropagation();
    engine.moveLink(e.clientX, e.clientY);
    onChange();
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!engine.linkDrag) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (engine.endLink()) haptic(22);
    else if (engine.linkDraft) haptic(10); // (let go on empty board: the arrow stays, with its "new card" button)
    onChange();
  };
  const cancel = () => {
    if (!engine.linkDrag) return;
    engine.cancelLink();
    onChange();
  };

  const label = (k: "trash" | "color" | "width" | "dash", dashed: boolean) =>
    t(k === "trash" ? "Delete link" : k === "color" ? "Change colour" : k === "width" ? "Line thickness" : dashed ? "Solid line" : "Dashed line");

  const current = bar ? engine.links.find((l) => l.id === bar.id)?.color.toUpperCase() : undefined;
  // (the buttons are filled with the colour of the line, and their line and icon are the colour of the palette that stands out best from it)
  const barInk = bar ? contrastWith([bar.fill]) : COLORS.umber;
  const custom = !!current && !CARD_COLORS.includes(current);

  return (
    <>
      {handles.map((h) => {
        const target = h.kind === "target";
        return (
          <div
            key={h.key}
            data-ui
            data-link-dot={h.side}
            aria-label={target ? undefined : t("Pull an arrow to link")}
            onPointerDown={(e) => down(e, h)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onMouseDown={(e) => e.preventDefault()}
            className={`link-dot rounded-full z-[55] ${target ? "is-target" : ""} ${h.live && !target ? "is-live" : ""}`}
            style={{
              left: h.x - h.r,
              top: h.y - h.r,
              width: h.r * 2,
              height: h.r * 2,
              pointerEvents: target ? "none" : "auto",
              // (one circle: the colour of the card's selection line, with a very thin ring of the board's own colour round it — so a dark
              // dot can still be seen on a dark card, and a light one on a light card)
              background: h.color,
              boxShadow: `0 0 0 1px ${ground}, 0 1px 3px rgba(71,68,64,0.32)`,
            }}
          />
        );
      })}

      {/* an arrow let go on EMPTY board stays where it ended, joined to a GHOST of a card: a card-sized box in the colour new cards have, at 30 %
          strength, with the side that faces the arrow on the arrow's tip. It is the button: a tap makes it a real card (with everything a card
          has), and the arrow is joined to it. It goes away at a touch anywhere else on the board — or by itself, when nobody taps it. */}
      {ghost && (
        <button
          type="button"
          data-ui
          data-link-new-card={ghost.side}
          aria-label={t("Create a card here and link it")}
          title={t("Create a card here and link it")}
          onClick={() => {
            haptic(14);
            if (onNewCard) onNewCard();
            else engine.createLinkedCard();
            onChange();
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="hit-pad link-ghost fixed z-[55] block p-0"
          style={{
            left: ghost.x,
            top: ghost.y,
            width: ghost.w,
            height: ghost.h,
            borderRadius: ghost.radius,
            background: ghost.color,
            opacity: ghost.opacity,
            // (a hairline in the board's own ink keeps a pale card colour from vanishing on a pale board — it fades with the ghost)
            boxShadow: `inset 0 0 0 1px ${dark ? "rgba(243,240,232,0.9)" : "rgba(71,68,64,0.9)"}`,
            // (it pops in from the side the arrow comes from)
            transformOrigin: ghost.side === "l" ? "0% 50%" : ghost.side === "r" ? "100% 50%" : ghost.side === "t" ? "50% 0%" : "50% 100%",
          }}
        />
      )}

      {bar?.buttons.map((b) => {
        const ic = Math.max(12, Math.round(b.r * 1.04));
        return (
          <button
            key={b.kind}
            type="button"
            data-ui
            data-link-action={b.kind}
            aria-label={label(b.kind, bar.dashed)}
            aria-pressed={b.kind === "trash" ? undefined : b.on}
            title={label(b.kind, bar.dashed)}
            onClick={() => {
              engine.pressLinkButton(b.kind);
              onChange();
            }}
            onMouseDown={(e) => e.preventDefault()}
            className="hit-pad fixed z-[55] flex items-center justify-center rounded-full"
            style={{
              left: b.x - b.r,
              top: b.y - b.r,
              width: b.r * 2,
              height: b.r * 2,
              background: bar.fill,
              color: barInk,
              borderStyle: "solid",
              // (the same thin line whatever the state: pressing the colour, thickness or dashed button never adds or thickens a border)
              borderWidth: 1.3,
              borderColor: barInk,
            }}
          >
            {b.kind === "trash" && (
              <svg width={ic} height={ic} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" />
              </svg>
            )}
            {b.kind === "color" && (
              /* a drop — the very button of a card */
              <svg width={ic} height={ic} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="M12 3.2c3.5 4.3 5.8 7.4 5.8 10.4a5.8 5.8 0 0 1-11.6 0c0-3 2.3-6.1 5.8-10.4z" />
              </svg>
            )}
            {b.kind === "width" && (
              /* two lines: the medium one, and the bold one under it — the two thicknesses a tap switches between */
              <svg width={ic} height={ic} viewBox="0 0 24 24" {...sw} aria-hidden>
                <path d="M4.5 9.4h15" strokeWidth="1.9" />
                <path d="M4.5 16.2h15" strokeWidth="3.6" />
              </svg>
            )}
            {b.kind === "dash" && (
              /* a dashed line: dash, dash, dash */
              <svg width={ic} height={ic} viewBox="0 0 24 24" {...sw} strokeWidth="2" aria-hidden>
                <path d="M2.8 12h4M10 12h4M17.2 12h4" />
              </svg>
            )}
          </button>
        );
      })}

      {bar?.swatches.map((s, i) => {
        if (s.color === null) {
          return (
            <ColorWheel
              key="wheel"
              x={s.x}
              y={s.y}
              r={s.r}
              on={engine.vividOpen || custom}
              neutral={engine.vividOpen}
              ground={ground}
              label={t(engine.vividOpen ? "Back to the usual colours" : "Bright colours")}
              onPress={() => {
                engine.pressLinkWheel();
                onChange();
              }}
            />
          );
        }
        const raw = s.color;
        // (exactly the circles of a card: the colour as it is, a thin line inside, a ring of the page's colour — heavier on the chosen one)
        return (
          <button
            key={`${raw}${i}`}
            type="button"
            data-ui
            aria-label={t("Colour {color}", { color: raw })}
            onClick={() => {
              engine.setLinkColor(bar.id, raw);
              onChange();
            }}
            onMouseDown={(e) => e.preventDefault()}
            className="hit-pad fixed z-[55] rounded-full"
            style={{
              left: s.x - s.r,
              top: s.y - s.r,
              width: s.r * 2,
              height: s.r * 2,
              background: raw,
              boxShadow: `inset 0 0 0 1px rgba(71,68,64,0.35), 0 0 0 ${current === raw ? 3 : 2}px ${ground}`,
            }}
          />
        );
      })}
    </>
  );
}
