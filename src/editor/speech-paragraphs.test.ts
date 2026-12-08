// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A speech's paragraphs stay one speech (docs/app/writing/editor-ux.md#EDIT-218,
 * docs/app/writing/editor-ux.md#EDIT-219). Each gesture runs on a bare editor
 * state with the page's plugins, and the page it leaves is saved and read back
 * the way the app does it. The script is made up; its shape is the one a
 * writer met: one speaker's three speeches parted by a direction, made one.
 */
import { describe, expect, it } from "bun:test";
import { type CommandProps, getSchema } from "@tiptap/core";
import { deleteSelection, joinBackward, joinForward } from "@tiptap/pm/commands";
import { history, undo } from "@tiptap/pm/history";
import { type Command, EditorState, TextSelection } from "@tiptap/pm/state";
import { parse, serialize, type Doc } from "../fountain";
import { fromEditorDoc, toEditorDoc } from "./bridge";
import { chooseElement, openParenthetical } from "./parentheticals";
import { playExtensions } from "./schema";
import { cueStop, speechCuesPlugin } from "./speech-cues";
import {
  emptyParagraphLine,
  joinToSpeechTr,
  paragraphBreakTr,
  readsAsSpeech,
  speechParagraphsPlugin,
  speechPasteSlice,
  straySpeeches,
} from "./speech-paragraphs";

const schema = getSchema(playExtensions);

/** A page as the app opens a script: read, then made the editor's. */
function opened(script: string, withHistory = false): EditorState {
  const doc = schema.nodeFromJSON(toEditorDoc(parse(script).doc));
  const plugins = [speechCuesPlugin(), speechParagraphsPlugin()];
  // Every change its own undo step, as keys a moment apart are.
  const steps = history({ newGroupDelay: 0 });
  return EditorState.create({ doc, plugins: withHistory ? [steps, ...plugins] : plugins });
}

/** The page as the script it saves. */
const saved = (state: EditorState): string =>
  serialize({ frontMatter: {}, doc: fromEditorDoc(state.doc.toJSON() as Doc) });

type Line = [type: string, text: string];

/** Each block of the page: its kind, and its words with a break as "\n". */
const lines = (state: EditorState): Line[] =>
  (fromEditorDoc(state.doc.toJSON() as Doc).content ?? []).map((b) => [
    b.type,
    (b.content ?? []).map((n) => ("text" in n ? n.text : "")).join(""),
  ]);

/** The page the next reopen of what it saves shows. */
const reopened = (state: EditorState): Line[] => lines(opened(saved(state)));

const indexOf = (state: EditorState, type: string, text: string): number => {
  for (let i = 0; i < state.doc.childCount; i++) {
    const node = state.doc.child(i);
    if (node.type.name === type && node.textContent.startsWith(text)) return i;
  }
  throw new Error(`no ${type} "${text}" on the page`);
};

const startOf = (state: EditorState, i: number): number => {
  let pos = 0;
  for (let k = 0; k < i; k++) pos += state.doc.child(k).nodeSize;
  return pos;
};

function caret(state: EditorState, i: number, where: "start" | "end" | number): EditorState {
  const size = state.doc.child(i).content.size;
  const offset = where === "start" ? 0 : where === "end" ? size : where;
  const at = startOf(state, i) + 1 + offset;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
}

/** Every word of block `i` selected. */
function selectAll(state: EditorState, i: number): EditorState {
  const from = startOf(state, i) + 1;
  const to = from + state.doc.child(i).content.size;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

const KEYS: Record<"Backspace" | "Delete", Command[]> = {
  Backspace: [cueStop(-1), deleteSelection, joinBackward],
  Delete: [cueStop(1), deleteSelection, joinForward],
};

function press(state: EditorState, key: "Backspace" | "Delete"): EditorState {
  let next = state;
  for (const command of KEYS[key]) {
    if (command(state, (tr) => (next = state.applyTransaction(tr).state))) return next;
  }
  const { $cursor } = state.selection as TextSelection;
  if (key === "Backspace" && $cursor && $cursor.parentOffset > 0) {
    return state.applyTransaction(state.tr.delete($cursor.pos - 1, $cursor.pos)).state;
  }
  return state;
}

/** A direction taken away: its words selected and deleted, then its empty line. */
function deleteLine(state: EditorState, i: number): EditorState {
  const emptied = press(selectAll(state, i), "Backspace");
  return press(caret(emptied, i, "start"), "Backspace");
}

/** A name taken back letter by letter, leaving its character line with no name. */
function eraseName(state: EditorState, i: number): EditorState {
  let next = caret(state, i, "end");
  while (next.doc.child(i).content.size > 0) next = press(next, "Backspace");
  return next;
}

/** Fountain's line of two spaces, written out: an editor may trim a line that is only spaces. */
const SP = " ".repeat(2);

const THREE_SPEECHES = `INT. A GARDEN - NIGHT

ROSALIND
(to the hedge)
The ferry left without us.
${SP}
Nobody waved.

Silence.

ROSALIND
We will take the bridge, then.

Silence.

ROSALIND
Or we will stay. I have stayed before.
${SP}
It was not so bad.

She does not move.
`;

const ONE_SPEECH: Line = [
  "dialogue",
  "The ferry left without us.\n\nNobody waved.\n\nWe will take the bridge, then.\n\nOr we will stay. I have stayed before.\n\nIt was not so bad.",
];

const MADE_ONE: Line[] = [
  ["sceneHeading", "INT. A GARDEN - NIGHT"],
  ["character", "ROSALIND"],
  ["parenthetical", "to the hedge"],
  ONE_SPEECH,
  ["action", "She does not move."],
];

describe("three speeches made one stay one speech", () => {
  it("the directions taken away, then each name with Backspace at its start", () => {
    let state = opened(THREE_SPEECHES);
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    for (let k = 0; k < 2; k++) {
      const second = [...Array(state.doc.childCount).keys()].filter(
        (i) => state.doc.child(i).type.name === "character",
      )[1];
      state = press(caret(state, second, "start"), "Backspace");
      // The caret is left at the end of the speech above, before the empty line.
      expect(state.doc.resolve(state.selection.head).nodeBefore?.text?.endsWith(".")).toBe(true);
    }
    expect(lines(state)).toEqual(MADE_ONE);
    expect(reopened(state)).toEqual(MADE_ONE);
    expect(saved(state)).toContain(
      "Nobody waved.\n  \nWe will take the bridge, then.\n  \nOr we will stay.",
    );
  });

  it("each name taken back letter by letter, its empty line left, then the directions", () => {
    let state = opened(THREE_SPEECHES);
    for (const name of [7, 4]) {
      const cue = [...Array(state.doc.childCount).keys()].filter(
        (i) => state.doc.child(i).type.name === "character",
      )[name === 7 ? 2 : 1];
      state = eraseName(state, cue);
    }
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    // The page holds two character lines with no name, between the paragraphs.
    expect(lines(state).filter(([type, text]) => type === "character" && !text)).toHaveLength(2);
    // Saved as it stands, every paragraph is still the speech.
    expect(reopened(state)).toEqual(MADE_ONE);
    expect(saved(state)).not.toMatch(/\n\n(We will|Or we will)/);
  });

  it("an empty character line between two paragraphs, taken with Backspace, leaves one speech", () => {
    let state = opened(THREE_SPEECHES);
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    const cue = [...Array(state.doc.childCount).keys()].filter(
      (i) => state.doc.child(i).type.name === "character",
    )[1];
    state = eraseName(state, cue);
    state = press(state, "Backspace");
    const speech = lines(state)[3];
    expect(speech).toEqual([
      "dialogue",
      "The ferry left without us.\n\nNobody waved.\n\nWe will take the bridge, then.",
    ]);
    expect(reopened(state)[3]).toEqual(speech);
  });

  it("⌘Z gives back the name and its line, the paragraphs parted again", () => {
    let state = opened(THREE_SPEECHES, true);
    state = deleteLine(state, indexOf(state, "action", "Silence."));
    const before = lines(state);
    const cue = [...Array(state.doc.childCount).keys()].filter(
      (i) => state.doc.child(i).type.name === "character",
    )[1];
    state = press(caret(state, cue, "start"), "Backspace");
    expect(lines(state)[3][1]).toContain("Nobody waved.\n\nWe will take the bridge");
    undo(state, (tr) => {
      state = state.apply(tr);
    });
    expect(lines(state)).toEqual(before);
  });

  it("joins nothing when the page is put in whole, as a reopen does", () => {
    let state = opened("ROSALIND\nOne.\n\nROSALIND\nTwo.\n");
    const next = schema.nodeFromJSON(toEditorDoc(parse("ROSALIND\nOne.\nTwo.\n").doc));
    state = state.apply(state.tr.replaceWith(0, state.doc.content.size, next.content));
    expect(lines(state)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", "One.\nTwo."],
    ]);
  });

  it("joins nothing when a direction still stands between the two speeches", () => {
    let state = opened("ROSALIND\nOne.\n\nShe sits.\n\nROSALIND\nTwo.\n");
    state = press(caret(state, 3, "start"), "Backspace");
    expect(lines(state).map(([type]) => type)).toEqual([
      "character",
      "dialogue",
      "action",
      "character",
      "dialogue",
    ]);
  });
});

describe("Enter inside a speech starts a paragraph of it", () => {
  const SPEECH = "ROSALIND\nThe ferry left without us. Nobody waved.\n\nShe sits.\n";

  it("parts the words at the caret with an empty line, and both stay the speech", () => {
    const state = caret(opened(SPEECH), 1, "The ferry left without us.".length);
    const tr = paragraphBreakTr(state);
    expect(tr).not.toBeNull();
    const after = state.apply(tr!);
    expect(lines(after)[1]).toEqual(["dialogue", "The ferry left without us.\n\nNobody waved."]);
    expect(reopened(after)[1]).toEqual(lines(after)[1]);
    expect(saved(after)).toContain("The ferry left without us.\n  \nNobody waved.");
  });

  it("at the end of a paragraph inside a speech, opens an empty one and keeps the rest the speech", () => {
    const state = caret(opened("ROSALIND\nOne.\n  \nTwo.\n"), 1, "One.".length);
    const after = state.apply(paragraphBreakTr(state)!);
    const typed = after.apply(after.tr.insertText("Between."));
    expect(lines(typed)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", "One.\n\nBetween.\n\nTwo."],
    ]);
    expect(reopened(typed)).toEqual(lines(typed));
  });

  it("at the end of a speech leaves Enter its own: the speech ends there", () => {
    expect(paragraphBreakTr(caret(opened(SPEECH), 1, "end"))).toBeNull();
  });

  it("outside a speech leaves Enter its own", () => {
    expect(paragraphBreakTr(caret(opened(SPEECH), 2, 3))).toBeNull();
  });
});

/** docs/app/writing/editor-ux.md#EDIT-218, docs/app/writing/editor-ux.md#EDIT-226 */
describe("the empty line of a paragraph break is where the next element goes", () => {
  const SPEECH = "ROSALIND\nThe ferry left without us. Nobody waved.\n\nShe sits.\n";
  const FIRST = "The ferry left without us.";

  /** Enter in the speech's words, after its first sentence. */
  const entered = (): EditorState => {
    const state = caret(opened(SPEECH), 1, FIRST.length);
    return state.apply(paragraphBreakTr(state)!);
  };

  const at = (state: EditorState, pos: number): EditorState =>
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));

  /** A choice from the element menu, as the editor runs it. */
  function choose(state: EditorState, name: string): EditorState {
    const tr = state.tr;
    const props = {
      tr,
      dispatch: () => {},
      commands: {
        setNode: (n: string) => {
          tr.setBlockType(tr.selection.from, tr.selection.to, schema.nodes[n]);
          return true;
        },
      },
    } as unknown as CommandProps;
    chooseElement(name)(props);
    return state.apply(tr);
  }

  /** A `(` typed at the caret, as the `(` rule asks it. */
  function bracket(state: EditorState): EditorState {
    const tr = state.tr;
    expect(openParenthetical(tr, state.selection.from)).toBe(true);
    return state.apply(tr);
  }

  const BETWEEN: Line[] = [
    ["character", "ROSALIND"],
    ["dialogue", FIRST],
    ["parenthetical", ""],
    ["dialogue", "Nobody waved."],
    ["action", "She sits."],
  ];

  it("a second Enter stands on the empty line: from the words the first left the caret at, or on it", () => {
    const state = entered();
    const empty = state.selection.from - 1;
    expect(emptyParagraphLine(state)).toBe(empty);
    expect(emptyParagraphLine(at(state, empty))).toBe(empty);
    // Enter at the end of a paragraph leaves the caret on the empty line it makes.
    const end = caret(opened("ROSALIND\nOne.\n  \nTwo.\n"), 1, "One.".length);
    const onIt = end.apply(paragraphBreakTr(end)!);
    expect(emptyParagraphLine(onIt)).toBe(onIt.selection.from);
  });

  it("anywhere else Enter keeps its meaning", () => {
    const speech = opened(SPEECH);
    expect(emptyParagraphLine(caret(speech, 1, FIRST.length))).toBeNull();
    expect(emptyParagraphLine(caret(speech, 1, "start"))).toBeNull();
    expect(emptyParagraphLine(caret(speech, 1, "end"))).toBeNull();
    expect(emptyParagraphLine(caret(speech, 2, "start"))).toBeNull();
    // The start of a line Shift+Enter made, one break above it: a paragraph break there.
    const soft = opened("ROSALIND\nOne.\nTwo.\n");
    expect(lines(soft)[1]).toEqual(["dialogue", "One.\nTwo."]);
    const line = startOf(soft, 1) + 1 + "One.".length + 1;
    expect(emptyParagraphLine(at(soft, line))).toBeNull();
    // A selection.
    const state = entered();
    const from = state.selection.from;
    expect(
      emptyParagraphLine(
        state.apply(state.tr.setSelection(TextSelection.create(state.doc, from - 1, from))),
      ),
    ).toBeNull();
  });

  it("( where the first Enter left the caret: an empty parenthetical between, no empty line left", () => {
    const state = bracket(entered());
    expect(lines(state)).toEqual(BETWEEN);
    expect(state.selection.$from.parent.type.name).toBe("parenthetical");
    const typed = state.apply(state.tr.insertText("beat"));
    expect(saved(typed)).toContain(`ROSALIND\n${FIRST}\n(beat)\nNobody waved.\n`);
    expect(saved(typed)).not.toContain(`\n${SP}\n`);
    expect(reopened(typed)).toEqual(lines(typed));
  });

  it("( on the empty line itself: that line is the parenthetical, both its breaks gone", () => {
    const state = entered();
    expect(lines(bracket(at(state, state.selection.from - 1)))).toEqual(BETWEEN);
  });

  it("Parenthetical from the menu on it is the same, and Action a stage direction between", () => {
    const state = entered();
    const empty = emptyParagraphLine(state)!;
    const parenthetical = choose(at(state, empty), "parenthetical");
    expect(lines(parenthetical)).toEqual(BETWEEN);
    expect(parenthetical.selection.$from.parent.type.name).toBe("parenthetical");
    const action = choose(at(state, empty), "action");
    // The speech under it gets its cue again (docs/app/writing/editor-ux.md#EDIT-193).
    expect(lines(action)).toEqual([
      ["character", "ROSALIND"],
      ["dialogue", FIRST],
      ["action", ""],
      ["character", "ROSALIND"],
      ["dialogue", "Nobody waved."],
      ["action", "She sits."],
    ]);
    expect(action.selection.$from.parent.type.name).toBe("action");
  });
});

describe("a paste into a speech is the speech", () => {
  it("keeps each pasted line and each empty one in the speech", () => {
    const state = caret(opened("ROSALIND\nThe ferry left.\n"), 1, "end");
    const slice = speechPasteSlice(
      " Nobody waved.\n\nWe will take\nthe bridge.\n  \nThen home.\n",
      state.selection.$from,
    );
    expect(slice).not.toBeNull();
    const after = state.apply(state.tr.replaceSelection(slice!));
    const speech: Line = [
      "dialogue",
      "The ferry left. Nobody waved.\n\nWe will take\nthe bridge.\n\nThen home.",
    ];
    expect(lines(after)).toEqual([["character", "ROSALIND"], speech]);
    expect(reopened(after)).toEqual([["character", "ROSALIND"], speech]);
  });

  it("leaves a paste of one line, or into a direction, to the editor", () => {
    const state = opened("ROSALIND\nThe ferry left.\n\nShe sits.\n");
    expect(speechPasteSlice("one line\n", caret(state, 1, "end").selection.$from)).toBeNull();
    expect(speechPasteSlice("a\n\nb", caret(state, 2, "end").selection.$from)).toBeNull();
  });
});

describe("a direction under a speech that reads as speech is marked", () => {
  // The shape a reopen shows of a speech whose cue was lost: the paragraphs
  // under the first are directions.
  const LOST = `ROSALIND
The ferry left without us.
${SP}
Nobody waved.

We will take the bridge, then.

Or we will stay. I have stayed before.

Silence. The shadow is gone from the hedge.

Rosalind looks at the bridge.
`;

  it("finds the paragraphs in the first person right under the speech, and no direction", () => {
    const state = opened(LOST);
    expect(straySpeeches(state.doc)).toEqual([{ index: 2, speaker: "ROSALIND" }]);
  });

  it("Join to Speech makes it a paragraph of the speech, and the next one is found in turn", () => {
    let state = opened(LOST);
    state = state.apply(joinToSpeechTr(state, 2)!);
    expect(lines(state)[1]).toEqual([
      "dialogue",
      "The ferry left without us.\n\nNobody waved.\n\nWe will take the bridge, then.",
    ]);
    expect(straySpeeches(state.doc)).toEqual([{ index: 2, speaker: "ROSALIND" }]);
    state = state.apply(joinToSpeechTr(state, 2)!);
    expect(straySpeeches(state.doc)).toEqual([]);
    expect(reopened(state)).toEqual([
      ["character", "ROSALIND"],
      [
        "dialogue",
        "The ferry left without us.\n\nNobody waved.\n\nWe will take the bridge, then.\n\nOr we will stay. I have stayed before.",
      ],
      ["action", "Silence. The shadow is gone from the hedge."],
      ["action", "Rosalind looks at the bridge."],
    ]);
  });

  it("marks nothing under a speech with no named cue, and nothing after a direction", () => {
    expect(straySpeeches(opened("She sits.\n\nWe will stay.\n").doc)).toEqual([]);
  });

  it("does not count a comment's words", () => {
    const state = opened("ROSALIND\nOne.\n\nShe sits. [[I wonder about this.]]\n");
    expect(straySpeeches(state.doc)).toEqual([]);
  });

  it("reads the first person, and not the reader spoken to", () => {
    for (const yes of [
      "I know.",
      "We stay.",
      "Give it to me.",
      "Not ours.",
      "I'm here.",
      "we’ll see",
    ]) {
      expect(readsAsSpeech(yes)).toBe(true);
    }
    for (const no of [
      "Silence.",
      "June may snore, in case you forgot she was there.",
      "The lights dim. Item one is a chair.",
      "A museum, a user, a mustard jar.",
      "i",
    ]) {
      expect(readsAsSpeech(no)).toBe(false);
    }
  });
});
