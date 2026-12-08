// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * END OF PLAY, centred as it is typed (docs/app/writing/editor-ux.md#EDIT-224).
 * Every play ends on a line that says so, set in the middle of the page, and
 * a writer typed it as a stage direction and left it at the direction's
 * indent: Centered Text is in the line-type menu, and nothing pointed a
 * newcomer to it.
 *
 * So a stage direction that reads one of a short list of such lines and
 * nothing else is Centered Text once the line is finished: Enter on it, or the
 * caret leaving it after it was typed in. It is a step of its own, so one ⌘Z
 * keeps it a direction, and the line is not made centred again until it is
 * typed in once more. A line nobody typed in is never touched: opening a play
 * whose END OF PLAY is a direction and passing through it changes nothing.
 */
import { Extension } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { ownText } from "../comments/own-text";
import { LINE_BREAK } from "./bridge";

/** An act's or a scene's number: in words to ten, in Roman numerals to ten, or in figures. */
const NUMBER =
  "(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|I|II|III|IV|V|VI|VII|VIII|IX|X|\\d{1,2})";

/**
 * The lines, whole, in any case and with or without a full stop: END OF PLAY,
 * END OF THE PLAY, THE END, and END OF ACT or END OF SCENE, alone or with its
 * number.
 */
const END_LINE = new RegExp(
  `^(?:THE END|END OF (?:THE )?PLAY|END OF (?:ACT|SCENE)(?: ${NUMBER})?)\\.?$`,
  "i",
);

/** Does a line's text read as the end of a play, an act or a scene, and nothing else? */
export function readsAsEnd(text: string): boolean {
  return END_LINE.test(text.trim().replace(/\s+/g, " "));
}

/** Is this block a stage direction of one line that reads as an end? */
export function isEndLine(node: PMNode): boolean {
  if (node.type.name !== "action" || node.content.size === 0) return false;
  let broken = false;
  node.forEach((child) => {
    if (child.type.name === LINE_BREAK) broken = true;
  });
  return !broken && readsAsEnd(ownText(node));
}

/** The start of the top-level block a selection's head stands in, or -1. */
function blockOf(state: EditorState | Transaction): number {
  const { $head } = state.selection;
  return $head.depth >= 1 ? $head.before(1) : -1;
}

/** Where the line typed in since the caret came to it starts, or null. */
const KEY = new PluginKey<number | null>("endLines");

/** The plugin by itself: tests run it on a bare state. */
export function endLinesPlugin(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: KEY,
    state: {
      init: () => null,
      apply(tr, typed, oldState) {
        const meta = tr.getMeta(KEY) as number | null | undefined;
        if (meta !== undefined) return meta;
        // An undo or a redo is not typing: the line ⌘Z kept a direction stays one.
        if (isHistoryTransaction(tr)) return null;
        let next = typed;
        if (next !== null) {
          const mapped = tr.mapping.mapResult(next, 1);
          next = mapped.deleted ? null : mapped.pos;
        }
        if (tr.docChanged && !tr.getMeta("appendedTransaction")) {
          const at = blockOf(oldState);
          if (at >= 0) {
            const mapped = tr.mapping.mapResult(at, 1);
            next = mapped.deleted ? null : mapped.pos;
          }
        }
        return next;
      },
    },
    appendTransaction(transactions, _old, state) {
      const typed = KEY.getState(state) ?? null;
      if (typed === null || typed === blockOf(state)) return null;
      if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) return null;
      const tr = state.tr.setMeta(KEY, null);
      const node = typed < state.doc.content.size ? state.doc.nodeAt(typed) : null;
      if (!node || !isEndLine(node) || !state.schema.nodes.centered) return tr;
      tr.setNodeMarkup(typed, state.schema.nodes.centered);
      // A step of its own: ⌘Z takes back the centring and nothing typed.
      return closeHistory(tr);
    },
  });
}

export const EndLines = Extension.create({
  name: "endLines",

  addProseMirrorPlugins() {
    return [endLinesPlugin()];
  },
});
