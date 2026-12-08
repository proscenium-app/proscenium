// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page file through the Markdown bridge (doc.ts, `{ pageFile: true }`): its
 * field tokens are read as `field` nodes and its foot mark as a `foot` node,
 * each written back as exactly what it was read from, while a document that is
 * not a page file reads as it always did. The field names, the foot mark and
 * what each field shows are the layout's (src/layout/page-files.ts).
 */
import { describe, expect, test } from "bun:test";
import type { FrontMatter } from "../fountain/model";
import {
  FIELDS,
  FOOT_MARK as LAYOUT_FOOT_MARK,
  TITLE_PAGE_FILE,
  fieldValue,
  readPageFile,
} from "../layout/page-files";
import { openingParagraphs } from "../layout/opening-prose";
import { toDoc, toMarkdown, type Node } from "./doc";
import { keptMark } from "./parse";
import { FIELD_NAMES, FOOT_MARK, fieldFace, fieldShows, type FieldValues } from "./page-fields";

const asPage = (src: string) => toDoc(src, { pageFile: true });
const round = (src: string) => toMarkdown(asPage(src));
const bold = [{ type: "bold" }];
const italic = [{ type: "italic" }];
const field = (name: string, marks?: Node["marks"]): Node => ({
  type: "field",
  attrs: { name },
  ...(marks ? { marks } : {}),
});
const text = (words: string, marks?: Node["marks"]): Node => ({
  type: "text",
  text: words,
  ...(marks ? { marks } : {}),
});
const para = (...content: Node[]): Node => ({ type: "paragraph", content });

const fm: FrontMatter = {
  title: "The Weight of Water",
  authors: ["A. Playwright", "B. Writer"],
  contact: ["12 Pier Road", "", "agent@example.com"],
  draftDate: "Third draft",
};

describe("the layout's own words", () => {
  test("the field names and the foot mark are the layout's", () => {
    expect([...FIELD_NAMES]).toEqual([...FIELDS]);
    expect(FOOT_MARK).toBe(LAYOUT_FOOT_MARK);
  });

  test("each field shows what the page prints for it", () => {
    const values: FieldValues = Object.fromEntries(
      FIELDS.map((name) => [name, fieldValue(name, fm)]),
    );
    for (const name of FIELD_NAMES) expect(fieldShows(name, values)).toBe(fieldValue(name, fm));
    // The credit defaults to "by", as the layout prints it.
    expect(fieldShows("credit", values)).toBe("by");
  });

  test("the title in capitals is the title, given either way", () => {
    expect(fieldShows("TITLE", { title: "The Weight of Water" })).toBe("THE WEIGHT OF WATER");
    expect(fieldShows("TITLE", { TITLE: "THE WEIGHT OF WATER" })).toBe("THE WEIGHT OF WATER");
    expect(fieldShows("TITLE", {})).toBe("");
  });
});

describe("what a field draws, and what a screen reader hears", () => {
  test("its value, each contact line under the last and a blank one a blank row", () => {
    expect(fieldFace("contact", { contact: "12 Pier Road\n\nagent@example.com" })).toEqual({
      lines: ["12 Pier Road", "", "agent@example.com"],
      empty: false,
      label: "Contact: 12 Pier Road, agent@example.com",
    });
    expect(fieldFace("author", { author: "A. Playwright" }).label).toBe("Author: A. Playwright");
  });

  test("with no value, a prompt for what goes there, and the capitals' in capitals", () => {
    expect(fieldFace("draftDate", {})).toEqual({
      lines: ["Draft date"],
      empty: true,
      label: "Draft Date: empty",
    });
    expect(fieldFace("author", {}).lines).toEqual(["Author's name"]);
    expect(fieldFace("contact", {}).lines).toEqual(["Contact details"]);
    expect(fieldFace("TITLE", {}).lines).toEqual(["TITLE"]);
    // Spaces print nothing a reader sees.
    expect(fieldFace("source", { source: "  " }).empty).toBe(true);
  });
});

describe("a page file round-trips", () => {
  test("the title page made from its fields comes back byte for byte", () => {
    const { body } = readPageFile(TITLE_PAGE_FILE);
    expect(round(body)).toBe(body);
    const doc = asPage(body);
    expect(doc.content?.map((node) => node.type)).toEqual([
      "heading",
      "paragraph",
      "paragraph",
      "paragraph",
      "foot",
      "paragraph",
      "paragraph",
    ]);
    expect(doc.content?.[0]).toEqual({
      type: "heading",
      attrs: { level: 1, textAlign: "center" },
      content: [field("TITLE")],
    });
    // The subtitle's line stands under the title; with no subtitle it prints nothing.
    expect(doc.content?.[1]).toEqual({
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [field("subtitle")],
    });
    expect(doc.content?.[2]).toEqual({
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [field("credit")],
    });
  });

  test("fields mid-sentence, with bold and italic around them, in a centred paragraph", () => {
    const src = [
      "<!-- proscenium:align=center -->",
      "",
      "Adapted from **{source}** by _{author}_, {draftDate}.",
      "",
      "**written by {author}**",
      "",
    ].join("\n");
    expect(round(src)).toBe(src);
    expect(asPage(src).content?.[0]).toEqual({
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [
        text("Adapted from "),
        field("source", bold),
        text(" by "),
        field("author", italic),
        text(", "),
        field("draftDate"),
        text("."),
      ],
    });
    expect(asPage(src).content?.[1]).toEqual(
      para(text("written by ", bold), field("author", bold)),
    );
  });

  test("italics that end on a field before a letter still close", () => {
    const doc: Node = {
      type: "doc",
      content: [para(text("a "), field("title", italic), text("s own")), para(field("TITLE"))],
    };
    const file = toMarkdown(doc);
    expect(file).toBe("a *{title}*s own\n\n{TITLE}\n");
    expect(asPage(file)).toEqual(doc);
  });

  test("a field in a heading, in a list, and on either side of a line break", () => {
    const src = "# {TITLE}\n\n- {author}\n- {contact}\n\nSent {draftDate}\nfrom {source}\n";
    expect(round(src)).toBe(src);
    expect(asPage(src).content?.[2]).toEqual(
      para(
        text("Sent "),
        field("draftDate"),
        { type: "hardBreak" },
        text("from "),
        field("source"),
      ),
    );
  });

  test("the foot begins at its line even with no blank line around it, where the layout splits", () => {
    const src = `Third draft\n${FOOT_MARK}\n{contact}\n`;
    const doc = asPage(src);
    expect(doc.content).toEqual([
      para(text("Third draft")),
      { type: "foot" },
      para(field("contact")),
    ]);
    expect(round(src)).toBe(`Third draft\n\n${FOOT_MARK}\n\n{contact}\n`);
    expect(asPage(round(src))).toEqual(doc);
  });

  test("only the first foot mark is the foot; a later one prints as words, and reads as them", () => {
    const src = `{author}\n\n${FOOT_MARK}\n\n{contact}\n\n${FOOT_MARK}\n`;
    const doc = asPage(src);
    expect(doc.content?.map((node) => node.type)).toEqual([
      "paragraph",
      "foot",
      "paragraph",
      "paragraph",
    ]);
    expect(doc.content?.[3]).toEqual(para(text(FOOT_MARK)));
    expect(round(src)).toBe(src);
  });

  test("a token in code is what was typed, and a word that is no field is a word", () => {
    expect(asPage("`{title}` and {director}").content?.[0]).toEqual(
      para(text("{title}", [{ type: "code" }]), text(" and {director}")),
    );
  });

  test("an escaped token is a field, since the layout prints it as one", () => {
    expect(asPage("\\{author\\}").content?.[0]).toEqual(para(field("author")));
  });
});

describe("a document that is not a page file", () => {
  test("keeps a token and the foot mark as the words they are", () => {
    const src = `Ask {title} about it.\n\n${FOOT_MARK}\n`;
    expect(toDoc(src)).toEqual({
      type: "doc",
      content: [para(text("Ask {title} about it.")), para(text(FOOT_MARK))],
    });
    expect(toDoc(src, { pageFile: false })).toEqual(toDoc(src));
    expect(toMarkdown(toDoc(src))).toBe(src);
  });

  test("a foot mark under a line stays that paragraph's second line", () => {
    expect(toDoc(`Draft\n${FOOT_MARK}`).content).toEqual([
      para(text("Draft"), { type: "hardBreak" }, text(FOOT_MARK)),
    ]);
  });
});

test("the contents are said as each row's name and page, never its leader dots (docs/app/formatting/formats-and-layout.md#FMT-179)", () => {
  const face = fieldFace("contents", {
    contents: "ACT ONE  . . . . . . 1\n  SCENE 1  . . . . . 1\n\nACT TWO  . . . . . 12",
  });
  expect(face.empty).toBe(false);
  expect(face.lines).toHaveLength(4);
  expect(face.label).toBe("Contents: ACT ONE, page 1, SCENE 1, page 1, ACT TWO, page 12");
  // A script with no act or scene yet: a prompt for what will stand there.
  expect(fieldFace("contents", {})).toEqual({
    lines: ["The acts and scenes, once the script has them"],
    empty: true,
    label: "Contents: empty",
  });
});

describe("a line of the app's own that this copy does not know", () => {
  const later = [
    "Before.",
    "",
    "<!-- proscenium:later rows=1 cell=34 width=24 border beside -->",
    "",
    "Inside.",
    "",
    "<!-- proscenium:later-end -->",
    "",
    "After.",
    "",
  ].join("\n");

  test("is kept where it stood, written back byte for byte, in a page and in a note", () => {
    for (const doc of [asPage(later), toDoc(later)]) {
      expect(doc.content?.map((node) => node.type)).toEqual([
        "paragraph",
        "managedMarker",
        "paragraph",
        "managedMarker",
        "paragraph",
      ]);
      expect(toMarkdown(doc)).toBe(later);
    }
  });

  test("prints nothing: the page's words alone, in order", () => {
    expect(openingParagraphs(later).map((p) => p.text)).toEqual(["Before.", "Inside.", "After."]);
  });

  test("under a line of words it is a line of its own", () => {
    const doc = asPage("Draft\n<!-- proscenium:later -->");
    expect(doc.content?.map((node) => node.type)).toEqual(["paragraph", "managedMarker"]);
    expect(toMarkdown(doc)).toBe("Draft\n\n<!-- proscenium:later -->\n");
  });

  test("a mark the reader knows, and a comment that is not the app's, are read as before", () => {
    expect(keptMark("<!-- proscenium:later -->")).toBe(true);
    expect(keptMark("<!-- proscenium:later=1 -->")).toBe(true);
    for (const known of [
      "<!-- proscenium:align=center -->",
      "<!-- proscenium:place rows=2 -->",
      "<!-- proscenium:line -->",
      FOOT_MARK,
      "<!-- proscenium:head -->",
    ])
      expect(keptMark(known)).toBe(false);
    for (const other of [
      "<!-- a writer's own note -->",
      "<!-- proscenium: later -->",
      "<!-- Proscenium:later -->",
      "<!-- proscenium:later --> and words",
    ]) {
      expect(keptMark(other)).toBe(false);
      expect(toDoc(other).content?.[0]?.type).toBe("paragraph");
    }
    // An alignment with no line under it is shown, as it always was.
    expect(toDoc("<!-- proscenium:align=center -->").content?.[0]?.type).toBe("paragraph");
  });
});

describe("a text box in a page's file (docs/app/formatting/formats-and-layout.md#FMT-216)", () => {
  const boxed = [
    "Before.",
    "",
    "<!-- proscenium:box beside rows=1 cell=34 width=24 border -->",
    "",
    "<!-- proscenium:align=center -->",
    "",
    '"A play is a poem standing up."',
    "",
    "_after {author}_",
    "",
    "<!-- proscenium:box-end -->",
    "",
    "After.",
    "",
  ].join("\n");

  test("is one block of its paragraphs, written back byte for byte", () => {
    const doc = asPage(boxed);
    expect(doc.content?.map((node) => node.type)).toEqual(["paragraph", "textBox", "paragraph"]);
    expect(doc.content?.[1]).toEqual({
      type: "textBox",
      attrs: { placeRows: 1, placeCell: 34, placeBeside: true, boxWidth: 24, boxBorder: true },
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "center" },
          content: [text('"A play is a poem standing up."')],
        },
        para(text("after ", italic), field("author", italic)),
      ],
    });
    expect(round(boxed)).toBe(boxed);
  });

  test("reads its settings in any order, and keeps one it does not know", () => {
    const src =
      "<!-- proscenium:box shade=grey width=20 cell=4 -->\n\nWords.\n\n<!-- proscenium:box-end -->\n";
    expect(asPage(src).content?.[0]?.attrs).toEqual({
      placeCell: 4,
      boxWidth: 20,
      boxExtra: "shade=grey",
    });
    expect(round(src)).toBe(
      "<!-- proscenium:box cell=4 width=20 shade=grey -->\n\nWords.\n\n<!-- proscenium:box-end -->\n",
    );
  });

  test("keeps a blank row inside it, and an empty box is its two lines", () => {
    const rows = [
      "<!-- proscenium:box width=12 -->",
      "",
      "One.",
      "",
      "<!-- proscenium:line -->",
      "",
      "Two.",
      "",
      "<!-- proscenium:box-end -->",
      "",
    ].join("\n");
    expect(asPage(rows).content?.[0]?.content?.map((n) => n.content?.length ?? 0)).toEqual([
      1, 0, 1,
    ]);
    expect(round(rows)).toBe(rows);
    const empty = "<!-- proscenium:box width=12 -->\n\n<!-- proscenium:box-end -->\n";
    expect(asPage(empty).content).toEqual([
      { type: "textBox", attrs: { boxWidth: 12 }, content: [{ type: "paragraph" }] },
    ]);
    expect(round(empty)).toBe(empty);
  });

  test("with a list in it, or no closing line, its lines are kept and its words read in order", () => {
    for (const src of [
      "<!-- proscenium:box width=12 -->\n\n- one\n- two\n\n<!-- proscenium:box-end -->\n",
      "<!-- proscenium:box width=12 -->\n\nWords.\n",
    ]) {
      const doc = asPage(src);
      expect(doc.content?.[0]?.type).toBe("managedMarker");
      expect(doc.content?.some((node) => node.type === "textBox")).toBe(false);
      expect(round(src)).toBe(src);
    }
  });

  test("a note keeps its two lines and shows its words", () => {
    expect(toDoc(boxed).content?.map((node) => node.type)).toEqual([
      "paragraph",
      "managedMarker",
      "paragraph",
      "paragraph",
      "managedMarker",
      "paragraph",
    ]);
    expect(toMarkdown(toDoc(boxed))).toBe(boxed);
  });
});
