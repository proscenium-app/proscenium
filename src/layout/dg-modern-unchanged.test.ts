// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Dramatists Guild — Modern stays as it is
 * (docs/app/formatting/formats-and-layout.md#FMT-212). A play written in it
 * must never move: the Times New Roman built-in beside it
 * (docs/app/formatting/formats-and-layout.md#FMT-211) is a second format, not
 * a revision of this one. Every page of the sample play, both plays of the
 * sample vault and the format sampler is held here as `dg-modern` laid it out
 * before that format was added: each page's first and last line, its line
 * count, and a digest of every line's text, runs, row and column, and of its
 * header and footer. A change that moves one line of one page names the page.
 */
import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatSampler } from "../app/formats/sampler";
import { parse } from "../fountain";
import { FormatRegistry } from "../format";
import { SAMPLE_PLAY } from "../workspace/sample-play";
import { paginateDoc, paginateFrontMatter } from "./engine";

const spec = FormatRegistry.withBuiltins().get("dg-modern")!;

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** One page as a short line: its number, lines, first and last words, and the digest. */
function pagesOf(source: string | ReturnType<typeof formatSampler>): string[] {
  const { doc, frontMatter, meta } =
    typeof source === "string"
      ? { ...parse(source), meta: undefined }
      : { ...source, meta: source.meta };
  const front = paginateFrontMatter(frontMatter, spec).map(
    (page, i) => `front ${i + 1} · ${page.lines.length} · ${digest(page)}`,
  );
  const script = paginateDoc(doc, spec, meta ?? { frontMatter }).pages.map((page) => {
    const first = page.lines[0]?.text.slice(0, 24) ?? "";
    const last = page.lines[page.lines.length - 1]?.text.slice(0, 24) ?? "";
    return `${page.pageNumber} · ${page.lines.length} · ${first} … ${last} · ${digest(page)}`;
  });
  return [...front, ...script];
}

const vault = (play: string) =>
  readFileSync(join(import.meta.dir, `../../sample-vault/${play}/${play}.fountain`), "utf8");

/** As `dg-modern` laid them out at 624f909e, before the Times New Roman built-in. */
const HELD: Record<string, string[]> = {
  "the sample play": [
    "front 1 · 3 · 441f21398ce6ed7a",
    "1 · 32 · ACT ONE … little man. · e970b52c3cf44972",
    "2 · 32 · SIMON … What's she up to? · 0dfa2767a227bdf9",
    "3 · 32 · SIMON … silence. · 2331611596d5d72e",
    "4 · 9 · MYRA … THE CURTAIN SLOWLY FALLS · 18714bd384cb0934",
    "5 · 30 · ACT TWO … What sort of thing is on · c9a643ef0b9019c2",
    "6 · 9 · JUDITH … END OF THE EXCERPT · b77ffc14a635d334",
  ],
  "The Lighthouse": [
    "front 1 · 2 · 537b37cec3e22ef9",
    "1 · 16 · ACT ONE … That's my handwriting. · c1cbca4cafe48eb9",
  ],
  "The Weight of Water": [
    "front 1 · 5 · 3cd129ff52b67059",
    "front 2 · 3 · 07b40742dc838fd8",
    "front 3 · 4 · d56543d3613da935",
    "1 · 21 · ACT ONE … BLACKOUT. · c00a57af848bf88c",
    "2 · 7 · ACT TWO … I keep listening for it. · 7639f0236f099643",
  ],
  "the format sampler": [
    "front 1 · 7 · 68ecdfa0308bd179",
    "1 · 35 · ACT ONE … Listen to this, Simon. · 971e6c2245e8a012",
    "2 · 33 · SOREL (CONT'D) … for games. · 715bbace84f5542b",
    "3 · 30 · SIMON … I wonder who. · 866bc5263ddd1a69",
    "4 · 27 · SCENE 2 … THE CURTAIN SLOWLY FALLS · b3ff142c8440dd07",
    '5 · 30 · ACT TWO … "Appendicitis." · 88bb0a43ab02fdb9',
    '6 · 27 · JUDITH … "Winsomely." · 3f2bba5b189ec963',
    "7 · 40 · SCENE 2 … I live—— · b56e80ffe7b70e75",
    "8 · 39 · DAVID … Hush! Isn't that little  · 74101e39e1ac7568",
    "9 · 33 · SIMON … CURTAIN. · ad7e27462b3e22d2",
  ],
};

describe("Dramatists Guild — Modern keeps every page break", () => {
  it("keeps its id, name and Courier Prime", () => {
    expect(spec.id).toBe("dg-modern");
    expect(spec.name).toBe("Dramatists Guild — Modern");
    expect(spec.type.family).toBe("Courier Prime, Courier New, Courier, monospace");
    expect(spec.type.size).toBe(12);
    expect(spec.type.lineHeight).toBe(1.2);
  });

  const plays: Record<string, () => string[]> = {
    "the sample play": () => pagesOf(SAMPLE_PLAY),
    "The Lighthouse": () => pagesOf(vault("The Lighthouse")),
    "The Weight of Water": () => pagesOf(vault("The Weight of Water")),
    "the format sampler": () => pagesOf(formatSampler()),
  };
  for (const [name, pages] of Object.entries(plays)) {
    it(`lays out ${name} as it always has`, () => {
      expect(pages()).toEqual(HELD[name]);
    });
  }
});
