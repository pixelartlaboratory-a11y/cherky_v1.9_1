import { useEffect, useRef, useState } from "react";
import type { Engine } from "../lib/engine";
import { linkFolder, loadFolderFiles, reconnectFolder, unlinkFolder, useFolder, type FolderResult } from "../lib/folder";
import { dirOf, t, useLang } from "../lib/i18n";
import LanguageButton from "./LanguageButton";
import { useCompact } from "../lib/ui";

/** how long a folder that was just made (or linked) is told about on the page, before the new board comes (ms) */
const TELL_MS = 1300;

interface Props {
  engine: Engine;
  /** Return to the settings menu or panel that opened this page. */
  onClose: () => void;
  /** "Skip for now": the person chose to write without a folder (the archive panel follows that choice), so the page goes away too */
  onSkip: () => void;
  /** a folder was selected or created: the person goes straight into a new board */
  onChosen: () => void;
  /** Only onboarding shows a language switch; later visits show the back/undo arrow. */
  showLanguage?: boolean;
  dismissOnBackground?: boolean;
  backLabel?: string;
}

/**
 * The page where the storage folder is linked — a whole page, in the style the main menu had: "cherky" and its slogan on top, then one
 * narrow column in the middle. It comes up the very first time the app is opened, and again from "Manage folders" in Settings.
 *   · "Create a new folder"      opens the device's own folder chooser, where a folder can be made (boards are saved there as plain .md files)
 *   · "Link an existing folder"  links a folder that already holds boards (they are loaded)
 *   · "Skip for now"             goes to the board without a folder (the boards are not saved to one)
 *   · "Unlink folder"            lets go of the folder that is linked
 * As soon as a folder has been selected or created the page goes away and the person is in a new board (`onChosen`).
 */
export default function FolderPage({ engine, onClose, onSkip, onChosen, showLanguage = false, dismissOnBackground = !showLanguage, backLabel = t("Back") }: Props) {
  const lang = useLang();
  const compact = useCompact();
  const folder = useFolder();
  const [busy, setBusy] = useState(false);
  /** what the last action said, when it did not end in a new board (it failed, or the folder was unlinked) */
  const [note, setNote] = useState<FolderResult | null>(null);
  const stale = !!folder.name && folder.needsAccess;
  const btnH = compact ? "h-11 text-[13px]" : "h-12 text-[14px]";
  const side = `max(${compact ? 16 : 24}px, env(safe-area-inset-left))`;
  const sideR = `max(${compact ? 16 : 24}px, env(safe-area-inset-right))`;
  const link = "text-[12.5px] font-medium text-umber underline underline-offset-[3px] opacity-50 transition hover:opacity-100 disabled:opacity-30";

  const close = useRef(onClose);
  close.current = onClose;
  /** the page is still on the screen (it may be left while a result is being told) */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Esc is the keyboard's way of using the link under the buttons
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);

  /**
   * Runs an action. `then`: "board" = a folder was selected / created, so on to a new board; "close" = the page has done what it was
   * opened for and goes away; "stay" = say what happened and stay. An action that did not work says why; a chooser that was closed
   * (null) did nothing at all.
   */
  const run = async (fn: () => Promise<FolderResult | null>, then: "board" | "close" | "stay") => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fn();
      if (!res) return;
      if (!res.ok || then === "stay") {
        setNote(res);
        return;
      }
      if (then === "board") {
        // (what was done is told here, for a moment — the new folder's name, or how many boards were loaded — and only then does the page
        //  give way to the new board. Esc in that moment leaves the page, and then no board is made.)
        setNote(res);
        await new Promise<void>((resolve) => window.setTimeout(resolve, TELL_MS));
        if (alive.current) onChosen();
      } else onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    // (`data-folder-page`: the archive panel under this page leaves the Esc key to it)
    <div
      data-ui
      data-folder-page
      dir={dirOf(lang)}
      className="menu-backdrop menu-page fixed inset-0 z-[70] bg-white/95 backdrop-blur-md"
      onClick={(e) => {
        if (dismissOnBackground && !(e.target as Element).closest('button, a, [role="button"], [role="link"]')) onClose();
      }}
    >
      {/* the language: the top-left corner of the page itself, with a margin — quiet, at 40% until it is pointed at. It is outside the
          scrolling area, so it stays put while the page under it scrolls */}
      <div className="absolute z-10" style={{ left: "max(20px, env(safe-area-inset-left))", top: "max(20px, env(safe-area-inset-top))" }}>
        {showLanguage ? (
          <LanguageButton compact={compact} />
        ) : (
          <button
            type="button"
            data-folder-back
            aria-label={backLabel}
            title={backLabel}
            onClick={onClose}
            className="flex shrink-0 cursor-pointer items-center justify-center rounded-full border border-current opacity-40 transition hover:opacity-100 active:scale-95"
            style={{ width: compact ? 28 : 32, height: compact ? 28 : 32 }}
          >
            <svg width={compact ? 16 : 18} height={compact ? 16 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          </button>
        )}
      </div>

      <div className="no-scrollbar absolute inset-0 overflow-y-auto overscroll-contain" style={{ paddingLeft: side, paddingRight: sideR }}>
        <div
          role="dialog"
          aria-label={t("Manage folders")}
          className="mx-auto flex flex-col"
          style={{
            width: "clamp(200px, 67vw, 420px)",
            // (fills the page, so the links at its end are pushed down to the bottom of the screen)
            paddingTop: `calc(max(${compact ? 16 : 28}px, env(safe-area-inset-top)) + clamp(0px, 2vh, 16px))`,
            paddingBottom: `max(${compact ? 20 : 28}px, env(safe-area-inset-bottom))`,
          }}
        >
          {/* the name and the slogan, as on the main menu */}
          <div className="mt-1 text-center">
            <div dir="ltr" className={`keep-latin keep-latin-tight inline-block font-semibold tracking-tight text-umber ${compact ? "text-[34px]" : "text-[40px]"}`}>
              cherky
            </div>
          </div>

          {/* the quiet explanation, small, on its own two lines — the buttons below it are what do the work */}
          <p className={`mx-auto max-w-[340px] text-center text-[11.5px] leading-[1.65] text-umber opacity-70 ${compact ? "mt-20" : "mt-24"}`}>
            {t("Link a folder on your device")}
            <br />
            {t("Every content is saved there as a file")}
          </p>

          {/* a thin frame, as round as it can be, hugging what it holds, everything in it at 23 % — the line and the words alike */}
          <div className="mt-20 rounded-full border border-umber px-4 py-2.5 text-umber" style={{ opacity: 0.23 }}>
            <div data-folder-name className="truncate text-[13px] font-normal" dir="auto">
              {folder.name ?? t("No folder linked yet")}
            </div>
            {stale && <div className="mt-1 text-[11.5px] leading-snug opacity-70">{t("Access to this folder has to be allowed again.")}</div>}
          </div>

          <div className="mt-4 flex flex-col gap-3">
            {stale && (
              <button type="button" disabled={busy} className={`mp-btn fill ${btnH}`} onClick={() => run(() => reconnectFolder(engine), "close")}>
                {t("Reconnect")}
              </button>
            )}
            {/* the first button: the device's folder chooser opens — and a new folder can be made right there */}
            <button
              type="button"
              data-create-folder
              disabled={busy || !folder.supported}
              className={`mp-btn keep-fill ${stale ? "line" : "fill"} ${btnH}`}
              onClick={() => run(() => linkFolder(engine, "new"), "board")}
            >
              {t("Create a new folder")}
            </button>
            <button
              type="button"
              disabled={busy}
              className={`mp-btn line ${btnH}`}
              onClick={() => run(() => (folder.supported ? linkFolder(engine, "existing") : loadFolderFiles(engine)), "board")}
            >
              {t("Link an existing folder")}
            </button>
            {/* what the first button does, in a few quiet words — or, on a browser that cannot keep a folder linked, why it cannot */}
            <p data-folder-hint className="mx-auto max-w-[340px] text-center text-[11.5px] leading-[1.6] text-umber opacity-60">
              {folder.supported
                ? t("Pick a place on your device — a new folder for your boards is made there.")
                : t("Your browser can't keep a folder linked — try Chrome or Edge on a computer.")}
            </p>
          </div>

          {/* the way on without choosing: to the board, to write — with no folder the boards are not saved; with one already linked the page is only left */}
          <div className="mt-16 flex flex-col items-center gap-3 text-center">
            <button type="button" data-skip disabled={busy} className={link} onClick={folder.name ? onClose : onSkip}>
              {folder.name ? t("Back to the board") : t("Skip for now — contents won’t be saved")}
            </button>
            {folder.name && (
              <button type="button" disabled={busy} className={link} onClick={() => run(() => unlinkFolder(), "stay")}>
                {t("Unlink folder")}
              </button>
            )}
          </div>

          {note && (
            <div role="status" className="mt-4 text-center text-[12px] leading-snug text-umber opacity-75">
              {t(note.key, note.vars)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
