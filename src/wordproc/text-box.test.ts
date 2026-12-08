// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page's text box (docs/app/formatting/formats-and-layout.md#FMT-216) in a
 * word processor's file: its paragraphs between the box's edges, as left and
 * right indents, so they stay editable and wrap again in the word processor,
 * and a bordered box's rule round them all.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DOMParser, type Element } from "@xmldom/xmldom";
import { unzipSync } from "fflate";
import dgModernRaw from "../../formats/dg-modern.json";
import { parse } from "../fountain";
import { validateFormatSpec } from "../format/validate";
import type { FontFaces } from "./fonts";
import { buildDocument, writeScriptDocument } from "./index";
import type { WpInput, WpParagraph } from "./model";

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

const PAGE = [
  "Before the box.",
  "<!-- proscenium:box cell=10 width=40 border -->",
  "<!-- proscenium:align=center -->",
  '"A play is a poem standing up."',
  "After Frost.",
  "<!-- proscenium:box-end -->",
  "After the box.",
  "",
].join("\n\n");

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

const wordsOf = (p: WpParagraph) =>
  p.inlines.map((i) => (i.kind === "text" ? i.text : i.kind === "tab" ? "\t" : "\n")).join("");

function xmlOf(parts: Record<string, Uint8Array>, path: string): Element {
  const part = parts[path];
  if (!part) throw new Error(`no ${path} in the package`);
  let failed = "";
  const root = new DOMParser({
    onError: (level, message) => {
      if (level !== "warning") failed = message;
    },
  }).parseFromString(new TextDecoder().decode(part), "application/xml").documentElement;
  if (failed || !root) throw new Error(`${path} is not well-formed: ${failed}`);
  return root as unknown as Element;
}

const all = (node: Element, name: string): Element[] => [
  ...(node.getElementsByTagName(name) as unknown as Element[]),
];

describe("a text box, for a word processor", () => {
  const front = buildDocument(input()).sections[0]!;
  const paragraphs = front.items.flatMap((item) => (item.kind === "p" ? [item] : []));

  it("sets its paragraphs between its edges, each whole, its alignment its own", () => {
    expect(paragraphs.map(wordsOf)).toEqual([
      "Before the box.",
      '"A play is a poem standing up."',
      "After Frost.",
      "After the box.",
    ]);
    const [, first, second, after] = paragraphs;
    for (const p of [first!, second!]) {
      // Ten cells in, and forty wide on a text block of sixty: ten cells from the right.
      expect(p.indentIn).toBeCloseTo(1, 1);
      expect(p.rightIndentIn).toBeCloseTo(1, 1);
      expect(p.boxRule?.padIn).toBeCloseTo(0.05, 2);
    }
    expect(first!.align).toBe("center");
    expect(second!.align).toBe("left");
    expect(after!.indentIn).toBeUndefined();
    expect(after!.boxRule).toBeUndefined();
  });

  it("a .docx draws the rule as the paragraphs' borders, and is well formed", () => {
    const body = xmlOf(unzipSync(writeScriptDocument("docx", input(), FONTS)), "word/document.xml");
    const borders = all(body, "w:pBdr");
    expect(borders).toHaveLength(2);
    for (const border of borders)
      expect([...(border.childNodes as unknown as Element[])].map((side) => side.nodeName)).toEqual(
        ["w:top", "w:left", "w:bottom", "w:right"],
      );
    const indents = all(body, "w:ind").map((ind) => [
      Number(ind.getAttribute("w:left")),
      Number(ind.getAttribute("w:right")),
    ]);
    expect(
      indents.filter(
        ([left, right]) => Math.abs(left! - 1440) <= 8 && Math.abs(right! - 1440) <= 8,
      ),
    ).toHaveLength(2);
  });

  it("an .odt joins one border round them, the words where the engine put them", () => {
    const content = xmlOf(unzipSync(writeScriptDocument("odt", input(), FONTS)), "content.xml");
    const boxed = all(content, "style:paragraph-properties").filter((props) =>
      props.getAttribute("fo:border"),
    );
    expect(boxed.length).toBeGreaterThan(0);
    for (const props of boxed) {
      expect(props.getAttribute("fo:border")).toBe("0.5pt solid #000000");
      expect(props.getAttribute("style:join-border")).toBe("true");
      const margin = Number.parseFloat(props.getAttribute("fo:margin-left") ?? "0");
      const padding = Number.parseFloat(props.getAttribute("fo:padding-left") ?? "0");
      expect(margin + padding).toBeCloseTo(1, 1);
    }
  });

  it("an .rtf says the indents and the four sides of the rule on each of its paragraphs", () => {
    const rtf = new TextDecoder().decode(writeScriptDocument("rtf", input(), null));
    const boxed = rtf.split("\n").filter((line) => line.includes("\\brdrl"));
    expect(boxed).toHaveLength(2);
    for (const line of boxed) {
      expect(line).toMatch(/\\li14\d\d\\ri14\d\d/);
      expect(line).toMatch(/\\brdrt\\brdrs\\brdrw10\\brsp\d+\\brdrl[^ ]*\\brdrb[^ ]*\\brdrr/);
    }
    expect(boxed[1]).toContain("After Frost.");
  });
});
