// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A line that carries its own brackets, marked for the page
 * (docs/app/formatting/formats-and-layout.md#FMT-214).
 *
 * A bracketing format draws `(` and `)` around a stage direction or a
 * parenthetical; around a line that already opens with `(` and closes with the
 * `)` that matches it, it draws none (src/format/brackets.ts). The page draws
 * the format's brackets in CSS, so it needs to know which lines those are: the
 * class `pl-own-brackets`, a node decoration, chrome and not the document. The
 * paginator asks the same question of the same words, without the comments
 * neither of them prints.
 */
import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ownText } from "../comments/own-text";
import { hasOwnBrackets, OWN_BRACKETS_CLASS } from "../format/brackets";

/** Every line of `doc` that carries its own brackets, marked. */
export function ownBracketsDecorations(doc: PMNode): DecorationSet {
  const marked: Decoration[] = [];
  doc.forEach((block, pos) => {
    if (block.isTextblock && hasOwnBrackets(ownText(block)))
      marked.push(Decoration.node(pos, pos + block.nodeSize, { class: OWN_BRACKETS_CLASS }));
  });
  return marked.length ? DecorationSet.create(doc, marked) : DecorationSet.empty;
}

const KEY = new PluginKey<DecorationSet>("ownBrackets");

/** The plugin by itself: tests run it on a bare state. */
export function ownBracketsPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: KEY,
    state: {
      init: (_config, state) => ownBracketsDecorations(state.doc),
      apply: (tr, marked) => (tr.docChanged ? ownBracketsDecorations(tr.doc) : marked),
    },
    props: {
      decorations: (state) => KEY.getState(state),
    },
  });
}

export const OwnBrackets = Extension.create({
  name: "ownBrackets",

  addProseMirrorPlugins() {
    return [ownBracketsPlugin()];
  },
});
