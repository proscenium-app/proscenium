// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A document's checklists (docs/app/organizing/workspace-model.md#WORK-101):
 * a bulleted item that opens with a box, written `- [ ]` and `- [x]` as every
 * Markdown reader that knows checklists writes it (doc.ts reads and writes
 * them).
 *
 * The box is ticked by a click, and from the keyboard by ⌘⏎ (Ctrl+Enter on a
 * PC) anywhere in the item's words: the box itself is not in the page's text,
 * so Tab never reaches it, and in a list Tab moves the item. A box ticked from
 * the keys says so, since nothing focused changed. Elsewhere ⌘⏎ is a line
 * break, as it always was.
 *
 * A checklist is a document's alone. A page before the script prints its
 * words as they stand, so its editor has none of this, and `[ ]` stays words.
 */
import { Extension, InputRule, type Editor } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { announce } from "../ui/announce";

const ITEM = "taskItem";

/**
 * Tick or untick every checklist item the selection touches: all ticked if
 * the first was not, all unticked if it was. False with none, so the key goes
 * on to whatever else it means there.
 */
export function toggleChecked(editor: Editor): boolean {
  const { state } = editor;
  const { from, to, $from } = state.selection;
  const items: { pos: number; checked: boolean }[] = [];
  // The item the caret is in, however deep, and every item the range crosses.
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === ITEM) {
      items.push({ pos: $from.before(depth), checked: node.attrs.checked === true });
      break;
    }
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === ITEM && !items.some((item) => item.pos === pos))
      items.push({ pos, checked: node.attrs.checked === true });
  });
  if (!items.length) return false;
  const checked = !items[0]!.checked;
  const tr = state.tr;
  for (const item of items) tr.setNodeAttribute(item.pos, "checked", checked);
  editor.view.dispatch(tr);
  announce(checked ? "Checked" : "Unchecked");
  return true;
}

/**
 * ⌘⏎ ticks the item at the caret, and `[ ] ` typed at the start of a bulleted
 * item makes it a checklist's, as the same words do at a line's start. Ahead
 * of the line break's own ⌘⏎ and of the stock rule, which cannot box an item
 * that is already in a list.
 */
const ChecklistKeys = Extension.create({
  name: "checklistKeys",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => toggleChecked(this.editor),
      // The checklist's own key, as the bar's button gives it.
      "Mod-Shift-9": () => this.editor.commands.toggleTaskList(),
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\[([ xX])?\]\s$/,
        handler: ({ state, range, match, chain }) => {
          const $from = state.doc.resolve(range.from);
          if (
            $from.depth < 3 ||
            $from.parentOffset !== 0 ||
            $from.node(-1).type.name !== "listItem" ||
            $from.node(-2).type.name !== "bulletList" ||
            $from.index(-1) !== 0
          )
            return null;
          chain()
            .deleteRange(range)
            .toggleTaskList()
            .updateAttributes(ITEM, { checked: /x/i.test(match[1] ?? "") })
            .run();
        },
      }),
    ];
  },
});

export const CHECKLIST_EXTENSIONS = [
  TaskList,
  TaskItem.configure({
    nested: true,
    // A screen reader hears the item's words on its box, then whether it is ticked.
    a11y: { checkboxLabel: (node) => node.textContent.trim() || "Empty item" },
  }),
  ChecklistKeys,
];
