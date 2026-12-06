// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Backspace on an empty act or scene line with nothing written above it makes
 * it a stage direction (docs/app/writing/editor-ux.md#EDIT-225). Each press
 * runs on a bare editor state, and the page it leaves is saved the way the app
 * saves it.
 */
import { describe, expect, it } from "bun:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { fromEditorDoc } from "./bridge";
import { headingToDirection } from "./heading-backspace";
import { playExtensions } from "./schema";
import { serialize } from "../fountain";

const schema = getSchema(playExtensions);

type Block = [type: string, text?: string];

/** A page of `blocks`, the caret at the start of block `at`. */
function page(at: number, ...blocks: Block[]): EditorState {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: blocks.map(([type, text]) => ({
      type,
      content: text ? [{ type: "text", text }] : [],
    })),
  });
  let pos = 0;
  for (let k = 0; k < at; k++) pos += doc.child(k).nodeSize;
  return EditorState.create({ doc, selection: TextSelection.create(doc, pos + 1) });
}

/** Backspace's rule pressed once: the page after it, or null where it leaves the key to the join. */
function press(state: EditorState): EditorState | null {
  let next: EditorState | null = null;
  const handled = headingToDirection(state, (tr) => {
    next = state.apply(tr);
  });
  return handled ? next : null;
}

const lines = (state: EditorState): Block[] => {
  const out: Block[] = [];
  state.doc.forEach((node) =>
    out.push(node.textContent ? [node.type.name, node.textContent] : [node.type.name]),
  );
  return out;
};

const saved = (state: EditorState): string =>
  serialize({
    frontMatter: { title: "Closing Time" },
    doc: fromEditorDoc(state.doc.toJSON()),
  });

describe("Backspace on an empty heading at the top of the script (docs/app/writing/editor-ux.md#EDIT-225)", () => {
  it("makes an empty scene line under an emptied act line a stage direction, the empty line above it gone", () => {
    // ACT ONE emptied and made a stage direction, then SCENE 1 emptied.
    const after = press(page(1, ["action"], ["scene"], ["action", "A bare stage."]))!;
    expect(lines(after)).toEqual([["action"], ["action", "A bare stage."]]);
    // The caret on the line that was the scene's.
    expect(after.selection.$head.index(0)).toBe(0);
    expect(after.selection.empty).toBe(true);
    // Nothing on the page that is no line: no `## ` in the file.
    expect(saved(after)).not.toContain("#");
  });

  it("makes an empty act or scene line that is the script's first a stage direction", () => {
    for (const type of ["act", "scene"]) {
      const after = press(page(0, [type], ["action", "Lights up."]))!;
      expect(lines(after)).toEqual([["action"], ["action", "Lights up."]]);
    }
  });

  it("makes an empty scene line under an act line someone emptied a stage direction too", () => {
    const after = press(page(1, ["act"], ["scene"], ["action", "A bare stage."]))!;
    expect(lines(after)).toEqual([["action"], ["action", "A bare stage."]]);
  });

  it("leaves the key to its join anywhere below a word, and on a line that has words", () => {
    // An empty scene line under a written line: the usual join.
    expect(press(page(2, ["act", "ACT ONE"], ["action"], ["scene"]))).toBeNull();
    expect(press(page(1, ["action", "Lights up."], ["scene"]))).toBeNull();
    // A scene line with its title still on it.
    expect(press(page(1, ["action"], ["scene", "SCENE 1"]))).toBeNull();
    // A stage direction, a speech or a scene heading is no act or scene line.
    expect(press(page(0, ["action"], ["action", "Lights up."]))).toBeNull();
    expect(press(page(0, ["character"], ["dialogue", "Hello."]))).toBeNull();
    expect(press(page(0, ["sceneHeading"], ["action", "Lights up."]))).toBeNull();
  });

  it("does nothing with a selection, or with the caret inside a line", () => {
    const state = page(0, ["act"], ["action", "Lights up."]);
    const doc = state.doc;
    const ranged = EditorState.create({ doc, selection: TextSelection.create(doc, 4, 8) });
    expect(press(ranged)).toBeNull();
  });
});
