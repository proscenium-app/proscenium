// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The script faces the app carries (docs/app/formatting/formats-and-layout.md#FMT-189).
 * A format's `type.family` names one of them first (docs/app/formatting/formats-and-layout.md#FMT-201), and everything
 * that sets the script, the paginator, the page, the PDF and the documents,
 * asks this module which.
 *
 * Courier Prime is the grid every format had: one cell per character, and
 * Courier New, set in the bundled Liberation Mono, keeps the same grid. Every
 * other face is named for a font script calls ask for and set in a bundled
 * free face with that font's widths, so its pages break the same on every
 * machine whether or not the font it is named for is installed
 * (docs/app/formatting/formats-and-layout.md#FMT-D112). Their widths come from
 * the tables `scripts/face-metrics.mjs` writes from the font files (`faces/`).
 *
 * A format may instead name a font installed on the computer, then a carried
 * face to stand in for it (docs/app/formatting/formats-and-layout.md#FMT-201).
 * Where the app has measured that font here, the format is set in it; where it
 * has not (another computer, the iPad, a font not yet read), in the stand-in
 * (docs/app/formatting/formats-and-layout.md#FMT-203).
 */
import caladea from "./faces/caladea.json";
import carlito from "./faces/carlito.json";
import gelasio from "./faces/gelasio.json";
import liberationSans from "./faces/liberation-sans.json";
import liberationSerif from "./faces/liberation-serif.json";

export type FaceId =
  | "installed"
  | "courier-prime"
  | "courier-new"
  | "times-new-roman"
  | "arial"
  | "georgia"
  | "calibri"
  | "cambria";

/** The four files of a face: the element's style and the writer's emphasis pick one. */
export type FaceStyleKey = "regular" | "bold" | "italic" | "boldItalic";

/** A face's widths in font units, as `scripts/face-metrics.mjs` writes them. */
export interface FaceWidthTable {
  name: string;
  unitsPerEm: number;
  styles: Record<FaceStyleKey, { missing: number; runs: number[][] }>;
}

export interface ScriptFace {
  id: FaceId;
  /** What the designer offers, and the first name of a family that uses it. */
  name: string;
  /** The `type.family` the designer writes for it. */
  family: string;
  /** The names a family may give after `name`, lower case (docs/app/formatting/formats-and-layout.md#FMT-201). */
  fallbacks: readonly string[];
  /** One cell per character: the grid. Null widths below. */
  widths: FaceWidthTable | null;
  /**
   * The family the page sets. Null for Courier Prime, whose page sets the
   * format's own family as it always has. A measured face is drawn from the
   * bundled files under a name of the app's own, so an installed font of the
   * same name never stands in (docs/app/formatting/formats-and-layout.md#FMT-192).
   */
  pageFamily: string | null;
  /** How a word processor is told of it (docs/app/formatting/formats-and-layout.md#FMT-154, docs/app/formatting/formats-and-layout.md#FMT-194). */
  document: {
    /** The face a word processor sets when it lacks this one. */
    alternative: string;
    generic: "modern" | "roman" | "swiss";
    pitch: "fixed" | "variable";
    /** Whether a .docx and an .odt carry the face's files. */
    embeds: boolean;
  };
  /** What the designer says under the choice. */
  note: string;
}

export const COURIER_PRIME: ScriptFace = {
  id: "courier-prime",
  name: "Courier Prime",
  family: "Courier Prime, Courier New, Courier, monospace",
  fallbacks: ["courier new", "courier", "monospace"],
  widths: null,
  pageFamily: null,
  document: { alternative: "Courier New", generic: "modern", pitch: "fixed", embeds: true },
  note: "Every character is one cell wide, as on a typewriter. A PDF and a word processor file carry the face.",
};

export const TIMES_NEW_ROMAN: ScriptFace = {
  id: "times-new-roman",
  name: "Times New Roman",
  family: "Times New Roman, Liberation Serif, serif",
  fallbacks: ["liberation serif", "tinos", "times", "serif"],
  widths: liberationSerif as FaceWidthTable,
  pageFamily: '"Proscenium Serif", serif',
  document: { alternative: "Liberation Serif", generic: "roman", pitch: "variable", embeds: false },
  note: "Set in Liberation Serif, which has Times New Roman's widths, so pages break the same on every computer. A PDF carries it; a word processor file names Times New Roman.",
};

export const COURIER_NEW: ScriptFace = {
  id: "courier-new",
  name: "Courier New",
  family: "Courier New, Liberation Mono, monospace",
  fallbacks: ["liberation mono", "cousine", "courier", "monospace"],
  widths: null,
  pageFamily: '"Proscenium Mono", monospace',
  document: { alternative: "Liberation Mono", generic: "modern", pitch: "fixed", embeds: false },
  note: "Set in Liberation Mono, which has Courier New's widths, on the same grid as Courier Prime, so pages break as they do in Courier Prime. A PDF carries it; a word processor file names Courier New.",
};

export const ARIAL: ScriptFace = {
  id: "arial",
  name: "Arial",
  family: "Arial, Liberation Sans, sans-serif",
  fallbacks: ["liberation sans", "arimo", "helvetica", "sans-serif"],
  widths: liberationSans as FaceWidthTable,
  pageFamily: '"Proscenium Sans", sans-serif',
  document: { alternative: "Liberation Sans", generic: "swiss", pitch: "variable", embeds: false },
  note: "Set in Liberation Sans, which has Arial's widths, so pages break the same on every computer. A PDF carries it; a word processor file names Arial.",
};

export const GEORGIA: ScriptFace = {
  id: "georgia",
  name: "Georgia",
  family: "Georgia, Gelasio, serif",
  fallbacks: ["gelasio", "serif"],
  widths: gelasio as FaceWidthTable,
  pageFamily: '"Proscenium Georgia", serif',
  document: { alternative: "Gelasio", generic: "roman", pitch: "variable", embeds: false },
  note: "Set in Gelasio, which has Georgia's widths for English and the common accented letters, so pages break the same on every computer. A PDF carries it; a word processor file names Georgia.",
};

export const CALIBRI: ScriptFace = {
  id: "calibri",
  name: "Calibri",
  family: "Calibri, Carlito, sans-serif",
  fallbacks: ["carlito", "sans-serif"],
  widths: carlito as FaceWidthTable,
  pageFamily: '"Proscenium Calibri", sans-serif',
  document: { alternative: "Carlito", generic: "swiss", pitch: "variable", embeds: false },
  note: "Set in Carlito, which has Calibri's widths, so pages break the same on every computer. A PDF carries it; a word processor file names Calibri.",
};

export const CAMBRIA: ScriptFace = {
  id: "cambria",
  name: "Cambria",
  family: "Cambria, Caladea, serif",
  fallbacks: ["caladea", "serif"],
  widths: caladea as FaceWidthTable,
  pageFamily: '"Proscenium Cambria", serif',
  document: { alternative: "Caladea", generic: "roman", pitch: "variable", embeds: false },
  note: "Set in Caladea, which has Cambria's widths for Western and Central European letters, so pages break the same on every computer. A PDF carries it; a word processor file names Cambria.",
};

/** The width of a measured face's digit zero, in em: what CSS calls `ch`. */
export function digitEm(table: FaceWidthTable): number {
  const run = table.styles.regular.runs.find(
    ([first, count]) => first <= 0x30 && 0x30 < first + count,
  );
  return (run ? run[2] : table.styles.regular.missing) / table.unitsPerEm;
}

/** The faces the app carries, in the order the designer offers them. */
export const SCRIPT_FACES: readonly ScriptFace[] = [
  COURIER_PRIME,
  COURIER_NEW,
  TIMES_NEW_ROMAN,
  ARIAL,
  GEORGIA,
  CALIBRI,
  CAMBRIA,
];

/** A family's names, unquoted and lower case, in order. */
export function familyParts(family: string): string[] {
  return family.split(",").map((part) =>
    part
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2")
      .toLowerCase(),
  );
}

/** The carried face a name is, lower case, or null. */
function carriedNamed(name: string | undefined): ScriptFace | null {
  return SCRIPT_FACES.find((face) => face.name.toLowerCase() === name) ?? null;
}

/**
 * The installed font a family names first, as written, or null when it names
 * a carried face first. A font is named first and a carried face second
 * (docs/app/formatting/formats-and-layout.md#FMT-201).
 */
export function installedFontNamed(family: string): string | null {
  const parts = familyParts(family);
  if (parts.length < 2 || carriedNamed(parts[0]) || !carriedNamed(parts[1])) return null;
  return family
    .split(",")[0]
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2");
}

/** The carried face that stands in for a family's installed font, or null when it names none. */
export function standInOf(family: string): ScriptFace | null {
  return installedFontNamed(family) === null ? null : carriedNamed(familyParts(family)[1]);
}

/** CSS's generic families: never a font's own name. */
export const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
  "fangsong",
]);

/**
 * Whether a font's name can be written in a format's family: letters, digits,
 * spaces, dots, hyphens and underscores, as validation takes them, and no
 * generic family's name.
 */
export function fontNameSupported(name: string): boolean {
  return (
    /^[A-Za-z0-9._-](?:[A-Za-z0-9 ._-]*[A-Za-z0-9._-])?$/.test(name) &&
    !GENERIC_FAMILIES.has(name.toLowerCase())
  );
}

/** The family the designer writes for an installed font and its stand-in. */
export function installedFamily(font: string, standIn: ScriptFace): string {
  return `"${font}", ${standIn.family}`;
}

/** An installed font as the app measured it here (docs/app/formatting/formats-and-layout.md#FMT-200). */
export interface MeasuredFont {
  /** The family's name, as the computer's font service gives it. */
  family: string;
  /** The files measured, each style's or the nearest style's the family has. */
  files: Record<FaceStyleKey, Uint8Array>;
  /** Whether a PDF may carry a subset of it, or only each file whole. */
  whole: boolean;
  widths: FaceWidthTable;
  /** The name the page draws its files under: the app's own, never the font's. */
  pageName: string;
  /** Whether every character is one width, which the designer's stand-in follows. */
  monospace: boolean;
}

const measured = new Map<string, MeasuredFont>();
const installedFaces = new Map<string, ScriptFace>();
const listeners = new Set<() => void>();
let measuredVersion = 0;

/**
 * Keeps a font measured on this computer, so a format that names it is set in
 * it, and tells whoever lays out a format to do so again.
 */
export function addMeasuredFont(font: MeasuredFont): void {
  measured.set(font.family.toLowerCase(), font);
  changed(font.family);
}

/** Forgets a font measured here, when the computer no longer has it. */
export function removeMeasuredFont(family: string): void {
  if (measured.delete(family.toLowerCase())) changed(family);
}

function changed(family: string): void {
  for (const key of [...installedFaces.keys()])
    if (key.startsWith(`${family.toLowerCase()}\n`)) installedFaces.delete(key);
  measuredVersion += 1;
  for (const listener of listeners) listener();
}

/** The font measured here under a family's name, or null. */
export function measuredFont(family: string): MeasuredFont | null {
  return measured.get(family.toLowerCase()) ?? null;
}

/** Called when a font is measured; returns its unsubscribe. */
export function onMeasuredFont(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever a font is measured, for a memo to depend on. */
export function measuredFontsVersion(): number {
  return measuredVersion;
}

/** An installed font measured here, as a face set with its stand-in's kind. */
function installedFace(font: MeasuredFont, standIn: ScriptFace): ScriptFace {
  const key = `${font.family.toLowerCase()}\n${standIn.id}`;
  let face = installedFaces.get(key);
  if (!face) {
    face = {
      id: "installed",
      name: font.family,
      family: installedFamily(font.family, standIn),
      fallbacks: [],
      widths: font.widths,
      pageFamily: `"${font.pageName}", ${standIn.pageFamily ?? standIn.family}`,
      document: {
        alternative: standIn.name,
        generic: standIn.document.generic,
        pitch: font.monospace ? "fixed" : "variable",
        embeds: false,
      },
      note: `On this computer only. Where ${font.family} isn't installed, the script is set in ${standIn.name}.`,
    };
    installedFaces.set(key, face);
  }
  return face;
}

/**
 * The face a family names first: a carried face, or an installed font the app
 * has measured here. Null when it names neither.
 */
export function faceNamedBy(family: string): ScriptFace | null {
  const carried = carriedNamed(familyParts(family)[0]);
  if (carried) return carried;
  const font = installedFontNamed(family);
  const standIn = standInOf(family);
  const here = font === null ? null : measuredFont(font);
  return here && standIn ? installedFace(here, standIn) : null;
}

/**
 * The face a format sets its script in: the face it names first where the app
 * has it, else the carried face that stands in for an installed font, else
 * Courier Prime.
 */
export function faceOf(spec: { type: { family: string } }): ScriptFace {
  return faceNamedBy(spec.type.family) ?? standInOf(spec.type.family) ?? COURIER_PRIME;
}

/**
 * The installed font a format names that is not set here, or null: on a
 * device where the app has not measured it, the stand-in sets the script
 * instead (docs/app/formatting/formats-and-layout.md#FMT-203).
 */
export function fontMissingHere(spec: { type: { family: string } }): string | null {
  const font = installedFontNamed(spec.type.family);
  return font !== null && !measuredFont(font) ? font : null;
}

/**
 * The family the page sets: the face's own name for its files, or a format's
 * own family when Courier Prime is named first. Never an installed font's own
 * name, which would let the computer draw it unmeasured.
 */
export function pageFamilyOf(spec: { type: { family: string } }): string {
  const face = faceOf(spec);
  if (face.pageFamily) return face.pageFamily;
  return faceNamedBy(spec.type.family) === face ? spec.type.family : face.family;
}
