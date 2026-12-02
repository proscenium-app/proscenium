// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Change Case (docs/app/writing/editor-ux.md#EDIT-221): the selection, or with
 * none the caret's line, in sentence case, then lower case, then capitals,
 * a press at a time. Script › Change Case and ⇧F3 run it, in the script and in
 * a document.
 *
 * A script that came in from elsewhere often holds speeches typed in
 * capitals, and so did a line Tab took through Character before
 * docs/app/writing/editor-ux.md#EDIT-220. Retyping a speech to put it back in
 * lower case is the work this saves. So the first press on capitals gives
 * sentence case, which is what a speech is written in, and the presses after
 * it go round the other two:
 *
 *  - all capitals (or no letter at all) → sentence case;
 *  - all lower case → capitals;
 *  - anything else → lower case.
 *
 * Sentence case begins each sentence with a capital, and with `english`, `I`.
 * What else a line knows (that a parenthetical begins in lower case, how the
 * cast writes its names, that a cue stays in capitals) is its editor's to say,
 * through a `CaseScheme`: the script's is src/editor/script-case.ts. A comment
 * or a field in a line is neither read nor changed. The change is one undo
 * step, and the selection stays on the same words, so the next press goes on
 * round.
 */
import { type Editor, Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { announce } from "./announce";
import { ONE_PRESS_MS } from "./format-input";

export type Case = "sentence" | "lower" | "upper";

/** What each case is called, as the change is announced. */
export const CASE_NAMES: Readonly<Record<Case, string>> = {
  sentence: "Sentence case",
  lower: "Lower case",
  upper: "Capitals",
};

const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;
const UPPER = /\p{Lu}/u;
const WORD = /[\p{L}\p{M}\p{N}]/u;

/** The case the next press gives `text`. */
export function nextCase(text: string): Case {
  if (!LOWER.test(text)) return "sentence";
  if (!UPPER.test(text)) return "upper";
  return "lower";
}

/** A name in the case a cast writes it in: a name in capitals, each word with a capital. */
export function titleCase(name: string): string {
  return name
    .toLowerCase()
    .split(/(\s+)/)
    .map((word) =>
      word
        // The word's first letter, and the letter after a hyphen (Jean-Luc)
        // or after one letter and an apostrophe (O'Brien, D'Arcy).
        .replace(/^(\P{L}*)(\p{L})/u, (_, pre: string, l: string) => pre + l.toUpperCase())
        .replace(/(-\p{L})/gu, (m) => m.toUpperCase())
        .replace(/^(\p{L}['’])(\p{L})/u, (_, pre: string, l: string) => pre + l.toUpperCase()),
    )
    .join("");
}

/** Is this word, in lower case, an ordinary word of the language rather than a name? */
export type OrdinaryWordTest = (word: string) => boolean;

/** How a line's letters are put in sentence case. */
export interface SentenceRules {
  /** Does the line begin a sentence? A script's parenthetical does not. */
  start: boolean;
  /** Is a new line in it (a Shift+Return) a new sentence, as in a lyric? */
  linesStart?: boolean;
  /** `I`, and `I'm`, `I'll`, `I've`, `I'd`: a text in English. */
  english?: boolean;
  /** Each name the line knows, as it writes it, by its words in capitals. */
  names?: ReadonlyMap<string, string>;
  /** A one-word name that is an ordinary word too is the word (Will, Rose). */
  ordinary?: OrdinaryWordTest | null;
}

/**
 * `chars`, a line's own text a code point at a time, in sentence case: one
 * string for each code point, so a piece of the line keeps its place in it.
 */
export function sentenceChars(chars: readonly string[], rules: SentenceRules): string[] {
  const out = chars.map((c) => c.toLowerCase());
  let pending = rules.start;
  let ended = false;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (LETTER.test(c)) {
      if (pending) out[i] = c.toUpperCase();
      pending = false;
      ended = false;
    } else if (/\p{N}/u.test(c)) {
      pending = false;
      ended = false;
    } else if (c === "\n") {
      if (ended || rules.linesStart) pending = true;
      ended = false;
    } else if (/\s/u.test(c)) {
      if (ended) pending = true;
      ended = false;
    } else if (c === "!" || c === "?") {
      ended = true;
    } else if (c === ".") {
      // Three dots trail off, and the speech goes on in lower case.
      ended = chars[i - 1] !== "." && chars[i + 1] !== ".";
    } else if (c === "…") {
      ended = false;
    }
    // Anything else, a quote or a bracket, stands between a sentence's end
    // and the next one's first letter without changing either.
  }
  if (rules.english) {
    for (let i = 0; i < chars.length; i++) {
      if (out[i] !== "i" || (i > 0 && WORD.test(chars[i - 1]!))) continue;
      const rest = chars
        .slice(i + 1, i + 4)
        .join("")
        .toLowerCase();
      const after = /^['’](?:m|ll|ve|d)/.exec(rest)?.[0].length ?? 0;
      const next = chars[i + 1 + after];
      if (next === undefined || !WORD.test(next)) out[i] = "I";
    }
  }
  if (rules.names?.size) nameChars(chars, out, rules.names, rules.ordinary ?? null);
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each name in the line, written as `names` writes it. */
function nameChars(
  chars: readonly string[],
  out: string[],
  names: ReadonlyMap<string, string>,
  ordinary: OrdinaryWordTest | null,
): void {
  // The line as one string, with the code point each of its offsets is in.
  const line = chars.join("");
  const charAt: number[] = [];
  chars.forEach((c, i) => {
    for (let k = 0; k < c.length; k++) charAt.push(i);
  });
  for (const [upper, written] of names) {
    const words = upper.split(" ");
    const writtenWords = written.split(/\s+/);
    if (writtenWords.length !== words.length) continue;
    const find = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}])${words.map(escape).join("\\s+")}(?![\\p{L}\\p{M}\\p{N}])`,
      "giu",
    );
    for (const hit of line.matchAll(find)) {
      // The words of the name where they stand in the line.
      let at = hit.index ?? 0;
      let w = 0;
      for (const part of hit[0].split(/(\s+)/)) {
        if (!part || /^\s+$/u.test(part)) {
          at += part.length;
          continue;
        }
        const form = [...writtenWords[w++]!];
        const typed = [...part];
        // A word of the language as well as a name: the word, as the
        // sentence has it. With no dictionary to ask, the name.
        if (ordinary?.(part.toLowerCase()) !== true && form.length === typed.length) {
          let offset = at;
          for (let k = 0; k < typed.length; k++) {
            const i = charAt[offset]!;
            if (UPPER.test(form[k]!)) out[i] = chars[i]!.toUpperCase();
            else if (LOWER.test(form[k]!)) out[i] = chars[i]!.toLowerCase();
            offset += typed[k]!.length;
          }
        }
        at += part.length;
      }
    }
  }
}

/** The new letters of `chars` in `to`, a code point at a time. */
export function caseChars(chars: readonly string[], to: Case, rules: SentenceRules): string[] {
  if (to === "upper") return chars.map((c) => c.toUpperCase());
  if (to === "lower") return chars.map((c) => c.toLowerCase());
  return sentenceChars(chars, rules);
}

/**
 * What a line is to Change Case: the rules its sentence case follows, or
 * `capitals`, a line its editor keeps in capitals and the command leaves
 * alone (a script's cue).
 */
export type LineCase = SentenceRules | "capitals";

/** How an editor's lines take Change Case. */
export interface CaseScheme {
  /** For one press on `state`: what each line is. */
  lines(state: EditorState): (line: PMNode) => LineCase;
  /** Marks the changed letters no longer carry (the script's `capsFrom`). */
  dropMarks?: readonly string[];
  /** What is said when the reach holds only lines kept in capitals. */
  capitalsSaid?: string;
}

/** A document's lines: each begins a sentence. */
export const PLAIN_CASE: CaseScheme = { lines: () => () => ({ start: true }) };

/** What stands in a line for a new line within it. */
const BREAKS = new Set(["lineBreak", "hardBreak"]);

/** A line the command changes, and the part of it that it changes. */
interface Span {
  line: PMNode;
  /** Where the line's text begins. */
  start: number;
  from: number;
  to: number;
}

/** The lines and parts of lines the command reaches: the selection, or the caret's line. */
function spansOf(state: EditorState): Span[] {
  const { from, to, empty, $from } = state.selection;
  const spans: Span[] = [];
  if (empty) {
    for (let d = $from.depth; d >= 0; d--) {
      const line = $from.node(d);
      if (!line.isTextblock) continue;
      const start = $from.start(d);
      spans.push({ line, start, from: start, to: start + line.content.size });
      break;
    }
    return spans;
  }
  state.doc.nodesBetween(from, to, (line, pos) => {
    if (!line.isTextblock) return true;
    const start = pos + 1;
    const a = Math.max(from, start);
    const b = Math.min(to, start + line.content.size);
    if (b > a) spans.push({ line, start, from: a, to: b });
    return false;
  });
  return spans;
}

/** A line's own text, a code point at a time, each with where it stands. */
function charsOf(line: PMNode, start: number): { chars: string[]; at: number[] } {
  const chars: string[] = [];
  const at: number[] = [];
  line.forEach((child, offset) => {
    let pos = start + offset;
    if (child.isText) {
      for (const c of child.text!) {
        chars.push(c);
        at.push(pos);
        pos += c.length;
      }
    } else if (BREAKS.has(child.type.name)) {
      chars.push("\n");
      at.push(pos);
    }
    // A comment, or a page's field: neither read nor changed.
  });
  return { chars, at };
}

export interface ChangeCaseOptions {
  /** The case to give; with none, the next one round (`nextCase`). */
  to?: Case;
  /** The text is in English: `I` is a capital. */
  english?: boolean;
}

/** Why a press changed nothing. */
export type Unchanged = "capitals" | "nothing";

/** The change one press makes, and the case it gives; or why it makes none. */
export function changeCaseTr(
  state: EditorState,
  scheme: CaseScheme,
  options: ChangeCaseOptions = {},
): { tr: Transaction; to: Case } | { tr: null; why: Unchanged } {
  const lineCase = scheme.lines(state);
  const all = spansOf(state).map((span) => ({ span, rules: lineCase(span.line) }));
  const spans = all.filter(
    (s): s is { span: Span; rules: SentenceRules } => s.rules !== "capitals",
  );
  if (!spans.length) return { tr: null, why: all.length ? "capitals" : "nothing" };

  const lines = spans.map((s) => ({ ...s, ...charsOf(s.span.line, s.span.start) }));
  const reached = lines
    .map(({ span, chars, at }) =>
      chars.filter((_, i) => at[i]! >= span.from && at[i]! < span.to).join(""),
    )
    .join("\n");
  if (!LETTER.test(reached)) return { tr: null, why: "nothing" };
  const to = options.to ?? nextCase(reached);

  const tr = state.tr;
  const drop = (scheme.dropMarks ?? [])
    .map((name) => state.schema.marks[name])
    .filter((type) => type !== undefined);
  let sameLength = true;
  for (const { span, rules, chars, at } of lines) {
    const out = caseChars(chars, to, { english: options.english, ...rules });
    // Each text piece of the line, where the reach covers it.
    span.line.forEach((child, offset) => {
      if (!child.isText) return;
      const pieceFrom = span.start + offset;
      const from = Math.max(pieceFrom, span.from);
      const end = Math.min(pieceFrom + child.text!.length, span.to);
      if (end <= from) return;
      let now = "";
      let was = "";
      for (let i = 0; i < chars.length; i++) {
        if (at[i]! < from || at[i]! >= end || chars[i] === "\n") continue;
        was += chars[i];
        now += out[i];
      }
      if (now === was) return;
      if (now.length !== was.length) sameLength = false;
      const marks = drop.reduce((set, type) => type.removeFromSet(set), child.marks);
      tr.replaceWith(tr.mapping.map(from), tr.mapping.map(end, -1), state.schema.text(now, marks));
    });
  }
  if (!tr.docChanged) return { tr: null, why: "nothing" };
  // The same words stay selected, so the next press goes on round.
  const { anchor, head, empty } = state.selection;
  const keep = (pos: number, side: number) => (sameLength ? pos : tr.mapping.map(pos, side));
  const back = anchor > head;
  tr.setSelection(
    empty
      ? TextSelection.create(tr.doc, keep(head, -1))
      : TextSelection.create(tr.doc, keep(anchor, back ? 1 : -1), keep(head, back ? -1 : 1)),
  );
  return { tr: closeHistory(tr), to };
}

/** The way a press reached an editor: its own key, or the menu's item. */
export type PressWay = "key" | "menu";

const lastPress = new WeakMap<object, { way: PressWay; at: number }>();

/**
 * Whether a press of Change Case is one of its own, to run: not when the
 * other way ran it on the same editor a moment ago, one press that reached the
 * editor twice (an iPad's menu takes a chord and the page may hear it too, as
 * src/ui/format-input.ts found for ⌘B). Two presses the same way are two.
 */
export function pressOnce(editor: object, way: PressWay, now = performance.now()): boolean {
  const last = lastPress.get(editor);
  if (last && last.way !== way && now - last.at < ONE_PRESS_MS) {
    lastPress.delete(editor);
    return false;
  }
  lastPress.set(editor, { way, at: now });
  return true;
}

export interface ChangeCaseExtensionOptions {
  scheme: CaseScheme;
}

/** The scheme an editor's Change Case follows, if the editor has it. */
function schemeOf(editor: Editor): CaseScheme | null {
  const ext = editor.extensionManager.extensions.find((e) => e.name === "changeCase");
  return (ext?.options as ChangeCaseExtensionOptions | undefined)?.scheme ?? null;
}

/**
 * One press of Change Case on `editor`, the way it came: the change, and
 * what it was, said. False when the editor has no Change Case, or the press
 * already ran by the other way.
 */
export function runChangeCase(editor: Editor, way: PressWay, to?: Case): boolean {
  const scheme = schemeOf(editor);
  if (!scheme || !editor.isEditable) return false;
  if (!pressOnce(editor, way)) return true;
  const english = (editor.storage as unknown as Record<string, { english?: boolean }>).changeCase
    ?.english;
  const result = changeCaseTr(editor.state, scheme, { to, english: english ?? true });
  if (!result.tr) {
    announce(
      result.why === "capitals"
        ? (scheme.capitalsSaid ?? "These lines stay in capitals")
        : "No letters to change",
    );
    return true;
  }
  editor.view.dispatch(result.tr.scrollIntoView());
  announce(CASE_NAMES[result.to]);
  return true;
}

/**
 * ⇧F3, the key word processors give changing case, and the scheme the
 * editor's lines follow. `english` in its storage says whether `I` is a
 * capital: the script sets it from the play's language.
 */
export const ChangeCase = Extension.create<ChangeCaseExtensionOptions>({
  name: "changeCase",

  addOptions() {
    return { scheme: PLAIN_CASE };
  },

  addStorage() {
    return { english: true };
  },

  addKeyboardShortcuts() {
    return { "Shift-F3": () => runChangeCase(this.editor, "key") };
  },
});
