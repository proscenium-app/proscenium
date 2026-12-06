// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A face's width table, from its font files: the one code that measures every
 * face. `scripts/face-metrics.mjs` writes the carried faces' tables with it
 * (docs/app/formatting/formats-and-layout.md#FMT-189), and the app measures a
 * font installed on the computer with it where it is chosen
 * (docs/app/formatting/formats-and-layout.md#FMT-200).
 *
 * Every character a style maps, with its advance in font units, run-length
 * coded over consecutive characters of the same width.
 */
import fontkit from "@pdf-lib/fontkit";
import type { FaceStyleKey, FaceWidthTable } from "./faces";

const SPACE = 0x20;
const NO_BREAK_SPACE = 0xa0;

/** One style's widths, with the font's own name and unit. */
export interface StyleWidths {
  unitsPerEm: number;
  /** The family and version, as the font's name table gives them. */
  name: string;
  /** The advance of the glyph a missing character is drawn with. */
  missing: number;
  runs: number[][];
}

/**
 * One style's widths: the missing-character glyph's, and runs of [first code
 * point, count, width]. A face without a no-break space measures one as a
 * space, which is how Chromium and WebKit draw it.
 */
export function styleWidths(bytes: Uint8Array): StyleWidths {
  const font = fontkit.create(bytes);
  const widths = new Map(
    font.characterSet.map((cp) => [cp, font.glyphForCodePoint(cp).advanceWidth]),
  );
  const space = widths.get(SPACE);
  if (!widths.has(NO_BREAK_SPACE) && space !== undefined) widths.set(NO_BREAK_SPACE, space);
  const runs: number[][] = [];
  for (const [cp, width] of [...widths].sort((a, b) => a[0] - b[0])) {
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === cp && last[2] === width) last[1] += 1;
    else runs.push([cp, 1, width]);
  }
  const records = (font as unknown as { name?: { records?: { version?: { en?: string } } } }).name
    ?.records;
  const version = (records?.version?.en ?? "").split(";")[0];
  return {
    unitsPerEm: font.unitsPerEm,
    name: `${font.familyName ?? ""} ${version}`.trim(),
    missing: font.getGlyph(0).advanceWidth,
    runs,
  };
}

/**
 * A face's whole table from its four styles' files, in the order given. Each
 * style's widths are in that style's own units; the table's unit is the last
 * style's, as every face's four files share one.
 */
export function faceTable(files: Record<FaceStyleKey, Uint8Array>): FaceWidthTable {
  const styles = {} as FaceWidthTable["styles"];
  let unitsPerEm = 0;
  let name = "";
  for (const [style, bytes] of Object.entries(files) as [FaceStyleKey, Uint8Array][]) {
    const widths = styleWidths(bytes);
    unitsPerEm = widths.unitsPerEm;
    name ||= widths.name.replace(/ Version /, " ");
    styles[style] = { missing: widths.missing, runs: widths.runs };
  }
  return { name, unitsPerEm, styles };
}

/**
 * What a font's licence lets a document do with it, from its OpenType
 * embedding flags (the OS/2 table's fsType): `subset` and `whole` may be
 * embedded in a PDF, `whole` only as the whole file; `restricted` may not be
 * embedded at all, and neither may a font of bitmaps alone.
 */
export type Embedding = "subset" | "whole" | "restricted" | "bitmap";

export function embeddingOf(fsType: number): Embedding {
  // Bits 0-3: the licence. 0x0002 alone is restricted; 0x0004 (preview and
  // print), 0x0008 (editable) and 0 (installable) allow it.
  if ((fsType & 0x000f) === 0x0002) return "restricted";
  if (fsType & 0x0200) return "bitmap";
  if (fsType & 0x0100) return "whole";
  return "subset";
}

/** fontkit reads fsType as named flags; these are their bits. */
const FS_TYPE_BITS = {
  noEmbedding: 0x0002,
  viewOnly: 0x0004,
  editable: 0x0008,
  noSubsetting: 0x0100,
  bitmapOnly: 0x0200,
} as const;

/** A font file's embedding, as its own OS/2 table says it. A font with none allows it. */
export function embeddingOfFont(bytes: Uint8Array): Embedding {
  const font = fontkit.create(bytes) as unknown as {
    "OS/2"?: { fsType?: Partial<Record<keyof typeof FS_TYPE_BITS, boolean>> };
  };
  const flags = font["OS/2"]?.fsType ?? {};
  let fsType = 0;
  for (const [flag, bit] of Object.entries(FS_TYPE_BITS))
    if (flags[flag as keyof typeof FS_TYPE_BITS]) fsType |= bit;
  return embeddingOf(fsType);
}
