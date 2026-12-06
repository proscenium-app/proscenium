// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where a page opened without a line of it pressed takes the caret
 * (page-opening.ts, docs/app/formatting/formats-and-layout.md#FMT-177): on
 * every template's page as a play starts it, on pages already written, and by
 * a press under the last block. A line made for the writer is no step to
 * undo and writes nothing to the page's file until something is typed on it.
 */
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { undoDepth } from "@tiptap/pm/history";
import { readPageFile, TITLE_PAGE_FILE } from "../layout/page-files";
import { SCAFFOLDS, scaffoldById } from "../layout/scaffolds";
import { toDoc, toMarkdown, type Node } from "./doc";
import { PROSE_EXTENSIONS } from "./ProseEditor";
import { pageFileExtensions } from "./page-file-nodes";
import { openingLine, startLine, type LineAt, type OpeningLine } from "./page-opening";

/** The fields a page's writer writes by hand: the play's details, never the cast or the contents. */
const writes = (name: string) => name !== "cast" && name !== "contents";

/** A page's editor, headless, holding a page file's words. */
function pageEditor(file: string) {
  const editor = new Editor({
    element: null,
    extensions: [...PROSE_EXTENSIONS, ...pageFileExtensions({})],
    content: toDoc(readPageFile(file).body, { pageFile: true }) as never,
  });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

/** The page's words as its file keeps them. */
const words = (editor: Editor) =>
  toMarkdown(editor.getJSON() as Node, { emptyLines: true, blankRows: true });

/** Where `how` puts the writer on the page: a block's index and its words, or a new line. */
function where(file: string, how: OpeningLine): { block: number; text: string } | "new line" {
  const editor = pageEditor(file);
  const spot: LineAt = openingLine(editor.state.doc, how, writes);
  if ("add" in spot) return "new line";
  const $at = editor.state.doc.resolve(spot.at);
  return { block: $at.index(0), text: $at.parent.textContent };
}

/** The page a template starts, as a play with no one speaking yet starts it. */
function page(id: string): string {
  const scaffold = scaffoldById(id);
  if (!scaffold) throw new Error(`no template ${id}`);
  return scaffold.text({ speakers: [] });
}

describe("a page opened as a whole", () => {
  test("a page that holds a heading, or a heading and a component, takes a new line after them", () => {
    expect(where(page("characters"), "first")).toBe("new line");
    expect(where(page("contents"), "first")).toBe("new line");
    for (const id of ["setting", "note-on-text", "authors-note", "glossary"])
      expect(where(page(id), "first")).toBe("new line");
  });

  test("a line the template left waiting for words is where the writer starts", () => {
    expect(where(page("dedication"), "first")).toEqual({ block: 0, text: "" });
    // The quotation, before its source.
    expect(where(page("epigraph"), "first")).toEqual({ block: 0, text: "" });
    // The line under SETTING is written as nothing at the end of its file,
    // so the line under SETTING is made again, after the cast and the heading.
    expect(where(page("characters-setting"), "first")).toBe("new line");
    expect(where(page("blank"), "first")).toEqual({ block: 0, text: "" });
  });

  test("a title page opens in its title, the field written first", () => {
    expect(where(TITLE_PAGE_FILE, "first")).toEqual({ block: 0, text: "" });
  });

  test("no template's page opens at the start of a heading's words", () => {
    for (const scaffold of SCAFFOLDS) {
      const file = scaffold.text({ speakers: [] });
      const editor = pageEditor(file);
      const spot = openingLine(editor.state.doc, "first", writes);
      if ("add" in spot) continue;
      const $at = editor.state.doc.resolve(spot.at);
      // A heading that is one field (a title page's title) is the field, which the caret goes into.
      const lone = $at.parent.childCount === 1 && $at.parent.firstChild?.type.name === "field";
      expect(`${scaffold.id}: ${$at.parent.type.name}${lone ? " field" : ""}`).not.toBe(
        `${scaffold.id}: heading`,
      );
    }
  });

  test("a page already written takes a new line after its last words, never a blank row among them", () => {
    const written = [
      "<!-- proscenium:align=center -->",
      "",
      "## CHARACTERS",
      "",
      "**{cast}**",
      "",
      "<!-- proscenium:line -->",
      "",
      "JANE, 40s, owns the diner.",
      "",
    ].join("\n");
    expect(where(written, "first")).toBe("new line");
    const dedication = "---\nlayout: third\n---\n\n<!-- proscenium:align=center -->\n\nFor Ada.\n";
    expect(where(dedication, "first")).toBe("new line");
  });
});

describe("a press under the page's last block", () => {
  test("a new line after the last block, or the last line when it waits for words", () => {
    expect(where(page("characters"), "after")).toBe("new line");
    expect(where(page("setting"), "after")).toBe("new line");
    expect(where(page("dedication"), "after")).toEqual({ block: 0, text: "" });
    // The epigraph's last line is its source's.
    expect(where(page("epigraph"), "after")).toEqual({ block: 1, text: "" });
    expect(where(page("characters-setting"), "after")).toBe("new line");
  });
});

describe("the line made for the writer", () => {
  test("writes nothing, and is no step to undo, until something is typed on it", () => {
    const file = page("characters");
    const editor = pageEditor(file);
    const before = words(editor);
    const index = startLine(editor.view, "first", writes);
    expect(index).toBe(2);
    expect(editor.state.doc.childCount).toBe(3);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(editor.state.selection.$from.parent.childCount).toBe(0);
    expect(words(editor)).toBe(before);
    expect(undoDepth(editor.state)).toBe(0);

    editor.view.dispatch(editor.state.tr.insertText("JANE, 40s, owns the diner."));
    expect(words(editor)).toBe(`${before}\nJANE, 40s, owns the diner.\n`);
    // The heading and the cast are as they were.
    expect(editor.state.doc.child(0).textContent).toBe("CHARACTERS");
    expect(editor.state.doc.child(1).firstChild?.type.name).toBe("field");
  });

  test("a line already waiting is used, and nothing is added", () => {
    const editor = pageEditor(page("epigraph"));
    const count = editor.state.doc.childCount;
    expect(startLine(editor.view, "first", writes)).toBe(0);
    expect(editor.state.doc.childCount).toBe(count);
  });

  test("a press under the last block of a page with a heading alone", () => {
    const editor = pageEditor(page("setting"));
    const before = words(editor);
    expect(startLine(editor.view, "after")).toBe(1);
    editor.view.dispatch(editor.state.tr.insertText("A diner, at night."));
    expect(words(editor)).toBe(`${before}\nA diner, at night.\n`);
    expect(editor.state.doc.child(0).textContent).toBe("SETTING");
  });
});
