// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A parenthetical typed with its own brackets
 * (docs/app/writing/editor-ux.md#EDIT-223). Each line is typed a key at a time
 * on a bare editor state through the plugin's own text handler, with the `(`
 * rule's question asked as input-rules.ts asks it; the page it leaves is saved
 * and read back. Smoke types the same lines in each engine.
 */
import { describe, expect, it } from "bun:test";
import { getSchema } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { EditorState, Plugin, type Transaction, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { CommandProps } from "@tiptap/core";
import { fromEditorDoc, toEditorDoc } from "./bridge";
import {
  chooseElement,
  openParenthetical,
  parentheticalInput,
  parentheticalsPlugin,
  pastedIntoParenthetical,
  standsInSpeech,
} from "./parentheticals";
import { playExtensions } from "./schema";
import { speechCuesPlugin } from "./speech-cues";
import { paragraphBreakTr } from "./speech-paragraphs";
import { parse, serialize, type Doc } from "../fountain";

const schema = getSchema(playExtensions);

/**
 * The `(` rule as input-rules.ts asks it, ahead of the plugin as the editor's
 * input rules are: at the start of a line of several, that line; at the start
 * of an empty line in a speech, a parenthetical.
 */
const openRule = new Plugin({
  props: {
    handleTextInput(view, from, _to, text) {
      if (text === "(") {
        const tr = view.state.tr;
        if (openParenthetical(tr, from)) {
          view.dispatch(tr);
          return true;
        }
      }
      const $from = view.state.doc.resolve(from);
      if (text !== "(" || $from.depth !== 1 || $from.parent.content.size !== 0) return false;
      if (!standsInSpeech(view.state.doc, $from.index(0))) return false;
      view.dispatch(view.state.tr.setBlockType(from, from, schema.nodes.parenthetical));
      return true;
    },
  },
});

type Block = [type: string, text?: string];

function page(...blocks: Block[]): EditorState {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: blocks.map(([type, text]) => ({
      type,
      content: text ? [{ type: "text", text }] : [],
    })),
  });
  const state = EditorState.create({
    doc,
    plugins: [openRule, parentheticalsPlugin(), speechCuesPlugin()],
  });
  // The caret at the end of the last line.
  return state.apply(state.tr.setSelection(TextSelection.atEnd(doc)));
}

const blocks = (state: EditorState): Block[] =>
  (state.doc.toJSON() as Doc).content.map((b) => [
    b.type,
    (b.content ?? []).map((n) => ("text" in n ? n.text : "")).join(""),
  ]);

const script = (state: EditorState): string =>
  serialize({ frontMatter: {}, doc: fromEditorDoc(state.doc.toJSON() as Doc) });

const reopened = (state: EditorState): Block[] => {
  const again = schema.nodeFromJSON(toEditorDoc(parse(script(state)).doc));
  return blocks(EditorState.create({ doc: again }));
};

/**
 * A view enough for the plugin: its state, dispatch, and `someProp` over the
 * state's plugins, the way the editor asks them about a key.
 */
function viewOf(start: EditorState): { view: EditorView; state: () => EditorState } {
  let state = start;
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = state.apply(tr);
    },
    someProp(name: string, f: (prop: unknown) => unknown) {
      for (const plugin of state.plugins) {
        const prop = (plugin.props as Record<string, unknown>)[name];
        if (typeof prop === "function") {
          const value = f(prop.bind(plugin));
          if (value) return value;
        }
      }
      return undefined;
    },
  } as unknown as EditorView;
  return { view, state: () => state };
}

/** Each key as the editor takes it: the `(` rule first, then the plugin, then the key's own text. */
function type(start: EditorState, keys: string): EditorState {
  const { view, state } = viewOf(start);
  for (const key of keys) {
    const { from, to } = view.state.selection;
    const handled = view.someProp("handleTextInput", (f) =>
      (f as (v: EditorView, a: number, b: number, t: string) => boolean)(view, from, to, key),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(key, from, to));
  }
  return state();
}

/** Enter at the caret, as the editor's Enter does at a line's end: the next line. */
function enter(state: EditorState, next: string): EditorState {
  const { from } = state.selection;
  return state.apply(state.tr.split(from, 1, [{ type: schema.nodes[next] }]));
}

describe("a parenthetical typed with its own brackets", () => {
  it("(beat) under a cue is a parenthetical of `beat`, saved as (beat)", () => {
    let state = type(page(["character", "JANE"], ["dialogue"]), "(beat)");
    state = type(enter(state, "dialogue"), "We're closed.");
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["parenthetical", "beat"],
      ["dialogue", "We're closed."],
    ]);
    expect(script(state)).toContain("JANE\n(beat)\nWe're closed.");
    expect(script(state)).not.toContain("))");
    expect(reopened(state)).toEqual(blocks(state));
  });

  it("words after the `)` on the same line are a Dialogue line of their own", () => {
    const state = type(
      page(["character", "BOB"], ["dialogue"]),
      "(checking his watch) It's eleven fifty-eight.",
    );
    expect(blocks(state)).toEqual([
      ["character", "BOB"],
      ["parenthetical", "checking his watch"],
      ["dialogue", "It's eleven fifty-eight."],
    ]);
    expect(state.selection.$from.parent.type.name).toBe("dialogue");
    expect(script(state)).toContain("BOB\n(checking his watch)\nIt's eleven fifty-eight.");
    expect(reopened(state)).toEqual(blocks(state));
  });

  it("a `(` after the `)` opens the next parenthetical", () => {
    const state = type(page(["character", "BOB"], ["dialogue"]), "(beat) (quietly) No.");
    expect(blocks(state)).toEqual([
      ["character", "BOB"],
      ["parenthetical", "beat"],
      ["parenthetical", "quietly"],
      ["dialogue", "No."],
    ]);
  });

  it("a `)` that closes a bracket inside the words is written", () => {
    const state = type(page(["character", "BOB"], ["dialogue"]), "(to Ann (his sister))");
    expect(blocks(state)[1]).toEqual(["parenthetical", "to Ann (his sister)"]);
    expect(script(state)).toContain("(to Ann (his sister))");
    expect(script(state)).not.toContain(")))");
  });

  it("a `(` that opens a line outside a speech is a character of the direction", () => {
    let state = type(page(["action", "A diner."]), "");
    state = type(enter(state, "action"), "(JANE wipes the counter.)");
    expect(blocks(state)).toEqual([
      ["action", "A diner."],
      ["action", "(JANE wipes the counter.)"],
    ]);
    expect(script(state)).toContain("(JANE wipes the counter.)");
    expect(script(state)).not.toContain("()");
    expect(reopened(state)).toEqual(blocks(state));
  });

  it("a `(` after a speech's last line is a parenthetical in it, as before", () => {
    let state = page(["character", "JANE"], ["dialogue", "Wait."]);
    state = type(enter(state, "action"), "(beat)");
    state = type(enter(state, "dialogue"), "Go.");
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Wait."],
      ["parenthetical", "beat"],
      ["dialogue", "Go."],
    ]);
  });

  it("forgets the `)` once the caret moves or the script changes", () => {
    const closed = type(page(["character", "BOB"], ["dialogue"]), "(beat)");
    const at = closed.selection.from;
    // The caret moved away and back: the next word is the parenthetical's.
    const moved = closed.apply(closed.tr.setSelection(TextSelection.create(closed.doc, at - 1)));
    const back = moved.apply(moved.tr.setSelection(TextSelection.create(moved.doc, at)));
    expect(parentheticalInput(back, at, at, "x")).toBeNull();
    // A change elsewhere.
    const changed = closed.apply(closed.tr.insertText("!", 1));
    const end = changed.selection.from;
    expect(parentheticalInput(changed, end, end, "x")).toBeNull();
  });

  it("spaces after the `)` wait for the words, and Enter then goes on as it does", () => {
    const state = type(page(["character", "BOB"], ["dialogue"]), "(beat)   ");
    expect(blocks(state)).toEqual([
      ["character", "BOB"],
      ["parenthetical", "beat"],
    ]);
    const next = type(enter(state, "dialogue"), "Yes.");
    expect(blocks(next)[2]).toEqual(["dialogue", "Yes."]);
  });

  it("a `)` typed among the words ends it there, the rest a Dialogue line", () => {
    const state = page(["character", "BOB"], ["parenthetical", "checking his watch It's late."]);
    const at = state.selection.from - "It's late.".length;
    const next = type(state.apply(state.tr.setSelection(TextSelection.create(state.doc, at))), ")");
    expect(blocks(next)).toEqual([
      ["character", "BOB"],
      ["parenthetical", "checking his watch"],
      ["dialogue", "It's late."],
    ]);
    // The caret at the start of the speech's words.
    expect(next.selection.$from.parent.type.name).toBe("dialogue");
    expect(next.selection.$from.parentOffset).toBe(0);
    expect(script(next)).toContain("BOB\n(checking his watch)\nIt's late.");
  });

  it("a `)` among the words that closes a bracket of theirs is written", () => {
    const state = page(["character", "BOB"], ["parenthetical", "to Ann (his sister and"]);
    const at = state.selection.from - " and".length;
    expect(parentheticalInput(state, at, at, ")")).toBeNull();
  });

  it("a `)` with spaces alone after it is the one at the end", () => {
    const state = page(["character", "BOB"], ["parenthetical", "beat  "]);
    const at = state.selection.from - 2;
    const next = type(
      state.apply(state.tr.setSelection(TextSelection.create(state.doc, at))),
      ") No.",
    );
    expect(blocks(next)).toEqual([
      ["character", "BOB"],
      ["parenthetical", "beat"],
      ["dialogue", "No."],
    ]);
  });
});

describe("a stray parenthetical made a direction", () => {
  it("keeps the caret among its words, inside the brackets it is given", () => {
    const state = page(["action", "A diner."], ["action", "JANE wipes"]);
    const end = state.selection.from;
    const next = state.apply(
      state.tr.setNodeMarkup(state.doc.child(0).nodeSize, schema.nodes.parenthetical),
    );
    expect(blocks(next)[1]).toEqual(["action", "(JANE wipes)"]);
    // The caret was at the end of the words: it is still there, before the `)`.
    expect(next.selection.from).toBe(end + 1);
    expect(next.doc.textBetween(next.selection.from, next.selection.from + 1)).toBe(")");
  });
});

describe("words pasted into a parenthetical", () => {
  const paste = (state: EditorState, text: string): EditorState => {
    const slice = new Slice(Fragment.from(schema.text(text)), 0, 0);
    return state.apply(state.tr.replaceSelection(pastedIntoParenthetical(slice, state)));
  };

  it("leave out the brackets the format draws", () => {
    const empty = page(["character", "BOB"], ["parenthetical"]);
    expect(blocks(paste(empty, "(beat)"))[1]).toEqual(["parenthetical", "beat"]);
    expect(blocks(paste(empty, "beat)"))[1]).toEqual(["parenthetical", "beat"]);
    expect(blocks(paste(empty, "(to Ann (his sister))"))[1]).toEqual([
      "parenthetical",
      "to Ann (his sister)",
    ]);
  });

  it("keep a bracket that is part of the words", () => {
    const some = page(["character", "BOB"], ["parenthetical", "to Ann "]);
    expect(blocks(paste(some, "(his sister)"))[1]).toEqual([
      "parenthetical",
      "to Ann (his sister)",
    ]);
  });

  it("anywhere else, as they are", () => {
    const line = page(["character", "BOB"], ["dialogue"]);
    const slice = new Slice(Fragment.from(schema.text("(beat)")), 0, 0);
    expect(pastedIntoParenthetical(slice, line)).toBe(slice);
  });
});

describe("whether a line stands in a speech", () => {
  const doc = page(
    ["action", "A diner."],
    ["character", "JANE"],
    ["dialogue", "Hi."],
    ["action"],
    ["action", "She goes."],
    ["action"],
  ).doc;
  it("under a cue, or under a speech with one, it does", () => {
    expect(standsInSpeech(doc, 2)).toBe(true);
    expect(standsInSpeech(doc, 3)).toBe(true);
  });
  it("under a direction, or at the top, it does not", () => {
    expect(standsInSpeech(doc, 0)).toBe(false);
    expect(standsInSpeech(doc, 1)).toBe(false);
    expect(standsInSpeech(doc, 5)).toBe(false);
  });
});

/** docs/app/writing/editor-ux.md#EDIT-226 */
describe("a parenthetical in the middle of a speech of several lines", () => {
  type Inline = {
    type: string;
    text?: string;
    marks?: { type: string }[];
    content?: Inline[];
  };
  const br: Inline = { type: "lineBreak" };
  const words = (text: string, ...marks: string[]): Inline =>
    marks.length
      ? { type: "text", text, marks: marks.map((m) => ({ type: m })) }
      : { type: "text", text };
  const comment = (...content: Inline[]): Inline => ({ type: "note", content });

  /** JANE's speech: one block, its lines parted by Shift+Enter. */
  function speech(type: string, ...lines: Inline[][]): EditorState {
    const content: Inline[] = [];
    lines.forEach((line, i) => {
      if (i > 0) content.push(br);
      content.push(...line);
    });
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "character", content: [{ type: "text", text: "JANE" }] },
        { type, content },
      ],
    });
    return EditorState.create({
      doc,
      plugins: [openRule, parentheticalsPlugin(), speechCuesPlugin()],
    });
  }

  /** Where line `line` (from 0) of the block at `index` starts. */
  function lineStart(state: EditorState, index: number, line: number): number {
    let pos = 1;
    for (let k = 0; k < index; k++) pos += state.doc.child(k).nodeSize;
    if (line === 0) return pos;
    let n = 0;
    let found = -1;
    state.doc.child(index).forEach((child, offset) => {
      if (found < 0 && child.type.name === "lineBreak" && ++n === line) found = pos + offset + 1;
    });
    return found;
  }

  const at = (state: EditorState, pos: number, to = pos): EditorState =>
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos, to)));

  /** A choice from the bar, a chord, Tab or the `;` menu, as the editor runs it. */
  function choose(state: EditorState, name: string): { state: EditorState; whole: boolean } {
    const tr = state.tr;
    let whole = false;
    const props = {
      tr,
      dispatch: () => {},
      commands: {
        setNode: (n: string) => {
          whole = true;
          tr.setBlockType(tr.selection.from, tr.selection.to, schema.nodes[n]);
          return true;
        },
      },
    } as unknown as CommandProps;
    chooseElement(name)(props);
    return { state: state.apply(tr), whole };
  }

  /** A block's words and soft lines, the way the bridge writes them. */
  const lines = (state: EditorState): Block[] =>
    (fromEditorDoc(state.doc.toJSON() as Doc).content ?? []).map((b) => [
      b.type,
      (b.content ?? []).map((n) => ("text" in n ? n.text : "")).join(""),
    ]);

  const three = () =>
    speech(
      "dialogue",
      [words("Hello, "), words("Sam", "strong"), words(".")],
      [words("beat", "em"), comment(words("Sam: or"), br, words("cut"))],
      [words("Goodbye.")],
    );

  it("( before the words of the middle line puts an empty parenthetical before them, the words the speech under it", () => {
    const opened = type(at(three(), lineStart(three(), 1, 1)), "(");
    expect(lines(opened)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello, Sam."],
      ["parenthetical", ""],
      ["dialogue", "beat\nGoodbye."],
    ]);
    // The `(` is not written, and the caret stands in the parenthetical.
    expect(opened.selection.$from.parent.type.name).toBe("parenthetical");
    expect(opened.selection.$from.parentOffset).toBe(0);
    const state = type(opened, "sighs)");
    expect(lines(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello, Sam."],
      ["parenthetical", "sighs"],
      ["dialogue", "beat\nGoodbye."],
    ]);
    // The line's emphasis and its comment, the comment's own line break with it, stay with its words.
    expect(state.doc.child(3).toJSON().content).toEqual([
      words("beat", "em"),
      comment(words("Sam: or"), br, words("cut")),
      br,
      words("Goodbye."),
    ]);
    expect(state.doc.child(1).toJSON().content).toEqual([
      words("Hello, "),
      words("Sam", "strong"),
      words("."),
    ]);
    expect(script(state)).toContain(
      "JANE\nHello, **Sam**.\n(sighs)\n*beat*[[Sam: or\ncut]]\nGoodbye.",
    );
    expect(reopened(state)).toEqual(blocks(state));
  });

  it("Parenthetical chosen on the middle line makes that line the parenthetical, the caret where it was", () => {
    const start = three();
    const mid = lineStart(start, 1, 1) + 2;
    const { state, whole } = choose(at(start, mid), "parenthetical");
    expect(whole).toBe(false);
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello, Sam."],
      ["parenthetical", "beat"],
      ["dialogue", "Goodbye."],
    ]);
    expect(state.doc.child(2).toJSON().content).toEqual([
      words("beat", "em"),
      comment(words("Sam: or"), br, words("cut")),
    ]);
    expect(state.selection.$from.parent.type.name).toBe("parenthetical");
    expect(state.selection.$from.parentOffset).toBe(2);
    expect(reopened(state)).toEqual(blocks(state));
  });

  it("a selection within the line is kept, and the dry run changes nothing", () => {
    const start = three();
    const from = lineStart(start, 1, 1);
    const sel = at(start, from, from + 4);
    const tr = sel.tr;
    const can = chooseElement("parenthetical")({ tr, commands: {} } as unknown as CommandProps);
    expect(can).toBe(true);
    expect(tr.docChanged).toBe(false);
    const { state } = choose(sel, "parenthetical");
    expect(state.doc.textBetween(state.selection.from, state.selection.to)).toBe("beat");
  });

  it("before the first line it goes under the cue, before the last between, and a speech of one line the same", () => {
    const first = type(at(three(), lineStart(three(), 1, 0)), "(");
    expect(lines(first).slice(1)).toEqual([
      ["parenthetical", ""],
      ["dialogue", "Hello, Sam.\nbeat\nGoodbye."],
    ]);
    expect(first.selection.$from.parent.type.name).toBe("parenthetical");
    const last = type(at(three(), lineStart(three(), 1, 2)), "(");
    expect(lines(last).slice(1)).toEqual([
      ["dialogue", "Hello, Sam.\nbeat"],
      ["parenthetical", ""],
      ["dialogue", "Goodbye."],
    ]);
    const one = speech("dialogue", [words("Hello.")]);
    const typed = type(at(one, lineStart(one, 1, 0)), "(quietly) Oh. ");
    expect(blocks(typed)).toEqual([
      ["character", "JANE"],
      ["parenthetical", "quietly"],
      ["dialogue", "Oh. Hello."],
    ]);
    for (const state of [first, last, typed]) {
      const made = type(state, "beat");
      expect(reopened(made)).toEqual(blocks(made));
    }
  });

  it("the empty line between two paragraphs is an empty parenthetical between them", () => {
    const start = speech("dialogue", [words("Hello.")], [], [words("Goodbye.")]);
    const empty = lineStart(start, 1, 1);
    const typed = type(at(start, empty), "(beat)");
    expect(blocks(typed)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello."],
      ["parenthetical", "beat"],
      ["dialogue", "Goodbye."],
    ]);
    const { state } = choose(at(start, empty), "parenthetical");
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello."],
      ["parenthetical", ""],
      ["dialogue", "Goodbye."],
    ]);
  });

  it("Enter in a speech, then (, the words and ): a parenthetical between, the rest the speech", () => {
    const start = speech("dialogue", [words("Hello there. How are you?")]);
    const before = lineStart(start, 1, 0) + "Hello there. ".length;
    const split = at(start, before);
    const entered = split.apply(paragraphBreakTr(split)!);
    const state = type(entered, "(beat)");
    // No empty line is left beside it.
    expect(lines(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello there."],
      ["parenthetical", "beat"],
      ["dialogue", "How are you?"],
    ]);
    // The caret waits after the `)`, and words typed there are the speech's next words.
    expect(state.selection.$from.parent.type.name).toBe("parenthetical");
    const on = type(state, " Oh. ");
    expect(lines(on).slice(1)).toEqual([
      ["dialogue", "Hello there."],
      ["parenthetical", "beat"],
      ["dialogue", "Oh. How are you?"],
    ]);
    expect(on.selection.$from.parent.type.name).toBe("dialogue");
    expect(on.selection.$from.parentOffset).toBe("Oh. ".length);
    expect(script(state)).toContain("JANE\nHello there.\n(beat)\nHow are you?");
    expect(script(on)).toContain("JANE\nHello there.\n(beat)\nOh. How are you?");
    expect(script(on)).not.toContain("\n  \n");
    expect(reopened(on)).toEqual(blocks(on));
  });

  it("words after a `)` with a Dialogue line under it go to that line's start, and a ( there opens the next one", () => {
    const start = page(
      ["character", "JANE"],
      ["parenthetical", "beat"],
      ["dialogue", "How are you?"],
    );
    const end = lineStart(start, 1, 0) + "beat".length;
    const state = type(at(start, end), ") (sighs) Well. ");
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["parenthetical", "beat"],
      ["parenthetical", "sighs"],
      ["dialogue", "Well. How are you?"],
    ]);
  });

  it("a speech typed so: a line, Shift+Enter, (beat), and the words after it", () => {
    let state = type(
      at(
        speech("dialogue", [words("Hello.")], []),
        lineStart(speech("dialogue", [words("Hello.")], []), 1, 1),
      ),
      "(beat) Goodbye.",
    );
    expect(blocks(state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello."],
      ["parenthetical", "beat"],
      ["dialogue", "Goodbye."],
    ]);
    state = at(state, state.selection.from);
    expect(script(state)).toContain("JANE\nHello.\n(beat)\nGoodbye.");
  });

  it("a lyric of several lines in a speech, the same", () => {
    const song = speech("lyric", [words("Oh my love")], [words("spoken")], [words("my darling")]);
    const state = type(at(song, lineStart(song, 1, 1)), "(");
    expect(lines(state).slice(1)).toEqual([
      ["lyric", "Oh my love"],
      ["parenthetical", ""],
      ["lyric", "spoken\nmy darling"],
    ]);
    const { state: chosen } = choose(at(song, lineStart(song, 1, 1)), "parenthetical");
    expect(blocks(chosen).slice(1)).toEqual([
      ["lyric", "Oh my love"],
      ["parenthetical", "spoken"],
      ["lyric", "my darling"],
    ]);
  });

  it("every other choice, a choice across lines, and one of a block of one line, are the whole block's", () => {
    const start = three();
    const dialogue = choose(at(start, lineStart(start, 1, 1)), "action");
    expect(dialogue.whole).toBe(true);
    expect(blocks(dialogue.state)[1]?.[0]).toBe("action");
    const across = choose(
      at(start, lineStart(start, 1, 0), lineStart(start, 1, 2)),
      "parenthetical",
    );
    expect(across.whole).toBe(true);
    const one = speech("dialogue", [words("beat")]);
    const single = choose(at(one, lineStart(one, 1, 0)), "parenthetical");
    expect(single.whole).toBe(true);
    expect(blocks(single.state)[1]).toEqual(["parenthetical", "beat"]);
  });

  it("any element chosen on an empty line of several makes that line the element", () => {
    const start = speech("dialogue", [words("Hello.")], [], [words("Goodbye.")]);
    const empty = lineStart(start, 1, 1);
    const action = choose(at(start, empty), "action");
    expect(action.whole).toBe(false);
    // A stage direction between: the speech under it gets its cue again
    // (docs/app/writing/editor-ux.md#EDIT-193).
    expect(blocks(action.state)).toEqual([
      ["character", "JANE"],
      ["dialogue", "Hello."],
      ["action", ""],
      ["character", "JANE"],
      ["dialogue", "Goodbye."],
    ]);
    expect(action.state.selection.$from.parent.type.name).toBe("action");
    // The line's own element is no change, and the dry run changes nothing.
    const own = choose(at(start, empty), "dialogue");
    expect(own.whole).toBe(true);
    const tr = at(start, empty).tr;
    expect(chooseElement("action")({ tr, commands: {} } as unknown as CommandProps)).toBe(true);
    expect(tr.docChanged).toBe(false);
  });

  it("a ( anywhere else is typed as itself", () => {
    // Mid-line in a speech.
    const mid = three();
    const inLine = lineStart(mid, 1, 1) + 2;
    expect(openParenthetical(mid.tr, inLine)).toBe(false);
    // A stage direction of several lines, under no cue.
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "action", content: [words("A diner."), br, words("Rain.")] }],
    });
    const direction = EditorState.create({ doc });
    expect(openParenthetical(direction.tr, lineStart(direction, 0, 1))).toBe(false);
  });
});
