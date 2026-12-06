// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Smoke reads an export's words with pdf-text.mjs: here it reads a PDF the
 * app's own renderer made of a known page, line for line, with each line
 * where the format sets it.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import dgModernRaw from "../formats/dg-modern.json";
import { parse } from "../src/fountain";
import { validateFormatSpec } from "../src/format/validate";
import { paginateDoc } from "../src/layout";
import { renderPdf, type PdfFontBytes } from "../src/pdf/render";
import { cmapOf, pdfLines } from "./pdf-text.mjs";

const ttf = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../src/pdf/fonts/${name}`, import.meta.url))));

const FONTS: PdfFontBytes = {
  regular: ttf("CourierPrime-Regular.ttf"),
  bold: ttf("CourierPrime-Bold.ttf"),
  italic: ttf("CourierPrime-Italic.ttf"),
  boldItalic: ttf("CourierPrime-BoldItalic.ttf"),
};

const spec = (() => {
  const v = validateFormatSpec(dgModernRaw);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
})();

describe("the lines a PDF draws", () => {
  it("reads each line's words and where it starts", async () => {
    const script = [
      "# ACT ONE",
      "",
      "A diner.",
      "",
      "JANE",
      "(beat)",
      "We're closed.",
      "",
      "> END OF PLAY <",
      "",
    ].join("\n");
    const layout = paginateDoc(parse(script).doc, spec);
    const lines = await pdfLines(await renderPdf({ layout, spec, meta: {}, fonts: FONTS }));
    const texts = lines.map((l: { text: string }) => l.text);
    for (const want of ["ACT ONE", "A diner.", "JANE", "(beat)", "We're closed.", "END OF PLAY"]) {
      expect(texts).toContain(want);
    }
    const at = (text: string) => lines.find((l: { text: string }) => l.text === text);
    // Courier Prime's cells: a centred line's middle is the act heading's.
    const middle = (text: string) => {
      const line = at(text);
      return line.x + (text.length * line.size * 0.6) / 2;
    };
    expect(Math.abs(middle("END OF PLAY") - middle("ACT ONE"))).toBeLessThan(2);
    expect(at("We're closed.").x).toBeLessThan(at("(beat)").x);
    expect(at("ACT ONE").y).toBeGreaterThan(at("END OF PLAY").y);
  });

  it("reads a ToUnicode map's single codes and its ranges", () => {
    const map = cmapOf(
      "2 beginbfchar\n<0001> <0041>\n<0002> <00E9>\nendbfchar\n1 beginbfrange\n<0010> <0012> <0061>\nendbfrange",
    );
    expect(map.get(1)).toBe("A");
    expect(map.get(2)).toBe("é");
    expect([map.get(0x10), map.get(0x11), map.get(0x12)]).toEqual(["a", "b", "c"]);
  });
});
