// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A document's links (docs/app/organizing/workspace-model.md#WORK-101): the
 * address a writer types, made one the file holds, and ⌘K (Ctrl+K on a PC),
 * which opens the bar's Link sheet (LinkSheet.tsx).
 */
import { Extension } from "@tiptap/core";

/** Where the editor's bar leaves the way to open its Link sheet. */
export interface LinkKeyStorage {
  open: (() => void) | null;
}

/**
 * ⌘K asks the bar for its Link sheet. The key is taken only when a bar has
 * left a way to open it (`linkSheetOpener`): a document with no bar lets it
 * go by. The bar hands it over through the editor's storage, not its view,
 * which a bar drawn before the editor is mounted cannot reach.
 */
export const LinkKey = Extension.create<object, LinkKeyStorage>({
  name: "linkKey",
  addStorage() {
    return { open: null };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-k": () => {
        const open = this.storage.open;
        if (!open) return false;
        open();
        return true;
      },
    };
  },
});

/**
 * Gives an editor's ⌘K the bar's way to open its Link sheet; returns what
 * takes it back. An editor without the key is left alone.
 */
export function linkSheetOpener(editor: { storage: unknown }, open: () => void): () => void {
  const storage = (editor.storage as { linkKey?: LinkKeyStorage }).linkKey;
  if (!storage) return () => {};
  storage.open = open;
  return () => {
    if (storage.open === open) storage.open = null;
  };
}

/** The bare scheme a web address is given when it was typed without one. */
const WEB = "https://";

/** Characters the file's link cannot hold as they are: it ends at a space or a parenthesis. */
const UNSAFE: Record<string, string> = {
  " ": "%20",
  "(": "%28",
  ")": "%29",
  "<": "%3C",
  ">": "%3E",
};

export type Address = { href: string } | { refused: string };

/**
 * The address a writer typed, as the link will hold it. A web page's address
 * may come without its `https://`, and an email address without `mailto:`.
 * The file keeps a link to a web page or an email address and nothing else,
 * since Markdown's reader here (inline.ts) turns any other back into words.
 */
export function linkAddress(typed: string): Address | null {
  const text = typed.trim();
  if (!text) return null;
  // A scheme is letters then a colon; `localhost:3000` is a host and its port.
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d{1,5}(?:[/?#]|$))/i.exec(text)?.[1]?.toLowerCase();
  let href: string;
  if (scheme) {
    if (!["http", "https", "mailto"].includes(scheme))
      return { refused: "A link goes to a web page or an email address." };
    href = text;
  } else if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(text)) href = `mailto:${text}`;
  else href = WEB + text.replace(/^\/+/, "");
  return { href: href.replace(/[\s()<>]/g, (c) => UNSAFE[c] ?? encodeURIComponent(c)) };
}
