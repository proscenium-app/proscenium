// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { InlineNode, MarkType } from "../fountain/model";
import {
  paragraphText,
  plain,
  styleKind,
  type ImportDocument,
  type Layout,
  type Paragraph,
} from "./model";

interface State {
  skip: boolean;
  uc: number;
  marks: Set<MarkType>;
  style: string;
  /** The paragraph's alignment, left and first-line indents in twips, and Page Break Before. */
  align?: Layout["align"];
  left: number;
  first: number;
  pageBefore: boolean;
  /** The paragraph is in a table's cell. */
  table: boolean;
  /** Text under All Caps, and text a tracked change deleted. */
  caps: boolean;
  deleted: boolean;
  /** Inside a comment, whose words go to the end. */
  annotation: boolean;
}
const TWIPS = 1440;
const DESTINATIONS = new Set([
  "fonttbl",
  "colortbl",
  "stylesheet",
  "info",
  "pict",
  "object",
  "header",
  "headerl",
  "headerr",
  "headerf",
  "footerf",
  "footer",
  "footerl",
  "footerr",
  "fldinst",
  "listtable",
  "listoverridetable",
  "revtbl",
  "generator",
  "datastore",
  "themedata",
  "colorschememapping",
  "xmlnstbl",
]);

/** Small, bounded RTF reader. Groups restore formatting; Unicode fallback
 * characters and binary payloads are consumed, never mistaken for prose.
 * Tables, comments, tracked deletions and All Caps are read as from Word
 * (docs/app/importing/document-import.md#IMPT-113). */
export function readRtf(name: string, source: string): ImportDocument {
  if (!/^\s*\{\\rtf1\b/.test(source)) throw new Error("This file is not a readable RTF document.");
  let state: State = {
    skip: false,
    uc: 1,
    marks: new Set(),
    style: "Unstyled",
    left: 0,
    first: 0,
    pageBefore: false,
    table: false,
    caps: false,
    deleted: false,
    annotation: false,
  };
  const stack: State[] = [];
  const paragraphs: Paragraph[] = [];
  let content: InlineNode[] = [],
    paragraphStyle = "Unstyled",
    fallback = 0,
    i = 0;
  let decoder = new TextDecoder("windows-1252");
  let tab = 720;
  let pageBreak = false;
  // Where a cell's paragraphs sit: the table, the row counted across the
  // document, and the column (docs/app/importing/document-import.md#IMPT-113).
  let table = -1;
  let row = 0;
  let column = 0;
  let inTable = false;
  let note = "";
  const comments: string[] = [];
  let tracked = false;
  const styles = new Map<string, string>();
  for (const match of source.matchAll(/\{\\s(\d+)\b([^{}]*?);\}/g)) {
    const label = match[2].replace(/\\[a-z]+-?\d* ?|\\[^a-z]/gi, "").trim();
    if (label) styles.set(match[1], label);
  }
  const emit = (value: string, unicode = false) => {
    if (!unicode && fallback) {
      fallback--;
      return;
    }
    if (state.skip || !value) return;
    if (state.deleted) {
      tracked = true;
      return;
    }
    if (state.annotation) {
      note += value;
      return;
    }
    const text = state.caps ? value.toUpperCase() : value;
    if (!content.length) paragraphStyle = state.style;
    const marks = [...state.marks].map((type) => ({ type }));
    const last = content[content.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks) === JSON.stringify(marks))
      last.text += text;
    else content.push({ type: "text", text, marks });
  };
  const flush = () => {
    // A paragraph with no words still has the style it was given.
    const p: Paragraph = { content, style: content.length ? paragraphStyle : state.style };
    // A horizontal line is a paragraph with no words (docs/app/importing/document-import.md#IMPT-104).
    if (paragraphText(p).trim() || styleKind(p.style) === "horizontalRule") {
      // Where the paragraph sets its words: its indents, then the tabs and
      // spaces before them at the default stops
      // (docs/app/importing/document-import.md#IMPT-108).
      let indent = Math.max(0, state.left + state.first);
      for (const c of /^[ \t]*/.exec(paragraphText(p))![0])
        indent = c === "\t" ? (Math.floor(indent / tab) + 1) * tab : indent + 144;
      if (state.table && !inTable) table++;
      inTable = state.table;
      p.layout = {
        indent: indent / TWIPS,
        ...(state.align ? { align: state.align } : {}),
        ...(pageBreak || state.pageBefore ? { breakBefore: true } : {}),
        ...(state.table ? { cell: { table, row, column } } : {}),
      };
      paragraphs.push(p);
      pageBreak = false;
    } else if (state.pageBefore) pageBreak = true;
    content = [];
  };
  while (i < source.length) {
    const c = source[i++];
    if (c === "{") {
      if (stack.length >= 100)
        throw new Error("This RTF is too deeply nested. Export as Word or plain text.");
      stack.push(state);
      state = { ...state, marks: new Set(state.marks) };
      continue;
    }
    if (c === "}") {
      if (!stack.length) throw new Error("This RTF file is damaged.");
      const closed = state;
      state = stack.pop()!;
      fallback = 0;
      if (closed.annotation && !state.annotation) {
        comments.push(
          ...note
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
        );
        note = "";
      }
      continue;
    }
    if (c !== "\\") {
      if (c !== "\r" && c !== "\n") emit(c);
      continue;
    }
    const symbol = source[i];
    if (symbol === "'" && /^[\da-f]{2}$/i.test(source.slice(i + 1, i + 3))) {
      emit(decoder.decode(new Uint8Array([parseInt(source.slice(i + 1, i + 3), 16)])));
      i += 3;
      continue;
    }
    if (symbol === "*") {
      state.skip = true;
      i++;
      continue;
    }
    if (!/[a-z]/i.test(symbol ?? "")) {
      i++;
      if (symbol === "\\" || symbol === "{" || symbol === "}") emit(symbol);
      else if (symbol === "~") emit("\u00a0");
      else if (symbol === "_") emit("‑");
      else if (symbol === "-") emit("\u00ad");
      continue;
    }
    const start = i;
    while (/[a-z]/i.test(source[i] ?? "")) i++;
    const word = source.slice(start, i);
    const numStart = i;
    if (source[i] === "-") i++;
    while (/\d/.test(source[i] ?? "")) i++;
    const hasNumber = i > numStart && source.slice(numStart, i) !== "-";
    const number = hasNumber ? Number(source.slice(numStart, i)) : 1;
    if (source[i] === " ") i++;
    if (word === "bin") {
      if (!hasNumber || number < 0 || i + number > source.length)
        throw new Error("This RTF has a damaged embedded object.");
      i += number;
      continue;
    }
    if (DESTINATIONS.has(word)) {
      state.skip = true;
      continue;
    }
    if (word === "ansicpg") {
      // Single-byte legacy encodings only; refusing is safer than mojibake.
      if (![1250, 1251, 1252, 1253, 1254, 1255, 1256, 1257, 1258].includes(number))
        throw new Error("This RTF uses an unsupported text encoding. Export it as Word (.docx).");
      decoder = new TextDecoder(`windows-${number}`);
      continue;
    }
    if (word === "uc") {
      state.uc = Math.min(16, Math.max(0, number));
      continue;
    }
    // A comment's words are kept for the end, as from Word; its author, date
    // and reference stay behind in their own skipped groups.
    if (word === "annotation" && !stack[stack.length - 1]?.skip) {
      state.skip = false;
      state.annotation = true;
      continue;
    }
    if (word === "u") {
      emit(String.fromCharCode(number < 0 ? number + 65536 : number), true);
      fallback = state.uc;
      continue;
    }
    if (state.skip) continue;
    // A cell ends its last paragraph, so a table is read cell by cell, in row
    // order, as from Word; a section break ends the paragraph it is in
    // (docs/app/importing/document-import.md#IMPT-21).
    if (state.annotation) {
      if (word === "par" || word === "line") note += "\n";
      else if (word === "tab") note += "\t";
      continue;
    }
    if (word === "par" || word === "row" || word === "cell" || word === "sect") {
      flush();
      if (word === "cell") column++;
      else if (word === "row") {
        row++;
        column = 0;
      }
    } else if (word === "nestcell" || word === "nestrow") flush();
    else if (word === "intbl") state.table = number !== 0;
    else if (word === "caps") state.caps = number !== 0;
    else if (word === "deleted") state.deleted = number !== 0;
    else if (word === "page") {
      // A page break ends the words before it; the next paragraph starts the page.
      if (content.length) flush();
      pageBreak = true;
    } else if (word === "deftab") tab = number > 0 ? number : tab;
    else if (word === "qc") state.align = "center";
    else if (word === "qr") state.align = "right";
    else if (word === "ql" || word === "qj") state.align = undefined;
    else if (word === "li" || word === "lin") state.left = number;
    else if (word === "fi") state.first = number;
    else if (word === "pagebb") state.pageBefore = number !== 0;
    else if (word === "line") emit("\n");
    else if (word === "tab") emit("\t");
    else if (word === "s") state.style = styles.get(String(number)) ?? `Style ${number}`;
    else if (word === "pard")
      state = {
        ...state,
        style: "Unstyled",
        align: undefined,
        left: 0,
        first: 0,
        pageBefore: false,
        table: false,
      };
    else if (word === "plain") {
      state.marks.clear();
      state.caps = false;
      state.deleted = false;
    } else if (["b", "i", "ul", "ulnone"].includes(word)) {
      const mark = word === "b" ? "strong" : word === "i" ? "em" : "underline";
      if (number === 0 || word === "ulnone") state.marks.delete(mark);
      else state.marks.add(mark);
    } else {
      const chars: Record<string, string> = {
        emdash: "—",
        endash: "–",
        lquote: "‘",
        rquote: "’",
        ldblquote: "“",
        rdblquote: "”",
        bullet: "•",
      };
      if (Object.prototype.hasOwnProperty.call(chars, word)) emit(chars[word]);
    }
  }
  if (stack.length)
    throw new Error("This RTF file ends before the document is complete. Export a fresh copy.");
  flush();
  const notices = [
    "Basic emphasis is preserved. Page layout, images, headers, footers and revision metadata stay in the original. Check tables and notes in the preview.",
  ];
  if (table >= 0)
    notices.push(
      "Tables are read cell by cell, in row order. Two speeches side by side in a row become dual dialogue; check them.",
    );
  if (tracked)
    notices.push(
      "The current text is imported: insertions included, tracked deletions omitted. Revision history stays in the original.",
    );
  if (comments.length) {
    paragraphs.push(
      { content: plain("Comments from the original document"), style: "Comments", kind: "action" },
      ...comments.map((c) => ({ content: plain(c), style: "Comments", kind: "action" as const })),
    );
    notices.push(
      "Comments are included at the end of the script. Their original anchors stay in the RTF file.",
    );
  }
  return { name, format: "Rich Text", paragraphs, frontMatter: {}, notices };
}
