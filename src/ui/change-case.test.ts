// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Change Case's letters (docs/app/writing/editor-ux.md#EDIT-221): the case
 * round, sentence case, a name as a cast writes it, one press however it
 * came, and a document's lines.
 */
import { describe, expect, it } from "bun:test";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import {
  changeCaseTr,
  nextCase,
  PLAIN_CASE,
  pressOnce,
  sentenceChars,
  titleCase,
} from "./change-case";

const chars = (text: string) => [...text];
const sentence = (text: string, rules: Parameters<typeof sentenceChars>[1] = { start: true }) =>
  sentenceChars(chars(text), rules).join("");

describe("the next case round", () => {
  it("capitals give sentence case, lower case gives capitals, anything else lower case", () => {
    expect(nextCase("WHERE WERE YOU?")).toBe("sentence");
    expect(nextCase("where were you?")).toBe("upper");
    expect(nextCase("Where were you?")).toBe("lower");
    expect(nextCase("WHERE were you?")).toBe("lower");
    expect(nextCase("1999!")).toBe("sentence");
  });
});

describe("sentence case", () => {
  it("each sentence begins with a capital, after . ! or ? and a space", () => {
    expect(sentence("WHERE WERE YOU? I WAITED. ALL NIGHT!")).toBe(
      "Where were you? I waited. All night!",
    );
  });

  it("three dots trail off and the speech goes on in lower case", () => {
    expect(sentence("I THOUGHT... MAYBE NOT.")).toBe("I thought... maybe not.");
    expect(sentence("WAIT… NO.")).toBe("Wait… no.");
  });

  it("a quote or a bracket between the end and the next word changes nothing", () => {
    expect(sentence('HE SAID "GO." "NOW?" (QUIETLY) YES.')).toBe(
      'He said "go." "Now?" (Quietly) yes.',
    );
  });

  it("a parenthetical begins in lower case, as a play writes it", () => {
    expect(sentence("LOOKING AWAY", { start: false })).toBe("looking away");
  });

  it("I and its contractions, in an English play", () => {
    expect(
      sentence("YES I AM. I'M HERE, I'LL STAY, I'D SAY I’VE MISSED IT.", {
        start: true,
        english: true,
      }),
    ).toBe("Yes I am. I'm here, I'll stay, I'd say I’ve missed it.");
    // Not inside a word, and not in another language.
    expect(sentence("IT IS IDLE", { start: true, english: true })).toBe("It is idle");
    expect(sentence("VEDO I RAGAZZI", { start: true, english: false })).toBe("Vedo i ragazzi");
  });

  it("a new line in a lyric begins with a capital; in a speech it goes on", () => {
    expect(sentence("ROW, ROW\nGENTLY DOWN", { start: true, linesStart: true })).toBe(
      "Row, row\nGently down",
    );
    expect(sentence("ROW, ROW\nGENTLY DOWN", { start: true })).toBe("Row, row\ngently down");
  });

  it("a cast name is written as the cast has it, a possessive after it in lower case", () => {
    const names = new Map([
      ["MARA", "Mara"],
      ["MARY ANN", "Mary Ann"],
      ["MCTEAGUE", "McTeague"],
    ]);
    expect(sentence("TELL MARA'S SISTER, MARY  ANN AND MCTEAGUE.", { start: true, names })).toBe(
      "Tell Mara's sister, Mary  Ann and McTeague.",
    );
    // Not inside another word.
    expect(sentence("MARATHON", { start: true, names })).toBe("Marathon");
  });

  it("a one-word name that is an ordinary word too is the word", () => {
    const names = new Map([
      ["WILL", "Will"],
      ["MARA", "Mara"],
    ]);
    const ordinary = (w: string) => w === "will";
    expect(sentence("MARA WILL GO.", { start: true, names, ordinary })).toBe("Mara will go.");
    // With no dictionary to ask, the cast's.
    expect(sentence("MARA WILL GO.", { start: true, names, ordinary: null })).toBe("Mara Will go.");
  });

  it("titleCase writes a name in capitals with a capital to each word", () => {
    expect(titleCase("MARY ANN")).toBe("Mary Ann");
    expect(titleCase("JEAN-LUC")).toBe("Jean-Luc");
    expect(titleCase("O'BRIEN")).toBe("O'Brien");
    expect(titleCase("DON'T")).toBe("Don't");
  });
});

describe("one press, by whichever way it came", () => {
  it("the menu's item a moment after the key is the same press", () => {
    const editor = {};
    expect(pressOnce(editor, "key", 1000)).toBe(true);
    expect(pressOnce(editor, "menu", 1010)).toBe(false);
    // Two presses of the key are two.
    expect(pressOnce(editor, "key", 1020)).toBe(true);
    expect(pressOnce(editor, "key", 1030)).toBe(true);
    // And the menu's item well after the key is a press of its own.
    expect(pressOnce(editor, "menu", 2000)).toBe(true);
  });
});

describe("a document's lines", () => {
  const schema = getSchema([StarterKit]);

  it("each paragraph begins a sentence; a line break in one goes on", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "NOTES FOR ACT TWO" },
            { type: "hardBreak" },
            { type: "text", text: "AND THE ENDING" },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "I'M NOT SURE." }] },
      ],
    });
    let state = EditorState.create({ doc });
    state = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 1, state.doc.content.size - 1)),
    );
    const result = changeCaseTr(state, PLAIN_CASE, { english: true });
    if (!result.tr) throw new Error(result.why);
    const after = state.apply(result.tr).doc;
    expect(after.child(0).textContent).toBe("Notes for act twoand the ending");
    expect(after.child(1).textContent).toBe("I'm not sure.");
  });
});
