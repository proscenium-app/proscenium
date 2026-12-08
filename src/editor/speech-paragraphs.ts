// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A speech's paragraphs stay one speech (docs/app/writing/editor-ux.md#EDIT-218).
 *
 * In the script a speech ends at its first empty line, and a paragraph break
 * inside one is Fountain's line of two spaces: on the page, an empty line
 * inside the dialogue block, two `lineBreak` nodes, which the bridge writes as
 * "\n\n" and the serializer as that line. Three gestures made paragraphs that
 * looked like the speech and were stage directions in the file, and this
 * module answers each:
 *
 *  - **A cue taken from between two runs of one speech** (the same speaker
 *    twice made one with Backspace, a character line with no name taken away
 *    under a speech, both lines selected and deleted) left two dialogue blocks
 *    side by side. The format spaces those as one line under another, so the
 *    paragraph the cue had parted was gone. Now the two are joined into one
 *    block with an empty line between, in the same step as the gesture.
 *  - **Enter inside a speech** split it and made the rest a stage direction,
 *    with every word after the caret in it. Now it starts a new paragraph of
 *    the speech; Enter at the end of a speech still ends it.
 *  - **A paste into a speech** made every pasted paragraph after the first a
 *    stage direction, and dropped the lines between them. Now the pasted lines
 *    are lines of the speech, a blank one an empty line in it.
 *
 * And it shows what it cannot know: a stage direction right under a speech
 * that reads as one, in the first person, is marked on the page with a
 * one-click Join to Speech. Reopened scripts are where these come from: a
 * paragraph that lost its cue before this rule, or one written into the file
 * with an empty line where Fountain wants its two spaces.
 */
import { Extension } from "@tiptap/core";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { Fragment, type Node as PMNode, type ResolvedPos, Slice } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { announce } from "../ui/announce";
import { cueNamePart } from "../fountain/cue";
import { LINE_BREAK } from "./bridge";

/** What can stand in a speech under its cue. */
const IN_SPEECH = new Set(["dialogue", "parenthetical", "lyric"]);

function offsetOf(doc: PMNode, index: number): number {
  let pos = 0;
  for (let k = 0; k < index; k++) pos += doc.child(k).nodeSize;
  return pos;
}

function indexAt(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  return Math.min($pos.index(0), doc.childCount - 1);
}

/** A cue's name, without its extension or its comments. */
function nameOf(cue: PMNode): string {
  let text = "";
  cue.forEach((child) => {
    if (child.isText) text += child.text;
  });
  return cueNamePart(text);
}

/** The named cue over the speech line at `index`, or null when it stands under none. */
export function speakerOver(doc: PMNode, index: number): PMNode | null {
  let k = index;
  while (k >= 0 && IN_SPEECH.has(doc.child(k).type.name)) k--;
  if (k === index || k < 0) return null;
  const cue = doc.child(k);
  return cue.type.name === "character" && nameOf(cue) ? cue : null;
}

/** Two `lineBreak` nodes: the empty line between two paragraphs of a speech. */
function paragraphBreak(state: EditorState | Transaction): PMNode[] {
  const schema = "schema" in state ? state.schema : state.doc.type.schema;
  const br = schema.nodes[LINE_BREAK];
  return [br.create(), br.create()];
}

/**
 * Joins the dialogue block that starts at `at` onto the one before it, with an
 * empty line between: one block, two paragraphs. Returns where the second
 * paragraph now starts.
 */
function joinAsParagraph(tr: Transaction, at: number): number {
  tr.join(at);
  const seam = at - 1;
  tr.insert(seam, paragraphBreak(tr));
  return seam + 2;
}

/** Did a cue stand between old blocks `a` and `b`? */
function cueBetween(doc: PMNode, a: number, b: number): boolean {
  for (let k = a + 1; k < b; k++) if (doc.child(k).type.name === "character") return true;
  return false;
}

/**
 * The plugin by itself, to run on a bare state in tests: after a change that
 * took every line from between two dialogue blocks of a speech, a cue among
 * them, the two blocks are one, with an empty line where the cue was. Undo and
 * redo are left as they are: they put back a page that was.
 */
export function speechParagraphsPlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      if (transactions.some((tr) => isHistoryTransaction(tr))) return null;
      const changes = new Mapping();
      for (const tr of transactions) changes.appendMapping(tr.mapping);
      const back = changes.invert();
      const { doc } = newState;
      const old = oldState.doc;
      const joins: number[] = [];
      let pos = 0;
      for (let i = 0; i + 1 < doc.childCount; i++) {
        const a = doc.child(i);
        const b = doc.child(i + 1);
        const bAt = pos + a.nodeSize;
        pos = bAt;
        if (a.type.name !== "dialogue" || b.type.name !== "dialogue") continue;
        const wasA = indexAt(old, back.map(bAt - 1, -1));
        const wasB = indexAt(old, back.map(bAt + 1, 1));
        if (wasB - wasA < 2 || !cueBetween(old, wasA, wasB)) continue;
        // The same two lines as before, both words and kind: a change that
        // only took the lines between them. A page put in whole (a reopen, a
        // version put back) is not one.
        const oldA = old.child(wasA);
        const oldB = old.child(wasB);
        if (!oldA.eq(a) || !oldB.eq(b)) continue;
        if (!speakerOver(doc, i)) continue;
        joins.push(bAt);
      }
      if (joins.length === 0) return null;
      const tr = newState.tr;
      // From the bottom up, so each join's position stands while it is made.
      for (const at of joins.reverse()) joinAsParagraph(tr, at);
      // A caret the key left at the end of the first paragraph stays there,
      // before the empty line; one at the start of the second stays at its start.
      const { selection } = newState;
      if (selection.empty) {
        const atSeam = joins.includes(selection.head + 1);
        const head = tr.mapping.map(selection.head, atSeam ? -1 : 1);
        tr.setSelection(TextSelection.create(tr.doc, head));
      }
      return tr;
    },
  });
}

/**
 * Enter inside a speech (docs/app/writing/editor-ux.md#EDIT-218): a new
 * paragraph of it, the words after the caret its first, with the caret at
 * their start. Null where Enter keeps its own meaning: at the end of the
 * speech, which ends it, or outside one.
 */
export function paragraphBreakTr(state: EditorState): Transaction | null {
  const { $from, $to } = state.selection;
  const node = $from.parent;
  if (node.type.name !== "dialogue" || $from.depth !== 1 || !$from.sameParent($to)) return null;
  if ($to.parentOffset >= node.content.size) return null;
  // The space between two sentences goes with the break: a paragraph neither
  // ends nor opens with one.
  const before = /[ \t]*$/.exec($from.nodeBefore?.isText ? ($from.nodeBefore.text ?? "") : "");
  const after = /^[ \t]*/.exec($to.nodeAfter?.isText ? ($to.nodeAfter.text ?? "") : "");
  const from = $from.pos - (before?.[0].length ?? 0);
  const to = $to.pos + (after?.[0].length ?? 0);
  const tr = state.tr.replaceWith(from, to, paragraphBreak(state));
  tr.setSelection(TextSelection.create(tr.doc, from + 2));
  return tr.scrollIntoView();
}

const isBreak = (node: PMNode | null | undefined): boolean => node?.type.name === LINE_BREAK;

/**
 * Enter on a speech's empty paragraph line, the second Enter of a pair
 * (docs/app/writing/editor-ux.md#EDIT-218): where the caret should stand for
 * the element menu, on that empty line, or null where Enter keeps its other
 * meanings. The caret is on the empty line between two paragraphs, or at the
 * start of the words right after one, which is where the first Enter leaves
 * it. A second empty line would part nothing the first does not, and the
 * writer pressing Enter twice wants the next element: the menu opens on
 * Parenthetical, and what is chosen there is that line's alone
 * (docs/app/writing/editor-ux.md#EDIT-226).
 */
export function emptyParagraphLine(state: EditorState): number | null {
  const { selection } = state;
  const $at = selection.$from;
  if (!selection.empty || $at.depth !== 1 || $at.parent.type.name !== "dialogue") return null;
  if (!isBreak($at.nodeBefore)) return null;
  if (isBreak($at.nodeAfter)) return $at.pos;
  if ($at.parentOffset === $at.parent.content.size) return null;
  return isBreak(state.doc.resolve($at.pos - 1).nodeBefore) ? $at.pos - 1 : null;
}

/**
 * A paste of lines into a speech: each line a line of the speech, a blank one
 * (or one of white space alone) the empty line that parts two paragraphs. Null
 * outside a speech, and for one line, which pastes as it always has.
 */
export function speechPasteSlice(text: string, $context: ResolvedPos): Slice | null {
  if ($context.parent.type.name !== "dialogue") return null;
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines.length < 2) return null;
  const schema = $context.doc.type.schema;
  const nodes: PMNode[] = [];
  const marks = $context.marks();
  lines.forEach((line, i) => {
    if (i > 0) nodes.push(schema.nodes[LINE_BREAK].create());
    if (line.trim()) nodes.push(schema.text(line, marks));
  });
  return new Slice(Fragment.from(nodes), 0, 0);
}

/** A line's own words: its text, a break as a line end, and no comment's. */
function ownWords(node: PMNode): string {
  let text = "";
  node.forEach((child) => {
    if (child.isText) text += child.text;
    else if (child.type.name === LINE_BREAK) text += "\n";
  });
  return text;
}

/**
 * Words a stage direction almost never says and a speech often does: the
 * first person. A direction speaks of the characters and to the reader; "I",
 * "we", "us" are the speaker's. "You" is not among them, because a direction
 * may well speak to the reader.
 */
const FIRST_PERSON =
  /(?:^|[^\p{L}\p{N}'’])(?:me|my|mine|myself|we|we['’](?:re|ve|d|ll)|us|our|ours|ourselves)(?![\p{L}\p{N}'’])/iu;
/** "I" is a word in capitals only: a lone "i" is a typo or a list's numeral. */
const FIRST_PERSON_I = /(?:^|[^\p{L}\p{N}'’])I(?:['’](?:m|ve|d|ll))?(?![\p{L}\p{N}'’])/u;

/** Does this line read as speech? */
export function readsAsSpeech(text: string): boolean {
  return FIRST_PERSON.test(text) || FIRST_PERSON_I.test(text);
}

/** A stage direction right under a speech that reads as part of it. */
export interface StraySpeech {
  /** The direction's index among the script's lines. */
  index: number;
  /** Whose speech stands above it. */
  speaker: string;
}

/**
 * Each stage direction that stands directly under a line of a speech, with no
 * cue between, and reads as speech (docs/app/writing/editor-ux.md#EDIT-219).
 * The page cannot know a direction from a paragraph of speech that lost its
 * cue; the first person is what tells them apart in a play, where a direction
 * after a speech is the commonest line there is.
 */
export function straySpeeches(doc: PMNode): StraySpeech[] {
  const out: StraySpeech[] = [];
  for (let i = 1; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (node.type.name !== "action" || !IN_SPEECH.has(doc.child(i - 1).type.name)) continue;
    const cue = speakerOver(doc, i - 1);
    if (!cue || !readsAsSpeech(ownWords(node))) continue;
    out.push({ index: i, speaker: nameOf(cue) });
  }
  return out;
}

/**
 * Join to Speech: the direction at `index` becomes a paragraph of the speech
 * above it, after an empty line when the speech ends in dialogue, with the
 * caret at its start. Null when the line is no stray speech now.
 */
export function joinToSpeechTr(state: EditorState, index: number): Transaction | null {
  const { doc, schema } = state;
  if (index < 1 || index >= doc.childCount) return null;
  const node = doc.child(index);
  if (node.type.name !== "action" || !IN_SPEECH.has(doc.child(index - 1).type.name)) return null;
  if (!speakerOver(doc, index - 1)) return null;
  const at = offsetOf(doc, index);
  const tr = state.tr.setNodeMarkup(at, schema.nodes.dialogue);
  // Capitals the directions' rule put on a name are a direction's.
  tr.removeMark(at + 1, at + 1 + node.content.size, schema.marks.castCaps);
  tr.removeMark(at + 1, at + 1 + node.content.size, schema.marks.castKept);
  const caret = doc.child(index - 1).type.name === "dialogue" ? joinAsParagraph(tr, at) : at + 1;
  tr.setSelection(TextSelection.create(tr.doc, caret));
  return tr.scrollIntoView();
}

const KEY = new PluginKey<DecorationSet>("straySpeech");

function warning(view: EditorView, getIndex: () => number, speaker: string): HTMLElement {
  const el = document.createElement("span");
  el.className = "pl-stray-speech";
  el.contentEditable = "false";
  const label = document.createElement("span");
  label.className = "pl-stray-speech__label";
  label.textContent = "Stage direction";
  const join = document.createElement("button");
  join.className = "pl-stray-speech__join";
  join.type = "button";
  join.textContent = "Join to Speech";
  const why = `This follows ${speaker}'s speech with no character name over it, so it is a stage direction. Join it to the speech as a new paragraph.`;
  el.title = why;
  join.setAttribute("aria-label", `Join to ${speaker}'s speech`);
  join.setAttribute("aria-description", why);
  join.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  join.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!view.editable) return;
    const tr = joinToSpeechTr(view.state, getIndex());
    if (!tr) return;
    view.dispatch(tr);
    view.focus();
    announce(`Joined to ${speaker}'s speech`);
  });
  el.append(label, join);
  return el;
}

function build(doc: PMNode): DecorationSet {
  const strays = straySpeeches(doc);
  if (strays.length === 0) return DecorationSet.empty;
  const decos: Decoration[] = [];
  for (const { index, speaker } of strays) {
    const from = offsetOf(doc, index);
    const to = from + doc.child(index).nodeSize;
    decos.push(Decoration.node(from, to, { class: "pl-stray-speech-line" }));
    decos.push(
      Decoration.widget(
        from + 1,
        (view, getPos) =>
          warning(view, () => indexAt(view.state.doc, getPos() ?? from + 1), speaker),
        { side: -1, key: `stray-${from}-${speaker}`, ignoreSelection: true },
      ),
    );
  }
  return DecorationSet.create(doc, decos);
}

/** The warning by itself, for a bare state. */
export function straySpeechPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: KEY,
    state: {
      init: (_config, state) => build(state.doc),
      apply: (tr, prev) => (tr.docChanged ? build(tr.doc) : prev),
    },
    props: {
      decorations(state) {
        return KEY.getState(state) ?? DecorationSet.empty;
      },
    },
  });
}

export const SpeechParagraphs = Extension.create({
  name: "speechParagraphs",

  addProseMirrorPlugins() {
    return [
      speechParagraphsPlugin(),
      straySpeechPlugin(),
      new Plugin({
        props: {
          clipboardTextParser: (text, $context) =>
            speechPasteSlice(text, $context) as unknown as Slice,
        },
      }),
    ];
  },
});
