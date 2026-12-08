// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Fonts installed on the computer, read where a format names one
 * (docs/app/formatting/formats-and-layout.md#FMT-D113).
 *
 * The list is asked for once something needs it: the designer's Face menu, or
 * a play whose format names an installed font. It is asked for again whenever
 * the window comes forward, which is where a writer who has just installed or
 * removed a font is coming back from. A font a format names is read through
 * the native shell style by style, measured by the code that measures every
 * carried face, drawn by the page from those very bytes under a name of the
 * app's own, and handed to the format layer, which sets the script in it from
 * then on. A font gone from the computer is let go of at once, so the page and
 * a PDF made now are what the next launch would make.
 *
 * Nothing here names a font to anything but the page: no error, telemetry or
 * diagnostic carries a family's name.
 */
import { useEffect, useSyncExternalStore } from "react";
import {
  addMeasuredFont,
  embeddingOf,
  embeddingOfFont,
  type FaceStyleKey,
  faceTable,
  fontNameSupported,
  installedFontNamed,
  measuredFontsVersion,
  removeMeasuredFont,
  SCRIPT_FACES,
  standInOf,
} from "../../format";
import { fonts, type InstalledFamily } from "../../storage";
import { systemWords } from "../../ui/system-words";

/** Why a family cannot set a script, as the Face menu says it. */
export const REFUSALS = {
  licence: "Licence forbids embedding",
  bitmaps: "Bitmaps only",
  variable: "Variable font",
  noRegular: "No regular style",
  name: "Name not supported",
} as const;
export type Refusal = (typeof REFUSALS)[keyof typeof REFUSALS];

/** Where a format's installed font stands on this computer. */
export type FontState =
  | { kind: "reading" }
  /** Set in it; `nearest` are the styles it has no face of, set in its nearest. */
  | { kind: "ready"; nearest: FaceStyleKey[] }
  | { kind: "missing" }
  | { kind: "refused"; why: Refusal }
  | { kind: "unreadable" };

const STYLES: readonly FaceStyleKey[] = ["regular", "bold", "italic", "boldItalic"];

/** A style a family has no face of is set in the nearest it has. */
const NEAREST: Record<FaceStyleKey, readonly FaceStyleKey[]> = {
  regular: ["regular"],
  bold: ["bold", "regular"],
  italic: ["italic", "regular"],
  boldItalic: ["boldItalic", "bold", "italic", "regular"],
};

const DESCRIPTORS: Record<FaceStyleKey, FontFaceDescriptors> = {
  regular: { weight: "400", style: "normal" },
  bold: { weight: "700", style: "normal" },
  italic: { weight: "400", style: "italic" },
  boldItalic: { weight: "700", style: "italic" },
};

/**
 * Why a family cannot set a script, or null where it can: its name must go in
 * a format's family, it needs a regular face, outlines, one file a style, and
 * a licence that lets a PDF carry it (docs/app/formatting/formats-and-layout.md#FMT-199).
 */
export function refusalOf(family: InstalledFamily): Refusal | null {
  if (!fontNameSupported(family.name)) return REFUSALS.name;
  if (family.regular === null) return REFUSALS.noRegular;
  if (!family.outlines) return REFUSALS.bitmaps;
  if (family.variable) return REFUSALS.variable;
  for (const style of STYLES) {
    const fsType = family[style];
    if (fsType === null) continue;
    const embedding = embeddingOf(fsType);
    if (embedding === "restricted") return REFUSALS.licence;
    if (embedding === "bitmap") return REFUSALS.bitmaps;
  }
  return null;
}

/**
 * The families the Face menu offers under "On this computer": every one but
 * those named like a face the app carries, which the menu already offers.
 */
export function offeredFonts(list: readonly InstalledFamily[]): InstalledFamily[] {
  const carried = new Set(SCRIPT_FACES.map((face) => face.name.toLowerCase()));
  return list.filter((family) => !carried.has(family.name.toLowerCase()));
}

/**
 * What a format's installed font comes to here, where it is not set in it
 * (docs/app/formatting/formats-and-layout.md#FMT-203): `short` for the status
 * bar, `long` for the designer and the export sheet. Null where the format
 * names no installed font, where it is being read, or where it is set in it.
 */
export function fontNotice(
  family: string,
  state: FontState | null,
): { short: string; long: string } | null {
  const name = installedFontNamed(family);
  const standIn = standInOf(family);
  if (!name || !standIn || !state || state.kind === "reading" || state.kind === "ready")
    return null;
  const short = `Set in ${standIn.name}`;
  const machine = systemWords().machine;
  const why =
    state.kind === "refused"
      ? `${name} can't set a script (${state.why.toLowerCase()})`
      : state.kind === "unreadable"
        ? `${name} couldn't be read on this ${machine}`
        : machine === "iPad"
          ? `an iPad sets only the faces Proscenium carries`
          : `${name} isn't on this ${machine}`;
  return { short, long: `Set in ${standIn.name} here: ${why}.` };
}

/**
 * Each style's file from the faces a family has: a style it has no face of
 * is set in its nearest, bold italic in bold, then italic, then regular.
 */
export function stylesFrom(read: ReadonlyMap<FaceStyleKey, Uint8Array>): {
  files: Record<FaceStyleKey, Uint8Array>;
  nearest: FaceStyleKey[];
} {
  const files = {} as Record<FaceStyleKey, Uint8Array>;
  const nearest: FaceStyleKey[] = [];
  for (const style of STYLES) {
    const from = NEAREST[style].find((one) => read.has(one)) ?? "regular";
    files[style] = read.get(from) as Uint8Array;
    if (from !== style) nearest.push(style);
  }
  return { files, nearest };
}

/* ── The store ── */

let listed: InstalledFamily[] | null = null;
let listing: Promise<InstalledFamily[]> | null = null;
let relisting: Promise<void> | null = null;
let relistAgain = false;
const states = new Map<string, FontState>();
const loads = new Map<string, Promise<FontState>>();
/** Each font's name as the format wrote it, by its lower case. */
const names = new Map<string, string>();
const drawn = new Map<string, FontFace[]>();
let pages = 0;
let stamp = 0;
const listeners = new Set<() => void>();

function changed(): void {
  stamp += 1;
  for (const listener of [...listeners]) listener();
}

function set(key: string, state: FontState): FontState {
  states.set(key, state);
  changed();
  return state;
}

/** The fonts installed on this computer, asked once and then whenever the window comes forward. */
export function installedFonts(): Promise<InstalledFamily[]> {
  watch();
  listing ??= fonts
    .installed()
    .catch(() => [])
    .then((list) => {
      listed = list;
      changed();
      return list;
    });
  return listing;
}

let watching = false;
function watch(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const again = () => {
    if (document.visibilityState !== "hidden") void relist();
  };
  window.addEventListener("focus", again);
  document.addEventListener("visibilitychange", again);
  // The dev vault's and a test build's stand-in for coming back from
  // installing or removing a font: asked whatever the page's visibility, as a
  // test build's window behind a locked screen may count as hidden.
  window.addEventListener("proscenium:fonts", () => void relist());
}

/**
 * Ask again: a font gone is let go of, and one a format names that has come
 * since is read.
 */
function relist(): Promise<void> {
  // One asked while another runs runs again after it, on what is there then.
  if (relisting) {
    relistAgain = true;
    return relisting;
  }
  relisting = (async () => {
    try {
      do {
        relistAgain = false;
        await relistOnce();
      } while (relistAgain);
    } finally {
      relisting = null;
    }
  })();
  return relisting;
}

async function relistOnce(): Promise<void> {
  listing = null;
  const list = await installedFonts();
  const here = new Set(list.map((family) => family.name.toLowerCase()));
  for (const [key, name] of names) {
    const state = states.get(key);
    if (!here.has(key)) {
      if (state?.kind !== "missing" && state?.kind !== "reading") forget(key, name);
    } else if (state?.kind === "missing") {
      loads.delete(key);
      void ensureInstalledFont(name);
    }
  }
}

function forget(key: string, name: string): void {
  removeMeasuredFont(name);
  for (const face of drawn.get(key) ?? []) document.fonts.delete(face);
  drawn.delete(key);
  const state = set(key, { kind: "missing" });
  loads.set(key, Promise.resolve(state));
}

/** Read, measure and draw a font a format names, once; resolves to where it stands. */
export function ensureInstalledFont(name: string): Promise<FontState> {
  const key = name.toLowerCase();
  names.set(key, name);
  let load = loads.get(key);
  if (!load) {
    load = read(key);
    loads.set(key, load);
  }
  return load;
}

async function read(key: string): Promise<FontState> {
  set(key, { kind: "reading" });
  const family = (await installedFonts()).find((one) => one.name.toLowerCase() === key);
  if (!family) return set(key, { kind: "missing" });
  const refusal = refusalOf(family);
  if (refusal) return set(key, { kind: "refused", why: refusal });
  try {
    const read = new Map<FaceStyleKey, Uint8Array>();
    for (const style of STYLES) {
      if (family[style] === null) continue;
      const bytes = await fonts.faceFile(family.name, style);
      if (bytes) read.set(style, bytes);
    }
    if (!read.has("regular")) return set(key, { kind: "unreadable" });
    // The files' own flags, which a listing may have read from another face.
    let whole = false;
    for (const bytes of read.values()) {
      const embedding = embeddingOfFont(bytes);
      if (embedding === "restricted") return set(key, { kind: "refused", why: REFUSALS.licence });
      if (embedding === "bitmap") return set(key, { kind: "refused", why: REFUSALS.bitmaps });
      whole ||= embedding === "whole";
    }
    const { files, nearest } = stylesFrom(read);
    const widths = faceTable(files);
    pages += 1;
    const pageName = `Proscenium Installed ${pages}`;
    const faces = STYLES.map(
      (style) => new FontFace(pageName, files[style] as BufferSource, DESCRIPTORS[style]),
    );
    await Promise.all(faces.map((face) => face.load()));
    for (const face of faces) document.fonts.add(face);
    drawn.set(key, faces);
    addMeasuredFont({
      family: family.name,
      files,
      whole,
      widths,
      pageName,
      monospace: family.monospace,
    });
    return set(key, { kind: "ready", nearest });
  } catch {
    // A file the page or the measure refused: never said with its name.
    return set(key, { kind: "unreadable" });
  }
}

/** Where a font stands here, by its name; null where nothing has asked. */
export function fontState(name: string): FontState | null {
  return states.get(name.toLowerCase()) ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useStamp(): number {
  return useSyncExternalStore(
    subscribe,
    () => stamp,
    () => stamp,
  );
}

/**
 * The installed font a family names, read here, and where it stands; with
 * `version`, which changes whenever a font is measured or let go of, for a
 * memo that lays the script out to depend on.
 */
export function useInstalledFont(family: string): {
  name: string | null;
  state: FontState | null;
  version: number;
} {
  useStamp();
  const name = installedFontNamed(family);
  useEffect(() => {
    if (name) void ensureInstalledFont(name);
  }, [name]);
  return {
    name,
    state: name ? (fontState(name) ?? { kind: "reading" }) : null,
    version: measuredFontsVersion(),
  };
}

/** The fonts installed on this computer, for the Face menu; null until they are listed. */
export function useInstalledFonts(): InstalledFamily[] | null {
  useStamp();
  useEffect(() => {
    void installedFonts();
  }, []);
  return listed;
}
