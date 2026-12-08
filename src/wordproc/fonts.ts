// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The type a .docx or .odt names and carries
 * (docs/app/formatting/formats-and-layout.md#FMT-154): the format's own
 * family, with its four faces embedded — the same Courier Prime files the PDF
 * embeds, which the SIL Open Font License lets a document carry and whose
 * embedding flags say installable — and the family's next name as the
 * fallback for a reader that ignores embedded fonts.
 *
 * Every other face is named for a font a script call asks for, and a document
 * names that font, with the free face it is set in as its alternative, and
 * carries no face: a Times New Roman format names Times New Roman, with
 * Liberation Serif. Every word processor its readers use has one or the
 * other, and both set the same widths
 * (docs/app/formatting/formats-and-layout.md#FMT-194).
 */
import { faceNamedBy, faceOf, type FormatSpec } from "../format";

export interface FontFaces {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
  boldItalic: Uint8Array;
}

export const FACES = ["regular", "bold", "italic", "boldItalic"] as const;
export type Face = (typeof FACES)[number];

/** The names in the format's family, in order, without quotes. */
export function familyNames(spec: FormatSpec): { primary: string; fallback: string } {
  const face = faceOf(spec);
  if (!face.document.embeds) return { primary: face.name, fallback: face.document.alternative };
  // A font installed on another computer, not set here, is its stand-in's
  // family: never named, since the document carries the stand-in's files.
  const family = faceNamedBy(spec.type.family) === face ? spec.type.family : face.family;
  const names = family
    .split(",")
    .map((name) => name.trim().replace(/^["']|["']$/g, ""))
    .filter((name) => name && name !== "monospace");
  return { primary: names[0] ?? "Courier Prime", fallback: names[1] ?? "Courier New" };
}
