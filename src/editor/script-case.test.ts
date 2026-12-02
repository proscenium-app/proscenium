// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Change Case in the script (docs/app/writing/editor-ux.md#EDIT-221) on a
 * bare editor state: the schema, auto-caps and the names rule, no DOM. A
 * script is read the way the app reads it and saved the way the app saves it.
 */
import { describe, expect, it } from "bun:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { type Case, changeCaseTr } from "../ui/change-case";
import { autoCapsPlugin } from "./auto-caps";
import { fromEditorDoc, toEditorDoc } from "./bridge";
import { castNamesKey, castNamesPlugin, type CastNamesConfig } from "./names-in-directions";
import { playExtensions } from "./schema";
import { SCRIPT_CASE } from "./script-case";
import { parse, serialize, type Doc } from "../fountain";

const schema = getSchema(playExtensions);

/** A script on a page with auto-caps, the names rule and undo on it. */
function open(script: string, config?: Partial<CastNamesConfig>, autoCaps = true): EditorState {
  let state = EditorState.create({
    doc: schema.nodeFromJSON(toEditorDoc(parse(script).doc)),
    plugins: [history(), autoCapsPlugin(autoCaps), castNamesPlugin()],
  });
  if (config) {
    const full: CastNamesConfig = { on: false, names: [], ordinary: null, ...config };
    state = state.apply(state.tr.setMeta(castNamesKey, { type: "config", config: full }));
  }
  return state;
}

/** Where line `i`'s text begins. */
function startOf(state: EditorState, i: number): number {
  let pos = 1;
  for (let k = 0; k < i; k++) pos += state.doc.child(k).nodeSize;
  return pos;
}

/** The caret in line `i`, `offset` letters in. */
const caretIn = (state: EditorState, i: number, offset = 0): EditorState =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, startOf(state, i) + offset)));

/** Line `i` selected from `a` to `b` letters in. */
const selectIn = (state: EditorState, i: number, a: number, b: number): EditorState =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, startOf(state, i) + a, startOf(state, i) + b),
    ),
  );

const changeIn = (state: EditorState, to?: Case) =>
  changeCaseTr(state, SCRIPT_CASE, { to, english: true });

/** One press, and the page after it. */
function press(state: EditorState, to?: Case): EditorState {
  const result = changeIn(state, to);
  if (!result.tr) throw new Error(`nothing changed: ${result.why}`);
  return state.applyTransaction(result.tr).state;
}

const line = (state: EditorState, i: number) => state.doc.child(i).textContent;

const save = (state: EditorState): string =>
  serialize({ frontMatter: {}, doc: fromEditorDoc(state.doc.toJSON() as Doc) });

describe("on the page", () => {
  const script = "MARA\nWHERE WERE YOU? I WAITED FOR JONAH.\n\nJONAH\nOut.\n\nShe turns away.\n";

  it("the caret's line, round three presses, back where it began", () => {
    let state = caretIn(open(script), 1, 4);
    state = press(state);
    expect(line(state, 1)).toBe("Where were you? I waited for Jonah.");
    state = press(state);
    expect(line(state, 1)).toBe("where were you? i waited for jonah.");
    state = press(state);
    expect(line(state, 1)).toBe("WHERE WERE YOU? I WAITED FOR JONAH.");
    // The caret stayed where it was.
    expect(state.selection.head).toBe(startOf(state, 1) + 4);
  });

  it("a selection: only its words, and they stay selected", () => {
    let state = selectIn(open(script), 1, 16, 34);
    state = press(state);
    expect(line(state, 1)).toBe("WHERE WERE YOU? I waited for Jonah.");
    expect(state.selection.from).toBe(startOf(state, 1) + 16);
    expect(state.selection.to).toBe(startOf(state, 1) + 34);
  });

  it("a selection that begins mid-sentence begins in lower case", () => {
    const state = press(selectIn(open(script), 1, 6, 14));
    expect(line(state, 1)).toBe("WHERE were you? I WAITED FOR JONAH.");
  });

  it("over several lines, a cue among them left in capitals", () => {
    const state0 = open("MARA\nWHERE WERE YOU?\n\nJONAH\nOUT. WALKING.\n");
    const from = startOf(state0, 1);
    const to = startOf(state0, 3) + 13;
    let state = state0.apply(state0.tr.setSelection(TextSelection.create(state0.doc, from, to)));
    state = press(state);
    expect([line(state, 1), line(state, 2), line(state, 3)]).toEqual([
      "Where were you?",
      "JONAH",
      "Out. Walking.",
    ]);
    // The next press goes on round, from what the selection holds now.
    state = press(state);
    expect([line(state, 1), line(state, 2), line(state, 3)]).toEqual([
      "where were you?",
      "JONAH",
      "out. walking.",
    ]);
  });

  it("over several lines, one of them not in capitals: lower case first", () => {
    const state0 = open(script);
    const from = startOf(state0, 1);
    const to = startOf(state0, 3) + 3;
    const state = press(
      state0.apply(state0.tr.setSelection(TextSelection.create(state0.doc, from, to))),
    );
    expect(line(state, 1)).toBe("where were you? i waited for jonah.");
    expect(line(state, 3)).toBe("out.");
  });

  it("a cue alone says so and changes nothing", () => {
    const result = changeIn(caretIn(open(script), 0, 2));
    expect(result.tr).toBeNull();
    expect(result.tr === null && result.why).toBe("capitals");
  });

  it("a cue forced with @ is the writer's to change", () => {
    const state = press(caretIn(open("@McTeague\nAye.\n"), 0), "upper");
    expect(line(state, 0)).toBe("MCTEAGUE");
    expect(save(state)).toBe("MCTEAGUE\nAye.\n");
  });

  it("with auto-caps off a cue changes as any line does", () => {
    const state = press(caretIn(open("MARA\nAye.\n", undefined, false), 0));
    expect(line(state, 0)).toBe("Mara");
  });

  it("in a direction, a cast name in capitals where the format asks", () => {
    const shout = "MARA\nHi.\n\nJONAH\nHo.\n\nJONAH TURNS TO MARA.\n";
    const ruled = press(caretIn(open(shout, { on: true }), 4));
    expect(line(ruled, 4)).toBe("JONAH turns to MARA.");
    const plain = press(caretIn(open(shout, { on: false }), 4));
    expect(line(plain, 4)).toBe("Jonah turns to Mara.");
  });

  it("the cast the binder lists, as well as the script's cues", () => {
    const state = press(
      caretIn(open("MARA\nI SAW THE HOST WITH IVO.\n", { names: ["THE HOST", "IVO"] }), 1),
    );
    expect(line(state, 1)).toBe("I saw The Host with Ivo.");
  });

  it("a parenthetical in lower case", () => {
    const state = press(caretIn(open("MARA\n(LOOKING AT JONAH)\nNo.\n\nJONAH\nYes.\n"), 1));
    // Its brackets are the format's, not its text.
    expect(line(state, 1)).toBe("looking at Jonah");
  });

  it("a comment in the line is the commenter's", () => {
    const state = press(caretIn(open("MARA\nGO HOME[[Robin: TOO BLUNT?]] NOW.\n"), 1));
    expect(save(state)).toBe("MARA\nGo home[[Robin: TOO BLUNT?]] now.\n");
  });

  it("bold and italic stay on their words", () => {
    const state = press(caretIn(open("MARA\nGO **HOME** NOW.\n"), 1));
    expect(save(state)).toBe("MARA\nGo **home** now.\n");
  });

  it("a line with no letters changes nothing", () => {
    const result = changeIn(caretIn(open("MARA\n...\n"), 1));
    expect(result.tr === null && result.why).toBe("nothing");
  });

  it("one press is one undo step", () => {
    let state = press(caretIn(open(script), 1));
    state = press(state);
    undo(state, (tr) => {
      state = state.apply(tr);
    });
    expect(line(state, 1)).toBe("Where were you? I waited for Jonah.");
  });

  it("the speech saved in sentence case", () => {
    const state = press(caretIn(open(script), 1));
    expect(save(state)).toBe(
      "MARA\nWhere were you? I waited for Jonah.\n\nJONAH\nOut.\n\nShe turns away.\n",
    );
  });
});
