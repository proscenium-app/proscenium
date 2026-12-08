// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toDoc, toMarkdown, type Node } from "./doc";
import { parseBlocks } from "./parse";

/**
 * The contract, in one function: meaning round-trips, formatting normalizes.
 * A file may come back spelled differently; it must never come back MEANING
 * something else, and a second pass must change nothing at all.
 */
function assertStable(src: string) {
  const once = toMarkdown(toDoc(src));
  const twice = toMarkdown(toDoc(once));
  expect(twice).toBe(once); // a fixed point after one pass
  expect(toDoc(once)).toEqual(toDoc(src)); // and the same document
}

/** What the editor would write back for `src`. */
const round = (src: string) => toMarkdown(toDoc(src));

describe("blocks survive the trip", () => {
  test("headings, paragraphs and rules", () => {
    expect(round("# Title\n\nSome prose.\n\n---\n\n## Next")).toBe(
      "# Title\n\nSome prose.\n\n---\n\n## Next\n",
    );
  });

  test("stacked lines stay stacked — a character sheet's shape is its content", () => {
    const src = "**Wants:** to land.\n**Fears:** the quiet.\n";
    expect(round(src)).toBe(src);
  });

  test("bullet and numbered lists, including where the numbering started", () => {
    expect(round("- one\n- two")).toBe("- one\n- two\n");
    expect(round("3. three\n4. four")).toBe("3. three\n4. four\n");
  });

  test("nested lists keep their depth", () => {
    const src = "- top\n  - under\n    - deeper\n- next\n";
    expect(round(src)).toBe(src);
  });

  test("a nested ordered list under a bullet", () => {
    expect(round("- outer\n  1. first\n  2. second")).toBe("- outer\n  1. first\n  2. second\n");
  });

  test("blockquotes", () => {
    expect(round("> the house is not a metaphor")).toBe("> the house is not a metaphor\n");
  });

  test("fenced code keeps its language and its exact text", () => {
    const src = "```fountain\nMARA\nI never said that.\n```\n";
    expect(round(src)).toBe(src);
  });

  test("tables keep their columns and their alignment", () => {
    const src = "| # | Role | Real? |\n| --- | :---: | ---: |\n| 1 | Protag | Real |\n";
    expect(round(src)).toBe(src);
  });

  test("a ragged table is squared up, not dropped", () => {
    const out = round("a | b | c\n---|---|---\n1 | 2");
    expect(out).toBe("| a | b | c |\n| --- | --- | --- |\n| 1 | 2 |  |\n");
  });

  test("an escaped pipe stays inside its cell", () => {
    const src = "| a | b |\n| --- | --- |\n| x \\| y | z |\n";
    expect(round(src)).toBe(src);
  });
});

describe("inline marks survive the trip", () => {
  test("bold, italic, code and links", () => {
    expect(round("a **b** c _d_ e `f` and [g](https://h.i)")).toBe(
      "a **b** c _d_ e `f` and [g](https://h.i)\n",
    );
  });

  // Italics are written `_like this_` throughout a writer's vault, so that is what
  // the serializer emits — churn a writer can SEE is churn they didn't ask for.
  test("underscore emphasis is left as underscores", () => {
    expect(round("_soft_")).toBe("_soft_\n");
  });

  test("asterisk emphasis normalizes to underscores but stays emphasis", () => {
    expect(round("*soft*")).toBe("_soft_\n");
    assertStable("*soft*");
  });

  test("intraword emphasis falls back to asterisks — `_` cannot open in a word", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "un" },
            { type: "text", text: "frigging", marks: [{ type: "italic" }] },
            { type: "text", text: "believable" },
          ],
        },
      ],
    };
    expect(toMarkdown(doc)).toBe("un*frigging*believable\n");
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("nested emphasis inside bold stays nested", () => {
    expect(round("**bold *and italic***")).toBe("**bold _and italic_**\n");
    assertStable("**bold *and italic***");
  });

  test("code containing a backtick gets a longer fence", () => {
    assertStable("``a ` b``");
    expect(round("``a ` b``")).toContain("``");
  });

  test("a refused link scheme stays literal text, both ways", () => {
    assertStable("[click](javascript:alert(1))");
  });
});

// docs/app/organizing/workspace-model.md#WORK-102: Markdown's own way to hold
// an underline is its HTML, which every Markdown reader shows.
describe("underline is `<u>…</u>`", () => {
  const underlined = (text: string, more: Node["marks"] = []): Node => ({
    type: "text",
    text,
    marks: [...more, { type: "underline" }],
  });

  test("an underlined word is read as the mark and written back as the tag", () => {
    expect(toDoc("a <u>red</u> door").content?.[0]?.content).toEqual([
      { type: "text", text: "a " },
      underlined("red"),
      { type: "text", text: " door" },
    ]);
    expect(round("a <u>red</u> door")).toBe("a <u>red</u> door\n");
  });

  test("it nests inside bold, italic and a link, and keeps them open across it", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "the ", marks: [{ type: "bold" }] },
            underlined("red", [{ type: "bold" }, { type: "italic" }]),
            { type: "text", text: " door", marks: [{ type: "bold" }] },
          ],
        },
      ],
    };
    expect(toMarkdown(doc)).toBe("**the _<u>red</u>_ door**\n");
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
    assertStable("[a <u>link</u>](https://h.i) and *<u>both</u>*");
  });

  test("a line break inside it closes it and opens it again below", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [underlined("one"), { type: "hardBreak" }, underlined("two")],
        },
      ],
    };
    expect(toMarkdown(doc)).toBe("<u>one</u>\n<u>two</u>\n");
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("the tag typed as words stays words", () => {
    const doc: Node = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "type <u>x</u> to" }] }],
    };
    expect(toMarkdown(doc)).toBe("type \\<u>x\\</u> to\n");
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("an unclosed or upper-case tag is the text it is", () => {
    assertStable("a <u>never closed");
    expect(toDoc("a <U>loud</U>").content?.[0]?.content).toEqual([
      { type: "text", text: "a <U>loud</U>" },
    ]);
    expect(toDoc("a <u>never closed").content?.[0]?.content).toEqual([
      { type: "text", text: "a <u>never closed" },
    ]);
  });

  test("in a list item, a heading and a table cell", () => {
    assertStable("- an <u>item</u>\n\n## A <u>heading</u>\n\n| <u>cell</u> |\n| --- |\n| b |\n");
  });

  test("on a page, a field inside it is still a field", () => {
    const doc = toDoc("<u>{title}</u>", { pageFile: true });
    expect(doc.content?.[0]?.content).toEqual([
      { type: "field", attrs: { name: "title" }, marks: [{ type: "underline" }] },
    ]);
    expect(toMarkdown(doc)).toBe("<u>{title}</u>\n");
  });
});

// docs/app/organizing/workspace-model.md#WORK-101
describe("a checklist is `- [ ]` and `- [x]`", () => {
  const items = (node: Node | undefined) =>
    (node?.content ?? []).map((item) => ({
      type: item.type,
      checked: item.attrs?.checked,
      words: item.content?.[0]?.content?.map((n) => n.text).join(""),
    }));

  test("reads as a checklist, ticked as its boxes are, and writes back as it was", () => {
    const src = "- [ ] Call the theatre\n- [x] Book the reading\n";
    const doc = toDoc(src);
    expect(doc.content?.map((n) => n.type)).toEqual(["taskList"]);
    expect(items(doc.content?.[0])).toEqual([
      { type: "taskItem", checked: false, words: "Call the theatre" },
      { type: "taskItem", checked: true, words: "Book the reading" },
    ]);
    expect(round(src)).toBe(src);
    assertStable(src);
  });

  test("a capital X ticks too, and comes back as the x every reader writes", () => {
    expect(round("- [X] Done\n")).toBe("- [x] Done\n");
  });

  test("boxed and plain items in one list stay one list in the file", () => {
    const src = "- Props\n- [ ] Find a kettle\n- [x] Borrow the chair\n- Costumes\n";
    expect(toDoc(src).content?.map((n) => n.type)).toEqual([
      "bulletList",
      "taskList",
      "bulletList",
    ]);
    expect(round(src)).toBe(src);
    assertStable(src);
  });

  test("an item under a box, and a box under an item", () => {
    const src = "- [ ] Act One\n  - [x] Scene 1\n  - [ ] Scene 2\n- Act Two\n  - [ ] Scene 3\n";
    expect(round(src)).toBe(src);
    assertStable(src);
  });

  test("its words keep their marks and a line the writer broke", () => {
    const src = "- [ ] Ask **Mara** about <u>the stair</u>\\\n  before Friday\n";
    expect(round(src)).toBe(src);
    assertStable(src);
  });

  test("an empty item keeps its box", () => {
    expect(items(toDoc("- [ ]\n").content?.[0])).toEqual([
      { type: "taskItem", checked: false, words: "" },
    ]);
    assertStable("- [ ]\n- [x] two\n");
  });

  test("a numbered item's brackets are its words", () => {
    const doc = toDoc("1. [ ] one\n");
    expect(doc.content?.[0]?.type).toBe("orderedList");
    expect(round("1. [ ] one\n")).toBe("1. [ ] one\n");
  });

  test("words typed as a box in a plain item stay words", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "[ ] is a box" }] }],
            },
          ],
        },
      ],
    };
    const file = toMarkdown(doc);
    expect(file).toBe("- \\[ ] is a box\n");
    expect(toDoc(file)).toEqual(doc);
  });

  test("a page reads its box as words, as it prints them", () => {
    const page = toDoc("- [ ] Item\n", { pageFile: true });
    expect(page.content?.[0]?.type).toBe("bulletList");
    expect(items(page.content?.[0])[0]?.words).toBe("[ ] Item");
    expect(toDoc("- [x] Item\n", { checklists: false }).content?.[0]?.type).toBe("bulletList");
    // Its file says the same words, and every reader shows them so.
    expect(toMarkdown(page)).toBe("- \\[ ] Item\n");
    expect(toDoc(toMarkdown(page), { pageFile: true })).toEqual(page);
  });

  test("the parser hands the box over as the item's tick, not its words", () => {
    const [list] = parseBlocks("- [x] a\n- b\n");
    expect(list?.kind === "list" && list.items.map((i) => i.checked)).toEqual([true, undefined]);
  });
});

describe("escaping — what a writer types stays what they typed", () => {
  test("a literal asterisk does not become emphasis on the next open", () => {
    const doc: Node = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "2 * 3 * 4" }] }],
    };
    const md = toMarkdown(doc);
    expect(md).toBe("2 \\* 3 \\* 4\n");
    expect(toDoc(md)).toEqual(doc);
  });

  test("a line that starts with a dash does not become a list", () => {
    const doc: Node = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "- not a bullet" }] }],
    };
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("a line of dashes does not become a rule", () => {
    const doc: Node = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "---" }] }],
    };
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("snake_case is left alone — over-escaping is its own bug", () => {
    expect(round("read snake_case_name please")).toBe("read snake_case_name please\n");
  });

  // Both of these were found by round-tripping a real vault, not by taste.
  test("a fill-in-the-blank rule of underscores is not bold", () => {
    const src = 'Finish it: "If I say the true thing, then ______."';
    expect(toDoc(src).content![0]!.content).toEqual([{ type: "text", text: src }]);
    assertStable(src);
  });

  test("bold ending at a wrapped line keeps its closing marker on that line", () => {
    const src = "the right filenames is **not**\nevidence that it is the one\n";
    expect(round(src)).toBe(src);
  });

  test("bold inside italic does not close and reopen the italic", () => {
    // Notes migrated from another app are full of this, and getting it wrong
    // rewrote `_a **b** c_` as `_a _**_b_**_ c_` — which then read back as something else.
    const src = "_Casting model re-ruled: **MANY characters; the rest doubles up.** Clay stays._\n";
    expect(round(src)).toBe(src);
  });

  test("a heading's own text can start with a marker", () => {
    const doc: Node = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "# hashtag" }] },
      ],
    };
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });
});

describe("editor shapes the parser never produces", () => {
  test("an empty document is an empty file, not a blank line", () => {
    expect(toMarkdown({ type: "doc", content: [{ type: "paragraph" }] })).toBe("");
  });

  test("an empty file still gives the caret somewhere to live", () => {
    expect(toDoc("")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  test("a run split into two text nodes comes back as one phrase", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "half ", marks: [{ type: "bold" }] },
            { type: "text", text: "and half", marks: [{ type: "bold" }] },
          ],
        },
      ],
    };
    expect(toMarkdown(doc)).toBe("**half and half**\n");
  });

  test("a second paragraph pasted into a list item stays a line of that item", () => {
    const doc: Node = {
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "item" }] },
                { type: "paragraph", content: [{ type: "text", text: "more about it" }] },
              ],
            },
          ],
        },
      ],
    };
    const md = toMarkdown(doc);
    expect(md).toBe("- item\\\n  more about it\n");
    // Still one list, one item, and the second paragraph a line of its own.
    expect(parseBlocks(md)).toHaveLength(1);
    expect(toDoc(md).content![0]!.content).toHaveLength(1);
    expect(round(md)).toBe(md);
  });
});

describe("a line break inside a list item", () => {
  const P = (...c: (string | 0)[]): Node => ({
    type: "paragraph",
    content: c.map((t) => (t === 0 ? { type: "hardBreak" } : { type: "text", text: t })),
  });
  const list = (type: string, ...items: Node[][]): Node => ({
    type: "doc",
    content: [{ type, content: items.map((content) => ({ type: "listItem", content })) }],
  });

  test("is written as a line that hangs under the item, and comes back as one", () => {
    const doc = list("bulletList", [P("one", 0, "still one")], [P("two")]);
    const md = toMarkdown(doc);
    expect(md).toBe("- one\\\n  still one\n- two\n");
    expect(toDoc(md)).toEqual(doc);
  });

  test("hangs under a numbered item's text, and under a nested one's", () => {
    const md = "1. one\\\n   still one\n   - under\\\n     still under\n2. two\n";
    expect(round(md)).toBe(md);
    assertStable(md);
  });

  test("a second line that looks like an item is still a line", () => {
    const doc = list("bulletList", [
      P("one", 0, "- not an item", 0, "2. nor this", 0, "# nor this"),
    ]);
    const md = toMarkdown(doc);
    expect(md).toBe("- one\\\n  \\- not an item\\\n  2\\. nor this\\\n  \\# nor this\n");
    expect(toDoc(md)).toEqual(doc);
  });

  test("an empty line between two lines stays", () => {
    const doc = list("bulletList", [P("one", 0, 0, "three")]);
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("a break with nothing after it leaves no stray backslash", () => {
    expect(toMarkdown(list("bulletList", [P("one", 0)], [P("two")]))).toBe("- one\n- two\n");
  });

  test("words that end in a backslash are words", () => {
    const doc = list("bulletList", [P("C:\\", 0, "next")]);
    expect(toDoc(toMarkdown(doc))).toEqual(doc);
  });

  test("a wrapped line from another editor still reflows", () => {
    expect(round("- a line\n  continued\n")).toBe("- a line continued\n");
  });

  test("two trailing spaces break a line here as they do everywhere else", () => {
    expect(round("- one  \n  still one\n")).toBe("- one\\\n  still one\n");
  });
});

describe("a numbered list that goes on from the one above", () => {
  const starts = (md: string) =>
    toDoc(md)
      .content!.filter((n) => n.type === "orderedList")
      .map((n) => [n.attrs?.start, !!n.attrs?.continues]);

  test("is the one whose number is the next number", () => {
    expect(starts("1. a\n2. b\n\naside\n\n3. c\n")).toEqual([
      [1, false],
      [3, true],
    ]);
  });

  test("and not one that starts again, or anywhere else", () => {
    expect(starts("1. a\n2. b\n\naside\n\n1. c\n\naside\n\n7. d\n")).toEqual([
      [1, false],
      [1, false],
      [7, false],
    ]);
  });

  test("the number is all the file holds", () => {
    const md = "1. a\n2. b\n\naside\n\n3. c\n";
    expect(round(md)).toBe(md);
    assertStable(md);
  });
});

describe("the sample vault round-trips", () => {
  const root = join(import.meta.dir, "../../sample-vault");
  const files = [
    "The Weight of Water/Notes/Structure.md",
    "The Weight of Water/Characters/Mara.md",
    "The Weight of Water/Characters/Jonah.md",
    "The Weight of Water/Research/1953 North Sea Flood.md",
    "The Weight of Water/Loglines/Logline.md",
    "The Lighthouse/Notes/Ideas.md",
  ];

  for (const rel of files) {
    test(rel, () => {
      const raw = readFileSync(join(root, rel), "utf8");
      // Front matter is split off by the editor before this bridge sees it.
      const body = raw.replace(/^---\n[\s\S]*?\n---\n/, "");
      assertStable(body);
    });
  }

  test("a realistic character sheet is byte-identical, not merely equivalent", () => {
    // The shapes a writer actually writes should not be reformatted at all — a
    // normalization the writer can SEE is a normalization they didn't ask for.
    const src = [
      "# CHARLIE",
      "",
      "## Want",
      "",
      "Tonight: to land.",
      "",
      "- Title: **The Weight of Water**. Two acts.",
      "- Cast: Protag + Sister + Mover.",
      "",
      "> The water remembers every weight.",
      "",
      "| Role | Actor |",
      "| --- | --- |",
      "| Protag | CHARLIE |",
      "",
      "---",
      "",
      "Next pass: read it aloud.",
      "",
    ].join("\n");
    expect(round(src)).toBe(src);
  });
});

test("paragraph alignment survives editing without showing its storage marker", () => {
  for (const alignment of ["center", "right"]) {
    const source = `<!-- proscenium:align=${alignment} -->\n\n# My heading\n\n<!-- proscenium:align=${alignment} -->\n\n**A name**, a description.\n`;
    assertStable(source);
    const doc = toDoc(source);
    expect(doc.content).toHaveLength(2);
    expect(doc.content?.[0].attrs?.textAlign).toBe(alignment);
    expect(doc.content?.[1].attrs?.textAlign).toBe(alignment);
  }
});

test("the character appearance marker survives edits as an invisible node", () => {
  const marker =
    "<!-- proscenium:managed — regenerated from the script; edits here are overwritten -->";
  const source = `## Appearances\n\n${marker}\n- Scene 1\n\n## Notes\n\nMy words.\n`;
  assertStable(source);
  expect(toDoc(source).content?.filter((node) => node.type === "managedMarker")).toHaveLength(1);
  expect(toMarkdown(toDoc(source))).toContain(marker);
});

test("a page's empty line that is centered or at the right keeps how it is set, by a mark of its own", () => {
  // A dedication's line is centered before a word is typed on it
  // (src/layout/scaffolds.ts): a page's file holds the line as a comment of
  // its own, and the page reads it back as the empty line, never as words.
  const centered = { type: "paragraph", attrs: { textAlign: "center" }, content: [] };
  const right = { type: "paragraph", attrs: { textAlign: "right" }, content: [] };
  const page = { emptyLines: true };
  const one = toMarkdown({ type: "doc", content: [centered] }, page);
  expect(one).toBe("<!-- proscenium:line=center -->\n");
  expect(toDoc(one).content).toEqual([centered]);
  // Two of them, one under the other: an epigraph and its source.
  const two = toMarkdown({ type: "doc", content: [centered, right] }, page);
  expect(two).toBe("<!-- proscenium:line=center -->\n\n<!-- proscenium:line=right -->\n");
  expect(toDoc(two).content).toEqual([centered, right]);
  // The paragraph under an empty centered line keeps its own setting. The
  // alignment's mark alone would have centered it when the file was read
  // again: the two were written alike.
  const body = { type: "paragraph", content: [{ type: "text", text: "Body" }] };
  const over = toMarkdown({ type: "doc", content: [centered, body] }, page);
  expect(over).toBe("<!-- proscenium:line=center -->\n\nBody\n");
  expect(toDoc(over).content).toEqual([centered, body]);
  const heading = {
    type: "heading",
    attrs: { level: 2, textAlign: "center" },
    content: [{ type: "text", text: "NOTES" }],
  };
  const under = toMarkdown({ type: "doc", content: [heading, centered, body] }, page);
  expect(toDoc(under).content).toEqual([heading, centered, body]);
  expect(toMarkdown(toDoc(under), page)).toBe(under);
  // The words typed on the line later are set as the line was, by the alignment's mark.
  const typed = toMarkdown(
    {
      type: "doc",
      content: [{ ...centered, content: [{ type: "text", text: "For my mother." }] }],
    },
    page,
  );
  expect(typed).toBe("<!-- proscenium:align=center -->\n\nFor my mother.\n");
  // A line with no alignment is nothing in a page's file either.
  expect(toMarkdown({ type: "doc", content: [{ type: "paragraph" }] }, page)).toBe("");
});

test("a document that is not a page writes nothing for an empty line, set or not, as it always has", () => {
  const text = toMarkdown({
    type: "doc",
    content: [{ type: "paragraph", attrs: { textAlign: "center" } }],
  });
  expect(text).toBe("");
  expect(toDoc(text).content).toEqual([{ type: "paragraph" }]);
  // And the alignment's mark with nothing under it stays on the page as it was written.
  const marker = "<!-- proscenium:align=center -->";
  expect(toMarkdown(toDoc(`${marker}\n`))).toContain(marker);
  expect(toMarkdown(toDoc(`${marker}\n\n- one\n`))).toContain(marker);
});
