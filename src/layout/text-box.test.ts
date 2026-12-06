// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A text box of a page (docs/app/formatting/formats-and-layout.md#FMT-216) as
 * the one paginator sets it: its paragraphs wrapped at its width from its
 * cell, placed as any block of the page, never under or over other words,
 * whole on one sheet, with a blank row round a border; and what each sheet
 * tells the writers that draw it.
 */
import { describe, expect, it } from "bun:test";
import { builtinFormats } from "../format";
import { charAdvanceIn } from "../format/metrics";
import type { FrontMatter } from "../fountain/model";
import { layoutFrontPages, type FrontMatterPage } from "./engine";
import { pageFromFile, writePageFile } from "./page-files";

const dg = builtinFormats().find((spec) => spec.id === "dg-modern")!;
const advance = charAdvanceIn(dg);
const FM: FrontMatter = { title: "Hay Fever", authors: ["Noël Coward"] };

const page = (...body: string[]) => writePageFile({ layout: "top" }, body.join("\n\n"));
const box = (settings: string, ...paragraphs: string[]) =>
  [`<!-- proscenium:box ${settings} -->`, ...paragraphs, "<!-- proscenium:box-end -->"].join(
    "\n\n",
  );
const sheets = (text: string): FrontMatterPage[] =>
  layoutFrontPages([pageFromFile("page", "p", text, FM, dg.frontMatter)], dg);
const cells = (inches: number) => Math.round(inches / advance);

/** Each printed line of a sheet: its words, its row and the cell it starts at. */
const lines = (sheet: FrontMatterPage | undefined) =>
  (sheet?.lines ?? []).map((line) => ({ text: line.text, row: line.row, cell: cells(line.xIn) }));
/** Each box of a sheet, its edges in cells. */
const boxes = (sheet: FrontMatterPage | undefined) =>
  (sheet?.boxes ?? []).map((b) => ({ ...b, xIn: cells(b.xIn), widthIn: cells(b.widthIn) }));

describe("a text box on its sheet", () => {
  it("wraps its paragraphs at its width, from its cell, and what follows goes under it", () => {
    const [sheet] = sheets(
      page("Above", box("cell=10 width=12", "A play is a poem standing up."), "Below"),
    );
    expect(lines(sheet)).toEqual([
      { text: "Above", row: 2, cell: 0 },
      { text: "A play is a", row: 4, cell: 10 },
      { text: "poem", row: 5, cell: 10 },
      { text: "standing up.", row: 6, cell: 10 },
      { text: "Below", row: 8, cell: 0 },
    ]);
    expect(boxes(sheet)).toEqual([{ id: "p-1", top: 4, bottom: 7, xIn: 10, widthIn: 12 }]);
  });

  it("sets each paragraph's alignment across the box", () => {
    const [sheet] = sheets(
      page(
        box(
          "cell=10 width=20",
          "<!-- proscenium:align=center -->\n\nCentered",
          "<!-- proscenium:align=right -->\n\nRight",
        ),
      ),
    );
    expect(lines(sheet)).toEqual([
      { text: "Centered", row: 2, cell: 16 },
      { text: "Right", row: 4, cell: 25 },
    ]);
  });

  it("is pulled in to a text block narrower than it", () => {
    const [sheet] = sheets(page(box("cell=30 width=80", "Wide")));
    expect(boxes(sheet)).toEqual([{ id: "p-0", top: 2, bottom: 3, xIn: 0, widthIn: 60 }]);
  });

  it("stands beside the block before it, and under it when its box would meet that block's words", () => {
    const [beside] = sheets(
      page(
        "Agent Name  \n1 Example Street",
        box("beside cell=30 width=20", "Draft three of the play"),
        "After",
      ),
    );
    expect(lines(beside)).toEqual([
      { text: "Agent Name", row: 2, cell: 0 },
      { text: "1 Example Street", row: 3, cell: 0 },
      { text: "Draft three of the", row: 2, cell: 30 },
      { text: "play", row: 3, cell: 30 },
      // Under the taller of the two.
      { text: "After", row: 5, cell: 0 },
    ]);
    // The box's whole width is its own: a line reaching into it, though not
    // into its words, puts it under.
    const [meets] = sheets(
      page(
        "A long line of the page that runs far",
        box("beside cell=10 width=20", "Boxed"),
        "After",
      ),
    );
    expect(lines(meets)).toEqual([
      { text: "A long line of the page that runs far", row: 2, cell: 0 },
      { text: "Boxed", row: 4, cell: 10 },
      { text: "After", row: 6, cell: 0 },
    ]);
  });

  it("keeps a blank row above and below a border, whatever rows its writer left", () => {
    const [sheet] = sheets(
      page(
        "Above",
        box("rows=0 width=20 border", "Words"),
        "<!-- proscenium:place rows=0 -->\n\nBelow",
      ),
    );
    expect(lines(sheet).map((line) => line.row)).toEqual([2, 4, 6]);
    expect(boxes(sheet)).toEqual([
      { id: "p-1", top: 4, bottom: 5, xIn: 0, widthIn: 20, border: true },
    ]);
  });

  it("goes whole to the next sheet when what is left will not hold it", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`);
    const words = "one two three four five six seven eight nine ten eleven twelve";
    const laid = sheets(page(...many, box("width=10", words)));
    expect(laid).toHaveLength(2);
    expect(laid[0]!.boxes).toBeUndefined();
    expect(lines(laid[1]).map((line) => line.row)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(boxes(laid[1])).toEqual([{ id: "p-20", top: 2, bottom: 9, xIn: 0, widthIn: 10 }]);
    // The same words at the text block's width are two lines, which the first sheet holds.
    const plain = sheets(page(...many, words));
    expect(plain).toHaveLength(1);
    expect(lines(plain[0]).slice(-2)).toEqual([
      { text: "one two three four five six seven eight nine ten eleven", row: 42, cell: 0 },
      { text: "twelve", row: 43, cell: 0 },
    ]);
  });

  it("tells a word processor its edges and its border on every line", () => {
    const [sheet] = sheets(page(box("cell=10 width=20 border", "One", "Two")));
    const told = sheet!.lines.map((line) => line.box);
    expect(told.every((b) => b?.id === "p-0" && b.border === true)).toBe(true);
    expect(cells(told[0]!.leftIn)).toBe(10);
    expect(cells(told[0]!.rightIn)).toBe(30);
  });
});
