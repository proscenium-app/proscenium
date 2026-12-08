// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The formatting bar drawn over an editor that is gone. A document's editor
 * is made again when the document is changed for another or its Source is
 * shown and hidden, and the bar draws once more with the old one before the
 * new one reaches it. TipTap's `destroy` takes the editor's schema away
 * (`schema = null`), so a bar that asked the schema whether it was a page's
 * threw as the window drew, and nothing caught it: a document opened onto a
 * blank window (docs/app/formatting/formats-and-layout.md#FMT-216).
 */
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { renderToStaticMarkup } from "react-dom/server";
import { PageAlignment } from "./align";
import { toDoc } from "./doc";
import { FormatBar } from "./FormatBar";
import { pageFileExtensions } from "./page-file-nodes";
import { DOCUMENT_EXTENSIONS, PROSE_EXTENSIONS } from "./ProseEditor";
import { hasTextBoxes } from "./text-box";

/** A page's editor, as a page before the script has it. */
function page(): Editor {
  return new Editor({
    element: null,
    extensions: [...PROSE_EXTENSIONS, PageAlignment, ...pageFileExtensions({})],
    content: toDoc("DEDICATION\n\nFor the river.", { pageFile: true }) as never,
  });
}

/** A note's editor, as a play's document has it. */
function note(): Editor {
  return new Editor({
    element: null,
    extensions: DOCUMENT_EXTENSIONS,
    content: toDoc("Ideas for act two.") as never,
  });
}

/** The bar's buttons, by their names. */
function names(editor: Editor, openingPage = false): string[] {
  const html = renderToStaticMarkup(<FormatBar editor={editor} openingPage={openingPage} />);
  return [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]!);
}

describe("a bar drawn over an editor that is gone", () => {
  test("a page's bar offers Text Box while its editor lives", () => {
    const editor = page();
    expect(hasTextBoxes(editor)).toBe(true);
    expect(names(editor, true)).toContain("Insert text box");
    editor.destroy();
  });

  test("a page's editor destroyed under its bar: the bar draws, and asks no schema", () => {
    const editor = page();
    editor.destroy();
    expect(editor.schema).toBeNull();
    expect(hasTextBoxes(editor)).toBe(false);
    expect(() => names(editor, true)).not.toThrow();
  });

  test("a note's editor destroyed under its bar: the bar draws, with no Text Box", () => {
    const editor = note();
    expect(names(editor)).not.toContain("Insert text box");
    editor.destroy();
    expect(() => names(editor)).not.toThrow();
    expect(names(editor)).not.toContain("Insert text box");
  });
});
