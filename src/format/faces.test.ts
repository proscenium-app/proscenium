// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The script faces (docs/app/formatting/formats-and-layout.md#FMT-189,
 * docs/app/formatting/formats-and-layout.md#FMT-201, docs/app/formatting/formats-and-layout.md#FMT-191): each measured face's table is its font files' own
 * widths, a family names its face, and every width is summed the way the
 * paginator sums it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MEASURED_FACES, faceTable, serializeTable } from "../../scripts/face-metrics.mjs";
import dgModernRaw from "../../formats/dg-modern.json";
import {
  ARIAL,
  CALIBRI,
  CAMBRIA,
  COURIER_NEW,
  COURIER_PRIME,
  GEORGIA,
  SCRIPT_FACES,
  TIMES_NEW_ROMAN,
  digitEm,
  faceNamedBy,
  faceOf,
} from "./faces";
import { charsPerLine, charAdvanceIn } from "./metrics";
import {
  cellIn,
  cellsPerLine,
  charEm,
  emToIn,
  measuredFace,
  sumEms,
  textEms,
  textWidthIn,
} from "./measure";
import { ORIGINAL_ASCII_WIDTHS } from "./faces.originals";
import { validateFormatSpec } from "./validate";
import type { FormatSpec } from "./spec";

function spec(family?: string): FormatSpec {
  const raw = structuredClone(dgModernRaw) as { type: { family: string } };
  if (family) raw.type.family = family;
  const v = validateFormatSpec(raw);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
}

const ROOT = new URL("../../", import.meta.url);

describe("docs/app/formatting/formats-and-layout.md#FMT-189", () => {
  test("each measured face's table is the widths its bundled files give", () => {
    for (const face of MEASURED_FACES) {
      const fromFiles = serializeTable(
        faceTable(face.files, (path) => new Uint8Array(readFileSync(new URL(path, ROOT)))),
      );
      expect(readFileSync(new URL(face.table, ROOT), "utf8")).toBe(fromFiles);
    }
  });

  test("Times New Roman is measured from Liberation Serif, Courier Prime is the grid", () => {
    expect(TIMES_NEW_ROMAN.widths?.name).toStartWith("Liberation Serif");
    expect(TIMES_NEW_ROMAN.widths?.unitsPerEm).toBe(2048);
    expect(COURIER_PRIME.widths).toBeNull();
    expect(SCRIPT_FACES.map((face) => face.name)).toEqual([
      "Courier Prime",
      "Courier New",
      "Times New Roman",
      "Arial",
      "Georgia",
      "Calibri",
      "Cambria",
    ]);
  });

  test("each face drawn in another is measured from the face it is drawn in", () => {
    expect(COURIER_NEW.widths).toBeNull();
    expect(ARIAL.widths?.name).toBe("Liberation Sans 2.1.5");
    expect(GEORGIA.widths?.name).toBe("Gelasio 1.008");
    expect(CALIBRI.widths?.name).toBe("Carlito 1.103");
    expect(CAMBRIA.widths?.name).toBe("Caladea 1.002");
    for (const face of SCRIPT_FACES) {
      if (face === COURIER_PRIME) continue;
      expect(face.document.embeds).toBe(false);
      expect(face.pageFamily).toStartWith('"Proscenium ');
      expect(face.family.split(", ")[1].toLowerCase()).toBe(face.fallbacks[0]);
    }
  });

  // docs/app/formatting/formats-and-layout.md#FMT-D112: every printable ASCII
  // character is as wide as in the font the face is named for, in all four
  // styles (Cambria's to half of Caladea's unit, a thousandth of an em), but
  // the few the table names.
  test("each measured face has its namesake's widths for every printable ASCII character", () => {
    const differs: Record<string, string> = {
      "Georgia boldItalic": "j", // 1/2048 em
      "Cambria boldItalic": "$`", // 0.018 em and 0.063 em
    };
    for (const face of [TIMES_NEW_ROMAN, ARIAL, GEORGIA, CALIBRI, CAMBRIA]) {
      const original = ORIGINAL_ASCII_WIDTHS[face.id];
      const table = face.widths!;
      const within = table.unitsPerEm === original.unitsPerEm ? 1e-12 : 0.5 / table.unitsPerEm;
      for (const style of ["regular", "bold", "italic", "boldItalic"] as const) {
        const widths = original.styles[style].split(" ").map(Number);
        const off = widths
          .flatMap((units, i) =>
            Math.abs(charEm(table, 0x20 + i, style) - units / original.unitsPerEm) > within
              ? [String.fromCharCode(0x20 + i)]
              : [],
          )
          .join("");
        expect(`${face.name} ${style}: ${off}`).toBe(
          `${face.name} ${style}: ${differs[`${face.name} ${style}`] ?? ""}`,
        );
      }
    }
  });

  test("Courier New's grid is Courier Prime's: every printable ASCII character one cell", () => {
    const original = ORIGINAL_ASCII_WIDTHS["courier-new"];
    for (const style of ["regular", "bold", "italic", "boldItalic"] as const) {
      const widths = new Set(original.styles[style].split(" "));
      expect([...widths]).toEqual(["1229"]);
    }
    const mono = spec(COURIER_NEW.family);
    expect(cellsPerLine(mono, 6)).toBe(cellsPerLine(spec(), 6));
    expect(charAdvanceIn(mono)).toBe(charAdvanceIn(spec()));
  });

  test("a face without a no-break space measures one as a space", () => {
    const carlito = CALIBRI.widths!;
    for (const style of ["regular", "bold", "italic", "boldItalic"] as const)
      expect(charEm(carlito, 0xa0, style)).toBe(charEm(carlito, 0x20, style));
  });

  test("Times New Roman's widths: digits half an em, space and period a quarter", () => {
    const table = TIMES_NEW_ROMAN.widths!;
    expect(digitEm(table)).toBe(0.5);
    for (const style of ["regular", "bold", "italic", "boldItalic"] as const) {
      expect(charEm(table, 0x30, style)).toBe(0.5);
      expect(charEm(table, 0x20, style)).toBe(0.25);
      expect(charEm(table, 0x2e, style)).toBe(0.25);
    }
    // Times New Roman's own advances, in its 2048 units: M 1821, i 569, W 1933.
    expect(charEm(table, 0x4d, "regular")).toBe(1821 / 2048);
    expect(charEm(table, 0x69, "regular")).toBe(569 / 2048);
    expect(charEm(table, 0x57, "regular")).toBe(1933 / 2048);
    // Bold is wider than regular where Times New Roman's is.
    expect(charEm(table, 0x61, "bold")).toBeGreaterThan(charEm(table, 0x61, "regular"));
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-201", () => {
  test("a family names its face first; any other family is Courier Prime", () => {
    expect(faceNamedBy("Times New Roman, Liberation Serif, serif")).toBe(TIMES_NEW_ROMAN);
    expect(faceNamedBy("'Times New Roman', serif")).toBe(TIMES_NEW_ROMAN);
    expect(faceNamedBy('"Courier Prime", monospace')).toBe(COURIER_PRIME);
    expect(faceNamedBy("Georgia, serif")).toBe(GEORGIA);
    expect(faceNamedBy("Garamond, serif")).toBeNull();
    expect(faceOf({ type: { family: "Garamond" } })).toBe(COURIER_PRIME);
  });

  test("validation takes each face with its own fallbacks, and refuses others", () => {
    expect(faceOf(spec(TIMES_NEW_ROMAN.family))).toBe(TIMES_NEW_ROMAN);
    expect(faceOf(spec('"Times New Roman", Tinos, Times, serif'))).toBe(TIMES_NEW_ROMAN);
    expect(faceOf(spec())).toBe(COURIER_PRIME);
    for (const family of [
      "Times New Roman, Courier New",
      "Courier Prime, serif",
      "Georgia, sans-serif",
      "Garamond, serif",
      "Liberation Sans, sans-serif",
    ]) {
      const raw = structuredClone(dgModernRaw) as { type: { family: string } };
      raw.type.family = family;
      const v = validateFormatSpec(raw);
      expect(v.ok).toBe(false);
      if (!v.ok) expect(v.errors.join("\n")).toContain("a face the app carries");
    }
    for (const face of SCRIPT_FACES) expect(faceOf(spec(face.family))).toBe(face);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-191", () => {
  const serif = spec(TIMES_NEW_ROMAN.family);
  const courier = spec();
  const table = measuredFace(serif)!;

  test("a line's width is its characters' widths, in each one's style, with the tracking", () => {
    const ems = textEms(table, "AVA", "regular");
    expect(sumEms(ems)).toBeCloseTo(3 * charEm(table, 0x41, "regular") + 0 * 1, 12);
    // Kerning is off: AV is no narrower than A and V.
    expect(sumEms(ems, 0, 2)).toBe(charEm(table, 0x41, "regular") + charEm(table, 0x56, "regular"));
    const bold = textEms(table, "a b", "regular", [
      { start: 2, end: 3, bold: true, italic: false },
    ]);
    expect(bold[2]).toBe(charEm(table, 0x62, "bold"));
    const both = textEms(table, "ab", "bold", [{ start: 0, end: 1, bold: false, italic: true }]);
    expect(both[0]).toBe(charEm(table, 0x61, "boldItalic"));
    expect(both[1]).toBe(charEm(table, 0x62, "bold"));
    const tracked = textEms(table, "ab", "regular", [], 0.1);
    expect(tracked[0]).toBeCloseTo(charEm(table, 0x61, "regular") + 0.1, 12);
  });

  test("a character the face lacks is the missing glyph's width; one outside the plane is measured once", () => {
    const missing = TIMES_NEW_ROMAN.widths!.styles.regular.missing / 2048;
    expect(textEms(table, "\u{E000}", "regular")[0]).toBe(missing);
    const astral = textEms(table, "\u{1F600}", "regular");
    expect(astral.length).toBe(2);
    expect(astral[0]).toBe(missing);
    expect(astral[1]).toBe(0);
  });

  test("Courier Prime keeps its grid: one cell a character, the same arithmetic", () => {
    expect(measuredFace(courier)).toBeNull();
    expect(cellIn(courier)).toBe(charAdvanceIn(courier));
    expect(cellsPerLine(courier, 6)).toBe(charsPerLine(courier, 6));
    expect(textWidthIn(courier, "WORDS")).toBe(5 * charAdvanceIn(courier));
  });

  test("a measured face's cell is its digit, and a width is inches of em", () => {
    expect(cellIn(serif)).toBeCloseTo(emToIn(serif, 0.5), 12);
    // 6 in at 12 pt is 36 em, 72 digits.
    expect(cellsPerLine(serif, 6)).toBe(72);
    expect(textWidthIn(serif, "0000")).toBeCloseTo(emToIn(serif, 2), 12);
  });
});
