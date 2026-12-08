// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The address a writer types into Link, as the file will hold it
 * (docs/app/organizing/workspace-model.md#WORK-101).
 */
import { describe, expect, test } from "bun:test";
import { toDoc, toMarkdown } from "./doc";
import { Editor } from "@tiptap/core";
import { linkAddress, linkSheetOpener } from "./link";
import { DOCUMENT_EXTENSIONS, PROSE_EXTENSIONS } from "./ProseEditor";

describe("a link's address", () => {
  test("a web page's, typed with or without its https://", () => {
    expect(linkAddress("example.com/plays")).toEqual({ href: "https://example.com/plays" });
    expect(linkAddress("  https://example.com  ")).toEqual({ href: "https://example.com" });
    expect(linkAddress("http://example.com")).toEqual({ href: "http://example.com" });
    expect(linkAddress("//example.com")).toEqual({ href: "https://example.com" });
    expect(linkAddress("localhost:3000/notes")).toEqual({ href: "https://localhost:3000/notes" });
  });

  test("an email address, with or without its mailto:", () => {
    expect(linkAddress("mara@example.com")).toEqual({ href: "mailto:mara@example.com" });
    expect(linkAddress("mailto:mara@example.com")).toEqual({ href: "mailto:mara@example.com" });
  });

  test("nothing typed is no address", () => {
    expect(linkAddress("   ")).toBeNull();
  });

  test("anything else is refused, and says why", () => {
    for (const typed of ["javascript:alert(1)", "file:///Users/x", "tel:+15551234", "ftp://x.org"])
      expect(linkAddress(typed)).toEqual({
        refused: "A link goes to a web page or an email address.",
      });
  });

  test("a space or a parenthesis, which would end the file's link, is written as its code", () => {
    const typed = linkAddress("example.com/a page (draft)");
    expect(typed).toEqual({ href: "https://example.com/a%20page%20%28draft%29" });
    const href = (typed as { href: string }).href;
    const src = `[the draft](${href})\n`;
    const link = toDoc(src).content?.[0]?.content?.[0]?.marks?.[0];
    expect(link).toEqual({ type: "link", attrs: { href } });
    expect(toMarkdown(toDoc(src))).toBe(src);
  });
});

/** An empty document, as JSON: HTML content needs a window, which the tests have none of. */
const EMPTY = { type: "doc", content: [{ type: "paragraph" }] };

describe("⌘K and the bar's Link sheet", () => {
  test("the bar hands the key its way to open the sheet, before the editor is mounted, and takes it back", () => {
    const editor = new Editor({ element: null, extensions: DOCUMENT_EXTENSIONS, content: EMPTY });
    const storage = (editor.storage as unknown as { linkKey: { open: (() => void) | null } })
      .linkKey;
    expect(storage.open).toBeNull();
    let opened = 0;
    const takeBack = linkSheetOpener(editor, () => opened++);
    storage.open?.();
    expect(opened).toBe(1);
    takeBack();
    expect(storage.open).toBeNull();
  });

  test("an editor without the key is left alone", () => {
    const editor = new Editor({ element: null, extensions: PROSE_EXTENSIONS, content: EMPTY });
    expect(() => linkSheetOpener(editor, () => {})()).not.toThrow();
  });
});
