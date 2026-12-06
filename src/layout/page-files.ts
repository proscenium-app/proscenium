// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A page before the script written as a Markdown file: what the play's Front
 * Matter folder holds, one file a page, in the binder's order.
 *
 * A file is the page's words as the prose editor writes them, under an
 * optional header that says how the page sits on its sheet:
 *
 *   ---
 *   layout: title        (title | top | third; top when there is no header)
 *   export: false        (an export starts with the page unticked)
 *   ---
 *
 * `top` starts the page at the format's section top, as every opening page
 * did; `third` starts it a third of the paper down, as a title page written
 * freely did; `title` lays it out as a title page: a third down, a level-one
 * heading in the format's title style, the format's title gap between its
 * paragraphs, and after a `<!-- proscenium:foot -->` line, a foot set at the
 * bottom of the sheet in the format's contact alignment.
 *
 * Facts stay in the script's Fountain title page, where every Fountain app
 * reads them, and a page shows them as fields: `{title}`, `{TITLE}` (in
 * capitals), `{credit}`, `{author}`, `{contact}`, `{draftDate}`, `{version}` and `{source}`
 * (a header or footer uses the same words: docs/app/formatting/formats-and-layout.md#FMT-101,
 * docs/app/formatting/formats-and-layout.md#FMT-140). A paragraph
 * that is `{contact}` alone prints each contact line, a blank one as a blank
 * row, as the title page's contact block always has. `{contents}` is not a
 * detail: it is the play's acts and scenes with the page each starts on
 * (src/layout/contents.ts), and a paragraph that is `{contents}` alone prints
 * a line for each.
 *
 * `legacyPageFiles` writes today's front matter as such files, so a play's
 * pages can move into its folder and print exactly as they did
 * (src/layout/page-files.test.ts).
 */
import { cueNamePart } from "../fountain/cue";
import type { FrontMatter, FrontPageSource } from "../fountain/model";
import type { FrontMatterSpec } from "../format/spec";
import { toMarkdown, type Node } from "../markdown/doc";
import { parseBlocks } from "../markdown/parse";
import type { FrontSheetKind, StyleRun } from "./engine";
import {
  PRODUCTION_NOTES_HEADING,
  frontPagesOf,
  type FrontBlock,
  type FrontBox,
  type FrontPage,
} from "./front-pages";
import { FIELD_OPTIONS, readFieldOptions } from "../markdown/page-fields";
import { openingParagraphs } from "./opening-prose";
import { isTemplateHeading } from "./template-headings";

/** How a page written as Markdown sits on its sheet. */
export type PageLayout = "title" | "top" | "third";

/** The line in a title page's file after which its foot begins. */
export const FOOT_MARK = "<!-- proscenium:foot -->";

/**
 * The line in a page's file under its head
 * (docs/app/formatting/formats-and-layout.md#FMT-182): what stands above it
 * is set from the top of the sheet, whatever the page's layout.
 */
export const HEAD_MARK = "<!-- proscenium:head -->";

/** A page's words by where they stand on its sheet: from the top, where its layout starts it, at the bottom. */
export interface PageBands {
  /** The words above the head mark; null when the file has none. */
  head: string | null;
  main: string;
  /** The words under the foot mark; null when the file has none. */
  foot: string | null;
}

/**
 * A page's words split at its marks: the first foot mark, and the first head
 * mark above it. Each is a line of its own, wherever it stands.
 */
export function pageBands(body: string): PageBands {
  const lines = body.split("\n");
  const at = lines.findIndex((line) => line.trim() === FOOT_MARK);
  const above = at < 0 ? lines : lines.slice(0, at);
  const head = above.findIndex((line) => line.trim() === HEAD_MARK);
  return {
    head: head < 0 ? null : above.slice(0, head).join("\n"),
    main: (head < 0 ? above : above.slice(head + 1)).join("\n"),
    foot: at < 0 ? null : lines.slice(at + 1).join("\n"),
  };
}

/** A page file's header, read: its layout, whether an export starts with it, and its words. */
export interface PageFile {
  layout: PageLayout;
  exports: boolean;
  body: string;
}

const HEADER = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/** A page file's header and words. A file with no header is a page from the section top. */
export function readPageFile(text: string): PageFile {
  const source = text.replace(/\r\n?/g, "\n");
  const header = HEADER.exec(source);
  const keys: Record<string, string> = {};
  for (const line of header?.[1]?.split("\n") ?? []) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) keys[kv[1]!.toLowerCase()] = kv[2]!.trim();
  }
  const layout = keys.layout === "title" || keys.layout === "third" ? keys.layout : "top";
  return {
    layout,
    exports: keys.export !== "false",
    body: header ? source.slice(header[0].length).replace(/^\n+/, "") : source,
  };
}

/** The play's title page among its page files: the first laid out as one, or undefined. */
export function titlePageOf(
  pages: readonly FrontPageSource[] | undefined,
): FrontPageSource | undefined {
  return pages?.find((page) => readPageFile(page.text).layout === "title");
}

/** Whether a page's words show the play's version (docs/app/formatting/formats-and-layout.md#FMT-185). */
export function showsVersion(text: string): boolean {
  return /\{version(?: [^}]*)?\}/.test(readPageFile(text).body);
}

/**
 * A title page's file with a line for the play's version
 * (docs/app/formatting/formats-and-layout.md#FMT-185): a paragraph of its
 * own under the draft date where the page shows one, and otherwise at the end
 * of the page, which on a title page is its foot. Null when the page shows
 * the version already.
 */
export function withVersionLine(text: string): string | null {
  if (showsVersion(text)) return null;
  const source = text.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  const lines = source.split("\n");
  const date = lines.findIndex((line) => /^\{draftDate(?: [^}]*)?\}$/.test(line.trim()));
  if (date < 0) return `${source}\n\n{version}\n`;
  // The end of the draft date's paragraph: the next blank line, or the end.
  let end = date + 1;
  while (end < lines.length && lines[end].trim()) end++;
  return [...lines.slice(0, end), "", "{version}", ...lines.slice(end)].join("\n") + "\n";
}

/** A page file's text: a header only when it says something, then the words. */
export function writePageFile(
  page: { layout: PageLayout; exports?: boolean },
  body: string,
): string {
  const keys = [
    page.layout === "top" ? "" : `layout: ${page.layout}`,
    page.exports === false ? "export: false" : "",
  ].filter(Boolean);
  const words = `${body.replace(/\s+$/, "")}\n`;
  return keys.length ? `---\n${keys.join("\n")}\n---\n\n${words}` : words;
}

/** The fields a page can show, by the word it writes between braces. */
export const FIELDS = [
  "TITLE",
  "title",
  "subtitle",
  "credit",
  "author",
  "contact",
  "draftDate",
  "version",
  "source",
  "contents",
  "cast",
] as const;
export type Field = (typeof FIELDS)[number];
const TOKEN = new RegExp(`\\{(${FIELDS.join("|")})${FIELD_OPTIONS}\\}`, "g");
const ALONE = new RegExp(`^\\{(${FIELDS.join("|")})${FIELD_OPTIONS}\\}$`);

/**
 * What a field shows: the play's detail, as the title page's fields have
 * always printed it. `options` are the field's settings as its token writes
 * them (docs/app/formatting/formats-and-layout.md#FMT-184): the contents
 * with `acts=plain` are the contents with no page beside an act.
 */
export function fieldValue(field: Field, fm: FrontMatter, options?: string | null): string {
  switch (field) {
    case "TITLE":
      return (fm.title ?? "").toUpperCase();
    case "title":
      return fm.title ?? "";
    case "subtitle":
      return fm.subtitle ?? "";
    case "credit":
      return fm.credit ?? (fm.authors?.length ? "by" : "");
    case "author":
      return (fm.authors ?? []).join(", ");
    case "contact":
      return (fm.contact ?? []).join("\n");
    case "draftDate":
      return fm.draftDate ?? "";
    case "version":
      return fm.version ?? "";
    case "source":
      return fm.source ?? "";
    case "contents":
      return (
        (readFieldOptions(options).acts === "plain" ? fm.contentsPlainActs : undefined) ??
        fm.contents ??
        []
      ).join("\n");
    case "cast":
      return (fm.cast ?? []).join("\n");
  }
}

/** A paragraph's words with every field filled in, its emphasis moved to match. */
export function fillFields(
  text: string,
  runs: readonly StyleRun[],
  fm: FrontMatter,
): { text: string; runs: StyleRun[] } {
  // Stretches of the old text and where each now stands: words keep their
  // offsets one for one, a field's braces become its whole value.
  const parts: { from: number; to: number; at: number; length: number; field: boolean }[] = [];
  let out = "";
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push({ from: last, to: start, at: out.length, length: start - last, field: false });
      out += text.slice(last, start);
    }
    const value = fieldValue(match[1] as Field, fm, match[2]);
    parts.push({
      from: start,
      to: start + match[0].length,
      at: out.length,
      length: value.length,
      field: true,
    });
    out += value;
    last = start + match[0].length;
  }
  if (!parts.length) return { text, runs: [...runs] };
  if (last < text.length) {
    parts.push({
      from: last,
      to: text.length,
      at: out.length,
      length: text.length - last,
      field: false,
    });
    out += text.slice(last);
  }
  const startOf = (pos: number) => {
    const part = parts.find((p) => pos >= p.from && pos < p.to);
    if (!part) return out.length;
    return part.field ? part.at : part.at + (pos - part.from);
  };
  const endOf = (pos: number) => {
    const part = parts.find((p) => pos > p.from && pos <= p.to);
    if (!part) return 0;
    return part.field ? part.at + part.length : part.at + (pos - part.from);
  };
  return {
    text: out,
    runs: runs
      .map((r) => ({ ...r, start: startOf(r.start), end: endOf(r.end) }))
      .filter((r) => r.end > r.start),
  };
}

/**
 * A page file as the blocks the engine lays out: its layout's gaps and styles,
 * its fields filled in from the play's details. Paragraph ids are the page's
 * id and the paragraph's place among the file's paragraphs (`${id}-3`).
 */
export function pageFromFile(
  kind: string,
  id: string,
  text: string,
  details: FrontMatter,
  policy: FrontMatterSpec,
  /** The page's name, which can say it lists the characters. */
  name?: string,
): FrontPage {
  // Its cast without whoever it lists itself (docs/app/formatting/formats-and-layout.md#FMT-187).
  const fm = detailsForPage(details, { name, text });
  const { layout, body } = readPageFile(text);
  const bands = pageBands(body);
  let index = 0;
  const read = (markdown: string, area: "head" | "main" | "foot"): FrontBlock[] => {
    const out: FrontBlock[] = [];
    // In the foot the first block with words takes no gap and every later one
    // the format's gap, as the contact block and the date under it always
    // have; a field's blank lines at its end go to the gap of what follows.
    let printed = false;
    let carried = 0;
    const between = layout === "title" ? policy.titleGapRows : policy.fieldGapRows;
    // A band with no words is no blank row: only the one paragraph any empty
    // text reads as, which still takes its place among the page's paragraphs.
    if (!markdown.trim()) {
      index++;
      return out;
    }
    /** The text box the paragraphs being read stand in. */
    let frontBox: FrontBox | undefined;
    openingParagraphs(markdown).forEach((p, i) => {
      const n = index++;
      // A text box's paragraphs share it; its place is its first paragraph's
      // rows and beside, and its cell its own (docs/app/formatting/formats-and-layout.md#FMT-216).
      if (p.box?.first) {
        const { place, width, border } = p.box.settings;
        frontBox = {
          key: `${id}-${n}`,
          ...(place?.cell !== undefined ? { cell: place.cell } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(border ? { border } : {}),
        };
      }
      const box = p.box ? frontBox : undefined;
      const where = p.box ? (p.box.first ? p.box.settings.place : undefined) : p.place;
      const title = layout === "title" && p.heading && p.level === 1;
      const style = {
        role: p.heading ? ("heading" as const) : ("paragraph" as const),
        align: area === "foot" && p.align === "left" ? policy.contactAlign : p.align,
        fontStyle: title
          ? policy.titleFontStyle
          : p.heading
            ? policy.headingFontStyle
            : policy.bodyFontStyle,
        keepWithNext: p.heading && !title,
        ...(title ? { titleStyle: true as const } : {}),
      };
      // Where the writer put it (docs/app/formatting/formats-and-layout.md#FMT-182):
      // its rows in place of the gap, its cell in place of its alignment.
      const cell = !box && p.place?.cell !== undefined ? { cell: p.place.cell } : {};
      const placed = (first: boolean) => ({
        ...cell,
        ...(first && where?.rows !== undefined ? { rows: where.rows } : {}),
        ...(first && where?.beside ? { beside: true as const } : {}),
        top: p.block,
        ...(box ? { box } : {}),
      });
      const gap = () =>
        area === "foot" ? (printed ? policy.fieldGapRows + carried : 0) : i ? between : 0;
      // A line with no words is a blank row of the page, which the writer left.
      if (!p.text && !p.heading) {
        out.push({
          ...style,
          ...placed(true),
          text: "",
          runs: [],
          id: `${id}-${n}`,
          gap: gap(),
          keepWithNext: false,
          blank: true,
        });
        if (area === "foot") {
          printed = true;
          carried = 0;
        }
        return;
      }
      // A paragraph that is the contact block alone, the contents alone or
      // the cast alone prints a line for each of its lines, a blank one as a
      // blank row. The cast's names take the paragraph's own emphasis, as a
      // list of characters written by hand is set in bold.
      const whole = ALONE.exec(p.text.trim());
      const alone = whole?.[1];
      if (alone === "contact" || alone === "contents" || alone === "cast") {
        let blanks = 0;
        let first = true;
        const lines =
          alone === "contact"
            ? (fm.contact ?? [])
            : alone === "cast"
              ? (fm.cast ?? [])
              : ((readFieldOptions(whole?.[2]).acts === "plain"
                  ? fm.contentsPlainActs
                  : undefined) ??
                fm.contents ??
                []);
        const marked = alone === "cast" ? p.runs.find((run) => run.bold || run.italic) : undefined;
        for (const line of lines) {
          if (!line.trim()) {
            blanks++;
            continue;
          }
          const own = placed(first);
          out.push({
            ...style,
            ...own,
            // The writer's rows stand above the block; a blank line of the
            // contact above its first words still adds its row.
            ...(own.rows !== undefined ? { rows: own.rows + blanks } : {}),
            text: line,
            runs: marked ? [{ ...marked, start: 0, end: line.length }] : [],
            id: `${id}-${n}`,
            gap: (first ? gap() : 0) + blanks,
          });
          printed = true;
          carried = 0;
          first = false;
          blanks = 0;
        }
        carried += blanks;
        return;
      }
      const filled = fillFields(p.text, p.runs, fm);
      // A field with no value is no paragraph at all, as a title page from its
      // fields printed no draft date when it had none; one of spaces still
      // takes its gap at the foot, as that page's did.
      if (!filled.text) return;
      out.push({
        ...style,
        ...placed(true),
        text: filled.text,
        runs: filled.runs,
        id: `${id}-${n}`,
        gap: gap(),
      });
      if (filled.text.trim()) {
        printed = true;
        carried = 0;
      }
    });
    return out;
  };
  const head = bands.head === null ? [] : read(bands.head, "head");
  const blocks = read(bands.main, "main");
  const foot = bands.foot === null ? [] : read(bands.foot, "foot");
  const top = layout === "top" ? ("section" as const) : ("title" as const);
  // A page that holds its template's headings and nothing else is a page not
  // yet written: it prints nothing, and is no sheet of an export
  // (docs/app/formatting/formats-and-layout.md#FMT-183). A title page's own
  // title is no such heading, and neither is one the writer gave a page.
  const words = [...head, ...blocks, ...foot].filter((block) => block.text.trim());
  if (
    words.length &&
    words.every(
      (block) => block.role === "heading" && !block.titleStyle && isTemplateHeading(block.text),
    )
  )
    return { kind, top, blocks: [], foot: [] };
  return { kind, top, ...(head.length ? { head } : {}), blocks, foot };
}

/**
 * The pages a front matter prints: its page files, in the folder's order, when
 * the play keeps its pages as files; its fields and texts when it does not.
 * The first title page among the files is the play's title page (`title`),
 * which a click in page view opens as one; every other file is its own kind,
 * named by its file. An inline format flows them as one opening, the format's
 * gap between one page and the next.
 */
export function frontPagesFor(
  fm: FrontMatter | null | undefined,
  policy: FrontMatterSpec,
): FrontPage[] {
  if (!fm?.pages) return frontPagesOf(fm, policy);
  let titled = false;
  const pages = fm.pages.map((source): FrontPage => {
    const title = !titled && readPageFile(source.text).layout === "title";
    if (title) titled = true;
    const kind = title ? "title" : `page:${source.id}`;
    return {
      ...pageFromFile(kind, source.id, source.text, fm, policy, source.name),
      label: source.name,
      source: source.id,
    };
  });
  if (policy.placement !== "inline") return pages;
  return [
    {
      kind: "title",
      top: "section",
      blocks: pages.flatMap((page, i) =>
        [...(page.head ?? []), ...page.blocks, ...page.foot].map((block, j) =>
          i && !j ? { ...block, gap: policy.fieldGapRows } : block,
        ),
      ),
      foot: [],
    },
  ];
}

/**
 * The pages a script prints after its last page
 * (docs/app/formatting/formats-and-layout.md#FMT-174): the files of its Back
 * Matter folder, in the folder's order, each its own kind (`page:` and its
 * id). None of them is the play's title page, whatever layout its file asks
 * for, and each starts a sheet of its own in every format: an opening that
 * runs in with the first numbered page has no counterpart at the end.
 */
export function backPagesFor(
  fm: FrontMatter | null | undefined,
  policy: FrontMatterSpec,
): FrontPage[] {
  return (fm?.backPages ?? []).map(
    (source): FrontPage => ({
      ...pageFromFile(`page:${source.id}`, source.id, source.text, fm ?? {}, policy, source.name),
      label: source.name,
      source: source.id,
    }),
  );
}

/** The pages after the script as the page view draws them: its Back Matter folder's files. */
export function backPageList(fm: FrontMatter | null | undefined): FrontPageSource[] {
  return fm?.backPages ?? [];
}

/**
 * Which block of a page the title page still prints (`legacyPageFiles`) holds
 * the printed paragraph the page view names `paragraphId`: the old pages name
 * their paragraphs their own way (`cast-2`, `TIME`, `production-prose-3`,
 * `contact-1`), not by their place among a file's paragraphs as a page file's
 * do (`pageBlockAt`). Anything unknown is the top of the page.
 */
export function legacyBlockAt(kind: string, paragraphId: string | null, fm: FrontMatter): number {
  const id = paragraphId ?? "";
  const prose = /^(title|characters|setting|production)-prose-(\d+)$/.exec(id);
  if (prose) {
    const source =
      prose[1] === "title"
        ? fm.titlePage
        : prose[1] === "characters"
          ? fm.charactersPage
          : prose[1] === "setting"
            ? fm.openingNotes
            : fm.productionNotes;
    const block = openingParagraphs(source ?? "")[Number(prose[2])]?.block ?? 0;
    // The production notes' file opens with their heading, a block of its own.
    return prose[1] === "production" ? block + 1 : block;
  }
  if (kind === "title" && fm.titlePage === undefined) {
    // TITLE_PAGE_FILE: the title, the subtitle, the credit, the author, the
    // foot line, then the contact, the draft date and the version.
    if (id === "title") return 0;
    if (id === "subtitle") return 1;
    if (id === "credit") return 2;
    if (id === "authors") return 3;
    if (/^contact-\d+$/.test(id)) return 5;
    if (id === "draft-date") return 6;
    if (id === "version") return 7;
    return 0;
  }
  if (kind === "characters") {
    const cast = /^cast-(\d+)$/.exec(id);
    return cast ? Number(cast[1]) + 1 : 0;
  }
  if (kind === "setting" && fm.openingNotes === undefined) {
    // One paragraph each for the Setting, Time and Place a play still holds.
    const field = /^(SETTING|TIME|PLACE)(-heading)?$/.exec(id);
    if (!field) return 0;
    const present = (
      [
        ["SETTING", fm.setting],
        ["TIME", fm.time],
        ["PLACE", fm.place],
      ] as const
    )
      .filter(([, value]) => value?.trim())
      .map(([label]) => label);
    return Math.max(0, present.indexOf(field[1] as "SETTING" | "TIME" | "PLACE"));
  }
  return 0;
}

/** A file the folder will hold for a page today's front matter prints. */
export interface LegacyPageFile {
  kind: FrontSheetKind;
  name: string;
  text: string;
}

/**
 * The Characters page a play begun blank starts with
 * (docs/app/formatting/formats-and-layout.md#FMT-183): the Characters
 * template's page, its heading and nothing under it yet. scaffolds.test.ts
 * holds it to what that template writes.
 */
export const CHARACTERS_PAGE_FILE = writePageFile(
  { layout: "top" },
  "<!-- proscenium:align=center -->\n\n## CHARACTERS\n\n**{cast}**",
);

/** A title page from its fields, as a page file: the fields, where they always stood. */
export const TITLE_PAGE_FILE = writePageFile(
  { layout: "title" },
  [
    "<!-- proscenium:align=center -->",
    "",
    "# {TITLE}",
    "",
    "<!-- proscenium:align=center -->",
    "",
    "{subtitle}",
    "",
    "<!-- proscenium:align=center -->",
    "",
    "{credit}",
    "",
    "<!-- proscenium:align=center -->",
    "",
    "{author}",
    "",
    FOOT_MARK,
    "",
    "{contact}",
    "",
    "{draftDate}",
  ].join("\n"),
);

const centered = (node: Node): Node => ({
  ...node,
  attrs: { ...(node.attrs ?? {}), textAlign: "center" },
});
const heading = (text: string, level = 2): Node => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});

/**
 * Today's front matter as the page files that print it, in the order it
 * prints them: the title page (from its fields, or as written), the Characters
 * page (from the cast list, or as written), the opening notes (or the old
 * Setting, Time and Place fields), and the production notes. A page the play
 * does not print makes no file.
 */
export function legacyPageFiles(fm: FrontMatter | null | undefined): LegacyPageFile[] {
  if (!fm) return [];
  const files: LegacyPageFile[] = [];
  if (fm.titlePage !== undefined) {
    if (fm.titlePage.trim())
      files.push({
        kind: "title",
        name: "Title Page",
        text: writePageFile({ layout: "third" }, fm.titlePage),
      });
  } else if (fm.title?.trim())
    // A play with a version keeps it on the page (docs/app/formatting/formats-and-layout.md#FMT-185).
    files.push({
      kind: "title",
      name: "Title Page",
      text: fm.version ? (withVersionLine(TITLE_PAGE_FILE) ?? TITLE_PAGE_FILE) : TITLE_PAGE_FILE,
    });
  const notes = fm.openingNotes;
  const notesFile = (text: string): LegacyPageFile => ({
    kind: "setting",
    name: "Opening Notes",
    text: writePageFile({ layout: "top" }, text),
  });
  if (fm.openingNotesBeforeCharacters && notes?.trim()) files.push(notesFile(notes));
  if (fm.charactersPage !== undefined) {
    if (fm.charactersPage.trim())
      files.push({
        kind: "characters",
        name: "Characters",
        text: writePageFile({ layout: "top" }, fm.charactersPage),
      });
  } else if (fm.characters?.length)
    files.push({
      kind: "characters",
      name: "Characters",
      text: writePageFile(
        { layout: "top" },
        toMarkdown({
          type: "doc",
          content: [
            centered(heading("CHARACTERS")),
            ...fm.characters.map(
              (c): Node => ({
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: c.description
                      ? `${c.name.toUpperCase()} — ${c.description}`
                      : c.name.toUpperCase(),
                  },
                ],
              }),
            ),
          ],
        }),
      ),
    });
  if (notes !== undefined) {
    if (!fm.openingNotesBeforeCharacters && notes.trim()) files.push(notesFile(notes));
  } else {
    // The fields the opening notes replaced: each label over its words, with
    // nothing between, as their sheet printed them.
    const fields = (
      [
        ["SETTING", fm.setting],
        ["TIME", fm.time],
        ["PLACE", fm.place],
      ] as const
    ).filter(([, value]) => value?.trim());
    if (fields.length)
      files.push({
        kind: "setting",
        name: "Setting",
        text: writePageFile(
          { layout: "top" },
          toMarkdown({
            type: "doc",
            content: fields.map(
              ([label, value]): Node => ({
                type: "paragraph",
                content: [
                  { type: "text", text: label, marks: [{ type: "bold" }] },
                  { type: "hardBreak" },
                  ...value!
                    .split("\n")
                    .flatMap((line, i): Node[] => [
                      ...(i ? [{ type: "hardBreak" }] : []),
                      ...(line ? [{ type: "text", text: line }] : []),
                    ]),
                ],
              }),
            ),
          }),
        ),
      });
  }
  if (
    fm.productionNotes?.trim() &&
    openingParagraphs(fm.productionNotes).some((p) => p.text.trim())
  )
    files.push({
      kind: "production",
      name: "Production Notes",
      text: writePageFile(
        { layout: "top" },
        `${toMarkdown({ type: "doc", content: [centered(heading(PRODUCTION_NOTES_HEADING))] }).replace(/\s+$/, "")}\n\n${fm.productionNotes}`,
      ),
    });
  return files;
}

/**
 * What the page view says was pressed when a press on a page's sheet was
 * under its last line: the page opens on a line of the writer's own after
 * what it holds (src/markdown/page-opening.ts), never at its top, where the
 * first word typed joined the page's heading
 * (docs/app/formatting/formats-and-layout.md#FMT-177).
 */
export const UNDER_LAST_LINE = "page:under-last-line";

/**
 * Which top-level block of a page's words holds the printed paragraph the
 * page view names `paragraphId` (`${id}-${n}`, the paragraph's place among
 * the file's paragraphs, the foot's after the rest). The editor holds a list
 * as one block and the foot line as one of its own; anything unknown is the
 * top of the page.
 */
export function pageBlockAt(text: string, paragraphId: string | null): number {
  const n = Number(/-(\d+)$/.exec(paragraphId ?? "")?.[1] ?? Number.NaN);
  if (!Number.isInteger(n)) return 0;
  // The editor holds the file's blocks in order, each mark as one of its own.
  const bands = pageBands(readPageFile(text).body);
  const blocksOf = (markdown: string) =>
    markdown.trim() ? parseBlocks(markdown, { boxes: true }).length : 0;
  let before = 0;
  let from = 0;
  for (const [i, band] of [bands.head, bands.main, bands.foot].entries()) {
    if (band === null) continue;
    const paragraphs = openingParagraphs(band);
    if (n - before < paragraphs.length) return from + paragraphs[n - before]!.block;
    // A paragraph past the page's last is the start of its foot, when it has one.
    if (i === 2) return from;
    before += paragraphs.length;
    from += blocksOf(band) + 1;
  }
  return 0;
}

/**
 * The pages before the script as the page view draws them: a script's page
 * files, or the pages its title page prints, each as the file its first edit
 * will write (`legacy:` and its kind for an id).
 */
export function frontPageList(fm: FrontMatter | null | undefined): FrontPageSource[] {
  if (fm?.pages) return fm.pages;
  return legacyPageFiles(fm).map((file) => ({
    id: `legacy:${file.kind}`,
    name: file.name,
    text: file.text,
  }));
}

/**
 * Whether a name stands on a page as a whole word, in any case: how Cast says
 * who a page lists. A page that holds the cast as a field
 * (docs/app/formatting/formats-and-layout.md#FMT-183) lists everyone who
 * speaks, so it names whoever `speaks`.
 */
export function namedOnPage(name: string, text: string, speaks = false): boolean {
  const wanted = name.trim();
  if (!wanted) return false;
  if (speaks && /\{cast[ }]/.test(text)) return true;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(
    // Bold and italic marks around a name are not part of it.
    text.replace(/[*_]/g, ""),
  );
}

/** A heading over a list of characters. */
const CAST_HEADING = /character|cast|dramatis|persons/i;

/**
 * One actor as a page lists them (docs/app/formatting/formats-and-layout.md#FMT-186):
 * the names of the roles they play, one normally and two or more when the
 * page joins them with slashes, and the page that lists them.
 */
export interface CastEntry {
  names: string[];
  /** The page's id (`FrontPageSource.id`). */
  page: string;
}

/** A name's own characters in a lead written in capitals: a full stop and a slash included, a hyphen only inside a word. */
const CAPITALS_CHAR = /[\p{Lu}\p{N}'’*_ ./]/u;
/** What may end a name in capitals: a letter, a digit, or a mark of emphasis. */
const CAPITALS_LAST = /[\p{Lu}\p{N}*_]/u;
/** Where a lead in capitals ends: a dash, a comma, a colon, a bracket, a full stop, or the end. */
const CAPITALS_STOP = /^\s*(?:—|–|-|,|:|\(|\.|$)/u;

/**
 * How far a lead in capitals runs from the start of `text`, or -1: the
 * longest run of capitals words that a separator, a bracket or the end
 * follows. A full stop inside the run is part of the name (`MRS. HALE`,
 * `DR. T. WREN`); one followed by words that are not capitals ends it
 * (`JONAH. Her brother.`), and so does a hyphen with a space on either side.
 */
function capitalsLeadEnd(text: string): number {
  if (!/^\p{Lu}/u.test(text)) return -1;
  let reach = 0;
  while (reach < text.length) {
    const ch = text.charAt(reach);
    if (CAPITALS_CHAR.test(ch)) {
      reach++;
      continue;
    }
    // A hyphen inside a word (MARY-ANN), not one between words (MARA - a nurse).
    if (ch === "-" && /\S/.test(text[reach - 1] ?? " ") && /\S/.test(text[reach + 1] ?? " ")) {
      reach++;
      continue;
    }
    break;
  }
  // Two characters at least, as a name in capitals always was.
  for (let end = reach; end > 1; end--) {
    if (!CAPITALS_LAST.test(text.charAt(end - 1))) continue;
    if (CAPITALS_STOP.test(text.slice(end))) return end;
  }
  return -1;
}

/** A lead's pieces between its slashes, a slash inside brackets kept (`MARA (M/F)`). */
function slashPieces(lead: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < lead.length; i++) {
    const ch = lead[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "/" && !depth) {
      out.push(lead.slice(from, i));
      from = i + 1;
    }
  }
  out.push(lead.slice(from));
  return out;
}

/**
 * A piece of a lead as a name, or null: trimmed, its emphasis marks and the
 * separator after it gone, its cue extension cut as a cue's is
 * (`ELLIE (V.O.) -` is ELLIE), in capitals, at most 40 characters, with a
 * letter in it and no field in it (`{cast}` is the component, not a name).
 */
function castName(piece: string): string | null {
  let name = piece.replace(/^[\s*_]+|[\s*_]+$/g, "");
  name = cueNamePart(name)
    .replace(/[\s*_—–\-,:]+$/u, "")
    .replace(/^[\s*_]+/, "")
    .toUpperCase();
  if (!name || name.length > 40 || !/\p{L}/u.test(name) || /[{}]/.test(name)) return null;
  return name;
}

/** A paragraph of a listing page, read: its roles, and whether a slash opens or closes it. */
interface ListedParagraph {
  names: string[];
  opens: boolean;
  closes: boolean;
}

/**
 * The roles one paragraph of a listing page lists. Its lead is its opening
 * words in bold (one run, or several joined by slashes) or in capitals before
 * a separator; slashes in the lead part its names. In the description, a
 * slash followed by a name in the lead's own style starts the next role,
 * which a slash in plain words (`a nurse/orderly`) does not. A lead that is
 * itself one of `speakers` as it stands is one name, slashes and all.
 */
function listedIn(
  paragraph: { text: string; runs: readonly StyleRun[] },
  speakers: ReadonlySet<string>,
): ListedParagraph {
  const { text, runs } = paragraph;
  const trimmed = text.trim();
  const opens = trimmed.startsWith("/");
  const closes = trimmed.length > 1 && trimmed.endsWith("/");
  let at = text.length - text.trimStart().length;
  if (opens) at += 1 + (text.slice(at + 1).length - text.slice(at + 1).trimStart().length);
  const boldAt = (pos: number) => runs.find((run) => run.bold && run.start <= pos && run.end > pos);
  const bold = !!boldAt(at);
  /** Where a lead in the paragraph's style that starts at `pos` ends, or -1. */
  const leadEnd = (pos: number): number => {
    if (!bold) {
      const end = capitalsLeadEnd(text.slice(pos));
      return end < 0 ? -1 : pos + end;
    }
    let run = boldAt(pos);
    if (!run) return -1;
    let end = run.end;
    // Names each in bold of its own, joined by slashes: one lead.
    for (;;) {
      const joint = /^\s*\/\s*/.exec(text.slice(end));
      run = joint ? boldAt(end + joint[0].length) : undefined;
      if (!joint || !run || run.start > end + joint[0].length) break;
      end = run.end;
    }
    return end;
  };
  const names: string[] = [];
  const take = (lead: string) => {
    const whole = castName(lead);
    if (whole && speakers.has(whole)) names.push(whole);
    else
      for (const piece of slashPieces(lead)) {
        const name = castName(piece);
        if (name) names.push(name);
      }
  };
  const first = leadEnd(at);
  if (first < 0) return { names, opens, closes };
  take(text.slice(at, first));
  // A description each: a slash followed by a name in the lead's style.
  let from = first;
  for (;;) {
    const slash = text.indexOf("/", from);
    if (slash < 0) break;
    const start =
      slash + 1 + (text.slice(slash + 1).length - text.slice(slash + 1).trimStart().length);
    const end = start < text.length ? leadEnd(start) : -1;
    if (end < 0) {
      from = slash + 1;
      continue;
    }
    take(text.slice(start, end));
    from = end;
  }
  return { names, opens, closes };
}

/**
 * Who a set of pages lists, an entry for each actor, in page order: under a
 * heading that names the characters (or all through a page named for them),
 * each paragraph's opening words in bold, or in capitals before a dash,
 * comma, colon or full stop, as a list of characters is written. Names joined
 * by slashes are one actor's roles (docs/app/formatting/formats-and-layout.md#FMT-186),
 * whether they share a description, take one each in the paragraph, or take
 * paragraphs of their own that a slash at the end of one or the start of the
 * next chains together. `speakers`, the script's cue names, keeps a cue that
 * is itself written with a slash one name. A name listed twice is the first
 * entry's.
 */
export function castOnPages(
  pages: readonly FrontPageSource[],
  speakers?: Iterable<string>,
): CastEntry[] {
  const cues = new Set([...(speakers ?? [])].map((name) => name.trim().toUpperCase()));
  const seen = new Set<string>();
  const entries: CastEntry[] = [];
  for (const page of pages) {
    let listing = CAST_HEADING.test(page.name);
    /** The entry the paragraph before listed, and whether a slash closed it. */
    let last: { entry: CastEntry | null; closes: boolean } | null = null;
    const body = readPageFile(page.text)
      .body.split("\n")
      .filter((line) => line.trim() !== FOOT_MARK)
      .join("\n");
    for (const paragraph of openingParagraphs(body)) {
      if (paragraph.heading) {
        listing = CAST_HEADING.test(paragraph.text);
        last = null;
        continue;
      }
      if (!listing) continue;
      if (!paragraph.text.trim()) continue;
      const read = listedIn(paragraph, cues);
      if (!read.names.length) {
        last = null;
        continue;
      }
      const fresh = read.names.filter((name) => !seen.has(name));
      for (const name of fresh) seen.add(name);
      let entry: CastEntry | null = last && (last.closes || read.opens) ? last.entry : null;
      if (entry) entry.names.push(...fresh);
      else if (fresh.length) {
        entry = { names: fresh, page: page.id };
        entries.push(entry);
      }
      last = { entry, closes: read.closes };
    }
  }
  return entries;
}

/**
 * The names a set of pages lists, each once, in page order: every actor's
 * roles from `castOnPages`, a doubled actor's side by side. The script's
 * names in directions take these with the speakers.
 */
export function namesOnPages(
  pages: readonly FrontPageSource[],
  speakers?: Iterable<string>,
): string[] {
  return castOnPages(pages, speakers).flatMap((entry) => entry.names);
}

/**
 * The cast a page's `{cast}` component prints
 * (docs/app/formatting/formats-and-layout.md#FMT-187): everyone who speaks
 * but those the same page lists in its own words, so a name typed on a
 * self-filling page is not printed twice.
 */
export function castShownOn(
  page: { name?: string; text: string },
  cast: readonly string[],
): string[] {
  if (!cast.length || !/\{cast[ }]/.test(page.text)) return [...cast];
  const own = new Set(namesOnPages([{ id: "", name: page.name ?? "", text: page.text }], cast));
  if (!own.size) return [...cast];
  return cast.filter((name) => !own.has(name.trim().toUpperCase()));
}

/** The play's details as one page's fields show them: its `{cast}` as `castShownOn` reads it. */
export function detailsForPage(
  fm: FrontMatter,
  page: { name?: string; text: string },
): FrontMatter {
  if (!fm.cast?.length) return fm;
  const cast = castShownOn(page, fm.cast);
  return cast.length === fm.cast.length ? fm : { ...fm, cast };
}
