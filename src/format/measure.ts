// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Measuring a proportional script face
 * (docs/app/formatting/formats-and-layout.md#FMT-191). The paginator, the
 * page view, the PDF and the documents all ask here how wide a piece of the
 * script is, so none of them can disagree with another.
 *
 * A line's width is the sum of its characters' advances from the face's
 * width table (faces.ts), each in its own style (the element's, with the
 * writer's bold and italic over it), plus the tracking. Kerning and ligatures
 * are off on every surface (docs/app/formatting/formats-and-layout.md#FMT-189), so nothing else moves a character.
 *
 * Courier Prime is never measured here: its pages keep the one-cell grid of
 * metrics.ts, the same arithmetic as ever (docs/app/formatting/formats-and-layout.md#FMT-191's last sentence).
 */
import { faceOf, type FaceStyleKey, type FaceWidthTable } from "./faces";
import { charAdvanceIn, charsPerLine } from "./metrics";
import type { ElementFontStyle, FormatSpec } from "./spec";

/**
 * How much wider than the paginator's each column is on screen
 * (docs/app/formatting/formats-and-layout.md#FMT-192): more than any rounding
 * a web view does, so it never breaks a line the paginator keeps whole.
 */
export const PAGE_SLACK_EM = 0.02;

/**
 * A break is marked for the page view to make itself when the word after it
 * would have ended within this much past the column: twice the slack, so
 * whatever a web view's rounding, it either takes the break or is told to.
 */
export const TIGHT_BREAK_EM = 2 * PAGE_SLACK_EM;

/** Bold and italic over a span of a block's text, as StyleRun carries them. */
export interface Emphasis {
  start: number;
  end: number;
  bold: boolean;
  italic: boolean;
}

const NO_RUNS: readonly Emphasis[] = [];

const maps = new WeakMap<FaceWidthTable, Record<FaceStyleKey, Map<number, number>>>();

/** The table's runs as one lookup per style, built the first time a face is measured. */
function lookup(table: FaceWidthTable): Record<FaceStyleKey, Map<number, number>> {
  let built = maps.get(table);
  if (!built) {
    const one = (style: FaceStyleKey) => {
      const map = new Map<number, number>();
      for (const [first, count, width] of table.styles[style].runs)
        for (let k = 0; k < count; k++) map.set(first + k, width);
      return map;
    };
    built = {
      regular: one("regular"),
      bold: one("bold"),
      italic: one("italic"),
      boldItalic: one("boldItalic"),
    };
    maps.set(table, built);
  }
  return built;
}

export function styleKey(bold: boolean, italic: boolean): FaceStyleKey {
  return bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular";
}

export function baseEmphasis(style: ElementFontStyle): { bold: boolean; italic: boolean } {
  return {
    bold: style === "bold" || style === "bold-italic",
    italic: style === "italic" || style === "bold-italic",
  };
}

/** The format's width table, or null when its face is the grid. */
export function measuredFace(spec: FormatSpec): FaceWidthTable | null {
  return faceOf(spec).widths;
}

/** One character's advance in em, in one style of the face. */
export function charEm(table: FaceWidthTable, codePoint: number, style: FaceStyleKey): number {
  const width = lookup(table)[style].get(codePoint) ?? table.styles[style].missing;
  return width / table.unitsPerEm;
}

/**
 * The width of each UTF-16 unit of `text`, in em: its character's advance in
 * its style, plus the tracking. A character outside the basic plane is all on
 * its first unit, so no break falls inside it.
 */
export function textEms(
  table: FaceWidthTable,
  text: string,
  base: ElementFontStyle,
  runs: readonly Emphasis[] = NO_RUNS,
  letterSpacing = 0,
): Float64Array {
  const out = new Float64Array(text.length);
  const { bold, italic } = baseEmphasis(base);
  const styles = lookup(table);
  for (let i = 0; i < text.length; i++) {
    let b = bold;
    let it = italic;
    if (runs.length && !(b && it)) {
      for (const run of runs) {
        if (run.start <= i && i < run.end) {
          b ||= run.bold;
          it ||= run.italic;
        }
      }
    }
    const style = styleKey(b, it);
    const code = text.codePointAt(i)!;
    const width = styles[style].get(code) ?? table.styles[style].missing;
    out[i] = width / table.unitsPerEm + letterSpacing;
    if (code > 0xffff) i += 1;
  }
  return out;
}

/** The sum of a span of widths. */
export function sumEms(widths: Float64Array, start = 0, end = widths.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += widths[i];
  return sum;
}

export function emToIn(spec: FormatSpec, em: number): number {
  return (em * spec.type.size) / 72;
}

export function inToEm(spec: FormatSpec, inches: number): number {
  return (inches * 72) / spec.type.size;
}

/**
 * How wide `text` prints, in inches: by the grid for Courier Prime, exactly
 * as the engine always counted it, and measured for any other face.
 */
export function textWidthIn(
  spec: FormatSpec,
  text: string,
  base: ElementFontStyle = "regular",
  runs: readonly Emphasis[] = NO_RUNS,
  letterSpacing = 0,
): number {
  const table = measuredFace(spec);
  if (!table) return text.length * charAdvanceIn(spec, letterSpacing);
  return emToIn(spec, sumEms(textEms(table, text, base, runs, letterSpacing)));
}

/**
 * The cell a writer places a block at on a page before the script, in
 * inches: one character of the grid, or one digit of a measured face (CSS
 * `ch`), docs/app/formatting/formats-and-layout.md#FMT-191.
 */
export function cellIn(spec: FormatSpec): number {
  const table = measuredFace(spec);
  return table ? emToIn(spec, charEm(table, 0x30, "regular")) : charAdvanceIn(spec);
}

/** Whole cells across a width: the grid's characters per line, or a measured face's digits. */
export function cellsPerLine(spec: FormatSpec, widthIn: number): number {
  if (!measuredFace(spec)) return charsPerLine(spec, widthIn);
  return Math.max(1, Math.floor(widthIn / cellIn(spec) + 1e-9));
}
