// THE BRIDGE AN APK BUILD HANDS TO THE APP — how cherky reaches a folder on the device when it runs inside an Android WebView.
//
// The browser's own folder chooser (window.showDirectoryPicker, the File System Access API) does not exist inside a WebView: an APK
// wrapped with Capacitor / Cordova has no way to pick a folder unless the app shell provides one. So the shell can install this small
// object on the page and everything of the folder feature keeps working unchanged — link a folder on the first start, every board
// written to its own .md file, read back on the next start.
//
// The contract (all methods return a plain object, never throw):
//
//   pickFolder()                        → { ok: true, token, name } | { ok: false, reason: "cancelled" | "denied" | "error" }
//                                         Opens the system folder picker (Android's Storage Access Framework). `token` is whatever
//                                         identifies the folder across launches — normally the persisted URI permission string —
//                                         and `name` is the folder's display name.
//   createFolder(name)                  → { ok: true, token, name } | { ok: false, reason: "cancelled" | "denied" | "error" }
//                                         (optional, but recommended) "Create a new folder": opens the system picker for the PLACE the
//                                         folder goes in, makes a new folder called `name` there (a free name — "name 2" … — when it is
//                                         taken) and returns it like pickFolder does. Without it the app uses pickFolder(), whose picker
//                                         has to offer "create new folder" itself (Android's does).
//   openFolder(token)                   → { ok: true, name } | { ok: false, reason }
//                                         Re-opens the folder chosen on an earlier start (takes the persisted URI permission again).
//   list(token)                         → { ok: true, files: [{ name, text }] } | { ok: false }
//                                         Every .md / .markdown file in the folder, with its text.
//   write(token, name, text)            → { ok: true } | { ok: false, reason }
//                                         Creates the file, or overwrites it — always the SAME file, so a board never duplicates.
//   rename(token, from, to)             → { ok: true } | { ok: false }        (optional, but recommended)
//   remove(token, name)                 → { ok: true } | { ok: false }        (optional — the app only ever removes a file it wrote)
//   share(files)                        → { ok: true } | { ok: false }        (optional — sends [{ name, text }] through Android's
//                                         share sheet; without it the app falls back to navigator.share / a download)
//
// The object may be installed as `window.CherkyFS`, or as a plugin named `CherkyFS` under `window.Capacitor.Plugins` — both are
// looked for here. Everything else in the app (boards, cards, links, the archive) is pure HTML and needs nothing from the shell.

/** one file of the folder: its name and its whole text */
export interface NativeFile {
  name: string;
  text: string;
}

export interface NativePick {
  ok: boolean;
  token?: string;
  name?: string;
  reason?: string;
}

/** the part of the bridge that is used here (see the contract above) */
export interface NativeFS {
  pickFolder(): Promise<NativePick>;
  createFolder?(name: string): Promise<NativePick>;
  openFolder(token: string): Promise<NativePick>;
  list(token: string): Promise<{ ok: boolean; files?: NativeFile[] }>;
  write(token: string, name: string, text: string): Promise<{ ok: boolean; reason?: string }>;
  rename?(token: string, from: string, to: string): Promise<{ ok: boolean }>;
  remove?(token: string, name: string): Promise<{ ok: boolean }>;
  share?(files: NativeFile[]): Promise<{ ok: boolean }>;
}

/** the bridge, when the app shell installed one (null = the plain web app) */
export function nativeFS(): NativeFS | null {
  if (typeof window === "undefined") return null;
  try {
    const w = window as unknown as { CherkyFS?: Partial<NativeFS>; Capacitor?: { Plugins?: Record<string, Partial<NativeFS> | undefined> } };
    const p = w.CherkyFS ?? w.Capacitor?.Plugins?.CherkyFS;
    if (p && typeof p.pickFolder === "function" && typeof p.openFolder === "function" && typeof p.list === "function" && typeof p.write === "function") {
      return p as NativeFS;
    }
    return null;
  } catch {
    return null;
  }
}

/** the token of the folder that is linked, kept between launches (the bridge re-opens it from this) */
const TOKEN = "cherky:folder:token";

export function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN) || null;
  } catch {
    return null;
  }
}

export function writeToken(token: string) {
  try {
    localStorage.setItem(TOKEN, token);
  } catch {
    /* ignore */
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(TOKEN);
  } catch {
    /* ignore */
  }
}
