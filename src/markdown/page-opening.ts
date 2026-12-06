// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where the caret stands on a page the writer did not open by a line of it
 * (docs/app/formatting/formats-and-layout.md#FMT-177): from the sheet's
 * "Click to write on this page.", a binder row, Cast or Add a Page, or by a
 * press under the page's last block.
 *
 * It stood at the start of the page's first block, which on a template's page
 * is its heading: the first name typed on a new play's Characters page read
 * `JANECHARACTERS`, set as the heading, and a press under the cast put the
 * caret at the end of the cast's own line, where the name joined the prompt.
 * A page is written the way paper is: on a line of the writer's own, after
 * what the page already holds.
 *
 * - **Opened** (`first`): the first line after the page's last words that
 *   waits for words (a dedication's line, an epigraph's quotation before its
 *   source, the line under SETTING); failing that, the first field written by
 *   hand (a title page's title); failing that, a new line after everything
 *   the page holds (under a heading, after the cast).
 * - **Pressed under the last block** (`after`): the page's last line when it
 *   waits for words, and a new line after it otherwise.
 *
 * A new line is plain, as an empty line with no alignment is written as
 * nothing at the end of a page's file, and it is no step to undo: so it
 * writes nothing until the writer types on it, and a page nobody writes on
 * still prints nothing (docs/app/formatting/formats-and-layout.md#FMT-183).
 */
import type { Node as PMNode } from "@tiptap/pm/model";
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { FIELD_NODE } from "./page-file-nodes";

/** The way a page was opened without a line of it: opened as a whole, or pressed under its last block. */
export type OpeningLine = "first" | "after";

/** A caret inside a block the page already has, or a new line after its last. */
export type LineAt = { at: number } | { add: true };

/** A line that waits for words: a paragraph with nothing in it yet. */
const waits = (node: PMNode) => node.type.name === "paragraph" && node.childCount === 0;

/** Whether `node` holds a field the writer writes by hand (`writes` says which). */
function holdsWrittenField(node: PMNode, writes: (name: string) => boolean): boolean {
  let found = false;
  node.descendants((child) => {
    if (found) return false;
    if (child.type.name === FIELD_NODE && writes(String(child.attrs.name))) found = true;
    return !found;
  });
  return found;
}

/**
 * Where the writer starts on a page opened `how`. `writes` says which fields
 * are written by hand; with none given, no field is.
 */
export function openingLine(
  doc: PMNode,
  how: OpeningLine,
  writes: (name: string) => boolean = () => false,
): LineAt {
  const blocks: { node: PMNode; pos: number }[] = [];
  doc.forEach((node, pos) => {
    blocks.push({ node, pos });
  });
  if (how === "after") {
    const last = blocks[blocks.length - 1];
    return last && waits(last.node) ? { at: last.pos + 1 } : { add: true };
  }
  let words = -1;
  blocks.forEach((block, i) => {
    if (block.node.textContent.trim()) words = i;
  });
  const waiting = blocks.find((block, i) => i > words && waits(block.node));
  if (waiting) return { at: waiting.pos + 1 };
  const field = blocks.find((block) => holdsWrittenField(block.node, writes));
  if (field) return { at: field.pos + 1 };
  return { add: true };
}

/**
 * Put the caret where the writer starts on the page (`openingLine`): in the
 * line found, or on a new line made for it after the page's last block. The
 * new line is no step of the page's history, and the editor's update finds
 * the page's words unchanged, so nothing is written for it. Returns the
 * index of the block the caret is in.
 */
export function startLine(
  view: EditorView,
  how: OpeningLine,
  writes?: (name: string) => boolean,
): number {
  const { state } = view;
  const spot = openingLine(state.doc, how, writes);
  const tr = state.tr;
  if ("add" in spot) {
    const paragraph = state.schema.nodes.paragraph;
    if (paragraph) {
      tr.insert(state.doc.content.size, paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, state.doc.content.size + 1));
      tr.setMeta("addToHistory", false);
    } else tr.setSelection(Selection.atEnd(state.doc));
  } else tr.setSelection(Selection.near(state.doc.resolve(spot.at)));
  view.dispatch(tr.scrollIntoView());
  return view.state.selection.$from.index(0);
}
