// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Underline on a page before the script, from its file to every writer of
 * the pages (docs/app/formatting/formats-and-layout.md#FMT-215): the
 * paginator's lines, a .docx, an .odt and an .rtf. The PDF draws the same
 * lines' runs (src/pdf/plan.ts `styleSegments`).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import dgModernRaw from "../../formats/dg-modern.json";
import { parse } from "../fountain";
import { validateFormatSpec } from "../format/validate";
import { openingParagraphs } from "../layout/opening-prose";
import { styleSegments } from "../pdf/plan";
import type { FontFaces } from "./fonts";
import { buildDocument, writeScriptDocument } from "./index";
import type { WpInput } from "./model";

function ttf(name: string): Uint8Array {
  return new Uint8Array(
    readFileSync(fileURLToPath(new URL(`../pdf/fonts/${name}`, import.meta.url))),
  );
}

const FONTS: FontFaces = {
  regular: ttf("CourierPrime-Regular.ttf"),
  bold: ttf("CourierPrime-Bold.ttf"),
  italic: ttf("CourierPrime-Italic.ttf"),
  boldItalic: ttf("CourierPrime-BoldItalic.ttf"),
};

const DG = (() => {
  const v = validateFormatSpec(dgModernRaw);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
})();

const PAGE = "# A NOTE\n\nThrough the <u>red</u> door, **<u>twice</u>**.\n";

function input(): WpInput {
  const { doc, frontMatter } = parse("Title: The Tide Table\n\nMARA\nMorning.\n");
  return {
    doc,
    spec: DG,
    meta: {
      title: frontMatter.title ?? "Untitled",
      author: "",
      frontMatter: { ...frontMatter, pages: [{ id: "note", name: "Note", text: PAGE }] },
    },
    language: "en-US",
  };
}

describe("underline on a page", () => {
  it("is a run of the page's paragraph, beside its bold", () => {
    const [, body] = openingParagraphs(PAGE);
    expect(body!.text).toBe("Through the red door, twice.");
    const under = body!.runs.filter((run) => run.underline);
    expect(under.map((run) => body!.text.slice(run.start, run.end))).toEqual(["red", "twice"]);
    expect(under[1]).toMatchObject({ bold: true });
    expect(
      styleSegments(body!.text, body!.runs, { bold: false, italic: false })
        .filter((segment) => segment.underline)
        .map((segment) => segment.text),
    ).toEqual(["red", "twice"]);
  });

  it("reaches the word processor's paragraph as underlined words", () => {
    const front = buildDocument(input()).sections[0]!;
    const inlines = front.items.flatMap((item) => (item.kind === "p" ? item.inlines : []));
    const under = inlines.filter((i) => i.kind === "text" && i.underline);
    expect(under.map((i) => (i.kind === "text" ? i.text : ""))).toEqual(["red", "twice"]);
  });

  it("a .docx underlines them, an .odt and an .rtf too", () => {
    const docx = new TextDecoder().decode(
      unzipSync(writeScriptDocument("docx", input(), FONTS))["word/document.xml"]!,
    );
    expect(docx).toMatch(/<w:u w:val="single"\/><\/w:rPr><w:t[^>]*>red<\/w:t>/);
    expect(docx).toMatch(/<w:b\/>.*<w:u w:val="single"\/><\/w:rPr><w:t[^>]*>twice<\/w:t>/);
    const odt = new TextDecoder().decode(
      unzipSync(writeScriptDocument("odt", input(), FONTS))["content.xml"]!,
    );
    expect(odt).toContain('style:text-underline-style="solid"');
    const rtf = new TextDecoder().decode(writeScriptDocument("rtf", input(), null));
    expect(rtf).toContain("{\\ul red}");
  });
});
