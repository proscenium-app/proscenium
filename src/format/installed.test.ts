// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A font installed on the computer, as the format layer sees it
 * (docs/app/formatting/formats-and-layout.md#FMT-D113): measured
 * from its files by the same code as a carried face, set wherever the app has
 * measured it, and set in its stand-in everywhere else.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import dgModernRaw from "../../formats/dg-modern.json";
import { paginateDoc } from "../layout";
import { formatToCss } from "./css";
import { embeddingOf, embeddingOfFont, faceTable } from "./face-table";
import {
  ARIAL,
  COURIER_PRIME,
  type FaceStyleKey,
  TIMES_NEW_ROMAN,
  addMeasuredFont,
  faceNamedBy,
  faceOf,
  fontMissingHere,
  installedFamily,
  installedFontNamed,
  measuredFontsVersion,
  onMeasuredFont,
  pageFamilyOf,
  removeMeasuredFont,
  standInOf,
} from "./faces";
import type { FormatSpec } from "./spec";
import { validateFormatSpec } from "./validate";

function spec(family: string): FormatSpec {
  const raw = structuredClone(dgModernRaw) as { type: { family: string } };
  raw.type.family = family;
  const v = validateFormatSpec(raw);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
}

const files = (stem: string): Record<FaceStyleKey, Uint8Array> => {
  const one = (style: string) =>
    new Uint8Array(readFileSync(new URL(`../pdf/fonts/${stem}-${style}.ttf`, import.meta.url)));
  return {
    regular: one("Regular"),
    bold: one("Bold"),
    italic: one("Italic"),
    boldItalic: one("BoldItalic"),
  };
};

/** A made-up installed family, drawn from the carried Liberation Sans. */
const SMOKE = "Smoke Sans";
function measureSmoke() {
  const bytes = files("LiberationSans");
  addMeasuredFont({
    family: SMOKE,
    files: bytes,
    whole: false,
    widths: faceTable(bytes),
    pageName: "Proscenium Installed 1",
    monospace: false,
  });
}

afterEach(() => removeMeasuredFont(SMOKE));

describe("docs/app/formatting/formats-and-layout.md#FMT-200", () => {
  test("a font measured from a carried face's files has that face's very table", () => {
    expect(faceTable(files("LiberationSerif"))).toEqual(TIMES_NEW_ROMAN.widths!);
    expect(faceTable(files("LiberationSans"))).toEqual(ARIAL.widths!);
  });

  test("the embedding flags: installable, preview and print, editable embed; restricted and bitmaps don't", () => {
    expect(embeddingOf(0)).toBe("subset");
    expect(embeddingOf(0x0004)).toBe("subset");
    expect(embeddingOf(0x0008)).toBe("subset");
    expect(embeddingOf(0x0002)).toBe("restricted");
    expect(embeddingOf(0x0008 | 0x0100)).toBe("whole");
    expect(embeddingOf(0x0200)).toBe("bitmap");
    expect(embeddingOfFont(files("LiberationSerif").regular)).toBe("subset");
    expect(embeddingOfFont(files("Gelasio").bold)).toBe("subset");
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-201", () => {
  const family = installedFamily("Garamond Premier Pro", TIMES_NEW_ROMAN);

  test("a format names the font first and its stand-in after it", () => {
    expect(family).toBe('"Garamond Premier Pro", Times New Roman, Liberation Serif, serif');
    expect(installedFontNamed(family)).toBe("Garamond Premier Pro");
    expect(standInOf(family)).toBe(TIMES_NEW_ROMAN);
    expect(installedFontNamed(TIMES_NEW_ROMAN.family)).toBeNull();
    expect(standInOf(TIMES_NEW_ROMAN.family)).toBeNull();
    expect(installedFontNamed("Garamond, serif")).toBeNull();
  });

  test("validation takes a font and a stand-in, and nothing looser", () => {
    for (const ok of [
      family,
      '"Garamond Premier Pro", Times New Roman',
      installedFamily("Iosevka Term", COURIER_PRIME),
      "Optima, Arial, Liberation Sans",
    ])
      expect({
        ok,
        valid: validateFormatSpec({ ...dgModernRaw, type: { ...dgModernRaw.type, family: ok } }).ok,
      }).toEqual({ ok, valid: true });
    for (const bad of [
      "Garamond, serif",
      "Garamond",
      "serif, Times New Roman",
      '"Garamond", Times New Roman, Courier New',
      "Garamond, Optima, Times New Roman",
    ]) {
      const v = validateFormatSpec({ ...dgModernRaw, type: { ...dgModernRaw.type, family: bad } });
      expect({ bad, valid: v.ok }).toEqual({ bad, valid: false });
      if (!v.ok) expect(v.errors.join("\n")).toContain("a face the app carries to stand in for it");
    }
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-202", () => {
  test("where it is measured, the format is set in the font, under the app's own name", () => {
    const named = spec(installedFamily(SMOKE, TIMES_NEW_ROMAN));
    const before = measuredFontsVersion();
    let heard = 0;
    const stop = onMeasuredFont(() => (heard += 1));
    measureSmoke();
    stop();
    expect(heard).toBe(1);
    expect(measuredFontsVersion()).toBe(before + 1);
    const face = faceOf(named);
    expect(face.id).toBe("installed");
    expect(face.name).toBe(SMOKE);
    expect(face.widths).toEqual(ARIAL.widths!);
    expect(face.document).toEqual({
      alternative: "Times New Roman",
      generic: "roman",
      pitch: "variable",
      embeds: false,
    });
    expect(faceNamedBy(named.type.family)).toBe(face);
    expect(fontMissingHere(named)).toBeNull();
    expect(pageFamilyOf(named)).toBe('"Proscenium Installed 1", "Proscenium Serif", serif');
    expect(formatToCss(named)).toContain("font-kerning: none;");
  });

  test("the paginator sets it with its own widths", () => {
    const doc = {
      type: "doc" as const,
      content: Array.from({ length: 12 }, (_, i) => ({
        type: "action" as const,
        content: [
          {
            type: "text" as const,
            text: `Iced tea, William whatever's WWII ${i} Mmm, lit illicit well-known minimum jiffy quay harbour lighthouse keeper's if I'll mind it, ${"wall mummy ".repeat(i)}`,
          },
        ],
      })),
    };
    const lines = (s: FormatSpec) =>
      paginateDoc(doc, s)
        .pages.flatMap((page) => page.lines)
        .map((line) => line.text);
    const named = spec(installedFamily(SMOKE, TIMES_NEW_ROMAN));
    const inStandIn = lines(named);
    expect(inStandIn).toEqual(lines(spec(TIMES_NEW_ROMAN.family)));
    measureSmoke();
    const inFont = lines(named);
    expect(inFont).toEqual(lines(spec(ARIAL.family)));
    expect(inFont).not.toEqual(inStandIn);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-203", () => {
  test("where it is not measured, the stand-in sets the script, and says so", () => {
    for (const standIn of [TIMES_NEW_ROMAN, COURIER_PRIME]) {
      const named = spec(installedFamily("Garamond Premier Pro", standIn));
      expect(faceOf(named)).toBe(standIn);
      expect(fontMissingHere(named)).toBe("Garamond Premier Pro");
      // Never the font's own name, which the computer could draw unmeasured.
      expect(pageFamilyOf(named)).not.toContain("Garamond");
      expect(formatToCss(named)).not.toContain("Garamond");
    }
    expect(pageFamilyOf(spec(COURIER_PRIME.family))).toBe(COURIER_PRIME.family);
  });

  test("a font forgotten falls back to its stand-in", () => {
    const named = spec(installedFamily(SMOKE, TIMES_NEW_ROMAN));
    measureSmoke();
    expect(faceOf(named).id).toBe("installed");
    removeMeasuredFont(SMOKE);
    expect(faceOf(named)).toBe(TIMES_NEW_ROMAN);
    expect(fontMissingHere(named)).toBe(SMOKE);
  });
});
