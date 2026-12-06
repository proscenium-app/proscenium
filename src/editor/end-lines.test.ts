// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * END OF PLAY, centred as it is typed (docs/app/writing/editor-ux.md#EDIT-224).
 * Typing, Enter and the caret moving run on a bare editor state with the
 * plugin and the editor's history, and the page is saved and read back.
 */
import { describe, expect, it } from "bun:test";
import { getSchema } from "@tiptap/core";
import { history, redo, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { fromEditorDoc, toEditorDoc } from "./bridge";
import { endLinesPlugin, readsAsEnd } from "./end-lines";
import { playExtensions } from "./schema";
import { parse, serialize, type Doc } from "../fountain";

const schema = getSchema(playExtensions);

type Block = [type: string, text?: string];

function page(...blocks: Block[]): EditorState {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: blocks.map(([type, text]) => ({
      type,
      content: text ? [{ type: "text", text }] : [],
    })),
  });
  const state = EditorState.create({ doc, plugins: [history(), endLinesPlugin()] });
  return state.apply(state.tr.setSelection(TextSelection.atEnd(doc)));
}

const blocks = (state: EditorState): Block[] =>
  (state.doc.toJSON() as Doc).content.map((b) => [
    b.type,
    (b.content ?? []).map((n) => ("text" in n ? n.text : "")).join(""),
  ]);

/** Typed a key at a time at the caret, each key its own transaction, as typing is. */
function type(state: EditorState, keys: string): EditorState {
  let next = state;
  for (const key of keys) next = next.apply(next.tr.insertText(key));
  return next;
}

/** Enter at the end of the caret's line: a new direction under it. */
const enter = (state: EditorState): EditorState =>
  state.apply(state.tr.split(state.selection.from, 1, [{ type: schema.nodes.action }]));

/** The caret to the end of block `i`. */
const caretTo = (state: EditorState, i: number): EditorState => {
  let pos = 0;
  for (let k = 0; k < i; k++) pos += state.doc.child(k).nodeSize;
  const at = pos + 1 + state.doc.child(i).content.size;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
};

const run = (state: EditorState, command: typeof undo): EditorState => {
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return next;
};

describe("the lines that end a play, an act or a scene", () => {
  it("are a short, exact list", () => {
    for (const line of [
      "END OF PLAY",
      "End of Play.",
      "END OF THE PLAY",
      "THE END",
      "The End.",
      "END OF ACT ONE",
      "END OF ACT II",
      "END OF ACT 2",
      "END OF ACT",
      "END OF SCENE",
      "END OF SCENE 12",
      "  END  OF  PLAY  ",
    ]) {
      expect(readsAsEnd(line)).toBe(true);
    }
    for (const line of [
      "END OF PLAY REHEARSAL",
      "The end of the play draws near.",
      "END OF ACT ONE. Lights fade.",
      "BLACKOUT.",
      "CURTAIN",
      "END OF THE WORLD",
      "END OF ACT ELEVEN",
      "",
    ]) {
      expect(readsAsEnd(line)).toBe(false);
    }
  });
});

describe("END OF PLAY typed on a stage direction", () => {
  const start = () => enter(page(["character", "JANE"], ["dialogue", "Go."]));

  it("is Centered Text once Enter finishes the line, and one ⌘Z keeps it a direction", () => {
    const typed = type(start(), "END OF PLAY");
    expect(blocks(typed)[2]).toEqual(["action", "END OF PLAY"]);
    const done = enter(typed);
    expect(blocks(done).slice(2)).toEqual([
      ["centered", "END OF PLAY"],
      ["action", ""],
    ]);
    const kept = run(done, undo);
    expect(blocks(kept).slice(2)).toEqual([
      ["action", "END OF PLAY"],
      ["action", ""],
    ]);
    // The caret stays on the line Enter made.
    expect(kept.selection.$from.index(0)).toBe(3);
    // Moving on from there leaves it a direction.
    const away = caretTo(type(kept, "Lights fade."), 1);
    expect(blocks(away)[2]).toEqual(["action", "END OF PLAY"]);
    // ⌘⇧Z centres it again.
    expect(blocks(run(kept, redo))[2]).toEqual(["centered", "END OF PLAY"]);
  });

  it("is Centered Text once the caret leaves the line typed in", () => {
    const typed = type(start(), "END OF ACT ONE");
    const left = caretTo(typed, 1);
    expect(blocks(left)[2]).toEqual(["centered", "END OF ACT ONE"]);
    const script = serialize({ frontMatter: {}, doc: fromEditorDoc(left.doc.toJSON() as Doc) });
    expect(script).toContain("> END OF ACT ONE <");
    const again = schema.nodeFromJSON(toEditorDoc(parse(script).doc));
    expect(blocks(EditorState.create({ doc: again }))).toEqual(blocks(left));
  });

  it("stays a direction while the caret is on it, and when it says more", () => {
    const typing = type(start(), "END OF PLAY");
    expect(blocks(typing)[2]).toEqual(["action", "END OF PLAY"]);
    const more = caretTo(type(start(), "END OF PLAY REHEARSAL"), 1);
    expect(blocks(more)[2]).toEqual(["action", "END OF PLAY REHEARSAL"]);
  });

  it("leaves a line nobody typed in alone, as a play opened with one", () => {
    const opened = page(["action", "END OF PLAY"], ["action", "Fin."]);
    const passed = caretTo(caretTo(opened, 0), 1);
    expect(blocks(passed)[0]).toEqual(["action", "END OF PLAY"]);
  });

  it("leaves a speech that says it alone", () => {
    const said = caretTo(type(page(["character", "JANE"], ["dialogue"]), "THE END"), 0);
    expect(blocks(said)[1]).toEqual(["dialogue", "THE END"]);
  });
});
