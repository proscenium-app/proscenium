// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A speech's paragraphs stay one speech in the script
 * (docs/engineering/fountain-model.md#EDIT-217). A speech ends at the first
 * empty line, and a paragraph break inside one is Fountain's line of two
 * spaces. The script here is made up; its shape is the one a writer met: a
 * speaker's speeches parted by directions, made one by deleting the
 * directions and the names between them.
 */
import { describe, expect, it } from "bun:test";
import type { BlockNode, Doc } from "./model";
import { parse } from "./parse";
import { serialize } from "./serialize";

const block = (type: string, text?: string): BlockNode =>
  text === undefined
    ? { type: type as BlockNode["type"], content: [] }
    : { type: type as BlockNode["type"], content: [{ type: "text", text }] };

const write = (...content: BlockNode[]): string =>
  serialize({ frontMatter: {}, doc: { type: "doc", content } });

const read = (script: string): [string, string][] =>
  (parse(script).doc as Doc).content.map((b) => [
    b.type,
    (b.content ?? []).map((n) => ("text" in n ? n.text : "")).join(""),
  ]);

const SPEECH = [
  "ROSALIND",
  "(at the window)",
  "The ferry left without us.",
  "  ",
  "Nobody waved. Nobody ever waves at the second boat.",
  "  ",
  "We will take the bridge, then.",
  "",
  "She does not move.",
  "",
].join("\n");

describe("a speech's paragraphs stay one speech", () => {
  it("keeps every two-space line through a read and a write, byte for byte", () => {
    const once = serialize(parse(SPEECH));
    expect(once).toBe(SPEECH);
    expect(serialize(parse(once))).toBe(SPEECH);
    expect(read(once).map(([type]) => type)).toEqual([
      "character",
      "parenthetical",
      "dialogue",
      "action",
    ]);
  });

  it("writes a cue with no name between two paragraphs of a speech as its two-space line", () => {
    const script = write(
      block("character", "ROSALIND"),
      block("dialogue", "The ferry left without us."),
      block("character"),
      block("dialogue", "Nobody waved.\n\nWe will take the bridge, then."),
      block("action", "She does not move."),
    );
    expect(script).toBe(
      "ROSALIND\nThe ferry left without us.\n  \nNobody waved.\n  \nWe will take the bridge, then.\n\nShe does not move.\n",
    );
    expect(read(script)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", "The ferry left without us.\n\nNobody waved.\n\nWe will take the bridge, then."],
      ["action", "She does not move."],
    ]);
  });

  it("carries the speech on past a cue with no name beside a bracketed line", () => {
    const script = write(
      block("character", "ROSALIND"),
      block("dialogue", "The ferry left without us."),
      block("character"),
      block("parenthetical", "beat"),
      block("dialogue", "We will take the bridge."),
    );
    expect(read(script)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", "The ferry left without us."],
      ["parenthetical", "beat"],
      ["dialogue", "We will take the bridge."],
    ]);
  });

  it("carries a speech past several cues with no name, each a paragraph break", () => {
    const script = write(
      block("character", "ROSALIND"),
      block("dialogue", "One."),
      block("character"),
      block("dialogue", "Two."),
      block("character"),
      block("dialogue", "Three."),
    );
    expect(read(script)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", "One.\n\nTwo.\n\nThree."],
    ]);
  });

  it("writes a cue with no name after a direction as the empty line it always was", () => {
    const script = write(
      block("action", "The lights change."),
      block("character"),
      block("dialogue", "Nobody waved."),
    );
    expect(script).toBe("The lights change.\n\n\nNobody waved.\n");
  });
});
