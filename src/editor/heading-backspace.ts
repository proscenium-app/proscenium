// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Backspace on an empty act or scene line at the top of the script makes it a
 * stage direction (docs/app/writing/editor-ux.md#EDIT-225).
 *
 * A writer taking the headings off a play that has none (a ten-minute play,
 * begun in acts and scenes) empties ACT ONE and presses Backspace once more:
 * the line, the first in the script, becomes a stage direction, ProseMirror's
 * own answer for an empty heading at the very top. SCENE 1, under it, is no
 * longer the first line, so the same press joined it to the empty line above,
 * which went, and left an empty scene line on top: nothing on the page, `## `
 * in the file, and Scene on the element bar over a line that looked empty.
 *
 * So the top of the script is wherever no words stand above: an empty act or
 * scene line there becomes a stage direction, and the empty line above it, if
 * there is one, goes as Backspace takes any empty line. Anywhere below a word
 * the key joins as it always has.
 */
import { Extension } from "@tiptap/core";
import { type Command, TextSelection } from "@tiptap/pm/state";

/** The lines Backspace turns into a stage direction when nothing is written above them. */
const HEADINGS = new Set(["act", "scene"]);

export const headingToDirection: Command = (state, dispatch) => {
  const { selection, doc, schema } = state;
  if (!(selection instanceof TextSelection)) return false;
  const $cursor = selection.$cursor;
  if (!$cursor || $cursor.depth !== 1) return false;
  const line = $cursor.parent;
  if (!HEADINGS.has(line.type.name) || line.content.size !== 0) return false;
  const direction = schema.nodes.action;
  if (!direction) return false;
  const index = $cursor.index(0);
  // Nothing written above: every line before it a line with no words.
  for (let i = 0; i < index; i++) {
    const above = doc.child(i);
    if (!above.isTextblock || above.content.size !== 0) return false;
  }
  if (dispatch) {
    const lineAt = $cursor.before(1);
    let tr = state.tr.setNodeMarkup(lineAt, direction);
    let caret = lineAt + 1;
    if (index > 0) {
      // The empty line just above goes, as the key's join takes it.
      const aboveSize = doc.child(index - 1).nodeSize;
      tr = tr.delete(lineAt - aboveSize, lineAt);
      caret -= aboveSize;
    }
    tr.setSelection(TextSelection.create(tr.doc, caret));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const HeadingBackspace = Extension.create({
  name: "headingBackspace",

  addKeyboardShortcuts() {
    const back = () => {
      // A rule's own undo comes first, as it does in the editor's own keys.
      if (this.editor.can().undoInputRule()) return false;
      const { view } = this.editor;
      return headingToDirection(view.state, view.dispatch, view);
    };
    return { Backspace: back, "Mod-Backspace": back, "Shift-Backspace": back };
  },
});
