// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How faithfully an import reads a draft whose intent is known
 * (docs/app/importing/document-import.md#IMPT-105): each thing the writer
 * typed, held against where the import puts it. A script element is matched
 * to the paragraph of the created script that holds its words; a title-page or
 * Characters-page field to the play's title page; an omission to nowhere.
 *
 * It reads the script back through the parser, so what it measures is what
 * the writer gets: the words, each element, and the title page as the play
 * holds them, not the review's intermediate reading.
 */
import { parse, textContent } from "../fountain";
import type { FrontMatter } from "../fountain/model";
import { documentTitle, EMPTY_CORRECTIONS, makeScript } from "./model";
import { readDocument } from "./read";

export interface Expected {
  as: string;
  text: string;
  description?: string;
  dual?: boolean;
}
export interface Miss {
  expected: Expected;
  got: string;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const FIELDS = [
  "title",
  "subtitle",
  "authors",
  "contact",
  "draftDate",
  "source",
  "characters",
  "time",
  "place",
  "setting",
  "productionNotes",
] as const;

/** Where the play keeps a piece of text from its title page, by field. */
function inFront(fm: FrontMatter, text: string): string[] {
  const t = norm(text);
  const found: string[] = [];
  for (const field of FIELDS) {
    const value = fm[field];
    const values =
      field === "characters"
        ? (fm.characters ?? []).map((c) => c.name)
        : Array.isArray(value)
          ? (value as string[])
          : typeof value === "string"
            ? value.split("\n")
            : [];
    if (values.some((v) => norm(v) === t || (field === "productionNotes" && norm(v).includes(t))))
      found.push(field);
  }
  return found;
}

/** Every expectation the import misses, in the order the writer typed them. */
export function measure(name: string, bytes: Uint8Array, expected: Expected[]): Miss[] {
  const doc = readDocument(name, bytes);
  const out = parse(makeScript(doc, documentTitle(doc), "detect", EMPTY_CORRECTIONS));
  // A speech's paragraphs are one dialogue block parted by an empty line
  // (docs/engineering/fountain-model.md#EDIT-217), and a parenthetical's
  // parentheses are the format's: each is measured as the writer typed it.
  const blocks = out.doc.content.flatMap((b) =>
    textContent(b.content ?? [])
      .split(/\n[ \t]*\n/)
      .map((part) => ({
        type: b.type,
        text:
          b.type === "parenthetical"
            ? `(${norm(part)})`
            : b.type === "character" && b.attrs?.extension
              ? `${norm(part)} ${b.attrs.extension}`
              : norm(part),
        dual: !!b.attrs?.dual,
      })),
  );
  const fm = out.frontMatter;
  const misses: Miss[] = [];
  let at = 0;
  for (const e of expected) {
    const text = norm(e.text);
    if (e.as === "omit") {
      const leaked = blocks.find((b) => b.text.includes(text));
      const front = inFront(fm, text);
      if (leaked || front.length)
        misses.push({
          expected: e,
          got: leaked ? `kept as ${leaked.type}` : `kept in ${front[0]}`,
        });
      continue;
    }
    if ((FIELDS as readonly string[]).includes(e.as)) {
      const front = inFront(fm, text);
      if (e.as === "characters") {
        const entry = fm.characters?.find((c) => norm(c.name) === text);
        if (entry && norm(entry.description ?? "") === norm(e.description ?? "")) continue;
        if (entry) {
          misses.push({ expected: e, got: `a character described “${entry.description ?? ""}”` });
          continue;
        }
      } else if (front.includes(e.as)) continue;
      const block = blocks.find((b) => b.text === text || b.text.includes(text));
      misses.push({
        expected: e,
        got: front.length
          ? `in ${front.join(", ")}`
          : block
            ? `in the script as ${block.type}`
            : "lost",
      });
      continue;
    }
    // A script element: the next block of the script holding its words.
    let found = -1;
    // A cue is written in capitals, its extension too; its words are the measure.
    const same = (b: { type: string; text: string }) =>
      b.type === "character" ? b.text.toUpperCase() === text.toUpperCase() : b.text === text;
    for (let i = at; i < blocks.length; i++)
      if (same(blocks[i])) {
        found = i;
        break;
      }
    if (found < 0) {
      const partial = blocks.findIndex((b, i) => i >= at && b.text.includes(text));
      const front = inFront(fm, text);
      misses.push({
        expected: e,
        got:
          partial >= 0
            ? `inside a ${blocks[partial].type}: “${blocks[partial].text.slice(0, 60)}”`
            : front.length
              ? `in ${front.join(", ")}`
              : "lost",
      });
      continue;
    }
    at = found + 1;
    const b = blocks[found];
    if (b.type !== e.as || (e.dual && !b.dual))
      misses.push({ expected: e, got: b.dual ? `${b.type}, dual` : b.type });
  }
  return misses;
}
