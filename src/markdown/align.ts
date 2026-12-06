// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page's alignment: Align Left, Center and Align Right, from the page's bar
 * and from the keys a word processor gives them, ⌘L, ⌘E and ⌘R (Ctrl on a PC)
 * (docs/app/formatting/formats-and-layout.md#FMT-215).
 *
 * The bar's buttons and the keys run one command, so they cannot disagree.
 * It sets every paragraph and heading the selection touches, and takes a block
 * the writer put at a cell back to the sheet's own columns
 * (docs/app/formatting/formats-and-layout.md#FMT-182). A list's, a
 * quotation's and a table's lines keep the block's alignment: there the
 * buttons are off and the keys do nothing.
 *
 * The keys are a page's alone. A note is Markdown, which has no alignment, so
 * its editor offers none (docs/app/organizing/workspace-model.md#WORK-102),
 * and there ⌘E is Page and Source.
 */
import { Extension, type Editor } from "@tiptap/core";

export type Alignment = "left" | "center" | "right";

export const ALIGNMENTS: readonly {
  value: Alignment;
  label: string;
  keys: string;
  binding: string;
}[] = [
  { value: "left", label: "Align Left", keys: "⌘L", binding: "Mod-l" },
  { value: "center", label: "Center", keys: "⌘E", binding: "Mod-e" },
  { value: "right", label: "Align Right", keys: "⌘R", binding: "Mod-r" },
];

/**
 * Blocks whose lines keep the block's alignment: a list's, a quotation's and
 * a table's. The file says a line's alignment only for a paragraph or a
 * heading of its own; inside one of these the mark would be written as words.
 */
const KEEPS_ITS_OWN = new Set(["bulletList", "orderedList", "blockquote", "table"]);

/** Whether the caret is where alignment cannot go: in a list, a quotation or a table. */
export function alignmentLocked(editor: Editor): boolean {
  return [...KEEPS_ITS_OWN].some((name) => editor.isActive(name));
}

/**
 * How the line at the caret is set: null when it is at a cell of the writer's
 * own (none of the three is pressed then), or in a list.
 */
export function alignmentAt(editor: Editor): Alignment | null {
  if (alignmentLocked(editor)) return null;
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name !== "paragraph" && node.type.name !== "heading") continue;
    // A block at a cell is placed, not aligned.
    const top = $from.node(1);
    if (typeof top.attrs.placeCell === "number") return null;
    const align = node.attrs.textAlign;
    return align === "center" || align === "right" ? align : "left";
  }
  return null;
}

/** Set the lines the selection touches, as the bar's buttons and the keys do. */
export function setAlignment(editor: Editor, value: Alignment): boolean {
  if (alignmentLocked(editor)) return false;
  const textAlign = value === "left" ? null : value;
  // What the command did, whatever the focus did: a page with no window
  // (a test's) takes none, and that is no failure of the alignment.
  let done = false;
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      const { from, to } = tr.selection;
      tr.doc.nodesBetween(from, to, (node, pos, parent) => {
        // A list's, a quotation's and a table's lines keep the block's.
        if (KEEPS_ITS_OWN.has(node.type.name)) return false;
        if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
        if (node.attrs.textAlign !== textAlign) tr.setNodeAttribute(pos, "textAlign", textAlign);
        // A block at a cell goes back to the sheet's columns, even when the
        // alignment asked for is the one it already had under its cell.
        if (parent === tr.doc && typeof node.attrs.placeCell === "number")
          tr.setNodeAttribute(pos, "placeCell", null);
        return false;
      });
      done = true;
      return true;
    })
    .run();
  return done;
}

/**
 * ⌘L, ⌘E and ⌘R on a page. Ahead of the marks' own keys: ⌘E is inline code
 * in the stock editor, a mark a page does not print. In a list the keys are
 * taken and do nothing, so ⌘E never sets that mark there either.
 */
export const PageAlignment = Extension.create({
  name: "pageAlignment",
  priority: 1000,
  addKeyboardShortcuts() {
    const keys: Record<string, () => boolean> = {};
    for (const { value, binding } of ALIGNMENTS) {
      keys[binding] = () => {
        setAlignment(this.editor, value);
        return true;
      };
    }
    return keys;
  },
});
