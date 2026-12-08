// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A word processor's paragraphs as a play's lines
 * (docs/app/importing/document-import.md#IMPT-108). Writers lay a play out in
 * Word with whatever moves the words: tabs and spaces to push a cue across,
 * Shift-Return between a cue and its speech, an empty soft line between
 * speeches, a speaker's name run into the speech. This pass undoes only that
 * layout, before the review reads the lines, and only in paragraphs the
 * source gave no script style:
 *
 * - Tabs and spaces before and after a paragraph's words are layout. They go,
 *   and where the source said nothing else about the paragraph's position
 *   they say how far in its words start.
 * - A soft line with nothing on it parts two paragraphs.
 * - A paragraph whose first line is a cue, a heading or a Characters page's
 *   heading, then a soft return, is that line and the rest; a cue's next line
 *   in parentheses is its own line too.
 * - `SHERIFF. It’s just the same.`: a speaker's name, a full stop, colon or
 *   tab, and the speech, where the draft sets speeches that way for two
 *   speakers at least, each twice or more, and does not set its cues on
 *   lines of their own.
 *   A Characters page's entries are not speeches, and keep their names.
 *
 * Every word stays; only the whitespace and the separator after a name run
 * into its speech are layout.
 */
import { textContent } from "../fountain";
import type { InlineNode } from "../fountain/model";
import { ACT, CAST_HEADING, CLOSING, cueLike, inlineCue, SCENE } from "./cues";
import { frontRoles } from "./front";
import type { Paragraph } from "./model";
import { styleReading } from "./styles";

const POINTS_PER_SPACE = 0.1;
const TAB = 0.5;

/** The nodes between two offsets of a paragraph's words, with their marks. */
function slice(content: InlineNode[], from: number, to = Number.POSITIVE_INFINITY): InlineNode[] {
  const out: InlineNode[] = [];
  let at = 0;
  for (const n of content) {
    const length = n.type === "text" ? n.text.length : 0;
    const a = Math.max(from, at);
    const b = Math.min(to, at + length);
    if (n.type === "text") {
      if (b > a) out.push({ ...n, text: n.text.slice(a - at, b - at) });
    } else if (at >= from && at < to) out.push(n);
    at += length;
  }
  return out;
}

/** A paragraph's words without the whitespace around them, and how much led them. */
function trimmed(content: InlineNode[]): { content: InlineNode[]; lead: string } {
  const text = textContent(content);
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text)![0];
  return { content: slice(content, lead.length, text.length - trail.length), lead };
}

const unstyled = (p: Paragraph) => !p.kind && !styleReading(p.style);
const piece = (p: Paragraph, content: InlineNode[], first: boolean): Paragraph => ({
  ...p,
  content,
  ...(p.layout && !first ? { layout: { ...p.layout, breakBefore: undefined } } : {}),
});

/** A line that stands alone in a play: a cue, a heading, a Characters page's heading. */
const standsAlone = (line: string) =>
  cueLike(line) ||
  ACT.test(line) ||
  SCENE.test(line) ||
  CLOSING.test(line) ||
  CAST_HEADING.test(line);

/** Split at soft lines that are paragraphs to the eye, and at a cue's own line. */
function splitLines(p: Paragraph): Paragraph[] {
  const text = textContent(p.content);
  if (!unstyled(p) || !text.includes("\n")) return [p];
  const out: Paragraph[] = [];
  // An empty soft line parts paragraphs.
  let start = 0;
  const blocks: [number, number][] = [];
  for (const m of text.matchAll(/\n[ \t]*\n\s*/g)) {
    const at = m.index ?? 0;
    blocks.push([start, at]);
    start = at + m[0].length;
  }
  blocks.push([start, text.length]);
  for (const [from, to] of blocks) {
    let at = from;
    const first = text.indexOf("\n", at);
    const line = first >= 0 && first < to ? text.slice(at, first).trim() : "";
    if (line && standsAlone(line) && /\p{Ll}/u.test(text.slice(first + 1, to))) {
      out.push(piece(p, slice(p.content, at, first), !out.length));
      at = first + 1;
      // A cue's next line in parentheses, before its speech.
      const second = text.indexOf("\n", at);
      if (
        cueLike(line) &&
        second >= 0 &&
        second < to &&
        /^\([^()]*\)$/.test(text.slice(at, second).trim()) &&
        /\p{Ll}/u.test(text.slice(second + 1, to))
      ) {
        out.push(piece(p, slice(p.content, at, second), false));
        at = second + 1;
      }
    }
    out.push(piece(p, slice(p.content, at, to), !out.length));
  }
  return out;
}

/** The speeches a draft sets with their speakers' names first, as cue and speech. */
function splitInlineCues(ps: Paragraph[]): Paragraph[] {
  const front = frontRoles(ps);
  const words = ps.map((p) => textContent(p.content).trim());
  // A draft that already sets cues on their own lines does not run them in.
  let ownLines = 0;
  for (let i = 0; i + 1 < ps.length; i++)
    if (!front[i] && cueLike(words[i]) && /\p{Ll}/u.test(words[i + 1])) ownLines++;
  if (ownLines >= 3) return ps;
  const found = ps.map((p, i) => (unstyled(p) && !front[i] ? inlineCue(words[i]) : null));
  const names = new Map<string, number>();
  for (const f of found) if (f) names.set(f.name, (names.get(f.name) ?? 0) + 1);
  // A scene is two people at least, each speaking more than once; notes
  // that name a character or two before a colon are not one.
  if ([...names.values()].filter((c) => c > 1).length < 2) return ps;
  return ps.flatMap((p, i) => {
    const f = found[i];
    if (!f) return [p];
    const text = textContent(p.content);
    const lead = text.length - text.trimStart().length;
    const speechAt = text.length - f.speech.length;
    return [
      piece(p, slice(p.content, lead, lead + f.name.length), true),
      piece(p, slice(p.content, speechAt), false),
    ];
  });
}

/** Paragraphs as a play's lines, in order, every word kept. */
export function shapeParagraphs(ps: Paragraph[]): Paragraph[] {
  // Leading whitespace says where a paragraph starts only where nothing else does.
  const placed = ps.some((p) => p.layout?.indent !== undefined);
  const indented = !placed && ps.some((p) => /^[ \t]/.test(textContent(p.content)));
  const lines = ps.flatMap(splitLines).map((p) => {
    const spaced = /^\s|\s$/.test(textContent(p.content));
    const { content, lead } = spaced ? trimmed(p.content) : { content: p.content, lead: "" };
    const next = spaced ? { ...p, content } : p;
    if (!indented || p.layout?.indent !== undefined) return next;
    let indent = 0;
    for (const c of lead)
      indent = c === "\t" ? (Math.floor(indent / TAB + 1e-9) + 1) * TAB : indent + POINTS_PER_SPACE;
    return { ...next, layout: { ...p.layout, indent } };
  });
  return splitInlineCues(lines);
}
