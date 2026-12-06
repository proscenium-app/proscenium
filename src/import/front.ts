// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A draft's opening pages, read into the play's own title page
 * (docs/app/importing/document-import.md#IMPT-107). A play typed in a word
 * processor opens with a title page (the title, a by-line, the writer's
 * contact) and a Characters page (who is in it, the time and the place).
 * Read as script, those lines become cues and speeches nobody said; read
 * here, they fill the title page's fields, and the review shows each as the
 * page it was read for, where the writer can move it back into the script.
 *
 * Only unstyled paragraphs at the start are read so. A page break, where the
 * source has one, says where a page ends; without one the reading takes only
 * what names itself: the by-line and what follows it, a Characters heading
 * and its entries, labelled time and place lines.
 */
import { textContent } from "../fountain";
import type { CharacterEntry, FrontMatter } from "../fountain/model";
import { toMarkdown } from "../markdown/doc";
import {
  ACT,
  byLine,
  CAST_HEADING,
  castEntry,
  CLOSING,
  cueLike,
  labelAlone,
  labelled,
  SCENE,
} from "./cues";
import type { Paragraph } from "./model";
import { styleReading } from "./styles";

export type FrontRole = "title" | "titlePage" | "cast" | "notes";
export type FrontChoice = `front:${FrontRole}`;
/** The opening pages as the review's Element menu offers them. */
export const FRONT_ELEMENTS: { value: FrontChoice; label: string }[] = [
  { value: "front:title", label: "Title" },
  { value: "front:titlePage", label: "Title Page Text" },
  { value: "front:cast", label: "Characters Page" },
  { value: "front:notes", label: "Production Notes" },
];
export const isFrontChoice = (v: string): v is FrontChoice => v.startsWith("front:");
export const frontRole = (v: FrontChoice) => v.slice(6) as FrontRole;
export const frontLabel = (role: FrontRole) =>
  FRONT_ELEMENTS.find((e) => e.value === `front:${role}`)!.label;

const words = (p: Paragraph) => textContent(p.content).trim();

/** The role a style's name gives a paragraph of the opening pages. */
export function styleFront(style: string): FrontRole | undefined {
  const s = style.toLowerCase().replace(/[_-]+/g, " ").trim();
  if (s === "title") return "title";
  if (/\b(?:subtitle|title page|author|by ?line|contact|draft)\b/.test(s)) return "titlePage";
  if (/\bcast\b|\bcharacters? (?:list|page)\b|\bdramatis\b/.test(s)) return "cast";
  return undefined;
}

/** A line of a title page that reaches the writer or dates the draft. */
const CONTACT =
  /@|\bwww\.|\(\d{3}\)|\d{3}[-.\s]\d{3}[-.\s]?\d{4}|\b\d{3}-\d{4}\b|^\d+\s+\S|\b[A-Z]{2}\s+\d{5}\b|©|\bcopyright\b|\bdraft\b|\brevis|\b(?:19|20)\d\d\b|\bagent\b|\brepresent/i;

/**
 * Which paragraphs open the play as its title page and Characters page, by
 * index. A paragraph the source styled as a script element is never one.
 */
export function frontRoles(ps: Paragraph[]): (FrontRole | undefined)[] {
  const n = ps.length;
  const roles: (FrontRole | undefined)[] = new Array(n).fill(undefined);
  const t = ps.map(words);
  const free = (i: number) => i < n && !ps[i].kind && !styleReading(ps[i].style);
  const brk = (i: number) => !!ps[i]?.layout?.breakBefore;
  // A draft that centres no line at all, plain text above all, is not asked
  // to centre its title page.
  const laidOut = ps.some((p) => p.layout?.align !== undefined);
  const centred = (i: number) => ps[i].layout?.align !== undefined;
  const styled = (i: number) => styleFront(ps[i].style);
  const heading = (s: string) => ACT.test(s) || SCENE.test(s) || CLOSING.test(s);
  const lower = (i: number) => i < n && /\p{Ll}/u.test(t[i]);

  // The title page.
  let end = 0;
  const titleLike =
    free(0) &&
    t[0].length <= 100 &&
    !heading(t[0]) &&
    !CAST_HEADING.test(t[0]) &&
    !labelled(t[0]) &&
    !/[.!?:;,]$/.test(t[0]);
  if (titleLike) {
    let breakAt = -1;
    // The first page break, unless a heading or a speech comes before it.
    for (let k = 1; k < Math.min(n, 24); k++) {
      if (!free(k) || heading(t[k])) break;
      if (brk(k)) {
        breakAt = k;
        break;
      }
      if (cueLike(t[k]) && lower(k + 1) && !byLine(t[k + 1])) break;
    }
    let by = -1;
    for (let k = 1; k <= 6 && k < (breakAt > 0 ? breakAt : n); k++) {
      if (!free(k) || heading(t[k])) break;
      if ((!laidOut || centred(k) || styled(k)) && byLine(t[k])) {
        by = k;
        break;
      }
    }
    // A page of centred lines and contact details, with nothing a scene has.
    const titlePage = (to: number) => {
      for (let k = 0; k < to; k++)
        if (heading(t[k]) || !(centred(k) || styled(k) || CONTACT.test(t[k]))) return false;
      return to <= 16;
    };
    if (breakAt > 0 && (by > 0 || styled(0) === "title" || (laidOut && titlePage(breakAt))))
      end = breakAt;
    else if (by > 0) {
      end = by + 1;
      if (!byLine(t[by])!.author && free(end) && !brk(end)) end++;
      while (end < n && end < by + 8 && free(end) && !brk(end) && CONTACT.test(t[end])) end++;
    } else if (styled(0) === "title") {
      end = 1;
      while (end < n && free(end) && !brk(end) && styled(end) === "titlePage") end++;
    } else if (
      laidOut &&
      centred(0) &&
      n > 1 &&
      (CAST_HEADING.test(t[1]) || heading(t[1]) || labelled(t[1]))
    )
      end = 1;
  }
  for (let k = 0; k < end; k++) roles[k] = k === 0 ? "title" : "titlePage";

  // A Characters page, and the time and place, wherever they stand before the script.
  let i = end;
  while (i < n && free(i)) {
    const s = t[i];
    if (labelled(s)) {
      roles[i++] = "cast";
      continue;
    }
    if (labelAlone(s) && free(i + 1) && !brk(i + 1) && !heading(t[i + 1])) {
      roles[i] = roles[i + 1] = "cast";
      i += 2;
      continue;
    }
    if (!CAST_HEADING.test(s) && styled(i) !== "cast") break;
    // The page runs to its break, or to the first paragraph styled as script.
    let pageEnd = i + 1;
    while (pageEnd < n && free(pageEnd) && !brk(pageEnd) && !heading(t[pageEnd])) pageEnd++;
    const wholePage =
      pageEnd - i <= 40 && pageEnd < n && (brk(pageEnd) || !free(pageEnd) || heading(t[pageEnd]));
    // Names in capitals, if the page has any, are the only names on it.
    const titleCase = !ps.slice(i, pageEnd).some((p) => castEntry(words(p), false));
    if (CAST_HEADING.test(s)) roles[i++] = "cast";
    let named = false;
    const start = i;
    while (i < n && free(i) && (i === start || !brk(i))) {
      const line = t[i];
      if (labelled(line) || labelAlone(line) || heading(line) || CAST_HEADING.test(line)) break;
      const entry = castEntry(line, titleCase);
      // A name alone, then words: a cue and its speech, unless the page says otherwise.
      const speech =
        entry &&
        !entry.description &&
        !wholePage &&
        lower(i + 1) &&
        !brk(i + 1) &&
        !castEntry(t[i + 1], titleCase) &&
        !labelled(t[i + 1]) &&
        !labelAlone(t[i + 1]);
      if (entry && !speech) {
        roles[i++] = "cast";
        named = !entry.description;
        continue;
      }
      if (wholePage || styled(i) === "cast") {
        const continues =
          named ||
          /^\p{Ll}/u.test(line) ||
          (ps[i].layout?.indent ?? 0) > (ps[i - 1]?.layout?.indent ?? 0) + 0.25;
        roles[i] = continues && roles[i - 1] === "cast" ? "cast" : "notes";
        i++;
        named = false;
        continue;
      }
      break;
    }
  }
  return roles;
}

/** The fields a title page's lines give, in the order a title page sets them. */
function titlePageFields(lines: string[], fm: FrontMatter) {
  let before = true;
  let awaitingAuthor = false;
  const subtitle: string[] = [];
  const contact: string[] = [];
  const draft: string[] = [];
  for (const line of lines) {
    const by = before ? byLine(line) : null;
    if (by) {
      if (by.before) subtitle.push(by.before);
      if (by.author) fm.authors = by.author.split(/\s+(?:and|&)\s+/);
      else awaitingAuthor = true;
      before = false;
      continue;
    }
    if (awaitingAuthor) {
      fm.authors = line.split(/\s+(?:and|&)\s+/);
      awaitingAuthor = false;
      continue;
    }
    if (/^(?:based on|adapted from|inspired by|after the)\b/i.test(line)) fm.source = line;
    else if (
      !/^(?:©|copyright)/i.test(line) &&
      /\bdraft\b|\brevis|\brev\.|(?:^|\s)(?:19|20)\d\d$/i.test(line)
    )
      draft.push(line);
    else if (before && !CONTACT.test(line)) subtitle.push(line);
    else contact.push(line);
    if (CONTACT.test(line)) before = false;
  }
  if (subtitle.length) fm.subtitle = subtitle.join("\n");
  if (contact.length) fm.contact = contact;
  if (draft.length) fm.draftDate = draft.join("\n");
}

/**
 * The title page the opening lines make, from each line's role: the title,
 * its subtitle, author, contact and draft; each character and who they are;
 * the time, place and setting; and anything else on the Characters page as
 * production notes.
 */
export function frontMatterOf(lines: { front?: FrontRole; text: string }[]): FrontMatter {
  const fm: FrontMatter = {};
  const titles = lines.filter((l) => l.front === "title").map((l) => l.text);
  const page = lines.filter((l) => l.front === "titlePage").map((l) => l.text);
  if (titles.length) fm.title = titles[0];
  titlePageFields([...titles.slice(1), ...page], fm);
  const characters: CharacterEntry[] = [];
  const notes: string[] = [];
  const cast = lines.filter((l) => l.front === "cast" || l.front === "notes");
  for (let i = 0; i < cast.length; i++) {
    const { front, text } = cast[i];
    if (front === "notes") {
      notes.push(text);
      continue;
    }
    if (CAST_HEADING.test(text)) continue;
    const label = labelled(text);
    const alone = labelAlone(text);
    if (label || (alone && i + 1 < cast.length)) {
      const field = label?.field ?? alone!;
      const value = label?.value ?? cast[++i].text;
      fm[field] = fm[field] ? `${fm[field]}\n${value}` : value;
      continue;
    }
    const entry = castEntry(text, true);
    const last = characters[characters.length - 1];
    if (entry) characters.push(entry);
    else if (last && !last.description) last.description = text;
    else if (last) last.description = `${last.description} ${text}`;
    else notes.push(text);
  }
  if (characters.length) fm.characters = characters;
  if (notes.length)
    fm.productionNotes = toMarkdown({
      type: "doc",
      content: notes.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
    }).trim();
  return fm;
}
