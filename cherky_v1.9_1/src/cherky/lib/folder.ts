// The storage folder: a folder on the device that holds every board as a plain .md file.
//
// TWO WAYS OF REACHING THE FOLDER, the same behaviour for both:
//   · the BROWSER's own folder chooser (File System Access API — Chrome, Edge, and Android's Chrome), where the folder is remembered in
//     the browser's own small database and every board is written there, quietly, whenever it is saved;
//   · the APK BUILD's bridge (see nativeFS.ts): an Android WebView has no folder chooser of its own, so the app shell installs one —
//     the folder is then remembered by its token, and the shell writes the files.
//
// A folder that already holds boards can be linked as well: its boards are loaded. A file on the device is never deleted by the app, and a
// note that was not made by cherky is never read as a board nor written over.
//
// Every change to a board — its title, its cards, its links, its view — is written to THE SAME FILE the board already has: the file only
// ever gets a new name when the board is renamed, and then only where the folder can rename a file (otherwise the file keeps its name and
// the new title goes inside it).

import { useSyncExternalStore } from "react";
import type { Engine } from "./engine";
import { forgetFolder, recallFolder, rememberFolder } from "./handles";
import { fileNameFor, markdownToBoard } from "./markdown";
import { clearToken, nativeFS, readToken, writeToken, type NativeFile, type NativePick } from "./nativeFS";

type Permission = "granted" | "denied" | "prompt";

interface FileLike {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
interface EntryLike {
  kind: "file" | "directory";
  name: string;
  getFile?: () => Promise<File>;
}
/** the part of a FileSystemDirectoryHandle that is used here */
export interface DirLike {
  kind: "directory";
  name: string;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileLike>;
  /** a folder inside this one (`create`: made if it is not there yet) — how "Create a new folder" makes the new folder */
  getDirectoryHandle?(name: string, o?: { create?: boolean }): Promise<DirLike>;
  removeEntry?(name: string): Promise<void>;
  values(): AsyncIterable<EntryLike>;
  isSameEntry?(other: unknown): Promise<boolean>;
  queryPermission?(d: { mode: "read" | "readwrite" }): Promise<Permission>;
  requestPermission?(d: { mode: "read" | "readwrite" }): Promise<Permission>;
}

export interface FolderStatus {
  /** this device can keep a folder linked (the browser's chooser, or the app shell's bridge) */
  supported: boolean;
  /** the name of the linked folder (null = none) */
  name: string | null;
  /** a folder is linked, but it has to be allowed / chosen again */
  needsAccess: boolean;
}
/** what an action says to the person: an English text (for `t()`) and what fills its {placeholders} */
export interface FolderResult {
  ok: boolean;
  key: string;
  vars?: Record<string, string | number>;
}

const NAME = "cherky:folder:name";
const MAP = "cherky:folder:files";
/** the name of the folder that "Create a new folder" makes (if that name is taken in the place that was chosen: "cherky 2", "cherky 3" …) */
export const NEW_FOLDER_NAME = "cherky";

const picker = () => (window as unknown as { showDirectoryPicker?: (o?: unknown) => Promise<DirLike> }).showDirectoryPicker;

/** the folder can be linked and kept linked: by the browser's own chooser, or by the app shell's bridge (in an APK) */
export function canPickFolder(): boolean {
  if (nativeFS()) return true;
  try {
    return typeof window !== "undefined" && window.isSecureContext && window.self === window.top && typeof picker() === "function";
  } catch {
    return false;
  }
}

const readName = (): string | null => {
  try {
    return localStorage.getItem(NAME) || null;
  } catch {
    return null;
  }
};

/* where the folder lives -------------------------------------------------------------------------------------------------- */

/** every folder, however it is reached, offers the app these few things */
interface Folder {
  kind: "web" | "native";
  name: string;
  /** every .md file of the folder, with its text */
  list(): Promise<NativeFile[]>;
  /** a file is created, or the one with this name is overwritten — always the same file */
  write(name: string, text: string): Promise<void>;
  exists(name: string): Promise<boolean>;
  /** a file the app wrote is taken away (only ever used for a file of ours that has been renamed) */
  remove(name: string): Promise<void>;
  /** the file keeps its name when the board is renamed: true when it was renamed */
  rename(from: string, to: string): Promise<boolean>;
  /** false = this folder has to be allowed again before anything is written to it */
  writable(ask: boolean): Promise<boolean>;
}

const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name);

function webFolder(d: DirLike): Folder {
  const writable = async (ask: boolean): Promise<boolean> => {
    try {
      if (!d.queryPermission) return true;
      if ((await d.queryPermission({ mode: "readwrite" })) === "granted") return true;
      return ask && !!d.requestPermission && (await d.requestPermission({ mode: "readwrite" })) === "granted";
    } catch {
      return false;
    }
  };
  return {
    kind: "web",
    name: d.name,
    async list() {
      const out: NativeFile[] = [];
      for await (const e of d.values()) {
        if (e.kind !== "file" || !isMarkdown(e.name) || !e.getFile) continue;
        try {
          out.push({ name: e.name, text: await (await e.getFile()).text() });
        } catch {
          /* a file that cannot be read is left out */
        }
      }
      return out;
    },
    async write(name, text) {
      const h = await d.getFileHandle(name, { create: true });
      const w = await h.createWritable();
      await w.write(text);
      await w.close();
    },
    async exists(name) {
      try {
        await d.getFileHandle(name);
        return true;
      } catch {
        return false;
      }
    },
    async remove(name) {
      await d.removeEntry?.(name);
    },
    async rename(from, to) {
      // (a file handle can be moved where the browser has that; a directory handle has no rename of its own)
      try {
        const h = (await d.getFileHandle(from)) as FileLike & { move?: (n: string) => Promise<void> };
        if (typeof h.move !== "function") return false;
        await h.move(to);
        return true;
      } catch {
        return false;
      }
    },
    writable,
  };
}

function nativeFolder(name: string, token: string): Folder {
  const n = nativeFS()!;
  return {
    kind: "native",
    name,
    async list() {
      const r = await n.list(token).catch((): { ok: boolean; files?: NativeFile[] } => ({ ok: false }));
      return r.ok && Array.isArray(r.files) ? (r.files as NativeFile[]).filter((f) => f && isMarkdown(f.name)) : [];
    },
    async write(name, text) {
      const r = await n.write(token, name, text).catch(() => ({ ok: false }));
      if (!r.ok) throw new Error("write failed");
    },
    async exists(name) {
      const files = await this.list();
      return files.some((f) => f.name.toLowerCase() === name.toLowerCase());
    },
    async remove(name) {
      await n.remove?.(token, name).catch(() => undefined);
    },
    async rename(from, to) {
      if (!n.rename) return false;
      const r = await n.rename(token, from, to).catch(() => ({ ok: false }));
      return !!r.ok;
    },
    // (the shell asked for the folder itself when it was chosen: nothing has to be asked for again)
    async writable() {
      return true;
    },
  };
}

/* the state, shared by the whole app ------------------------------------------------------------------------------------------- */

let dir: Folder | null = null;
/** the directory handle of a browser-linked folder (for "is it the same folder?" and permission checks) */
let webDir: DirLike | null = null;
let status: FolderStatus = { supported: canPickFolder(), name: readName(), needsAccess: !!readName() };
const subs = new Set<() => void>();

function set(next: Partial<FolderStatus>) {
  status = { ...status, ...next };
  subs.forEach((f) => f());
}

/** a component that shows the folder calls this: it renders again when the folder changes */
export function useFolder(): FolderStatus {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => status,
    () => status,
  );
}

/** the boards of the app changed (loaded from a folder): lists that show them read them again */
const announce = () => window.dispatchEvent(new Event("cherky:boards"));

/** the folder may be written to right now (`ask`: ask the person if it has to — only works right after a tap or a key) */
async function access(ask: boolean): Promise<boolean> {
  if (!dir) return false;
  const ok = await dir.writable(ask);
  if (!ok && !status.needsAccess) set({ needsAccess: true });
  return ok;
}

/** the app starts: the folder of the last visit is found again (it may have to be allowed again before anything is written to it) */
export async function restoreFolder(engine?: Engine): Promise<void> {
  const n = nativeFS();
  webDir = null;
  if (n) {
    const token = readToken();
    if (!token) return;
    const r = await n.openFolder(token).catch((): NativePick => ({ ok: false }));
    if (r.ok && r.name) {
      dir = nativeFolder(r.name, token);
      set({ supported: true, name: r.name, needsAccess: false });
      // (a board that was changed while the folder could not be reached is written now)
      if (engine) await syncAll(engine);
      return;
    }
    // (the folder is gone — moved, deleted, or its permission was taken away: it has to be chosen again)
    set({ supported: true, needsAccess: !!readName() });
    return;
  }
  if (!status.name) return;
  const h = await recallFolder<DirLike>();
  if (!h) {
    set({ needsAccess: true });
    return;
  }
  webDir = h;
  dir = webFolder(h);
  const ok = await dir.writable(false);
  set({ name: h.name, needsAccess: !ok });
  // (a board that was changed while the folder could not be reached is written now; when the folder has to be allowed again first, it is
  //  written as soon as it is — see reconnectFolder)
  if (ok && engine) await syncAll(engine);
}

/* which file belongs to which board -------------------------------------------------------------------------------------------- */

/** `sig`: what the file was last written from (see sigOf). "stale" = the board has changed since, and the file could not be written. */
type FileMap = Record<string, { file: string; title: string; sig?: string }>;

/** a short fingerprint of a board's Markdown, ignoring the time it was saved at (that line is different every time) */
function sigOf(md: string): string {
  const body = md.replace(/^saved: .*$/m, "");
  let h = 5381;
  for (let i = 0; i < body.length; i++) h = ((h << 5) + h + body.charCodeAt(i)) | 0;
  return `${body.length}:${(h >>> 0).toString(36)}`;
}

/** the board has changed and its file could not be written (the folder has to be allowed again): it is written when the folder is back */
function markStale(id: string) {
  const m = readMap();
  if (!m[id] || m[id].sig === "stale") return;
  m[id] = { ...m[id], sig: "stale" };
  writeMap(m);
}

function readMap(): FileMap {
  try {
    const m = JSON.parse(localStorage.getItem(MAP) ?? "{}");
    return m && typeof m === "object" && !Array.isArray(m) ? (m as FileMap) : {};
  } catch {
    return {};
  }
}
function writeMap(m: FileMap) {
  try {
    localStorage.setItem(MAP, JSON.stringify(m));
  } catch {
    /* ignore */
  }
}

/** a board is thrown away: its file stays in the folder, but the link between them is let go */
export function forgetBoardFile(id: string) {
  const m = readMap();
  if (!(id in m)) return;
  delete m[id];
  writeMap(m);
}

/* reading and writing --------------------------------------------------------------------------------------------------------- */

/** a file name that no other board uses and that does not lie on a file of the folder that is not ours */
async function uniqueName(f: Folder, wanted: string, map: FileMap, id: string): Promise<string> {
  const stem = wanted.replace(/\.md$/i, "");
  for (let i = 1; i < 500; i++) {
    const cand = i === 1 ? wanted : `${stem} (${i}).md`;
    const lower = cand.toLowerCase();
    if (Object.entries(map).some(([bid, e]) => bid !== id && e.file.toLowerCase() === lower)) continue;
    if (map[id]?.file === cand || !(await f.exists(cand))) return cand;
  }
  return `${stem}-${Date.now()}.md`;
}

async function save(id: string, title: string, md: string) {
  const f = dir;
  if (!f) return;
  if (!(await access(false))) {
    markStale(id);
    return;
  }
  try {
    const map = readMap();
    const was = map[id];
    // (a board keeps its file; only a board that has been renamed gets a new name — and the old file goes away with it)
    const next = was && was.title === title ? was.file : await uniqueName(f, fileNameFor(title), map, id);
    let file = next;
    let renamed = false;
    if (was && was.file !== next) {
      // (a folder that can rename a file renames it: the same file carries the new title. One that cannot keeps its name, and the new
      // title goes inside the file instead — a board is never written twice)
      renamed = await f.rename(was.file, next);
      if (!renamed && !canRemove(f)) file = was.file;
    }
    await f.write(file, md);
    if (was && was.file !== file && !renamed) await f.remove(was.file).catch(() => undefined);
    map[id] = { file, title, sig: sigOf(md) };
    writeMap(map);
  } catch {
    markStale(id);
    if (!(await access(false))) set({ needsAccess: true });
  }
}

/** whether this folder lets the app take a file away (a browser directory handle does; a bridge may not have the method) */
const canRemove = (f: Folder) => f.kind === "web";

let chain: Promise<void> = Promise.resolve();

/** a board was saved: its file in the folder is written again (one at a time, in the order they came). Nothing happens without a folder. */
export function saveBoard(id: string, title: string, md: string): Promise<void> {
  if (!dir) return Promise.resolve();
  chain = chain.then(() => save(id, title, md)).catch(() => undefined);
  return chain;
}

/** every board of the app that has no file in the folder yet — or has changed since its file was written — is written there */
async function syncAll(engine: Engine) {
  const map = readMap();
  for (const m of engine.boards()) {
    if (m.cards === 0 && m.name === "Untitled") continue;
    const f = engine.markdownOf(m.id);
    if (!f) continue;
    const was = map[m.id];
    // (a file that was loaded from the folder has no fingerprint: it counts as up to date while its title is the same)
    if (was && was.title === f.name && (!was.sig || was.sig === sigOf(f.md))) continue;
    await saveBoard(m.id, f.name, f.md);
  }
  await chain;
}

/** boards made by cherky are loaded from the files (a file that was loaded already is not loaded twice) */
function importFiles(engine: Engine, files: NativeFile[], linked: boolean): number {
  const before = engine.boardId;
  const map = readMap();
  const have = new Set(Object.values(map).map((e) => e.file.toLowerCase()));
  // (a folder that is only read once has no file names to go by: a board with the same title and the same number of cards is the same board)
  const known = linked ? null : new Set(engine.boards().map((m) => `${m.name}|${m.cards}`));
  let n = 0;
  for (const f of files) {
    if (have.has(f.name.toLowerCase())) continue;
    const r = markdownToBoard(f.text, f.name);
    if (!r || r.plain) continue; // (an ordinary note is not a board of ours)
    // (a page counts as one "card" when something is written on it — the same count the list of boards keeps for it)
    const sig = `${r.title.trim().slice(0, 60)}|${r.data.page ? (r.data.page.text.trim() ? 1 : 0) : r.data.cards.length}`;
    if (known?.has(sig)) continue;
    engine.importBoard(r.title, r.data);
    if (linked) map[engine.boardId] = { file: f.name, title: engine.boardName };
    have.add(f.name.toLowerCase());
    known?.add(sig);
    n++;
  }
  if (linked) writeMap(map);
  // (the board that was open stays the open one)
  if (n && engine.boardId !== before) engine.openBoard(before);
  if (n) announce();
  return n;
}

const loaded = (n: number): FolderResult => (n === 1 ? { ok: true, key: "Loaded 1 board from the folder." } : { ok: true, key: "Loaded {n} boards from the folder.", vars: { n } });

/* what the person can do ------------------------------------------------------------------------------------------------------- */

const createdKey = "Folder “{name}” created and linked — your boards are saved there as .md files.";

/** how many things a folder holds, not counting hidden ones (.DS_Store and the like) */
async function visibleEntries(d: DirLike): Promise<number> {
  let n = 0;
  for await (const e of d.values()) if (!e.name.startsWith(".")) n++;
  return n;
}

/**
 * "Create a new folder", in the place the person chose: a NEW folder is made there — "cherky", or "cherky 2" … when that name is taken —
 * and that is the folder that gets linked. The one exception is a chosen folder that is still empty: the person has just made it, in the
 * chooser, for this very purpose, so it is the new folder as it is (nothing is made inside it). Where a folder cannot be made inside
 * another (a browser without getDirectoryHandle) the chosen folder is used as it is.
 */
async function newFolderIn(place: DirLike): Promise<{ dir: DirLike; created: boolean } | null> {
  if (typeof place.getDirectoryHandle !== "function") return { dir: place, created: false };
  try {
    if ((await visibleEntries(place)) === 0) return { dir: place, created: false };
    for (let i = 1; i < 200; i++) {
      const name = i === 1 ? NEW_FOLDER_NAME : `${NEW_FOLDER_NAME} ${i}`;
      try {
        await place.getDirectoryHandle(name); // (it is there already — a file or a folder: the next name)
        continue;
      } catch (e) {
        const kind = (e as { name?: string })?.name;
        if (kind === "TypeMismatchError") continue; // (a FILE has that name)
        if (kind !== "NotFoundError") return null;
      }
      return { dir: await place.getDirectoryHandle(name, { create: true }), created: true };
    }
  } catch {
    /* the folder could not be made */
  }
  return null;
}

/**
 * Links a folder: the person chooses it, it is remembered, and every board is written there from now on.
 * `new`: a new folder is made (see newFolderIn) and linked. `existing`: the folder already holds boards — they are loaded first.
 * null = the person closed the chooser.
 */
export async function linkFolder(engine: Engine, mode: "new" | "existing"): Promise<FolderResult | null> {
  const n = nativeFS();
  if (n) {
    // (an app shell that can make a folder itself is asked to: it opens its chooser for the place and makes the folder there. A shell that
    //  has only a chooser gets it — Android's own has a "create new folder" button.)
    const makes = mode === "new" && typeof n.createFolder === "function";
    const r = await (makes ? n.createFolder!(NEW_FOLDER_NAME) : n.pickFolder()).catch((): NativePick => ({ ok: false, reason: "error" }));
    if (!r.ok) {
      if (r.reason === "cancelled") return null;
      return { ok: false, key: "Folder access was not allowed." };
    }
    const token = r.token ?? "";
    const name = r.name ?? "Folder";
    // (another folder has other files: what was known about the files of the last one is let go)
    const same = dir?.kind === "native" && readToken() === token;
    if (!same) writeMap({});
    writeToken(token);
    dir = nativeFolder(name, token);
    try {
      localStorage.setItem(NAME, name);
    } catch {
      /* ignore */
    }
    set({ supported: true, name, needsAccess: false });
    let count = 0;
    if (mode === "existing") {
      const files = await dir.list().catch(() => null);
      if (!files) return { ok: false, key: "Could not read that folder." };
      count = importFiles(engine, files, true);
    }
    await syncAll(engine);
    if (mode === "existing") return count === 0 ? { ok: true, key: "That folder has no boards yet — yours will be saved there." } : loaded(count);
    return makes ? { ok: true, key: createdKey, vars: { name } } : { ok: true, key: "Folder linked — your boards are saved there." };
  }

  const pick = picker();
  if (!canPickFolder() || !pick) return { ok: false, key: "This app cannot keep a folder linked — install the cherky app." };
  let place: DirLike;
  try {
    // (the chooser of the device opens where documents live: the person chooses the place — and it has its own "new folder" button too)
    place = await pick.call(window, { id: "cherky", mode: "readwrite", startIn: "documents" });
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") return null;
    return { ok: false, key: "Folder access was not allowed." };
  }
  if (!(await webFolder(place).writable(true))) return { ok: false, key: "Folder access was not allowed." };
  // "Create a new folder": the new folder is made in that place, and it is the new folder that is linked
  let h = place;
  let created = false;
  if (mode === "new") {
    const made = await newFolderIn(place);
    if (!made) return { ok: false, key: "The new folder could not be made." };
    h = made.dir;
    created = made.created;
  }
  const f = webFolder(h);
  if (!(await f.writable(true))) return { ok: false, key: "Folder access was not allowed." };
  // (another folder has other files: what was known about the files of the last one is let go)
  const same = !!webDir && typeof h.isSameEntry === "function" && (await h.isSameEntry(webDir).catch(() => false));
  if (!same) writeMap({});
  webDir = h;
  dir = f;
  await rememberFolder(h);
  try {
    localStorage.setItem(NAME, h.name);
  } catch {
    /* ignore */
  }
  set({ name: h.name, needsAccess: false });
  let count = 0;
  if (mode === "existing") {
    try {
      count = importFiles(engine, await f.list(), true);
    } catch {
      return { ok: false, key: "Could not read that folder." };
    }
  }
  await syncAll(engine);
  if (mode === "existing") return count === 0 ? { ok: true, key: "That folder has no boards yet — yours will be saved there." } : loaded(count);
  return created ? { ok: true, key: createdKey, vars: { name: h.name } } : { ok: true, key: "Folder linked — your boards are saved there." };
}

/** the folder is allowed again (or, when this device has lost it, chosen again) */
export async function reconnectFolder(engine: Engine): Promise<FolderResult | null> {
  if (!dir) return linkFolder(engine, "existing");
  if (dir.kind === "web" && !(await access(true))) {
    // (a browser folder whose permission is gone for good has to be picked again)
    dir = null;
    webDir = null;
    return linkFolder(engine, "existing");
  }
  set({ needsAccess: false });
  await syncAll(engine);
  return { ok: true, key: "Folder linked — your boards are saved there." };
}

/** the folder is let go: the boards stay in the app, the files stay in the folder */
export async function unlinkFolder(): Promise<FolderResult> {
  dir = null;
  webDir = null;
  writeMap({});
  clearToken();
  try {
    localStorage.removeItem(NAME);
  } catch {
    /* ignore */
  }
  await forgetFolder();
  set({ name: null, needsAccess: false });
  return { ok: true, key: "Folder unlinked — your boards stay in this app." };
}

/** a device that cannot keep a folder linked can still read one, once: the boards in it are loaded */
export async function loadFolderFiles(engine: Engine): Promise<FolderResult | null> {
  const files = await new Promise<NativeFile[] | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.style.display = "none";
    const done = (v: NativeFile[] | null) => {
      input.remove();
      resolve(v);
    };
    input.addEventListener("change", async () => {
      const chosen = [...(input.files ?? [])].filter((f) => isMarkdown(f.name));
      try {
        done(await Promise.all(chosen.map(async (f) => ({ name: f.name, text: await f.text() }))));
      } catch {
        done([]);
      }
    });
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
  if (!files) return null;
  const count = importFiles(engine, files, false);
  return count === 0 ? { ok: false, key: "No boards were found in that folder." } : loaded(count);
}
