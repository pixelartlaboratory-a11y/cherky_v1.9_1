import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { Engine } from "../lib/engine";
import { CARD_COLORS, COLORS, VIVID_COLORS, withAlpha } from "../lib/theme";
import { LANG_NAMES, cycleLang, t, useLang } from "../lib/i18n";
import { isSoundOn, onSoundChange, toggleSound } from "../lib/sound";
import { metrics, safe, useCompact } from "../lib/ui";
import { PieSlices } from "./ColorWheel";
import LanguageIcon from "./LanguageIcon";
import ThemeIcon from "./ThemeIcon";

/** how long Settings stays open when nothing is touched (ms) — a whole minute, so it is never shut under a hand that paused to think */
const IDLE_MS = 60_000;
/** the room between two rows of the drop-down (px): enough that each button stands on its own */
const ROW_GAP = 16;
/** the room added between the round buttons at the top (the dark / light button and the gear) (px) */
const BTN_GAP = 6;
/** the room between the round buttons' row and the search bar under it (px) — the `mt-6` of the panel. The first row of the drop-down sits
 *  exactly where the search bar is; this is only where it is put until the search bar has been measured (the very first frame). */
const FIELD_GAP = 24;
/** how long the tick stays on the Reset row after it has been used (ms) */
const DONE_MS = 1800;

const GEAR = (
  <>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </>
);

/** a folder: Manage folders */
const FOLDER = (
  <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
);

/** a drop: the colour button (the very drop of the button bar of a card) */
const DROP_PATH = "M12 3.2c3.5 4.3 5.8 7.4 5.8 10.4a5.8 5.8 0 0 1-11.6 0c0-3 2.3-6.1 5.8-10.4z";

/** a circular arrow turning back: Reset */
const RESET = (
  <>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </>
);

/** a tick: the settings have been put back */
const TICK = <path d="M5 12.5l4.5 4.5L19 7.5" />;

const svg = (children: ReactNode, w = 20) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

/** one row of the drop-down */
interface RowSpec {
  key: string;
  /** the words in the row */
  label: string;
  /** what a screen reader says, when it is more than the words */
  aria?: string;
  /** the picture at the right end of the row (on a switch row it is the circle that is ticked when the switch is on) */
  icon: ReactNode;
  onClick: () => void;
  /** a switch row: on or off (rows without it are plain buttons) */
  checked?: boolean;
  /** the row opens something under itself */
  expanded?: boolean;
  /** the row has just done its work (Reset) */
  done?: boolean;
}

/** The "switch" of a switch row: a plain circle as wide as the icons of the rows above it (they are drawn 18 px wide) and standing in the
 *  very same 24 px box as they do, so it sits exactly under them. Ticked (a filled circle with a tick in the colour of the page) when the
 *  setting is on; empty — just the ring — when it is off. It changes at once: nothing slides, fades or grows. */
function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      data-row-check
      data-on={on ? "true" : "false"}
      className="settings-check flex shrink-0 items-center justify-center rounded-full"
      style={{ width: 18, height: 18, border: "1.5px solid var(--row-ink)", background: on ? "var(--row-ink)" : "transparent", color: "var(--row-knob)" }}
    >
      {on && (
        <svg data-row-tick width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          {TICK}
        </svg>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------------------------------------
 * Settings, in the archive panel, at the right end of the first row:
 *   · the dark / light button — a round button of its own, always there, at the left of the gear
 *   · the gear — it opens a drop-down, a little way under it, of rows that are framed like the search bar: the words at the left,
 *     the icon at the right. Four buttons, a thin line, two switches. The drop-down floats over the panel (which does not move).
 * ---------------------------------------------------------------------------------------------------------------------------- */

interface SettingsProps {
  engine: Engine;
  /** the floating page where the storage folder is linked */
  onManageFolders: () => void;
  onChange: () => void;
  /** Keep the menu open, without reacting to input or idling out behind the folder page. */
  suspended?: boolean;
}

export function SettingsMenu({ engine, onManageFolders, onChange, suspended = false }: SettingsProps) {
  const lang = useLang();
  const compact = useCompact();
  const u = metrics(compact);
  const sa = safe(u.edge);
  const [open, setOpen] = useState(false);
  /** the colour row was pressed: the colours a new card can be given are shown under it */
  const [picking, setPicking] = useState(false);
  /** …and it shows the bright colours (the colour wheel was pressed) */
  const [bright, setBright] = useState(false);
  /** Reset has just been used: a tick shows for a moment */
  const [resetDone, setResetDone] = useState(false);
  const soundOn = useSyncExternalStore(onSoundChange, isSoundOn, () => true);
  const dark = engine.dark;
  const ink = dark ? COLORS.card : COLORS.umber;
  const panel = dark ? "#26262a" : "#ffffff";
  const edge = ink;
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  /** the width of the row the buttons sit in: the drop-down is as wide as the search bar under it */
  const [width, setWidth] = useState(0);
  /** where things are, measured while the drop-down is open: `top` is how far the search bar is under the top of the buttons' row (the
   *  first row of the drop-down is put exactly there); `left` / `width` are the panel's — the shade covers the panel and nothing else */
  const [geo, setGeo] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    if (!open || suspended) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [open, suspended]);

  // Every visit starts with the rows, with no colours open and no tick (there is no exit any more, so it is put back at once).
  useEffect(() => {
    if (open) return;
    setPicking(false);
    setBright(false);
    setResetDone(false);
  }, [open]);
  useEffect(() => {
    if (!resetDone) return;
    const id = window.setTimeout(() => setResetDone(false), DONE_MS);
    return () => window.clearTimeout(id);
  }, [resetDone]);

  // the colours are sized to the width of the drop-down (a narrow phone gets smaller circles rather than a row that runs off the panel)
  useLayoutEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    if (!root) return;
    const panelEl = root.closest<HTMLElement>(".archive-panel");
    const field = panelEl?.querySelector<HTMLElement>(".mp-field") ?? null;
    const measure = () => {
      setWidth(root.clientWidth);
      const r = root.getBoundingClientRect();
      const p = panelEl?.getBoundingClientRect();
      const f = field?.getBoundingClientRect();
      const next = {
        // (the search bar's own place; where there is none, just under the round buttons as the panel lays it out)
        top: f ? f.top - r.top : root.offsetHeight + FIELD_GAP,
        // (the panel's own edges; where there is no panel, the whole screen)
        left: p ? p.left : 0,
        width: p ? p.width : window.innerWidth,
      };
      setGeo((g) => (g && g.top === next.top && g.left === next.left && g.width === next.width ? g : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [root, panelEl, field]) if (el) observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [open]);

  // Settings puts itself away when nothing has been touched for IDLE_MS (a full minute now). Every touch, key or wheel turn while it is
  // open starts the count again (a tap on one of the rows that keep it open included), so it never closes under a hand still using it.
  useEffect(() => {
    if (!open || suspended) return;
    let id = window.setTimeout(() => setOpen(false), IDLE_MS);
    const touched = () => {
      window.clearTimeout(id);
      id = window.setTimeout(() => setOpen(false), IDLE_MS);
    };
    const events = ["pointerdown", "touchstart", "keydown", "wheel"] as const;
    for (const e of events) window.addEventListener(e, touched, true);
    return () => {
      window.clearTimeout(id);
      for (const e of events) window.removeEventListener(e, touched, true);
    };
  }, [open, suspended]);

  // A tap anywhere that is not one of the drop-down's own buttons puts it away: the shade catches most of them, but whatever sits above
  // it (the archive's round corner button) — or anything the shade cannot see — is caught here too. The tap is not swallowed, so the
  // thing that was tapped still goes and does its own work afterwards.
  useEffect(() => {
    if (!open || suspended) return;
    const away = (e: Event) => {
      const target = e.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("touchstart", away, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("touchstart", away, true);
    };
  }, [open, suspended]);

  /** a row that does its work and (unless it is told to close the drop-down) leaves it open */
  const act = (fn: () => void, keepOpen = true) => () => {
    setResetDone(false);
    fn();
    onChange();
    if (!keepOpen) setOpen(false);
  };

  /** Back to the first visit's settings — in one tap. Boards, cards and the linked folder are not touched. */
  const doReset = () => {
    engine.resetSettings();
    setResetDone(true);
    setPicking(false);
    setBright(false);
    onChange();
  };

  const colour = engine.defaultColor;
  const rowH = compact ? 44 : 48; // (the height of the search bar)
  const pad = compact ? 16 : 20;
  const ic = 18;
  const big = compact ? 18 : 20;

  const actions: RowSpec[] = [
    { key: "folders", label: t("Manage folders"), icon: svg(FOLDER, ic), onClick: act(onManageFolders) },
    { key: "lang", label: t("App language"), aria: `${t("App language")}: ${LANG_NAMES[lang]}`, icon: <LanguageIcon language={lang} />, onClick: act(cycleLang) },
    {
      // the colour new cards are made in (the drop is filled with the colour that is chosen now — no line round it): the colours open under the row
      key: "colour",
      label: t("Default card colour"),
      icon: (
        <svg width={ic} height={ic} viewBox="0 0 24 24" fill={colour} stroke="none" aria-hidden>
          <path d={DROP_PATH} />
        </svg>
      ),
      expanded: picking,
      onClick: act(() => {
        setPicking((p) => !p);
        setBright(false);
      }),
    },
    { key: "reset", label: t("Reset to defaults"), icon: svg(resetDone ? TICK : RESET, ic), done: resetDone, onClick: doReset },
  ];
  // the two switch rows: in the place of an icon they have a circle as wide as the icons — ticked when on, empty when off
  const switches: RowSpec[] = [
    { key: "sound", label: t("Sound effects"), icon: <Check on={soundOn} />, checked: soundOn, onClick: act(toggleSound) },
    { key: "grid", label: t("Show dot grid"), icon: <Check on={engine.gridOn} />, checked: engine.gridOn, onClick: act(() => engine.toggleGrid()) },
  ];

  const row = (r: RowSpec) => (
    <button
      key={r.key}
      type="button"
      data-setting={r.key}
      role={r.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-label={r.aria ?? r.label}
      aria-checked={r.checked}
      aria-expanded={r.expanded}
      data-done={r.done ? "true" : undefined}
      // (the two switch rows: their frame stays still — no press-in, no transition; only the switch inside moves)
      data-switch-row={r.checked !== undefined ? "true" : undefined}
      onClick={r.onClick}
      className="settings-row"
      style={{ height: rowH, paddingLeft: pad, paddingRight: pad, gap: compact ? 8 : 10, fontSize: compact ? 12.5 : 13 }}
    >
      <span data-row-title className="min-w-0 flex-1 truncate">
        {r.label}
      </span>
      <span data-row-icon className="flex h-6 w-6 shrink-0 items-center justify-center">
        {r.icon}
      </span>
    </button>
  );

  /* the colours a new card can be given: the colours of a card — or, once the wheel has been pressed, the bright ones — then the wheel.
     Exactly the circles of a card's colour bar; the one that is chosen now has a ring round it. A colour of the usual row that is picked
     puts the colours away; the bright ones stay, to be tried one after another. */
  const palette = bright ? VIVID_COLORS : CARD_COLORS;
  const inner = (width || 210) - 3 - 28;
  const sd = Math.max(16, Math.min(u.drop - 4, Math.floor((inner - CARD_COLORS.length * 6) / (CARD_COLORS.length + 1))));
  // (the chosen circle carries a line of the light colour round it — the circles themselves are the only thing drawn there)
  const ring = (chosen: boolean) => (chosen ? "0 0 0 2.5px var(--row-ink)" : "0 0 0 0 transparent");
  const strip = (
    <div
      role="group"
      aria-label={t("Default card colour")}
      data-setting-palette
      className="settings-row settings-strip"
      style={{ height: rowH }}
    >
      {palette.map((c) => (
        <button
          key={`${bright}${c}`}
          type="button"
          data-setting-colour={c}
          role="menuitemradio"
          aria-checked={colour === c}
          aria-label={t("Colour {color}", { color: c })}
          title={t("Colour {color}", { color: c })}
          onClick={() => {
            engine.setDefaultColor(c);
            if (!bright) setPicking(false);
            onChange();
          }}
          className="shrink-0 rounded-full transition-[scale,box-shadow] duration-300 ease-out active:scale-95"
          style={{ width: sd, height: sd, background: c, boxShadow: `inset 0 0 0 1px var(--row-swatch-line), ${ring(colour === c)}` }}
        />
      ))}
      <button
        type="button"
        data-setting-wheel
        aria-pressed={bright}
        aria-label={bright ? t("Back to the usual colours") : t("Bright colours")}
        title={bright ? t("Back to the usual colours") : t("Bright colours")}
        onClick={() => setBright((b) => !b)}
        className="relative shrink-0 overflow-hidden rounded-full transition-[scale,box-shadow] duration-300 ease-out active:scale-95"
        style={{ width: sd, height: sd, boxShadow: `inset 0 0 0 1px var(--row-swatch-line), ${ring(bright || !CARD_COLORS.includes(colour))}` }}
      >
        <PieSlices colors={bright ? CARD_COLORS : VIVID_COLORS} size={sd} />
      </button>
    </div>
  );

  // While the drop-down is open its buttons carry no fill of their own: they are drawn as lines over the blurred shade behind them — in
  // the app's DARK colour on the light page (the shade there is a pale veil), and in the pale card colour on the dark page (the shade
  // there is a deep one). So the words, the icons, the frames — the gear / cross and the dark / light button too — and the thin line
  // between the buttons and the switches always stand out. A breath of the same colour, never a solid one, is the hover.
  const fg = dark ? COLORS.card : COLORS.ink;
  /** where the first row is: on the search bar (measured), or — for the first frame, before it has been — where the panel lays it out */
  const dropTop = geo ? geo.top : u.btn + FIELD_GAP;
  const vars = {
    "--row-ink": fg,
    "--row-bg": "transparent",
    "--row-hover": withAlpha(fg, dark ? 0.14 : 0.07),
    "--row-line": withAlpha(fg, 0.5),
    // (the knob of a lit switch is the colour of the page, so that it shows on the track)
    "--row-knob": dark ? COLORS.ink : COLORS.white,
    "--row-swatch-line": dark ? "rgba(216,213,204,0.35)" : "rgba(71,68,64,0.35)",
  } as CSSProperties;

  return (
    // (`data-settings-open`: the page this sits in leaves the Esc key to the drop-down while it is open)
    <div ref={rootRef} data-ui data-settings-open={open} dir="ltr" className="relative z-50 flex w-full shrink-0 items-center justify-end" style={{ height: u.btn, gap: u.gap + BTN_GAP }}>
      {/* A blurred shade over the PANEL — its width, top to bottom, and nothing more — so the rows stand out: on the dark page it is deeper
          and darker, on the light page it is a paler, lighter veil. The rest of the page is left as it is: not dimmed, not blurred. It is
          under the buttons and the rows (they are z-[1]) and over the panel. It is simply there, and simply gone. It draws only; a tap
          goes through it to the catcher below. */}
      {open && (
        <div
          data-settings-scrim
          aria-hidden="true"
          className="settings-scrim pointer-events-none fixed bottom-0 top-0 z-0"
          style={geo ? { left: geo.left, width: geo.width } : { left: 0, right: 0 }}
        />
      )}
      {/* The catcher: as big as the screen and not to be seen (no colour, no blur) — a tap anywhere that is not one of the drop-down's own
          buttons puts the drop-down away, and only that: the tap goes no further (so it does not also shut the panel, or touch the board). */}
      {open && (
        <div
          data-settings-catcher
          aria-hidden="true"
          className="settings-catcher fixed inset-0 z-0"
          onClick={(e) => { e.stopPropagation(); setOpen(false); }}
        />
      )}

      {/* the dark / light button: a round button of its own, with no words, beside the gear (it is not one of the rows) */}
      <button
        type="button"
        data-setting="theme"
        aria-label={dark ? t("Light mode") : t("Dark mode")}
        onClick={() => {
          setResetDone(false);
          engine.toggleDark();
          onChange();
        }}
        className="settings-round relative z-[1] flex shrink-0 items-center justify-center rounded-full active:scale-95"
        style={{
          width: u.btn,
          height: u.btn,
          // (while the drop-down is open it loses its fill too, and is drawn as a line in the same colour as the rows under it: the app's
          //  dark colour on the light page, the pale card colour on the dark one. It stays exactly where it was.)
          background: open ? "transparent" : dark ? COLORS.card : panel,
          color: open ? fg : dark ? COLORS.ink : ink,
          border: `1.5px solid ${open ? fg : edge}`,
        }}
      >
        <ThemeIcon dark={dark} size={big} />
      </button>

      <button
        type="button"
        data-setting="gear"
        aria-label={t("Settings")}
        title={t("Settings")}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="settings-round relative z-[1] flex shrink-0 items-center justify-center rounded-full active:scale-95"
        style={{
          width: u.btn,
          height: u.btn,
          background: open ? "transparent" : panel,
          color: open ? fg : ink,
          border: `1.5px solid ${open ? fg : edge}`,
        }}
      >
        {/* (the gear and the cross are one another's other face: the key makes it a fresh element, so it is put in at once) */}
        <span key={open ? "cross" : "gear"} className="flex items-center justify-center">
          {open ? svg(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />, big) : svg(GEAR, big)}
        </span>
      </button>

      {open && (
        // (the first row sits exactly where the search bar is — same place, same width — and the others follow it down, ROW_GAP apart; it
        //  floats — the panel under it does not move)
        <div
          id={menuId}
          role="menu"
          aria-label={t("Settings")}
          data-settings-menu
          dir="ltr"
          className="settings-menu no-scrollbar absolute left-0 right-0 z-[1] flex flex-col overflow-y-auto overscroll-contain"
          style={{
            ...vars,
            top: dropTop,
            gap: ROW_GAP,
            maxHeight: `calc(100dvh - ${dropTop}px - ${sa.top} - 16px)`,
          }}
        >
          {actions.map((r) => (
            <Fragment key={r.key}>
              {row(r)}
              {r.key === "colour" && picking && strip}
            </Fragment>
          ))}
          {/* the thin line between the buttons and the switches */}
          <div role="separator" data-settings-divider className="settings-divider" />
          {switches.map((r) => row(r))}
          {/* (said aloud, not shown: the tick on the Reset row is the sight of it) */}
          <span role="status" className="sr-only">
            {resetDone ? t("Settings reset") : ""}
          </span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------------------
 * The round buttons of the corners — on a board and on a page alike:
 *   · top right: "Search in text" (not working yet — it is there, and does nothing), under it the "+" (a new board), under that Undo
 * ---------------------------------------------------------------------------------------------------------------------------- */

interface Props {
  engine: Engine;
  /** take the board (or the page) back by one change */
  onUndo: () => void;
  /** the "+" under the search button: a new board is made, its title ready to be written */
  onNewBoard?: () => void;
  onChange: () => void;
}

export default function ControlMenu({ engine, onUndo, onNewBoard, onChange }: Props) {
  const u = metrics(useCompact());
  const sa = safe(u.edge);
  const dark = engine.dark;
  const ink = dark ? COLORS.card : COLORS.umber;
  const big = u.btn < 40 ? 18 : 20;
  const can = engine.canUndo;
  const round: CSSProperties = {
    width: u.btn,
    height: u.btn,
    background: dark ? "#26262a" : "#ffffff",
    color: ink,
    border: `1.5px solid ${ink}`,
  };

  // (on a page the browser may pan the visual viewport to keep the caret in sight above the keyboard: the page publishes how far, and
  //  the buttons stay where they were on the screen — on a board the variable is not set and this is 0)
  const top = `calc(${sa.top} + var(--vv-top, 0px))`;

  return (
    <>
      {/* The column at the top right: "Search in text", then "+", then Undo — one under the other, the same round buttons */}
      <div data-ui className="fixed z-50 flex flex-col items-center" style={{ right: sa.right, top, width: u.btn, gap: u.gap }}>
        {/* "Search in text": it looks and answers like any other button, but it does nothing yet */}
        <button
          type="button"
          data-search-text
          aria-label={t("Search in text")}
          title={t("Search in text")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            /* not working yet */
          }}
          className="relative flex shrink-0 items-center justify-center rounded-full transition-transform active:scale-95"
          style={round}
        >
          {svg(
            <>
              <circle cx="10.5" cy="10.5" r="6" />
              <path d="M15 15l5.5 5.5" />
            </>,
            big,
          )}
        </button>
        {/* the "+": always here, under the search button — whichever the open thing is, a board or a page */}
        {onNewBoard && (
          <button
            type="button"
            data-new-board
            aria-label={t("New board")}
            title={t("New board")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { onNewBoard(); onChange(); }}
            className="flex shrink-0 items-center justify-center rounded-full transition-transform active:scale-95"
            style={round}
          >
            <svg width={big - 2} height={big - 2} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <line x1="12" y1="6.5" x2="12" y2="17.5" />
              <line x1="6.5" y1="12" x2="17.5" y2="12" />
            </svg>
          </button>
        )}
        {/* Undo: right under the "+" */}
        <button
          type="button"
          data-undo
          aria-label={t("Undo")}
          title={t("Undo")}
          disabled={!can}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { onUndo(); onChange(); }}
          className="relative flex shrink-0 items-center justify-center rounded-full transition-[transform,opacity] active:scale-95"
          style={{ ...round, opacity: can ? 1 : 0.38 }}
        >
          {svg(<path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />, big)}
        </button>
      </div>
    </>
  );
}
