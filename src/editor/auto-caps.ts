// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Auto-caps (docs/app/writing/editor-ux.md#EDIT-D111): character cues and act/scene/
 * transition headings uppercase as you type. Implemented as an
 * `appendTransaction` plugin so the uppercasing joins the SAME undo step as the
 * keystroke (⌘Z reverts both at once).
 *
 * Two guards from the design critique:
 *  - a `forced` character keeps its case. The plugin reads the whole document
 *    on every change, so the attribute is all that stands between a keystroke
 *    in one speech and every cue in the script. Typing `@` sets it
 *    (input-rules.ts, breaks.ts), and so does reading a cue that already holds
 *    lower case (bridge.ts, docs/app/writing/editor-ux.md#EDIT-176).
 *  - the uppercasing is STRUCTURAL: it skips `note` subtrees, so an inline
 *    `[[ note ]]` inside a cue is never capitalized (critique M7).
 *
 * A line only passing through capitals keeps its letters
 * (docs/app/writing/editor-ux.md#EDIT-220). Tab steps a line from Action
 * through Character to Dialogue, and as a Character its letters were put in
 * capitals for good: a stage direction set to Dialogue that way came out a
 * speech in capitals. So the capitals made of a line that became a cue or a
 * heading carry the letters they replaced (`capsFrom`, schema.ts), and the
 * line that leaves capitals has them back, in the same undo step as the
 * change that took it out. Letters typed into a cue were never on the page in
 * lower case, and are not given back.
 */
import { Extension } from "@tiptap/core";
import type { Mark, MarkType, Node as PMNode } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";

const CAPS_TYPES = new Set(["character", "act", "scene", "transition"]);

/** Does auto-caps keep this line in capitals: a cue that is not `forced`, or a heading? */
export function keptInCapitals(line: PMNode): boolean {
  if (!CAPS_TYPES.has(line.type.name)) return false;
  return !(line.type.name === "character" && line.attrs.forced);
}

/**
 * Each stretch of `text` that upper-cases to something else, as its offset
 * and its letters. Read a code point at a time, so a letter outside the basic
 * plane is never split.
 */
export function lowerStretches(text: string): [start: number, letters: string][] {
  const stretches: [number, string][] = [];
  let start = -1;
  let at = 0;
  for (const letter of text) {
    const changes = letter.toUpperCase() !== letter;
    if (changes && start < 0) start = at;
    if (!changes && start >= 0) {
      stretches.push([start, text.slice(start, at)]);
      start = -1;
    }
    at += letter.length;
  }
  if (start >= 0) stretches.push([start, text.slice(start)]);
  return stretches;
}

/**
 * On unless the writer turns it off (Settings › Writing, docs/app/writing/editor-ux.md#EDIT-54):
 * off, nothing is put in capitals as it is typed, and names in the directions
 * neither (names-in-directions.ts is told the same).
 */
export const autoCapsKey = new PluginKey<{ on: boolean }>("autoCaps");

/** Where the changes since `before` came from: each position of the page now, as it was. */
function mappingBack(transactions: readonly Transaction[]): Mapping {
  const forward = new Mapping();
  for (const tr of transactions) forward.appendMapping(tr.mapping);
  return forward.invert();
}

/** The line a position on the page now stood in before the changes, if it stood in one. */
function lineBefore(back: Mapping, before: PMNode, pos: number): PMNode | null {
  const at = back.map(pos, -1);
  if (at < 0 || at > before.content.size) return null;
  const parent = before.resolve(at).parent;
  return parent.isTextblock ? parent : null;
}

/** A run of text in one line under one `capsFrom`, piece by piece as the page holds it. */
interface CapsRun {
  from: number;
  to: number;
  text: string;
  mark: Mark;
  pieces: { from: number; text: string; marks: readonly Mark[] }[];
}

/** Each run of a line's own text under one `capsFrom`; `start` is where its text begins. */
function capsRuns(line: PMNode, start: number, type: MarkType): CapsRun[] {
  const runs: CapsRun[] = [];
  let open: CapsRun | null = null;
  line.forEach((child, offset) => {
    const at = start + offset;
    const mark = child.isText ? type.isInSet(child.marks) : undefined;
    if (!mark || !child.text) {
      open = null;
      return;
    }
    const piece = { from: at, text: child.text, marks: child.marks };
    if (open && open.to === at && open.mark.eq(mark)) {
      open.to = at + child.text.length;
      open.text += child.text;
      open.pieces.push(piece);
      return;
    }
    open = { from: at, to: at + child.text.length, text: child.text, mark, pieces: [piece] };
    runs.push(open);
  });
  return runs;
}

/**
 * The letters given back to each line that has left capitals, in `tr`. A run
 * whose capitals are still the ones made of its letters has its letters
 * back; one the writer changed since, or one that came into the line some
 * other way (dragged out of a cue), keeps what it shows and forgets the
 * letters. Returns whether every change kept its length.
 */
function giveBack(
  tr: Transaction,
  back: Mapping,
  before: PMNode,
  after: EditorState,
  type: MarkType,
): boolean {
  let sameLength = true;
  after.doc.descendants((line, pos) => {
    if (!line.isTextblock) return true;
    if (CAPS_TYPES.has(line.type.name)) return false;
    for (const run of capsRuns(line, pos + 1, type)) {
      const was = String(run.mark.attrs.was ?? "");
      const left = lineBefore(back, before, run.from);
      const from = tr.mapping.map(run.from);
      const to = tr.mapping.map(run.to, -1);
      if (!was || run.text !== was.toUpperCase() || !left || !CAPS_TYPES.has(left.type.name)) {
        tr.removeMark(from, to, type);
        continue;
      }
      if (was.length !== run.text.length) {
        // A letter that upper-cased to two (ß → SS): the run whole, in the
        // marks of its first piece.
        tr.replaceWith(from, to, after.schema.text(was, type.removeFromSet(run.pieces[0]!.marks)));
        sameLength = false;
        continue;
      }
      let k = 0;
      for (const piece of run.pieces) {
        const at = tr.mapping.map(piece.from);
        const letters = was.slice(k, k + piece.text.length);
        k += piece.text.length;
        tr.replaceWith(
          at,
          at + piece.text.length,
          after.schema.text(letters, type.removeFromSet(piece.marks)),
        );
      }
    }
    return false;
  });
  return sameLength;
}

/** The plugin by itself: it needs a document and no editor, so tests run it bare. */
export function autoCapsPlugin(on = true): Plugin {
  return new Plugin({
    key: autoCapsKey,
    state: {
      init: () => ({ on }),
      apply: (tr, prev) => {
        const next = tr.getMeta(autoCapsKey) as { on: boolean } | undefined;
        return next ? { on: next.on } : prev;
      },
    },
    appendTransaction(transactions, oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const capsFrom = newState.schema.marks.capsFrom;
      const back = mappingBack(transactions);
      const tr = newState.tr;
      // Every change keeps its length unless a letter changes into two.
      let sameLength = capsFrom ? giveBack(tr, back, oldState.doc, newState, capsFrom) : true;

      if (autoCapsKey.getState(newState)?.on) {
        newState.doc.descendants((node, pos) => {
          if (!node.isTextblock || !keptInCapitals(node)) return;
          node.descendants((child, offset) => {
            if (child.type.name === "note") return false; // never enter a note
            if (child.isText && child.text) {
              // Only the letters that change, each stretch of them alone: the
              // whole run replaced took the caret inside it to its end, and in a
              // heading typed into from its start, "Kept" came out as "KE",
              // the heading, then "PT" (docs/app/writing/editor-ux.md#EDIT-201).
              for (const [start, lower] of lowerStretches(child.text)) {
                const at = pos + 1 + offset + start;
                // Letters that stood in a line out of capitals before this
                // change (a line set to Character) are the writer's, and
                // the line that leaves capitals has them back
                // (docs/app/writing/editor-ux.md#EDIT-220). Letters typed
                // into the cue never were.
                const was = lineBefore(back, oldState.doc, at);
                const marks =
                  capsFrom && was && !keptInCapitals(was)
                    ? capsFrom.create({ was: lower }).addToSet(child.marks)
                    : child.marks;
                // Marks preserved. A letter can upper-case to two (ß → SS), and
                // everything after it has then moved: each stretch is found
                // through what this transaction has already done. Taken as
                // standing still, the next heading in the script was replaced
                // one place off, across its own end, and came out a stage
                // direction (docs/app/writing/editor-ux.md#EDIT-178).
                const from = tr.mapping.map(at);
                const up = lower.toUpperCase();
                if (up.length !== lower.length) sameLength = false;
                tr.replaceWith(from, from + lower.length, newState.schema.text(up, marks));
              }
            }
            return true;
          });
        });
      }

      if (!tr.docChanged) return null;
      // The caret stays where it was in its line: a stretch replaced around it
      // took it to the stretch's end, so a line Tab took into capitals left
      // the caret further along than the writer put it.
      const sel = newState.selection;
      if (sameLength && sel instanceof TextSelection) {
        tr.setSelection(TextSelection.create(tr.doc, sel.anchor, sel.head));
      }
      return tr;
    },
  });
}

export const AutoCaps = Extension.create({
  name: "autoCaps",

  addProseMirrorPlugins() {
    return [autoCapsPlugin()];
  },

  addCommands() {
    return {
      setAutoCaps:
        (on: boolean) =>
        ({ tr, state, dispatch }) => {
          // A command dispatches whether or not it changes anything: only a
          // change of the switch is a transaction.
          if (autoCapsKey.getState(state)?.on === on) return false;
          if (dispatch) tr.setMeta(autoCapsKey, { on });
          return true;
        },
    };
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    autoCaps: {
      /** Capitals as they are typed, on or off (Settings › Writing). */
      setAutoCaps: (on: boolean) => ReturnType;
    };
  }
}
