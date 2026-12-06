// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A line with its own brackets, which a bracketing format draws none around
 * (docs/app/formatting/formats-and-layout.md#FMT-214): the question itself,
 * the stylesheet each format makes of it, and what the paginator prints.
 */
import { describe, expect, it } from "bun:test";
import { blocksFromDoc } from "../layout/engine";
import type { Doc } from "../fountain/model";
import { hasOwnBrackets, OWN_BRACKETS_CLASS } from "./brackets";
import { formatToCss } from "./css";
import { builtinFormats } from "./registry";

describe("a line with its own brackets", () => {
  it("opens with ( and closes with the ) that matches it", () => {
    for (const line of [
      "(JANE wipes the counter.)",
      "  (beat)  ",
      "(to Ann (his sister))",
      "((both))",
      "(Lights fade.\nBLACKOUT.)",
    ]) {
      expect(hasOwnBrackets(line)).toBe(true);
    }
    for (const line of [
      "JANE wipes the counter.",
      "(a) and (b)",
      "(Lights fade",
      "Lights fade)",
      "(unclosed (inner)",
      "()",
      ")(",
      "(",
      "",
    ]) {
      expect(hasOwnBrackets(line)).toBe(line === "()");
    }
  });
});

const directions = (...lines: string[]): Doc => ({
  type: "doc",
  content: lines.map((text) => ({ type: "action", content: [{ type: "text", text }] })),
});

describe("a bracketing format", () => {
  const traditional = builtinFormats().find((f) => f.id === "dg-traditional");
  const modern = builtinFormats().find((f) => f.id === "dg-modern");

  it("prints single brackets around a direction, typed or drawn", () => {
    if (!traditional || !modern) throw new Error("the built-in formats are missing");
    expect(traditional.elements.action.parenWrap).toBe(true);
    const doc = directions("A diner.", "(JANE wipes the counter.)", "(a) and (b)");
    expect(blocksFromDoc(doc, traditional).map((b) => b.text)).toEqual([
      "(A diner.)",
      "(JANE wipes the counter.)",
      "((a) and (b))",
    ]);
    // The same play in a format that draws none: the words as they are.
    expect(blocksFromDoc(doc, modern).map((b) => b.text)).toEqual([
      "A diner.",
      "(JANE wipes the counter.)",
      "(a) and (b)",
    ]);
  });

  it("keeps the print map on the words when it draws none", () => {
    if (!traditional) throw new Error("dg-traditional is missing");
    const [own] = blocksFromDoc(directions("(beat)"), traditional);
    expect(own.srcMap).toEqual([{ printStart: 0, srcStart: 0, len: 6 }]);
  });

  it("draws none on the page around a line the editor marks as bracketed", () => {
    if (!traditional) throw new Error("dg-traditional is missing");
    const css = formatToCss(traditional);
    const own = `.play-page .pl-action.${OWN_BRACKETS_CLASS}`;
    expect(css).toContain(`${own}::before { content: none; }`);
    expect(css).toContain(`${own}::after { content: none; }`);
    expect(css).toContain(`${own} > .pl-line-end::after { content: none; }`);
    // A line that ends in a comment still draws nothing after it itself.
    expect(css.indexOf(`${own}::after`)).toBeLessThan(
      css.indexOf(".play-page .pl-action.pl-ends-in-comment::after"),
    );
  });
});
