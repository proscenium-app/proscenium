// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A parenthetical typed with its own brackets
 * (docs/app/writing/editor-ux.md#EDIT-223). The format draws a
 * parenthetical's brackets, and its text holds only the words between them
 * (docs/app/writing/editor-ux.md#EDIT-50). A writer coming from a word
 * processor types both, and the typed `)` was kept as text: `(beat)` showed,
 * saved and printed as `(beat))`, and `(checking his watch) It's eleven
 * fifty-eight.` was one parenthetical ending in `.)`.
 *
 *  - `(` opens a parenthetical only where the line stands in a speech, under a
 *    cue (`standsInSpeech`, used by the rule in input-rules.ts). Outside one it
 *    is a character of the stage direction, as the script reads it.
 *  - `)` typed at the end of a parenthetical's words ends it: the drawn one
 *    stands for it, and nothing is written. A `)` that closes a bracket opened
 *    inside the words is written as any character is.
 *  - Words typed after that, on the same line, go to a Dialogue line of their
 *    own under it, or to the start of the one that stands under it already,
 *    and a `(` there opens the next parenthetical. Spaces between the bracket
 *    and the words are not kept.
 *  - Pasted words are held to the same: a `(` pasted at the start of a
 *    parenthetical and an unmatched `)` pasted at its end are the drawn ones.
 *
 * What ended a parenthetical is remembered only while the caret stays where
 * the `)` was typed: any change to the script, or a caret moved, forgets it.
 *
 * And a parenthetical in the middle of a speech of several lines
 * (docs/app/writing/editor-ux.md#EDIT-226). Shift+Enter makes a line that is
 * not a block, and every way of choosing an element changed the whole block:
 * Parenthetical chosen on the middle line of three made all three one
 * parenthetical, which the script cannot even write (breaks.ts). So a
 * parenthetical is one line:
 *
 *  - `(` at the start of a line of a speech with words after the caret puts an
 *    empty parenthetical before them, the caret in it, and the words stay the
 *    speech under it (`parentheticalBefore`). That is where Enter in a
 *    speech's words leaves the caret, a new paragraph's start
 *    (docs/app/writing/editor-ux.md#EDIT-218), so Enter, `(`, the words and
 *    `)` put a parenthetical between two parts of a speech. On an empty line,
 *    `(` makes that line the parenthetical (`openParenthetical`). Either way
 *    the empty line of a paragraph break beside it goes: a parenthetical
 *    between two runs of a speech needs none.
 *  - Parenthetical chosen with the caret on one line of several makes that
 *    line the parenthetical (`chooseElement`), and any element chosen on an
 *    empty line of several makes that line the element. The lines before it
 *    keep their element, and the lines after it are a block of that element
 *    under it (`lineToElement`).
 *  - `)` typed among a parenthetical's words, with none of their own brackets
 *    open before it, ends it there: the words after it are a Dialogue line
 *    under it. Words typed after a `)` that ends one go to the start of the
 *    Dialogue line under it, where one stands.
 */
import { Extension, type CommandProps } from "@tiptap/core";
import { Fragment, type Node as PMNode, type ResolvedPos, Slice } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { LINE_BREAK } from "./bridge";

/** What stands in a speech under its cue. */
const IN_SPEECH = new Set(["dialogue", "parenthetical", "lyric"]);

/** The lines of a speech that Shift+Enter can part (breaks.ts `canSoftBreak`). */
const SPOKEN = new Set(["dialogue", "lyric"]);

/** Where the caret stood when a typed `)` ended a parenthetical, or null. */
const KEY = new PluginKey<number | null>("parentheticalClose");

/**
 * Does the line at `index` stand in a speech: right under a cue, or under
 * lines of speech that have one over them? A `(` there is a parenthetical;
 * anywhere else it is a character of the stage direction.
 */
export function standsInSpeech(doc: PMNode, index: number): boolean {
  let k = index - 1;
  while (k >= 0 && IN_SPEECH.has(doc.child(k).type.name)) k--;
  return k >= 0 && doc.child(k).type.name === "character";
}

const isBreak = (node: PMNode | null | undefined): boolean => node?.type.name === LINE_BREAK;

/**
 * The line `pos` stands in, made an element (`name`) by itself, where its
 * block holds several lines (docs/app/writing/editor-ux.md#EDIT-226). The
 * lines before it keep the block's element, and so do the lines after the
 * break that ends it, in a block of their own under it; the breaks that parted
 * them go, an empty line's two as well. A break inside a comment is the
 * comment's (docs/app/writing/comments.md#COMM-72), and the line's emphasis
 * and comments go with its words.
 *
 * Mutates `tr` and returns where the line started (`was`) and where the
 * element's words start now (`now`), or null for a block of one line, where
 * the choice is the whole block's.
 */
export function lineToElement(
  tr: Transaction,
  pos: number,
  name = "parenthetical",
  attrs?: Record<string, unknown>,
): { was: number; now: number } | null {
  const $pos = tr.doc.resolve(pos);
  const block = $pos.parent;
  const made = tr.doc.type.schema.nodes[name];
  if ($pos.depth !== 1 || !block.isTextblock || !made?.isTextblock) return null;
  if (block.type === made) return null;
  const blockStart = $pos.start();
  const blockEnd = $pos.end();
  // The line: from the last break before `pos` to the first one at or after it.
  let start = blockStart;
  let end = blockEnd;
  let breaks = 0;
  block.forEach((child, offset) => {
    if (!isBreak(child)) return;
    breaks++;
    const at = blockStart + offset;
    if (at < pos) start = at + 1;
    else if (end === blockEnd) end = at;
  });
  if (breaks === 0) return null;
  // The breaks either side of it: one, or the two of an empty line.
  let after = end;
  while (after < blockEnd && isBreak(tr.doc.nodeAt(after))) after++;
  let before = start;
  while (before > blockStart && isBreak(tr.doc.resolve(before).nodeBefore)) before--;
  const index = $pos.index(0);

  // Back to front, so each edit's positions stand while it is made.
  if (end < blockEnd) {
    tr.delete(end, after);
    if (after < blockEnd) tr.split(end, 1, [{ type: block.type, attrs: block.attrs }]);
  }
  let line = index;
  if (start === blockStart) {
    tr.setNodeMarkup($pos.before(), made, attrs);
  } else if (before === blockStart) {
    // Only breaks above it: the line is the block's first now.
    tr.delete(blockStart, start);
    tr.setNodeMarkup($pos.before(), made, attrs);
  } else {
    tr.delete(before, start);
    tr.split(before, 1, [{ type: made, attrs }]);
    line++;
  }
  let now = 0;
  for (let k = 0; k < line; k++) now += tr.doc.child(k).nodeSize;
  return { was: start, now: now + 1 };
}

/**
 * An empty parenthetical put before the words that follow `pos`, at the start
 * of a line of a speech (docs/app/writing/editor-ux.md#EDIT-226). The words
 * before it, if any, keep the block's element, and the words from `pos` on are
 * a block of that element under it. The breaks right before `pos` go: the one
 * of a line Shift+Enter made, or the two of a paragraph's empty line, since a
 * parenthetical between two runs of a speech needs no empty line. Mutates `tr`
 * and returns where the parenthetical's words go.
 */
export function parentheticalBefore(tr: Transaction, pos: number): number {
  const $pos = tr.doc.resolve(pos);
  const block = $pos.parent;
  const blockStart = $pos.start();
  const parenthetical = tr.doc.type.schema.nodes.parenthetical.create();
  let before = pos;
  while (before > blockStart && isBreak(tr.doc.resolve(before).nodeBefore)) before--;
  if (before === blockStart) {
    // The words are the block's first: the parenthetical goes over it.
    if (pos > blockStart) tr.delete(blockStart, pos);
    tr.insert($pos.before(), parenthetical);
    return $pos.before() + 1;
  }
  tr.delete(before, pos);
  tr.split(before, 1, [{ type: block.type, attrs: block.attrs }]);
  tr.insert(before + 1, parenthetical);
  return before + 2;
}

/**
 * A `(` typed at `pos` (docs/app/writing/editor-ux.md#EDIT-226), at the start
 * of a line of a speech. With words after the caret on a line of Dialogue or a
 * Lyric, an empty parenthetical goes before them (`parentheticalBefore`). On
 * an empty line that Shift+Enter or a paragraph break made, or at the start of
 * a stage direction of several lines in a speech, that line alone is the
 * parenthetical. The caret stands at the start of its words, and the `(` is
 * not written. False anywhere else, for the rules of a block of one line
 * (docs/app/writing/editor-ux.md#EDIT-50, docs/app/writing/editor-ux.md#EDIT-223).
 */
export function openParenthetical(tr: Transaction, pos: number): boolean {
  const $pos = tr.doc.resolve(pos);
  if ($pos.depth !== 1 || !$pos.parent.isTextblock) return false;
  const afterBreak = isBreak($pos.nodeBefore);
  const spoken = SPOKEN.has($pos.parent.type.name);
  if (!afterBreak && $pos.parentOffset !== 0) return false;
  if (afterBreak && !spoken) return false;
  if (!standsInSpeech(tr.doc, $pos.index(0))) return false;
  const words = $pos.parentOffset < $pos.parent.content.size && !isBreak($pos.nodeAfter);
  if (words && spoken) {
    const inside = parentheticalBefore(tr, pos);
    tr.setSelection(TextSelection.create(tr.doc, inside));
    return true;
  }
  const line = lineToElement(tr, pos);
  if (!line) return false;
  tr.setSelection(TextSelection.create(tr.doc, line.now));
  return true;
}

/**
 * The element chosen for the caret's line, as a chain step: from the element
 * bar, a chord, Tab, the `;` menu or the menu bar. Parenthetical chosen with
 * the caret (or a selection) on one line of several makes that line alone a
 * parenthetical, with the caret where it was among its words, and any element
 * chosen on an empty line of several makes that line the element: the element
 * menu that Enter opens on a speech's empty line chooses so
 * (docs/app/writing/editor-ux.md#EDIT-226). Every other choice, and one made
 * across lines or on a block of one line, is the whole block's, as it was.
 */
export const chooseElement =
  (name: string, attrs?: Record<string, unknown>) =>
  ({ tr, dispatch, commands }: CommandProps): boolean => {
    const { $from, $to, anchor, head } = tr.selection;
    const ownLine =
      oneLineOfSeveral($from, $to) &&
      (name === "parenthetical" || (onEmptyLine($from, $to) && name !== $from.parent.type.name));
    if (!ownLine) return commands.setNode(name, attrs);
    if (!dispatch) return true;
    const line = lineToElement(tr, $from.pos, name, attrs);
    if (!line) return commands.setNode(name, attrs);
    const map = (p: number) => line.now + (p - line.was);
    tr.setSelection(TextSelection.create(tr.doc, map(anchor), map(head)));
    return true;
  };

/** Is `$from`–`$to` a caret on an empty line: a break, or the block's edge, either side? */
function onEmptyLine($from: ResolvedPos, $to: ResolvedPos): boolean {
  if ($from.pos !== $to.pos) return false;
  const opens = $from.parentOffset === 0 || isBreak($from.nodeBefore);
  const closes = $from.parentOffset === $from.parent.content.size || isBreak($from.nodeAfter);
  return opens && closes;
}

/**
 * Do `$from`–`$to` stand on one line of a block of several, one that is not a
 * parenthetical already? A selection across a break is the whole block's.
 */
function oneLineOfSeveral($from: ResolvedPos, $to: ResolvedPos): boolean {
  const block = $from.parent;
  if ($from.depth !== 1 || !$from.sameParent($to) || !block.isTextblock) return false;
  if (block.type.name === "parenthetical") return false;
  let breaks = 0;
  let across = false;
  const start = $from.start();
  block.forEach((child, offset) => {
    if (!isBreak(child)) return;
    breaks++;
    const at = start + offset;
    if (at >= $from.pos && at < $to.pos) across = true;
  });
  return breaks > 0 && !across;
}

const count = (text: string, ch: string): number => text.split(ch).length - 1;

/** A line's own words, without the comments on it. */
function words(line: PMNode): string {
  let text = "";
  line.forEach((child) => {
    if (child.isText) text += child.text ?? "";
  });
  return text;
}

/** The parenthetical the caret stands at the end of, as its start position, or null. */
function endOfParenthetical(state: EditorState, from: number, to: number): number | null {
  if (from !== to) return null;
  const $at = state.doc.resolve(from);
  if ($at.depth !== 1 || $at.parent.type.name !== "parenthetical") return null;
  if ($at.parentOffset !== $at.parent.content.size) return null;
  return $at.before(1);
}

/**
 * A `)` typed among a parenthetical's words, none of their own brackets open
 * before it (docs/app/writing/editor-ux.md#EDIT-226): the parenthetical ends
 * there, and the words after it are a Dialogue line under it, with the caret
 * at their start. The spaces either side of it are not kept. Spaces alone
 * after it go, and the `)` is the one at the end
 * (docs/app/writing/editor-ux.md#EDIT-223).
 */
function closedAmongWords(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): Transaction | null {
  if (text !== ")" || from !== to) return null;
  const $at = state.doc.resolve(from);
  const line = $at.parent;
  if ($at.depth !== 1 || line.type.name !== "parenthetical") return null;
  if ($at.parentOffset === line.content.size) return null;
  let before = "";
  let after = "";
  line.forEach((child, offset) => {
    if (!child.isText) return;
    const t = child.text ?? "";
    const cut = Math.max(0, Math.min(t.length, $at.parentOffset - offset));
    before += t.slice(0, cut);
    after += t.slice(cut);
  });
  if (count(before, "(") > count(before, ")")) return null;
  if (!after.trim()) {
    // No words after it: the `)` at the end of the words, the spaces after
    // them gone. Before a comment, it is left as it was.
    if (hasComment(line, $at.parentOffset)) return null;
    return state.tr.delete(from, $at.end()).setMeta(KEY, from);
  }
  const spacesBefore = /[ \t]*$/.exec($at.nodeBefore?.isText ? ($at.nodeBefore.text ?? "") : "");
  const spacesAfter = /^[ \t]*/.exec($at.nodeAfter?.isText ? ($at.nodeAfter.text ?? "") : "");
  const cut = from - (spacesBefore?.[0].length ?? 0);
  const tr = state.tr.delete(cut, from + (spacesAfter?.[0].length ?? 0));
  tr.split(cut, 1, [{ type: state.schema.nodes.dialogue }]);
  tr.setSelection(TextSelection.create(tr.doc, cut + 2)).setMeta(KEY, null);
  return tr.scrollIntoView();
}

/** Does a comment stand in `line` at or after `offset`? */
function hasComment(line: PMNode, offset: number): boolean {
  let found = false;
  line.forEach((child, at) => {
    if (!child.isText && at >= offset && child.type.name === "note") found = true;
  });
  return found;
}

/**
 * What typing `text` at `from`–`to` does here, or null for the usual. `tr` is
 * dispatched; `typed` is typed after it, through the usual typing, at the
 * caret `tr` leaves.
 */
export function parentheticalInput(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): { tr: Transaction; typed?: string } | null {
  const among = closedAmongWords(state, from, to, text);
  if (among) return { tr: among };
  const at = endOfParenthetical(state, from, to);
  if (at === null) return null;
  const line = state.doc.nodeAt(at);
  if (!line) return null;
  const own = words(line);
  // The writer's `)` ends the parenthetical when its words hold no bracket of
  // their own still open.
  if (text === ")" && count(own, "(") <= count(own, ")")) {
    return { tr: state.tr.setMeta(KEY, from) };
  }
  if (KEY.getState(state) !== from) return null;
  const rest = text.replace(/^\s+/, "");
  // Spaces after the bracket wait for the words.
  if (!rest) return { tr: state.tr };
  const after = at + line.nodeSize;
  // A Dialogue line under it already, as when the parenthetical went between
  // two parts of a speech (docs/app/writing/editor-ux.md#EDIT-226): the words
  // go to its start, not to an empty line of their own above it.
  if (state.doc.nodeAt(after)?.type.name === "dialogue") {
    const to = state.tr.setSelection(TextSelection.create(state.doc, after + 1));
    return { tr: to.setMeta(KEY, null).scrollIntoView(), typed: rest };
  }
  const tr = state.tr.insert(after, state.schema.nodes.dialogue.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1)).setMeta(KEY, null);
  return { tr: tr.scrollIntoView(), typed: rest };
}

/** Type `text` at the caret the way a key would: through every handler first. */
function typeAtCaret(view: EditorView, text: string): void {
  const { from, to } = view.state.selection;
  const insert = () => view.state.tr.insertText(text, from, to);
  const handled = view.someProp("handleTextInput", (f) => f(view, from, to, text, insert));
  if (!handled) view.dispatch(insert());
}

/**
 * A slice pasted into a parenthetical, without the brackets the format draws:
 * a `(` it brings to the parenthetical's start, and a `)` it brings to its end
 * that nothing in the words opened. Only words pasted within the one line.
 */
export function pastedIntoParenthetical(slice: Slice, state: EditorState): Slice {
  const { $from, $to } = state.selection;
  if ($from.depth !== 1 || $from.parent.type.name !== "parenthetical") return slice;
  if (!$to.sameParent($from)) return slice;
  let inline = slice.content;
  let depth = 0;
  if (inline.childCount === 1 && inline.firstChild?.isTextblock) {
    if (slice.openStart < 1 || slice.openEnd < 1) return slice;
    inline = inline.firstChild.content;
    depth = 1;
  } else if (slice.openStart !== 0 || slice.openEnd !== 0) {
    return slice;
  }
  let ok = inline.childCount > 0;
  inline.forEach((node) => {
    if (!node.isInline) ok = false;
  });
  if (!ok) return slice;
  const atStart = $from.parentOffset === 0;
  const atEnd = $to.parentOffset === $to.parent.content.size;
  const nodes: PMNode[] = [];
  inline.forEach((node) => nodes.push(node));
  const before = words($from.parent).slice(0, $from.parentOffset);
  const after = words($from.parent).slice($to.parentOffset);
  const trim = (node: PMNode | undefined, cut: (s: string) => string): PMNode | null => {
    if (!node?.isText || !node.text) return node ?? null;
    const left = cut(node.text);
    return left ? node.type.schema.text(left, node.marks) : null;
  };
  let changed = false;
  if (atStart && nodes[0]?.isText && nodes[0].text?.startsWith("(")) {
    const first = trim(nodes[0], (s) => s.slice(1));
    if (first) nodes[0] = first;
    else nodes.shift();
    changed = true;
  }
  const last = nodes[nodes.length - 1];
  if (atEnd && last?.isText && last.text?.endsWith(")")) {
    let all = before + after;
    for (const node of nodes) if (node.isText) all += node.text;
    if (count(all, ")") > count(all, "(")) {
      const cut = trim(last, (s) => s.slice(0, -1));
      if (cut) nodes[nodes.length - 1] = cut;
      else nodes.pop();
      changed = true;
    }
  }
  if (!changed) return slice;
  if (nodes.length === 0) return Slice.empty;
  const content = Fragment.from(nodes);
  if (depth === 0) return new Slice(content, 0, 0);
  const block = slice.content.firstChild;
  if (!block) return slice;
  return new Slice(Fragment.from(block.copy(content)), slice.openStart, slice.openEnd);
}

/** The plugin by itself: tests run it on a bare state. */
export function parentheticalsPlugin(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: KEY,
    state: {
      init: () => null,
      apply(tr, closed) {
        const meta = tr.getMeta(KEY) as number | null | undefined;
        if (meta !== undefined) return meta;
        if (closed === null || tr.docChanged) return null;
        const { selection } = tr;
        return selection.empty && selection.head === closed ? closed : null;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        const input = parentheticalInput(view.state, from, to, text);
        if (!input) return false;
        view.dispatch(input.tr);
        if (input.typed) typeAtCaret(view, input.typed);
        return true;
      },
      transformPasted(slice, view) {
        return pastedIntoParenthetical(slice, view.state);
      },
    },
  });
}

export const Parentheticals = Extension.create({
  name: "parentheticals",

  addProseMirrorPlugins() {
    return [parentheticalsPlugin()];
  },
});
