// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page's text box in the page's own editor
 * (docs/app/formatting/formats-and-layout.md#FMT-216): what Text Box makes,
 * what its settings and keys do, and what each writes to the page's file.
 */
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { PageAlignment } from "./align";
import { toDoc, toMarkdown, type Node } from "./doc";
import { pageFileExtensions } from "./page-file-nodes";
import { PROSE_EXTENSIONS } from "./ProseEditor";
import {
  backspaceBox,
  boxAt,
  canInsertTextBox,
  deleteBox,
  fitBoxToWords,
  inchesHere,
  insertTextBox,
  leaveBox,
  resizeBox,
  selectBox,
  toggleBoxBorder,
  unwrapBox,
  widthSaid,
} from "./text-box";

const CELLS = 60;

/** A page's editor, headless, with the caret in the top-level block `at` (or across `at` to `to`). */
function page(markdown: string, at = 0, to = at) {
  const editor = new Editor({
    element: null,
    extensions: [...PROSE_EXTENSIONS, PageAlignment, ...pageFileExtensions({})],
    content: toDoc(markdown, { pageFile: true }) as never,
  });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  const start = (index: number) => {
    let pos = 0;
    for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize;
    return pos;
  };
  const from = TextSelection.near(editor.state.doc.resolve(start(at) + 1)).from;
  const end = TextSelection.near(
    editor.state.doc.resolve(start(to) + editor.state.doc.child(to).nodeSize - 1),
    -1,
  ).to;
  if (to !== at)
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, end)),
    );
  else
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from)),
    );
  return editor;
}

const file = (editor: Editor) =>
  toMarkdown(editor.getJSON() as Node, { emptyLines: true, blankRows: true });

/** Words typed at the caret. */
const type = (editor: Editor, text: string) =>
  editor.view.dispatch(editor.state.tr.insertText(text));

const BOXED = [
  "A heading",
  "",
  "<!-- proscenium:box rows=2 cell=4 width=20 -->",
  "",
  "First line",
  "",
  "Second",
  "",
  "<!-- proscenium:box-end -->",
  "",
  "After it",
  "",
].join("\n");

describe("Text Box in a page's bar", () => {
  test("with the caret on a line, an empty box goes under it, half the page wide, the caret in it", () => {
    const editor = page("A heading\n\nAfter it\n");
    expect(canInsertTextBox(editor.state)).toBe(true);
    expect(insertTextBox(editor, CELLS)).toBe(true);
    expect(boxAt(editor.state)?.node.attrs.boxWidth).toBe(30);
    type(editor, "In the box");
    expect(file(editor)).toBe(
      "A heading\n\n<!-- proscenium:box width=30 -->\n\nIn the box\n\n<!-- proscenium:box-end -->\n\nAfter it\n",
    );
    // What the file says, read back, is the box the editor held.
    const again = page(file(editor));
    expect(file(again)).toBe(file(editor));
  });

  test("lines chosen go into one box where they stood, as wide as the longest, the first's place its", () => {
    const editor = page(
      "Top\n\n<!-- proscenium:place rows=3 cell=10 -->\n\nA longer first line\n\nShort\n\nUnder\n",
      1,
      2,
    );
    expect(insertTextBox(editor, CELLS)).toBe(true);
    expect(file(editor)).toBe(
      [
        "Top",
        "<!-- proscenium:box rows=3 cell=10 width=19 -->",
        "A longer first line",
        "Short",
        "<!-- proscenium:box-end -->",
        "Under\n",
      ].join("\n\n"),
    );
  });

  test("is off in a box, in a list, and for lines that are not all paragraphs or headings", () => {
    expect(canInsertTextBox(page(BOXED, 1).state)).toBe(false);
    expect(canInsertTextBox(page("- one\n- two\n").state)).toBe(false);
    expect(canInsertTextBox(page("Line\n\n- one\n", 0, 1).state)).toBe(false);
    expect(canInsertTextBox(page(BOXED, 0).state)).toBe(true);
  });
});

describe("a box's settings and keys", () => {
  test("Narrower and Wider go a cell at a time, from 8 cells to the page", () => {
    const editor = page(BOXED, 1);
    expect(resizeBox(editor, 1, CELLS)).toBe(21);
    expect(file(editor)).toContain("<!-- proscenium:box rows=2 cell=4 width=21 -->");
    expect(resizeBox(editor, -13, CELLS)).toBe(8);
    expect(resizeBox(editor, -1, CELLS)).toBeNull();
    expect(resizeBox(editor, 100, CELLS)).toBe(CELLS);
    expect(resizeBox(editor, 1, CELLS)).toBeNull();
  });

  test("Fit to Words is its longest line; Border writes its mark and takes it away", () => {
    const editor = page(BOXED, 1);
    expect(fitBoxToWords(editor, CELLS)).toBe(10);
    expect(toggleBoxBorder(editor)).toBe(true);
    expect(file(editor)).toContain("<!-- proscenium:box rows=2 cell=4 width=10 border -->");
    expect(toggleBoxBorder(editor)).toBe(false);
    expect(file(editor)).toContain("<!-- proscenium:box rows=2 cell=4 width=10 -->");
  });

  test("each setting is a step of its own to undo, however soon it follows the last", () => {
    const editor = page(BOXED, 1);
    resizeBox(editor, 1, CELLS);
    toggleBoxBorder(editor);
    resizeBox(editor, -3, CELLS);
    editor.commands.undo();
    expect(file(editor)).toContain("<!-- proscenium:box rows=2 cell=4 width=21 border -->");
    editor.commands.undo();
    expect(file(editor)).toContain("<!-- proscenium:box rows=2 cell=4 width=21 -->");
    editor.commands.undo();
    expect(file(editor)).toBe(BOXED);
  });

  test("Remove Box, Keep Words leaves its lines where it stood, the first in its place", () => {
    const editor = page(BOXED, 1);
    expect(unwrapBox(editor)).toBe(true);
    expect(file(editor)).toBe(
      "A heading\n\n<!-- proscenium:place rows=2 cell=4 -->\n\nFirst line\n\nSecond\n\nAfter it\n",
    );
  });

  test("Delete Box takes it and its words; Esc selects it, and ⌫ then deletes it", () => {
    const deleted = page(BOXED, 1);
    expect(deleteBox(deleted)).toBe(true);
    expect(file(deleted)).toBe("A heading\n\nAfter it\n");
    const editor = page(BOXED, 1);
    expect(selectBox(editor)).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    // Its settings act on it selected, and it stays selected.
    expect(resizeBox(editor, 1, CELLS)).toBe(21);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(backspaceBox(editor)).toBe(true);
    expect(file(editor)).toBe("A heading\n\nAfter it\n");
  });

  test("⌫ in an empty box takes the box away; Return on its empty last line leaves it", () => {
    const empty = page("Top\n");
    insertTextBox(empty, CELLS);
    expect(backspaceBox(empty)).toBe(true);
    expect(file(empty)).toBe("Top\n");

    const editor = page("Top\n");
    insertTextBox(editor, CELLS);
    type(editor, "Boxed");
    editor.commands.splitBlock();
    expect(leaveBox(editor)).toBe(true);
    expect(boxAt(editor.state)).toBeNull();
    type(editor, "Under");
    expect(file(editor)).toBe(
      "Top\n\n<!-- proscenium:box width=30 -->\n\nBoxed\n\n<!-- proscenium:box-end -->\n\nUnder\n",
    );
  });
});

describe("a box's width, said", () => {
  test("in inches where the region measures in them, centimetres elsewhere", () => {
    expect(widthSaid(24, 0.1, true)).toEqual({ short: "2.4 in", spoken: "2.4 inches" });
    expect(widthSaid(24, 0.1, false)).toEqual({ short: "6.1 cm", spoken: "6.1 centimetres" });
    expect(inchesHere("en-US")).toBe(true);
    expect(inchesHere("en")).toBe(true);
    expect(inchesHere("en-GB")).toBe(false);
    expect(inchesHere("fr-FR")).toBe(false);
  });
});
