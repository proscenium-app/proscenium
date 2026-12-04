// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The paginator in a measured face
 * (docs/app/formatting/formats-and-layout.md#FMT-191,
 * docs/app/formatting/formats-and-layout.md#FMT-192): greedy wrap by each
 * character's width, the grid's break rules, a mark where the page view must
 * break a line itself, and every horizontal decision by the same measure.
 */
import { describe, expect, it } from "bun:test";
import dgModernRaw from "../../formats/dg-modern.json";
import ukRaw from "../../formats/stage-uk.json";
import type { BlockNode, Doc } from "../fountain/model";
import { TIMES_NEW_ROMAN } from "../format/faces";
import {
  TIGHT_BREAK_EM,
  charEm,
  emToIn,
  inToEm,
  measuredFace,
  sumEms,
  textEms,
  textWidthIn,
} from "../format/measure";
import { elementColumnIn, type FormatSpec } from "../format/spec";
import { validateFormatSpec } from "../format/validate";
import { contentsLines, contentsMeasure, contentsWidth, type ContentsEntry } from "./contents";
import { paginateDoc, paginateFrontMatter, wrapMeasured } from "./engine";

function serif(raw: unknown = dgModernRaw): FormatSpec {
  const copy = structuredClone(raw) as { type: { family: string } };
  copy.type.family = TIMES_NEW_ROMAN.family;
  const v = validateFormatSpec(copy);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
}

const DG = serif();
const TABLE = measuredFace(DG)!;

function b(type: BlockNode["type"], text: string): BlockNode {
  return { type, content: [{ type: "text", text }] };
}
function doc(...blocks: BlockNode[]): Doc {
  return { type: "doc", content: blocks };
}

/** Text whose characters are all `w` em, but those `wide` names. */
function ems(text: string, w = 0.5, wide: Record<string, number> = {}): Float64Array {
  return Float64Array.from([...text].map((c) => wide[c] ?? w));
}
const cut = (text: string, lines: { start: number; end: number }[]) =>
  lines.map((l) => text.slice(l.start, l.end));

describe("wrapMeasured", () => {
  it("hangs spaces past the column, and breaks before the word that would cross it", () => {
    const text = "aaaaa bbbbb cc";
    expect(cut(text, wrapMeasured(text, ems(text), 2.5))).toEqual(["aaaaa ", "bbbbb ", "cc"]);
  });

  it("breaks after a hyphen or a dash, and at every line break the writer made", () => {
    const text = "aaa-bbb–ccc—ddd\neee";
    expect(cut(text, wrapMeasured(text, ems(text), 2))).toEqual([
      "aaa-",
      "bbb–",
      "ccc—",
      "ddd",
      "eee",
    ]);
  });

  it("parts two em dashes at a space between them, never where they touch", () => {
    // Chromium and WebKit both break "harbour — — ill" at the space between the dashes.
    const spaced = "aa — — bb";
    expect(cut(spaced, wrapMeasured(spaced, ems(spaced), 2.5))).toEqual(["aa — ", "— bb"]);
    const touching = "aa——bb";
    expect(cut(touching, wrapMeasured(touching, ems(touching), 1.5))).toEqual(["aa", "——", "bb"]);
  });

  it("breaks a word wider than the column at the last character that fits", () => {
    const text = "aa bbbbbbbbbbbb";
    expect(cut(text, wrapMeasured(text, ems(text), 2.5))).toEqual(["aa ", "bbbbb", "bbbbb", "bb"]);
  });

  it("indents the first line by the inset alone", () => {
    const text = "aaaa bbbb";
    expect(cut(text, wrapMeasured(text, ems(text), 4.5))).toEqual(["aaaa bbbb"]);
    expect(cut(text, wrapMeasured(text, ems(text), 4.5, 1))).toEqual(["aaaa ", "bbbb"]);
  });

  it("marks a break whose next word would have ended within the tight margin, and no other", () => {
    // "aaaa " ends at 2.25 em; "b" is 0.27 em, ending 0.02 em past 2.5.
    const tight = "aaaa b";
    const tightLines = wrapMeasured(tight, ems(tight, 0.5, { " ": 0.25, b: 0.27 }), 2.5);
    expect(cut(tight, tightLines)).toEqual(["aaaa ", "b"]);
    expect(tightLines[0].tight).toBe(true);
    // A word ending a whole 0.1 em past the column is a break the web view takes too.
    const loose = "aaaa c";
    const looseLines = wrapMeasured(loose, ems(loose, 0.5, { " ": 0.25, c: 0.35 }), 2.5);
    expect(cut(loose, looseLines)).toEqual(["aaaa ", "c"]);
    expect(looseLines[0].tight).toBeUndefined();
    expect(TIGHT_BREAK_EM).toBe(0.04);
  });

  it("keeps a word that ends exactly at the column", () => {
    const text = "aaaa b";
    expect(cut(text, wrapMeasured(text, ems(text, 0.5, { " ": 0.25, b: 0.25 }), 2.5))).toEqual([
      "aaaa b",
    ]);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-191 in a Times New Roman format", () => {
  const speech =
    "Iced tea, if you're asking — milk for the kettle, and William will have whatever's left in the WWII tin, which is nothing. Mmm, I'll mind it.";
  const layout = paginateDoc(doc(b("character", "MARA"), b("dialogue", speech.repeat(3))), DG);
  const lines = layout.pages.flatMap((p) => p.lines).filter((l) => l.type === "dialogue");
  const col = elementColumnIn(DG, "dialogue");
  const capacity = inToEm(DG, col.widthIn);
  const widthOf = (text: string) => sumEms(textEms(TABLE, text.replace(/ +$/, ""), "regular"));

  it("fills each line as far as its words fit, by their widths, not their count", () => {
    expect(lines.length).toBeGreaterThan(3);
    for (const [i, line] of lines.entries()) {
      expect(widthOf(line.text)).toBeLessThanOrEqual(capacity + 1e-9);
      const next = lines[i + 1];
      if (!next) continue;
      const word = next.text.split(" ")[0];
      expect(widthOf(`${line.text.replace(/ +$/, "")} ${word}`)).toBeGreaterThan(capacity);
    }
    // Narrow letters fit more of them than the grid would.
    const iii = paginateDoc(doc(b("dialogue", "i".repeat(200))), DG).pages[0].lines;
    expect(iii[0].text.length).toBeGreaterThan(Math.floor(col.widthIn / emToIn(DG, 0.5)) * 1.5);
  });

  it("centres and right-aligns by the line's measured width", () => {
    const heading = "A KITCHEN AT DAWN";
    const placed = paginateDoc(doc(b("character", heading)), DG).pages[0].lines[0];
    const cue = elementColumnIn(DG, "character");
    const el = DG.elements.character;
    const wIn = textWidthIn(DG, placed.text, el.fontStyle, [], el.letterSpacing);
    if (el.align === "center")
      expect(placed.xIn).toBeCloseTo(cue.leftIn + (cue.widthIn - wIn) / 2, 9);
    else if (el.align === "right")
      expect(placed.xIn).toBeCloseTo(cue.leftIn + cue.widthIn - wIn, 9);
    else expect(placed.xIn).toBeCloseTo(cue.leftIn, 9);
  });

  it("measures bold and italic words in their own faces", () => {
    const plain = paginateDoc(doc(b("dialogue", "word ".repeat(80).trim())), DG).pages[0].lines;
    const bold: BlockNode = {
      type: "dialogue",
      content: [{ type: "text", text: "word ".repeat(80).trim(), marks: [{ type: "strong" }] }],
    };
    const heavy = paginateDoc(doc(bold), DG).pages[0].lines;
    expect(heavy[0].text.length).toBeLessThan(plain[0].text.length);
  });

  it("runs a direction into a speech by the direction's printed width and a space", () => {
    const uk = serif(ukRaw);
    const result = paginateDoc(
      doc(b("character", "MARA"), b("parenthetical", "quietly"), b("dialogue", speech)),
      uk,
    );
    const page = result.pages[0].lines;
    const paren = page.find((l) => l.type === "parenthetical")!;
    const first = page.find((l) => l.type === "dialogue")!;
    expect(first.row).toBe(paren.row);
    const t = measuredFace(uk)!;
    const parenEl = uk.elements.parenthetical;
    const gap = charEm(t, 0x20, "regular") + parenEl.letterSpacing;
    const parenWidth = emToIn(
      uk,
      sumEms(textEms(t, paren.text, parenEl.fontStyle, paren.runs, parenEl.letterSpacing)) + gap,
    );
    expect(first.xIn).toBeCloseTo(paren.xIn + parenWidth, 9);
  });

  it("sets the pages before the script by measure, a cell one digit wide", () => {
    const pages = paginateFrontMatter(
      { title: "The Tide Table", authors: ["Jo Marlowe"], contact: ["1 Pier Road"] },
      DG,
    );
    const title = pages.flatMap((p) => p.lines).find((l) => l.text.includes("TIDE"))!;
    expect(title).toBeDefined();
    const width = textWidthIn(DG, title.text, title.fontStyle, title.runs ?? []);
    const block = DG.page.margins;
    const blockIn = (DG.page.size === "a4" ? 8.27 : 8.5) - block.left - block.right;
    if (title.align === "center") expect(title.xIn).toBeCloseTo((blockIn - width) / 2, 6);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-191 contents", () => {
  const entries: ContentsEntry[] = [
    { level: 0, label: "ACT ONE", index: 0, act: true },
    { level: 1, label: "Scene 1: A kitchen at dawn", index: 1, act: false },
    {
      level: 1,
      label: "Scene 2: The WWII tin, and everything Mmm ever said about it",
      index: 2,
      act: false,
    },
    { level: 0, label: "ACT TWO", index: 3, act: true },
    { level: 1, label: "Scene 1: Iiiiiiiiiiii", index: 4, act: false },
  ];
  const measure = contentsMeasure(DG);
  const width = contentsWidth(DG);
  const rows = contentsLines(entries, (e) => e.index * 7 + 1, width, true, measure);

  it("no row is wider than the contents, and each ends within a dot of its width", () => {
    const dot = measure(".");
    for (const row of rows.filter(Boolean)) expect(measure(row)).toBeLessThanOrEqual(width + 1e-9);
    for (const row of rows.filter((r) => /\d$/.test(r)))
      expect(measure(row)).toBeGreaterThan(width - 2 * dot - 1e-9);
  });

  it("puts a dot before each page and keeps the names whole", () => {
    for (const row of rows.filter((r) => /\d$/.test(r))) expect(row).toMatch(/\. \d+$/);
    expect(rows.join("\n")).toContain("A kitchen at dawn");
  });

  it("is the grid's own arithmetic in Courier Prime", () => {
    const courier = validateFormatSpec(dgModernRaw);
    if (!courier.ok) throw new Error("dg-modern");
    const grid = contentsLines(entries, (e) => e.index + 1, contentsWidth(courier.spec));
    const counted = contentsLines(
      entries,
      (e) => e.index + 1,
      contentsWidth(courier.spec),
      true,
      contentsMeasure(courier.spec),
    );
    expect(counted).toEqual(grid);
  });
});
