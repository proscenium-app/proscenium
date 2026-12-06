// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page's alignment from its bar and its keys
 * (docs/app/formatting/formats-and-layout.md#FMT-215): what the buttons show
 * for the line at the caret, and what a press writes to the page's file.
 */
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { PageAlignment, alignmentAt, alignmentLocked, setAlignment } from "./align";
import { toDoc, toMarkdown, type Node } from "./doc";
import { pageFileExtensions } from "./page-file-nodes";
import { PROSE_EXTENSIONS } from "./ProseEditor";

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
  const end = start(to) + editor.state.doc.child(to).nodeSize - 2;
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, Math.max(from, end))),
  );
  return editor;
}

const file = (editor: Editor) =>
  toMarkdown(editor.getJSON() as Node, { emptyLines: true, blankRows: true });

describe("the page's alignment", () => {
  test("a line as it comes is Align Left; Center writes the page's own mark", () => {
    const editor = page("A dedication\n");
    expect(alignmentAt(editor)).toBe("left");
    expect(setAlignment(editor, "center")).toBe(true);
    expect(alignmentAt(editor)).toBe("center");
    expect(file(editor)).toBe("<!-- proscenium:align=center -->\n\nA dedication\n");
    setAlignment(editor, "left");
    expect(file(editor)).toBe("A dedication\n");
  });

  test("every line the selection touches, headings with paragraphs", () => {
    const editor = page("# FOR M.\n\nwho stayed\n\nand left\n", 0, 1);
    setAlignment(editor, "right");
    expect(file(editor)).toBe(
      "<!-- proscenium:align=right -->\n\n# FOR M.\n\n<!-- proscenium:align=right -->\n\nwho stayed\n\nand left\n",
    );
  });

  test("a block at a cell shows none pressed, and any of the three takes it back to the columns", () => {
    const editor = page("<!-- proscenium:place rows=2 cell=20 -->\n\nAt a cell\n");
    expect(alignmentAt(editor)).toBeNull();
    setAlignment(editor, "left");
    expect(file(editor)).toBe("<!-- proscenium:place rows=2 -->\n\nAt a cell\n");
    expect(alignmentAt(editor)).toBe("left");
  });

  test("a list's lines keep the list's: locked, and a press writes nothing", () => {
    const editor = page("- one\n- two\n");
    expect(alignmentLocked(editor)).toBe(true);
    expect(alignmentAt(editor)).toBeNull();
    expect(setAlignment(editor, "center")).toBe(false);
    expect(file(editor)).toBe("- one\n- two\n");
  });

  test("a quotation's lines keep the quotation's too", () => {
    const editor = page("> quoted\n");
    expect(alignmentLocked(editor)).toBe(true);
    expect(setAlignment(editor, "right")).toBe(false);
    expect(file(editor)).toBe("> quoted\n");
  });

  test("the keys are a word processor's: ⌘L, ⌘E and ⌘R", () => {
    const shortcuts = Object.keys(
      PageAlignment.config.addKeyboardShortcuts?.call({ editor: page("x\n") } as never) ?? {},
    );
    expect(shortcuts).toEqual(["Mod-l", "Mod-e", "Mod-r"]);
  });
});
