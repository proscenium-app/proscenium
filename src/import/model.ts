// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parse, serialize, textContent } from "../fountain";
import { HORIZONTAL_RULE } from "../fountain/model";
import type { BlockNode, BlockType, FrontMatter, InlineNode } from "../fountain/model";
import { assertDocumentText } from "../storage/read-limit";
import { ACT, CLOSING, cueLike, ENDING, SCENE } from "./cues";
import {
  frontMatterOf,
  frontRole,
  frontRoles,
  isFrontChoice,
  styleFront,
  type FrontChoice,
  type FrontRole,
} from "./front";
import { styleReading } from "./styles";

export { styleKind } from "./styles";

export const ELEMENTS: { value: BlockType; label: string }[] = [
  { value: "action", label: "Stage Direction" },
  { value: "character", label: "Character" },
  { value: "dialogue", label: "Dialogue" },
  { value: "parenthetical", label: "Parenthetical" },
  { value: "act", label: "Act" },
  { value: "scene", label: "Scene" },
  { value: "sceneHeading", label: "Scene Heading" },
  { value: "lyric", label: "Lyric" },
  { value: "transition", label: "Transition" },
  { value: "centered", label: "Centered" },
  { value: "synopsis", label: "Synopsis" },
  { value: "pageBreak", label: "Page Break" },
  { value: "horizontalRule", label: "Horizontal Line" },
  { value: "boneyard", label: "Omitted Text" },
];
/** Where a source sets a paragraph on its page (docs/app/importing/document-import.md#IMPT-108). */
export interface Layout {
  /** Centred or set to the right; left when absent. */
  align?: "center" | "right";
  /** Where its first line's words start, in inches from the text's left edge. */
  indent?: number;
  /** It begins a new page: a page break, a section's, or Page Break Before. */
  breakBefore?: boolean;
  /** The table cell it sits in, for two speeches set side by side. */
  cell?: { table: number; row: number; column: number };
}
export interface Paragraph {
  content: InlineNode[];
  style: string;
  kind?: BlockType;
  attrs?: Record<string, unknown>;
  uncertainty?: string;
  layout?: Layout;
}
export interface ImportDocument {
  name: string;
  format: string;
  paragraphs: Paragraph[];
  frontMatter: FrontMatter;
  notices: string[];
  /** Fountain is already canonical. Keep its bytes until the writer makes a correction. */
  fountain?: string;
  /**
   * The paragraphs as a script's lines, where the source names no elements:
   * a word processor's layout undone, a cue on a soft line or run into its
   * speech its own line (docs/app/importing/document-import.md#IMPT-108).
   * Only Recognize Script Elements reads them; every word is in `paragraphs`.
   */
  recognized?: Paragraph[];
}
export interface ReviewLine extends Paragraph {
  kind: BlockType;
  /** The opening page it was read for, when it is not a line of the script. */
  front?: FrontRole;
  reason: string;
  review: boolean;
}
export type Reading = "detect" | "directions";
/** An element of the script, or a place on the play's opening pages. */
export type Choice = BlockType | FrontChoice;
export interface Corrections {
  lines: Record<number, Choice>;
  styles: Record<string, Choice>;
}
export const EMPTY_CORRECTIONS: Corrections = { lines: {}, styles: {} };
export const plain = (text: string): InlineNode[] => (text ? [{ type: "text", text }] : []);
export const paragraphText = (p: Paragraph) => textContent(p.content);
/** A source that names its elements itself, and so has no opening pages to read. */
const named = (doc: ImportDocument) => doc.fountain !== undefined || doc.format === "Final Draft";
/**
 * The paragraphs a reading reads: the recognized lines, or under Keep as
 * Stage Directions the source's paragraphs as they are, since splitting one
 * at a cue is a guess (docs/app/importing/document-import.md#IMPT-63).
 */
export const readingParagraphs = (doc: ImportDocument, reading: Reading): Paragraph[] =>
  (reading === "detect" && doc.recognized) || doc.paragraphs;
/** Whether both readings number the same paragraphs, so a line's correction means one paragraph in either. */
export const readingsAlign = (doc: ImportDocument) =>
  !doc.recognized ||
  (doc.recognized.length === doc.paragraphs.length &&
    doc.recognized.every(
      (p, i) => paragraphText(p).trim() === paragraphText(doc.paragraphs[i]).trim(),
    ));
/**
 * The new play's name: the title its title page gives, then its document's
 * own title, then its file's name. A package-form `.pages` arrives as
 * `Name.pages.zip`; its title is `Name`. A title page sets its title in
 * capitals; where the file's name is the same words, they keep its case.
 */
export function documentTitle(doc: ImportDocument): string {
  const file = doc.name.replace(/\.pages\.zip$|\.[^.]+$/i, "");
  if (!named(doc)) {
    const ps = readingParagraphs(doc, "detect");
    const at = frontRoles(ps).indexOf("title");
    const title = at >= 0 ? paragraphText(ps[at]).trim() : "";
    if (title) return title === title.toUpperCase() && file.toUpperCase() === title ? file : title;
  }
  return doc.frontMatter.title || file;
}

const PARENTHESIZED = /^\([\s\S]+\)$/;
const italic = (p: Paragraph | undefined) =>
  !!p &&
  p.content.some((n) => n.type === "text" && n.text.trim()) &&
  p.content.every(
    (n) => n.type !== "text" || !n.text.trim() || !!n.marks?.some((m) => m.type === "em"),
  );
const nudge = (n: number) => Math.round(n * 4) / 4;

/**
 * Where a draft sets its speeches: the indent of the line after each cue, the
 * most common of them, and whether those lines are italic. The indent is
 * unknown where the source does not place its paragraphs, or has fewer than
 * two speeches placed alike.
 */
function speechColumn(ps: Paragraph[]): { indent?: number; italic: boolean } {
  const seen = new Map<number, number>();
  let samples = 0;
  let italics = 0;
  for (let i = 0; i + 1 < ps.length; i++) {
    const next = ps[i + 1];
    const words = paragraphText(next).trim();
    if (!cueLike(paragraphText(ps[i])) || !/\p{Ll}/u.test(words) || PARENTHESIZED.test(words))
      continue;
    samples++;
    if (italic(next)) italics++;
    if (next.layout?.indent === undefined || next.layout.align) continue;
    const at = nudge(next.layout.indent);
    seen.set(at, (seen.get(at) ?? 0) + 1);
  }
  const [indent, count] = [...seen].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0];
  return { indent: count >= 2 ? indent : undefined, italic: italics > samples / 2 };
}

/** Explicit source semantics win; guesses are always labelled. No text is discarded. */
export function reviewLines(
  doc: ImportDocument,
  reading: Reading,
  corrections: Corrections,
): ReviewLine[] {
  const ps = readingParagraphs(doc, reading);
  const detect = reading === "detect";
  const opening = detect && !named(doc) ? frontRoles(ps) : [];
  const column: { indent?: number; italic: boolean } = detect
    ? speechColumn(ps)
    : { italic: false };
  const words = ps.map((p) => paragraphText(p).trim());
  const centres = ps.some((p) => p.layout?.align !== undefined);
  /**
   * A paragraph set apart from the speeches (docs/app/importing/document-import.md#IMPT-109):
   * centred, off their column, or italic where they are not.
   */
  const apart = (i: number) => {
    const at = ps[i]?.layout;
    if (at?.align === "center") return true;
    if (column.indent === undefined || at?.indent === undefined) return false;
    return Math.abs(at.indent - column.indent) >= 0.4 || (!column.italic && italic(ps[i]));
  };
  const cueAt = (i: number) =>
    i + 1 < ps.length &&
    cueLike(words[i]) &&
    (/\p{Ll}/u.test(words[i + 1]) ||
      (ps[i].layout?.align === "center" && ps[i + 1].layout?.align !== "center"));
  const lines: ReviewLine[] = [];
  let previous: BlockType | undefined;
  for (const [index, p] of ps.entries()) {
    const text = words[index];
    const chosen =
      corrections.lines[index] ??
      (Object.prototype.hasOwnProperty.call(corrections.styles, p.style)
        ? corrections.styles[p.style]
        : undefined);
    const front =
      chosen === undefined ? opening[index] : isFrontChoice(chosen) ? frontRole(chosen) : undefined;
    if (front) {
      lines.push({
        ...p,
        kind: "action",
        front,
        reason: chosen
          ? "Your choice"
          : styleFront(p.style)
            ? `Source style: ${p.style}`
            : front === "title" || front === "titlePage"
              ? "Read as the title page"
              : "Read as the Characters page",
        review: !chosen && !styleFront(p.style),
      });
      continue;
    }
    const style = styleReading(p.style);
    let kind = (chosen as BlockType | undefined) ?? p.kind ?? style?.kind;
    let reason = chosen
      ? "Your choice"
      : (p.uncertainty ??
        (p.kind
          ? "From the script"
          : style?.loose
            ? `Read from the style name: ${p.style}`
            : `Source style: ${p.style}`));
    let review = !chosen && (!!p.uncertainty || (!p.kind && !!style?.loose));
    // A play's scene, in a style named for a screenplay's scene heading.
    if (!chosen && kind === "sceneHeading" && SCENE.test(text)) kind = "scene";
    if (!kind) {
      kind = "action";
      reason = "Kept as a stage direction";
      review = true;
      if (detect) {
        const inSpeech = previous === "dialogue" || previous === "parenthetical";
        // Three hyphens or more and nothing else is how a plain-text or
        // Markdown play draws a line across the page
        // (docs/app/importing/document-import.md#IMPT-104).
        if (HORIZONTAL_RULE.test(text)) kind = "horizontalRule";
        else if (SCENE.test(text)) kind = "scene";
        else if (ACT.test(text)) kind = "act";
        else if (/^(?:INT\.?|EXT\.?|INT\.?\/EXT\.?)\s/i.test(text)) kind = "sceneHeading";
        else if (/^(?:CUT TO:|FADE OUT\.|BLACKOUT\.)$/.test(text)) kind = "transition";
        // Centred where the source centres it; where a draft centres
        // nothing, plain text above all, the end of a play, act or scene is
        // centred as every play's form sets it.
        else if (CLOSING.test(text))
          kind =
            p.layout?.align === "center" || (!centres && ENDING.test(text)) ? "centered" : "action";
        else if (/^heading\s*[1-3]$/i.test(p.style)) kind = "scene";
        else if (PARENTHESIZED.test(text)) {
          // After a cue it is the speaker's. After a speech it is the
          // speaker's only if the speech goes on after it.
          if (previous === "character") kind = "parenthetical";
          else if (inSpeech) {
            const next = index + 1;
            const nextKind = ps[next]?.kind ?? styleReading(ps[next]?.style ?? "")?.kind;
            const goesOn =
              next < ps.length &&
              (nextKind
                ? nextKind === "dialogue"
                : !cueAt(next) &&
                  !ACT.test(words[next]) &&
                  !SCENE.test(words[next]) &&
                  !CLOSING.test(words[next]) &&
                  !apart(next));
            kind = goesOn ? "parenthetical" : "action";
          }
        } else if (cueAt(index)) kind = "character";
        else if (previous === "character") kind = "dialogue";
        else if (inSpeech && !/^\s*[[(]/.test(text) && !apart(index)) kind = "dialogue";
        if (kind !== "action") reason = "Recognized from the text";
      }
    }
    lines.push({ ...p, kind, reason, review });
    previous = kind;
  }
  // Two speeches side by side in a table row are spoken at once
  // (docs/app/importing/document-import.md#IMPT-110).
  const rows = new Map<string, Map<number, number>>();
  lines.forEach((line, i) => {
    const cell = line.layout?.cell;
    if (!cell || line.front) return;
    const key = `${cell.table}:${cell.row}`;
    const columns = rows.get(key) ?? new Map<number, number>();
    if (!columns.has(cell.column)) columns.set(cell.column, i);
    rows.set(key, columns);
  });
  for (const columns of rows.values()) {
    if (columns.size !== 2) continue;
    const [a, b] = [...columns.entries()].sort((x, y) => x[0] - y[0]).map(([, i]) => i);
    if (lines[a].kind === "character" && lines[b].kind === "character")
      lines[b] = { ...lines[b], attrs: { ...lines[b].attrs, dual: true } };
  }
  return lines;
}

export function makeScript(
  doc: ImportDocument,
  title: string,
  reading: Reading,
  corrections: Corrections,
): string {
  if (
    doc.fountain !== undefined &&
    title === documentTitle(doc) &&
    reading === "detect" &&
    !Object.keys(corrections.lines).length &&
    !Object.keys(corrections.styles).length
  )
    return doc.fountain;
  const all = reviewLines(doc, reading, corrections);
  // The opening pages' lines fill the title page; the rest is the script.
  const lines = all.filter((l) => !l.front);
  const content: BlockNode[] = lines.map((p, index) => {
    if (
      (p.kind === "dialogue" || p.kind === "parenthetical") &&
      !["character", "dialogue", "parenthetical"].includes(lines[index - 1]?.kind ?? "")
    ) {
      throw new Error(
        `Paragraph ${all.indexOf(p) + 1} is ${p.kind === "dialogue" ? "Dialogue" : "a Parenthetical"} without a character cue. Set its speaker’s paragraph to Character, or use Stage Direction for this paragraph.`,
      );
    }
    let nodes = p.content;
    // The canonical serializer supplies the outer parentheses itself.
    if (p.kind === "parenthetical" && /^\([\s\S]*\)$/.test(paragraphText(p))) {
      nodes = p.content.map((n) => ({ ...n }));
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (first?.type === "text") first.text = first.text.slice(1);
      if (last?.type === "text") last.text = last.text.slice(0, -1);
    }
    return { type: p.kind, content: nodes, attrs: p.attrs };
  });
  // A speech's second paragraph follows a cue with no name, which is how the
  // script keeps a paragraph break in one speech
  // (docs/engineering/fountain-model.md#EDIT-217).
  for (let i = content.length - 1; i > 0; i--)
    if (content[i].type === "dialogue" && content[i - 1].type === "dialogue")
      content.splice(i, 0, { type: "character", content: [] });
  const opening = frontMatterOf(
    all.filter((l) => l.front).map((l) => ({ front: l.front, text: paragraphText(l).trim() })),
  );
  // The title page keeps its title as the draft set it, in capitals or not,
  // when the play's name is the same words.
  const same = opening.title?.toLocaleUpperCase() === title.toLocaleUpperCase();
  const result = serialize({
    frontMatter: { ...doc.frontMatter, ...opening, title: same ? opening.title! : title },
    doc: { type: "doc", content },
  });
  assertDocumentText(result);
  return result;
}

export function fountainDocument(name: string, text: string): ImportDocument {
  const parsed = parse(text);
  return {
    name,
    format: "Fountain",
    frontMatter: parsed.frontMatter,
    fountain: text,
    notices: [],
    paragraphs: parsed.doc.content.map((p) => ({
      kind: p.type,
      style: p.type,
      content: p.content ?? [],
      attrs: p.attrs,
    })),
  };
}
