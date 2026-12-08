// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A document's checklists in its editor
 * (docs/app/organizing/workspace-model.md#WORK-101): the bar's Checklist,
 * ⌘⏎ on an item, and `[ ] ` typed at a bulleted item's start, each as the
 * file then says it.
 */
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { toggleChecked } from "./checklist";
import { toDoc, toMarkdown, type Node } from "./doc";
import { DOCUMENT_EXTENSIONS } from "./ProseEditor";

/** A document's editor, headless, with the caret at the end of the first words. */
function documentWith(markdown: string) {
  const editor = new Editor({
    element: null,
    extensions: DOCUMENT_EXTENSIONS,
    content: toDoc(markdown) as never,
  });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  let end = 1;
  editor.state.doc.descendants((node, pos) => {
    if (end === 1 && node.isTextblock) end = pos + 1 + node.content.size;
  });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)));
  return editor;
}

const file = (editor: Editor) => toMarkdown(editor.getJSON() as Node);

/** The editor's own handling of a character typed at the caret: its input rules'. */
function type(editor: Editor, text: string): boolean {
  const { from } = editor.state.selection;
  return editor.extensionManager.plugins.some(
    (plugin) =>
      plugin.props.handleTextInput?.call(
        plugin,
        editor.view,
        from,
        from,
        text,
        () => editor.state.tr,
      ) === true,
  );
}

describe("a document's checklist", () => {
  test("the bar's Checklist makes a line an item with its box", () => {
    const editor = documentWith("Call the theatre\n");
    editor.commands.toggleTaskList();
    expect(file(editor)).toBe("- [ ] Call the theatre\n");
  });

  test("⌘⏎ ticks the item at the caret, and again unticks it", () => {
    const editor = documentWith("- [ ] Call the theatre\n");
    expect(toggleChecked(editor)).toBe(true);
    expect(file(editor)).toBe("- [x] Call the theatre\n");
    expect(toggleChecked(editor)).toBe(true);
    expect(file(editor)).toBe("- [ ] Call the theatre\n");
  });

  test("⌘⏎ outside a checklist is left to the line break", () => {
    expect(toggleChecked(documentWith("Words\n"))).toBe(false);
    expect(toggleChecked(documentWith("- a bullet\n"))).toBe(false);
  });

  test("a selection across items ticks them all, as the first was not", () => {
    const editor = documentWith("- [ ] one\n- [x] two\n- [ ] three\n");
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, 3, editor.state.doc.content.size - 3),
      ),
    );
    toggleChecked(editor);
    expect(file(editor)).toBe("- [x] one\n- [x] two\n- [x] three\n");
  });

  test("`[ ] ` typed at a bulleted item's start boxes the item", () => {
    const editor = documentWith("- \\[ ]\n");
    expect(type(editor, " ")).toBe(true);
    expect(editor.getJSON().content?.[0]?.type).toBe("taskList");
    expect(file(editor)).toBe("- [ ]\n");
  });

  test("`[x] ` typed there boxes it ticked", () => {
    const editor = documentWith("- \\[x]\n");
    type(editor, " ");
    expect(file(editor)).toBe("- [x]\n");
  });
});
