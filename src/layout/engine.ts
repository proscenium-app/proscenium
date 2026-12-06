// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The layout/pagination engine — the single source of truth for where pages
 * break. Pure and DOM-free: (blocks + format spec) → pages of positioned
 * lines. The paginated editor view and the PDF exporter both consume this
 * output, so their page counts can never disagree (the brief's core
 * requirement).
 *
 * Geometry model: a page is a grid of `maxLinesPerPage(spec)` rows, one line
 * pitch each. Blocks wrap greedily on the Courier character grid
 * (format/metrics.ts), or by the measured widths of a proportional face
 * (format/measure.ts, docs/app/formatting/formats-and-layout.md#FMT-191);
 * vertical gaps are blank rows, collapsing to
 * max(prev.spacingAfter, next.spacingBefore) — exactly what the generated
 * editor CSS produces via margin collapsing.
 *
 * Pagination policy comes entirely from spec.pagination + per-element flags:
 * keepWithNext chains (a cue is never stranded at a page bottom), dialogue
 * splits with a re-printed "CUE (CONT'D)" and min-lines on both sides, action
 * splits with min-lines, acts and pageBreak elements force new pages.
 */
import { trailingExtension } from "../fountain/cue";
import {
  enterHeading,
  fillSlot,
  numberHeadings,
  slotValues,
  START_POSITION,
  type PagePosition,
} from "./furniture";
import type { FrontBlock, FrontBox, FrontPage } from "./front-pages";
import { backPagesFor, frontPagesFor } from "./page-files";
import type { BlockNode, BlockType, Doc, FrontMatter } from "../fountain/model";
import { hasOwnBrackets } from "../format/brackets";
import { charAdvanceIn, charsPerLine } from "../format/metrics";
import {
  TIGHT_BREAK_EM,
  cellIn,
  cellsPerLine,
  charEm,
  emToIn,
  inToEm,
  measuredFace,
  sumEms,
  textEms,
} from "../format/measure";
import type { FaceWidthTable } from "../format/faces";
import {
  dualColumnsIn,
  elementColumnIn,
  maxLinesPerPage,
  linePitchIn,
  pageSizeIn,
  textBlockWidthIn,
  type ElementAlign,
  type ElementFontStyle,
  type ElementFormat,
  type FormatSpec,
} from "../format/spec";

/** The four pages a play's front matter fields and texts print. A page kept as
 * a file of the play's Front Matter folder is its own kind: its id. */
export type FrontSheetKind = "title" | "characters" | "setting" | "production";

export { PRODUCTION_NOTES_HEADING } from "./front-pages";

export interface FrontMatterLine {
  text: string;
  runs?: StyleRun[];
  row: number;
  xIn: number;
  fontStyle: ElementFontStyle;
  /** How its paragraph sits across the text block; `xIn` is where this line lands. */
  align: ElementAlign;
  /** One semantic paragraph may span several physical sheets. */
  paragraphId: string;
  role: "heading" | "paragraph" | "cast";
  /** A title page's own title from a page file, which a word processor sets in its Title style. */
  titleStyle?: true;
  /**
   * The cell its block's lines start at, when the writer put it there
   * (docs/app/formatting/formats-and-layout.md#FMT-182): a word processor
   * indents the paragraph by it.
   */
  cell?: number;
  /**
   * On a paragraph's first line only: its whole text and emphasis, unwrapped,
   * and the blank rows the format puts above it when it follows another, for
   * a writer that flows text rather than drawing lines — the .docx and .odt
   * export (docs/app/formatting/formats-and-layout.md#FMT-150).
   */
  source?: { text: string; runs: StyleRun[]; gapRows: number };
  /**
   * The text box it stands in (docs/app/formatting/formats-and-layout.md#FMT-216):
   * a word processor sets its paragraph between the box's edges, in inches
   * from each side of the text block, with a rule round it for a border.
   */
  box?: { id: string; leftIn: number; rightIn: number; border?: true };
}

/**
 * Where a text box stands on a sheet: its rows, from `top` up to `bottom`,
 * and its edges across the text block in inches. A border is drawn half a
 * cell outside its edges and half a row above and below its rows.
 */
export interface SheetBox {
  /** The box's id: its first paragraph's. */
  id: string;
  top: number;
  bottom: number;
  xIn: number;
  widthIn: number;
  border?: true;
}

/**
 * Where a text box's border is drawn: half a cell outside its edges and half
 * a row above and below its rows (docs/app/formatting/formats-and-layout.md#FMT-216),
 * in inches across the text block and rows down the sheet.
 */
export function boxRule(
  box: SheetBox,
  spec: FormatSpec,
): { xIn: number; widthIn: number; top: number; bottom: number } {
  const half = cellIn(spec) / 2;
  return {
    xIn: box.xIn - half,
    widthIn: box.widthIn + 2 * half,
    top: box.top - 0.5,
    bottom: box.bottom + 0.5,
  };
}

export interface FrontMatterPage {
  /** The page the sheet is part of: one of the four (`FrontSheetKind`), or a page file's own. */
  kind: string;
  /** A page file's name, which an export names its sheets by; the four are named by src/pdf/plan.ts. */
  label?: string;
  /** Where the page's words are kept (`FrontPage.source`): the page view opens it by this. */
  source?: string;
  lines: FrontMatterLine[];
  /** The text boxes on it, each with the rows it has on this sheet. */
  boxes?: SheetBox[];
}

/** The same character grid and wrapping policy as the script body. Front
 * sheets have their own spacing from the format, remain unnumbered, and may
 * continue across any number of pages. Renderers only draw these positions. */
export function paginateFrontMatter(
  fm: FrontMatter | null | undefined,
  spec: FormatSpec,
): FrontMatterPage[] {
  return spec.frontMatter.placement === "inline"
    ? []
    : layoutFrontPages(frontPagesFor(fm, spec.frontMatter), spec);
}

/**
 * The sheets a script's pages after it print
 * (docs/app/formatting/formats-and-layout.md#FMT-174), laid out by the same
 * loop as the pages before it: unnumbered, with no header or footer, each page
 * from a sheet of its own. Whatever the format's placement of its opening:
 * nothing at the end runs in with a numbered page.
 */
export function paginateBackMatter(
  fm: FrontMatter | null | undefined,
  spec: FormatSpec,
): FrontMatterPage[] {
  return layoutFrontPages(backPagesFor(fm, spec.frontMatter), spec);
}

/**
 * How a page written as a file sits on its sheet, in rows of the format's
 * line: where its first line stands, and the blank rows between one
 * paragraph and the next. The page's own editor sets its words by these, so
 * a page is written where it prints
 * (docs/app/formatting/formats-and-layout.md#FMT-177); `layoutFrontPages`
 * below is the print's, and the two agree on an unwrapped page.
 */
export function frontSheetMetrics(
  spec: FormatSpec,
  layout: "title" | "top" | "third",
): { topRows: number; gapRows: number } {
  const policy = spec.frontMatter;
  const capacity = Math.max(1, maxLinesPerPage(spec));
  const titleTop =
    (pageSizeIn(spec).heightIn * policy.titleTopFraction - spec.page.margins.top) /
    linePitchIn(spec);
  const top = layout === "top" ? policy.sectionTopRows : titleTop;
  return {
    topRows: Math.min(capacity - 1, Math.max(0, top)),
    gapRows: layout === "title" ? policy.titleGapRows : policy.fieldGapRows,
  };
}

/** A printed line's cells on its row of a sheet: from `from` up to `to`, in cells of the text block. */
export interface PlacedSpan {
  row: number;
  from: number;
  to: number;
}

/**
 * Whether two lines would meet: on the same row, with less than a cell
 * between them. Rows of a page's head are whole and its other rows can stand
 * a part of a row down (a third of the paper is seldom a whole row), so "the
 * same row" is any two less than a row apart.
 */
export function spansMeet(a: PlacedSpan, b: PlacedSpan): boolean {
  return Math.abs(a.row - b.row) < 1 && a.from < b.to + 1 && b.from < a.to + 1;
}

/** Where one paragraph of a page stands on its sheets: what the page's own editor moves it from. */
export interface PlacedBlock {
  /** The id its printed lines carry. */
  id: string;
  band: "head" | "main" | "foot";
  /** Which of its band's top-level blocks it came from (`FrontBlock.top`). */
  top?: number;
  /** Which of the page's sheets its first row is on. */
  sheet: number;
  /** Its first row. */
  row: number;
  /** Each of its printed lines; none for a blank row. */
  lines: PlacedSpan[];
  blank: boolean;
  /** It stands beside the paragraph before it, as its file asks. */
  beside: boolean;
}

/** One page laid out: its sheets, and where each of its paragraphs stands. */
export interface PlacedPage {
  sheets: FrontMatterPage[];
  placed: PlacedBlock[];
  /** The first sheet's row the page's own first line stands on, with nothing above it. */
  mainTop: number;
}

/**
 * A page's blocks in runs that share an id: the lines one paragraph prints,
 * or every paragraph of one text box.
 */
function paragraphsOf(blocks: readonly FrontBlock[]): FrontBlock[][] {
  const out: FrontBlock[][] = [];
  const key = (block: FrontBlock) => block.box?.key ?? block.id;
  for (const block of blocks) {
    const last = out[out.length - 1];
    if (last && key(last[0]!) === key(block)) last.push(block);
    else out.push([block]);
  }
  return out;
}

/**
 * One page on its sheets (docs/app/formatting/formats-and-layout.md#FMT-182).
 * Its head stands from the top of the sheet; its own blocks from a third of
 * the paper down for a title page and the format's section top for the rest,
 * or under a head that reaches further; its foot at the bottom of the sheet
 * with at least the format's gap above it. A block's `rows` stand above it in
 * place of the format's gap, its `cell` is where its lines start, and one
 * `beside` the paragraph before it starts on that paragraph's first row when
 * no line of the two would meet. Blocks wrap on the script's own character
 * grid and continue onto more sheets.
 */
function layoutPage(page: FrontPage, spec: FormatSpec): PlacedPage {
  const policy = spec.frontMatter;
  const width = textBlockWidthIn(spec);
  // One cell: a character of the grid, or a measured face's digit (docs/app/formatting/formats-and-layout.md#FMT-191).
  const cpl = cellsPerLine(spec, width);
  const advance = cellIn(spec);
  const table = measuredFace(spec);
  const capacity = Math.max(1, maxLinesPerPage(spec));
  const titleTop =
    (pageSizeIn(spec).heightIn * policy.titleTopFraction - spec.page.margins.top) /
    linePitchIn(spec);
  const sectionTop = Math.min(capacity - 1, policy.sectionTopRows);
  const mainTop = Math.min(
    capacity - 1,
    Math.max(0, page.top === "title" ? titleTop : policy.sectionTopRows),
  );

  /**
   * Where a text box stands across the text block, in cells: its width, never
   * wider than the text block, and its cell, pulled in until it fits
   * (docs/app/formatting/formats-and-layout.md#FMT-216).
   */
  const frameOf = (box: FrontBox) => {
    const room = Math.max(1, Math.floor(cpl + 1e-9));
    const cells = Math.max(1, Math.min(room, Math.round(box.width ?? room / 2)));
    return { cell: Math.max(0, Math.min(box.cell ?? 0, room - cells)), width: cells };
  };
  /**
   * A block's lines, and the cell they start at: pulled in when it would run
   * off the text block. Each line's width is in cells: its characters on the
   * grid, its measured width over a digit's for a proportional face. A text
   * box's paragraph wraps at the box's width.
   */
  const wrapped = (block: FrontBlock) => {
    if (table) return wrappedMeasured(block, table);
    if (block.box) {
      const frame = frameOf(block.box);
      const lines = wrapText(block.text, frame.width).map((line) => {
        const text = block.text.slice(line.start, line.end).replace(/ +$/, "");
        return { start: line.start, text, cells: text.length };
      });
      return { cell: undefined, lines };
    }
    let cell = block.cell;
    if (cell !== undefined) {
      const longest = Math.max(0, ...block.text.split("\n").map((line) => line.length));
      cell = Math.max(
        0,
        longest <= cpl ? Math.min(cell, cpl - longest) : Math.min(cell, Math.floor(cpl / 2)),
      );
    }
    const lines = wrapText(block.text, cpl - (cell ?? 0)).map((line) => {
      const text = block.text.slice(line.start, line.end).replace(/ +$/, "");
      return { start: line.start, text, cells: text.length };
    });
    return { cell, lines };
  };
  const wrappedMeasured = (block: FrontBlock, widths: FaceWidthTable) => {
    const ems = textEms(widths, block.text, block.fontStyle, block.runs);
    const emPerCell = inToEm(spec, advance);
    const cellsOf = (start: number, end: number) => sumEms(ems, start, end) / emPerCell;
    let cell = block.box ? undefined : block.cell;
    if (cell !== undefined) {
      let longest = 0;
      let start = 0;
      for (const line of block.text.split("\n")) {
        longest = Math.max(longest, cellsOf(start, start + line.length));
        start += line.length + 1;
      }
      cell = Math.max(
        0,
        longest <= cpl + 1e-9
          ? Math.min(cell, Math.floor(cpl - longest + 1e-9))
          : Math.min(cell, Math.floor(cpl / 2)),
      );
    }
    const room = block.box ? frameOf(block.box).width * advance : width - (cell ?? 0) * advance;
    const lines = wrapMeasured(block.text, ems, inToEm(spec, room)).map((line) => {
      const text = block.text.slice(line.start, line.end).replace(/ +$/, "");
      return { start: line.start, text, cells: cellsOf(line.start, line.start + text.length) };
    });
    return { cell, lines };
  };
  /**
   * Where a line of a block starts across the text block, in inches: at the
   * writer's cell, or where the block's alignment sets it.
   */
  /** A text box as each of its lines tells a word processor: its edges, in inches from the text block's. */
  const lineBox = (box: FrontBox) => {
    const frame = frameOf(box);
    return {
      id: box.key,
      leftIn: frame.cell * advance,
      rightIn: Math.max(0, width - (frame.cell + frame.width) * advance),
      ...(box.border ? { border: true as const } : {}),
    };
  };
  const startOf = (block: FrontBlock, cell: number | undefined, length: number) => {
    const textWidth = length * advance;
    if (block.box) {
      // In a text box, its alignment is across the box.
      const frame = frameOf(block.box);
      const room = frame.width * advance;
      return (
        frame.cell * advance +
        (block.align === "center"
          ? Math.max(0, (room - textWidth) / 2)
          : block.align === "right"
            ? Math.max(0, room - textWidth)
            : 0)
      );
    }
    return cell !== undefined
      ? cell * advance
      : block.align === "center"
        ? Math.max(0, (width - textWidth) / 2)
        : block.align === "right"
          ? Math.max(0, width - textWidth)
          : 0;
  };

  /**
   * A run of sheets being written. `limit` is the rows a sheet holds; a
   * measure, which only asks how tall a foot is, has no limit and writes
   * nothing anyone reads.
   */
  const writer = (limit: number, measure: boolean) => {
    const sheets: FrontMatterPage[] = [];
    const placed: PlacedBlock[] = [];
    let current: FrontMatterPage = { kind: page.kind, lines: [] };
    let row = 0;
    /** The row under everything on this sheet: where a block that is beside nothing starts from. */
    let floor = 0;
    /** Whether a gap means anything yet: something stands on this sheet. */
    let begun = measure;
    /** A sheet the page ran on to: what opens it takes no gap. */
    let continued = false;
    let taken: PlacedSpan[] = [];
    /** The first row of the paragraph before, for one that stands beside it. */
    let anchor: number | null = null;
    /** A bordered text box stands just above: what goes under it keeps a blank row. */
    let ruled = false;
    /**
     * A row of a text box on the sheet being written: its frame there grows to
     * hold it, and no other block's words may stand on it.
     */
    const boxRow = (block: FrontBlock, at: number) => {
      const box = block.box!;
      const frame = frameOf(box);
      taken.push({ row: at, from: frame.cell, to: frame.cell + frame.width });
      const boxes = (current.boxes ??= []);
      const piece = boxes.find((b) => b.id === box.key);
      if (piece) {
        piece.top = Math.min(piece.top, at);
        piece.bottom = Math.max(piece.bottom, at + 1);
      } else
        boxes.push({
          id: box.key,
          top: at,
          bottom: at + 1,
          xIn: frame.cell * advance,
          widthIn: frame.width * advance,
          ...(box.border ? { border: true as const } : {}),
        });
    };
    const open = (at: number, runOn: boolean) => {
      current = {
        kind: page.kind,
        ...(page.label ? { label: page.label } : {}),
        ...(page.source ? { source: page.source } : {}),
        lines: [],
      };
      sheets.push(current);
      row = Math.min(limit - 1, Math.max(0, at));
      floor = row;
      begun = measure;
      continued = runOn;
      taken = [];
      anchor = null;
      ruled = false;
    };
    const emit = (
      block: FrontBlock,
      cell: number | undefined,
      line: { start: number; text: string; cells: number },
      first: boolean,
    ) => {
      const xIn = startOf(block, cell, line.cells);
      const from = xIn / advance;
      const clipped = block.runs
        .filter((r) => r.end > line.start && r.start < line.start + line.text.length)
        .map((r) => ({
          ...r,
          start: Math.max(0, r.start - line.start),
          end: Math.min(line.text.length, r.end - line.start),
        }));
      current.lines.push({
        text: line.text,
        row,
        xIn,
        fontStyle: block.fontStyle,
        align: cell !== undefined ? "left" : block.align,
        paragraphId: block.id,
        role: block.role,
        ...(cell ? { cell } : {}),
        ...(clipped.length ? { runs: clipped } : {}),
        ...(first
          ? { source: { text: block.text, runs: block.runs, gapRows: block.rows ?? block.gap } }
          : {}),
        ...(block.titleStyle ? { titleStyle: block.titleStyle } : {}),
        ...(block.box ? { box: lineBox(block.box) } : {}),
      });
      if (block.box) {
        // A text box's row is the box's across its width: no other words stand on it.
        boxRow(block, row);
        const frame = frameOf(block.box);
        return { row, from: frame.cell, to: frame.cell + frame.width };
      }
      const span = { row, from, to: from + line.cells };
      taken.push(span);
      return span;
    };
    /** Where a paragraph's lines would stand from `at`, and the row under them. */
    const spansFrom = (group: FrontBlock[], at: number) => {
      const spans: PlacedSpan[] = [];
      let r = at;
      for (const [i, block] of group.entries()) {
        if (i) r += block.rows ?? block.gap;
        const frame = block.box ? frameOf(block.box) : null;
        if (block.blank) {
          if (frame) spans.push({ row: r, from: frame.cell, to: frame.cell + frame.width });
          r += 1;
          continue;
        }
        if (!block.text.trim()) continue;
        const { cell, lines } = wrapped(block);
        for (const line of lines) {
          const from = frame ? frame.cell : startOf(block, cell, line.cells) / advance;
          spans.push({ row: r, from, to: frame ? frame.cell + frame.width : from + line.cells });
          r += 1;
        }
      }
      return { spans, under: r };
    };
    /** Where a paragraph's lines would stand from `at`, when it is beside the one before. */
    const beside = (group: FrontBlock[], at: number): PlacedSpan[] | null => {
      const { spans, under: r } = spansFrom(group, at);
      if (r > limit) return null;
      return spans.some((span) => taken.some((other) => spansMeet(span, other))) ? null : spans;
    };
    const paragraph = (group: FrontBlock[], band: PlacedBlock["band"]) => {
      const head = group[0]!;
      const at = head.beside && anchor !== null && !continued ? anchor + (head.rows ?? 0) : null;
      const stands = at !== null && beside(group, at) !== null;
      if (stands) row = at!;
      else row = Math.max(row, floor);
      const record: PlacedBlock = {
        id: head.id,
        band,
        ...(head.top !== undefined ? { top: head.top } : {}),
        sheet: Math.max(0, sheets.length - 1),
        row,
        lines: [],
        blank: group.every((block) => block.blank),
        beside: stands,
      };
      let opened = false;
      // The writer's rows always stand, but for what opens a sheet the page
      // ran on to; the format's gap only once something stands above. A
      // bordered text box keeps a blank row from the lines above and below it
      // (docs/app/formatting/formats-and-layout.md#FMT-216).
      const gapOf = (block: FrontBlock, i: number) => {
        if (stands && !i) return 0;
        const gap =
          block.rows !== undefined && !(head.beside && !i)
            ? continued && !begun
              ? 0
              : block.rows
            : begun
              ? block.gap
              : 0;
        return !i && begun && (ruled || head.box?.border) ? Math.max(gap, 1) : gap;
      };
      // A text box travels whole to the next sheet when what is left will not
      // hold it; one taller than a sheet breaks as a paragraph does.
      if (head.box && !stands && current.lines.length) {
        const height = spansFrom(group, 0).under;
        if (height && row + gapOf(head, 0) + height > limit && height <= limit - sectionTop)
          open(policy.sectionTopRows, true);
      }
      for (const [i, block] of group.entries()) {
        const gap = gapOf(block, i);
        if (block.blank) {
          // A blank row the sheet has no room for is no row of the next.
          if (row + gap + 1 <= limit) {
            row += gap + 1;
            begun = true;
            if (block.box) boxRow(block, row - 1);
          }
          if (!opened) {
            record.row = row - 1;
            record.sheet = Math.max(0, sheets.length - 1);
            opened = true;
          }
          continue;
        }
        if (!block.text.trim()) {
          // A measure counts the gap of a line of spaces, as a foot's height always has.
          if (measure) row += block.gap;
          continue;
        }
        const { cell, lines } = wrapped(block);
        const want = lines.length + (block.keepWithNext ? policy.headingGapRows + 1 : 0);
        // A short entry travels whole; an entry larger than a page splits. Never
        // create an empty sheet just to honor an impossible oversized gap.
        if (
          !stands &&
          !head.box &&
          current.lines.length &&
          row + gap + want > limit &&
          want <= limit - sectionTop
        )
          open(policy.sectionTopRows, true);
        else row += gap;
        let first = true;
        for (const line of lines) {
          if (row + 1 > limit && current.lines.length) open(policy.sectionTopRows, true);
          row = Math.min(row, limit - 1);
          if (!opened) {
            record.row = row;
            record.sheet = Math.max(0, sheets.length - 1);
            opened = true;
          }
          record.lines.push(emit(block, cell, line, first));
          begun = true;
          first = false;
          row += 1;
        }
      }
      if (!opened) return;
      placed.push(record);
      anchor = record.sheet === sheets.length - 1 ? record.row : null;
      floor = Math.max(floor, row);
      ruled = !!head.box?.border;
    };
    return {
      sheets,
      placed,
      open,
      paragraph,
      /** The row under everything written so far. */
      under: () => Math.max(row, floor),
      /** Carry on from `at`, as a band that starts there does. */
      from: (at: number) => {
        row = at;
        floor = at;
        anchor = null;
      },
    };
  };

  const out = writer(capacity, false);
  const head = paragraphsOf(page.head ?? []);
  out.open(head.length ? 0 : mainTop, false);
  for (const group of head) out.paragraph(group, "head");
  if (head.length) out.from(Math.max(out.under(), mainTop));
  for (const group of paragraphsOf(page.blocks)) out.paragraph(group, "main");
  const foot = paragraphsOf(page.foot);
  if (foot.length) {
    const measure = writer(Number.POSITIVE_INFINITY, true);
    measure.open(0, false);
    for (const group of foot) measure.paragraph(group, "foot");
    const height = measure.under();
    if (height) {
      out.from(
        Math.max(
          out.under() + policy.titleContactGapRows,
          capacity - policy.contactBottomRows - height,
        ),
      );
      for (const group of foot) out.paragraph(group, "foot");
    }
  }
  return { sheets: out.sheets, placed: out.placed, mainTop };
}

/**
 * A page with `count` of the rows its writer left taken out, the last first:
 * a blank row whole, and a block's rows down to the gap the format would put
 * there. Null when it has not that many to give.
 */
function tightened(page: FrontPage, count: number): FrontPage | null {
  let left = count;
  const band = (blocks: readonly FrontBlock[]): FrontBlock[] => {
    const out: FrontBlock[] = [];
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i]!;
      if (left > 0 && block.blank && !block.beside) {
        left -= 1;
        continue;
      }
      if (left > 0 && block.rows !== undefined && !block.beside && block.rows > block.gap) {
        const take = Math.min(left, block.rows - block.gap);
        left -= take;
        out.unshift({ ...block, rows: block.rows - take });
        continue;
      }
      out.unshift(block);
    }
    return out;
  };
  const foot = band(page.foot);
  const blocks = band(page.blocks);
  const head = page.head ? band(page.head) : undefined;
  return left > 0 ? null : { ...page, ...(head ? { head } : {}), blocks, foot };
}

/**
 * One page as it prints, and where each of its paragraphs stands. A page that
 * would run on to a second sheet only because of rows its writer left (a play
 * moved to a format with a shorter sheet) gives those rows up, the last first,
 * until it stands on one: the words keep their order and their sheet.
 */
export function placeFrontPage(page: FrontPage, spec: FormatSpec): PlacedPage {
  const one = (laid: PlacedPage) => laid.sheets.filter((sheet) => sheet.lines.length).length <= 1;
  const whole = layoutPage(page, spec);
  if (one(whole)) return whole;
  // Every row the writer left, given up: if the page still runs on, it is a
  // page too long for one sheet, and keeps them all.
  const all = [...(page.head ?? []), ...page.blocks, ...page.foot].reduce(
    (sum, block) =>
      sum +
      (block.beside
        ? 0
        : block.blank
          ? 1
          : block.rows !== undefined && block.rows > block.gap
            ? block.rows - block.gap
            : 0),
    0,
  );
  const at = (count: number) => {
    const tighter = tightened(page, count);
    return tighter ? layoutPage(tighter, spec) : null;
  };
  let fits = all ? at(all) : null;
  if (!fits || !one(fits)) return whole;
  // The fewest that will do: giving up more never makes a page longer.
  let low = 1;
  let high = all;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const laid = at(mid);
    if (laid && one(laid)) {
      fits = laid;
      high = mid;
    } else low = mid + 1;
  }
  return fits;
}

/**
 * Every sheet the pages before the script print, whichever the placement: one
 * loop for every page (src/layout/front-pages.ts says what each page holds).
 * Each page starts a sheet of its own (`placeFrontPage`). An inline opening is
 * one page whose sheets are the first numbered pages' openings (`paginate`,
 * below).
 */
export function layoutFrontPages(frontPages: FrontPage[], spec: FormatSpec): FrontMatterPage[] {
  return frontPages
    .flatMap((page) => placeFrontPage(page, spec).sheets)
    .filter((page) => page.lines.length);
}

/** An inline style span over a block's print text. */
export interface StyleRun {
  start: number;
  end: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/** Maps a print-text span back to the caller's source coordinates (model
 * offsets for the PDF path, ProseMirror positions for the editor plugin). */
export interface SourceSegment {
  printStart: number;
  srcStart: number;
  len: number;
}

/** One block prepared for layout: print text with decorations applied. */
export interface LayoutBlock {
  type: BlockType;
  sourceIndex: number;
  /** Print text: notes stripped, transform + parens + cue extension applied. */
  text: string;
  runs: StyleRun[];
  srcMap: SourceSegment[];
  /** Bare cue name (character blocks) — the "(CONT'D)" re-print uses this. */
  cueName?: string;
  /** Fountain `^` — this cue opens the RIGHT half of a dual-dialogue pair. */
  dual?: boolean;
}

export interface LayoutLine {
  kind: "text" | "contd";
  type: BlockType;
  /** Source block index; -1 for the synthetic (CONT'D) cue line. */
  sourceIndex: number;
  /** Print-text char range [start, end) this line covers (0/0 for contd). */
  start: number;
  end: number;
  text: string;
  runs: StyleRun[];
  /** Grid row on the page, 0-based from the text-block top. */
  row: number;
  /** Text start, inches from the text-block left edge (alignment applied). */
  xIn: number;
  /**
   * This line ends at a break a web view might not take: the word after it
   * would have ended just past the column, so the page view breaks the line
   * itself (docs/app/formatting/formats-and-layout.md#FMT-192). Only a
   * proportional face's lines carry it.
   */
  tight?: true;
}

export interface HeaderText {
  left?: string;
  center?: string;
  right?: string;
}

/** Where a page begins — the editor's break widgets anchor here. */
export interface PageBreakInfo {
  /** Source index of the block the new page starts in (or with). */
  sourceIndex: number;
  /** Char offset (caller coordinates) when the break splits a block. */
  srcOffset: number | null;
  /** Text of the synthetic re-printed cue, e.g. "MARA (CONT'D)". */
  contd: string | null;
}

export interface LayoutPage {
  /** Printed page number, 1-based. */
  pageNumber: number;
  /** Resolved header slots; null when suppressed (first page) or empty. */
  header: HeaderText | null;
  /**
   * Resolved footer slots, the same way. The schema always had a footer and
   * nothing drew it; it lives in the bottom margin, so it moves no line.
   */
  footer: HeaderText | null;
  /** Compact front matter on numbered pages; it consumes the body row grid. */
  intro?: FrontMatterLine[];
  lines: LayoutLine[];
  usedRows: number;
  /** Blank rows the editor adds below the last line to fill the sheet
   * exactly (the last block's trailing spacing already renders as margin). */
  fillRows: number;
  breakBefore?: PageBreakInfo;
}

export interface LayoutMeta {
  title?: string;
  author?: string;
  frontMatter?: FrontMatter | null;
}

export interface LayoutResult {
  pages: LayoutPage[];
  maxRows: number;
}

/* ------------------------------------------------------------------ */
/* Block preparation                                                    */
/* ------------------------------------------------------------------ */

export interface RawPiece {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Start of this piece in the caller's source coordinates. */
  srcStart: number;
}

/** Length-preserving uppercase, so print↔source offsets stay aligned (the
 * rare expanding case, ß→SS, keeps the original character; the DOM's CSS
 * text-transform may differ by one cell there — an accepted edge). */
function upper(text: string): string {
  let out = "";
  for (const ch of text) {
    const u = ch.toUpperCase();
    out += u.length === ch.length ? u : ch;
  }
  return out;
}

/** The first `n` characters of a block's pieces: a cue's name without its extension. */
function clipPieces(pieces: RawPiece[], n: number): RawPiece[] {
  const out: RawPiece[] = [];
  let used = 0;
  for (const piece of pieces) {
    if (used >= n) break;
    const room = n - used;
    out.push(piece.text.length <= room ? piece : { ...piece, text: piece.text.slice(0, room) });
    used += Math.min(piece.text.length, room);
  }
  return out;
}

/**
 * Assemble one LayoutBlock from extracted inline pieces. Returns null for
 * blocks the format excludes from print (synopsis, boneyard — pageBreak is
 * kept: it carries the forced-break flag).
 */
export function buildLayoutBlock(args: {
  type: BlockType;
  pieces: RawPiece[];
  spec: FormatSpec;
  sourceIndex: number;
  /** Character extension attr, e.g. "(O.S.)" — appended to the print cue. */
  extension?: string | null;
  /** Fountain `^` on a character block. */
  dual?: boolean;
}): LayoutBlock | null {
  const { type, spec, sourceIndex } = args;
  const el = spec.elements[type];
  if (!el.print && type !== "pageBreak") return null;

  // A cue's extension arrives as TEXT from the editor, where the writer can see
  // it (editor/bridge.ts), and as the attribute from a parsed file. Both print
  // the same way: the name takes the format's transform and names the (CONT'D)
  // re-print, and the extension follows it as written.
  let pieces = args.pieces;
  let extension = args.extension ?? null;
  if (type === "character" && !extension) {
    const found = trailingExtension(pieces.map((p) => p.text).join(""));
    if (found && found.at > 0) {
      extension = found.extension;
      pieces = clipPieces(pieces, found.at);
    }
  }

  let text = "";
  const runs: StyleRun[] = [];
  const srcMap: SourceSegment[] = [];
  for (const piece of pieces) {
    if (!piece.text) continue;
    const start = text.length;
    text += piece.text;
    srcMap.push({ printStart: start, srcStart: piece.srcStart, len: piece.text.length });
    if (piece.bold || piece.italic || piece.underline) {
      runs.push({
        start,
        end: text.length,
        bold: !!piece.bold,
        italic: !!piece.italic,
        underline: !!piece.underline,
      });
    }
  }

  if (el.textTransform === "uppercase") text = upper(text);
  const cueName = type === "character" ? text : undefined;
  if (type === "character" && extension) text = `${text} ${extension}`;
  // A line with its own brackets gets no second pair
  // (docs/app/formatting/formats-and-layout.md#FMT-214).
  if (el.parenWrap && !hasOwnBrackets(text)) {
    text = `(${text})`;
    for (const run of runs) {
      run.start += 1;
      run.end += 1;
    }
    for (const seg of srcMap) seg.printStart += 1;
  }
  text += el.suffix;
  if (el.underline)
    runs.push({ start: 0, end: text.length, bold: false, italic: false, underline: true });

  const block: LayoutBlock = { type, sourceIndex, text, runs, srcMap, cueName };
  if (type === "character" && args.dual) block.dual = true;
  return block;
}

/**
 * A block whose only inline content is notes (`[[ ]]` on its own line) prints
 * NOTHING — not even a blank line. Anything less than a full skip would let a
 * comment move a page break (docs/app/writing/comments.md#COMM-D4). A genuinely empty block
 * (no children at all) keeps its line: that is the caret's row while typing.
 */
function isNoteOnlyContent(content: BlockNode["content"]): boolean {
  const nodes = content ?? [];
  return (
    nodes.some((n) => n.type === "note") &&
    !nodes.some((n) => n.type === "text" && n.text.length > 0)
  );
}

/** Prepare a whole document (model JSON) — the PDF path's entry point. */
export function blocksFromDoc(doc: Doc, spec: FormatSpec): LayoutBlock[] {
  const out: LayoutBlock[] = [];
  doc.content.forEach((block: BlockNode, sourceIndex: number) => {
    if (isNoteOnlyContent(block.content)) return;
    const pieces: RawPiece[] = [];
    let srcOffset = 0;
    for (const inline of block.content ?? []) {
      if (inline.type === "text") {
        const marks = inline.marks ?? [];
        pieces.push({
          text: inline.text,
          bold: marks.some((m) => m.type === "strong"),
          italic: marks.some((m) => m.type === "em"),
          underline: marks.some((m) => m.type === "underline"),
          srcStart: srcOffset,
        });
        srcOffset += inline.text.length;
      }
      // Notes ([[ ]]) are print-invisible: skipped, contributing no width.
    }
    const extension =
      block.type === "character" ? ((block.attrs?.extension as string | null) ?? null) : null;
    const built = buildLayoutBlock({
      type: block.type,
      pieces,
      spec,
      sourceIndex,
      extension,
      dual: block.type === "character" && block.attrs?.dual === true,
    });
    if (built) out.push(built);
  });
  return out;
}

/** Map a print-text offset back to the caller's source coordinates. */
export function printOffsetToSrc(block: LayoutBlock, printOffset: number): number | null {
  let best: number | null = null;
  for (const seg of block.srcMap) {
    if (printOffset < seg.printStart) return best ?? seg.srcStart;
    if (printOffset < seg.printStart + seg.len) {
      return seg.srcStart + (printOffset - seg.printStart);
    }
    best = seg.srcStart + seg.len;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Wrapping                                                             */
/* ------------------------------------------------------------------ */

export interface WrappedLine {
  start: number;
  end: number;
  /** A proportional break a web view might not take (LayoutLine.tight). */
  tight?: true;
}

const BREAK_AFTER = new Set(["-", "–", "—"]); // hyphen, en, em dash

/** Characters no line starts with: closing punctuation and quotation marks. */
const NO_BREAK_BEFORE = new Set([",", ".", ";", ":", "!", "?", ")", "]", "}", "”", "’", "'", '"']);
/** Characters no line ends with: opening brackets and quotation marks. */
const NO_BREAK_AFTER = new Set(["(", "[", "{", "“", "‘", "”", "’", "'", '"']);

/**
 * Whether a web view may end a line between `text[at - 1]` and `text[at]`,
 * no space between them, by the Unicode line-breaking rules browsers follow
 * (UAX #14): after a hyphen or dash, but never before closing punctuation,
 * inside a minus, or between two em dashes; and before an em dash that follows
 * a word (its class, B2, breaks on either side). Both wraps break inside a word
 * only here, the grid's and a measured face's alike, so the page breaks where
 * the paginator does in every face
 * (docs/app/formatting/formats-and-layout.md#FMT-191,
 * docs/app/formatting/formats-and-layout.md#FMT-198).
 */
function breaksInsideWord(text: string, at: number): boolean {
  const before = text[at - 1];
  const after = text[at];
  if (NO_BREAK_BEFORE.has(after)) return false;
  if (before === "—" && after === "—") return false;
  if (BREAK_AFTER.has(before)) return !isMinus(text, at);
  return after === "—" && !NO_BREAK_AFTER.has(before) && !BREAK_AFTER.has(before);
}

/**
 * A hyphen before a digit that starts a word, or follows an opening bracket,
 * is a minus, and holds to the digit: "-40" stays whole where "555-1234"
 * breaks after its hyphen, in Chromium and WebKit alike.
 */
function isMinus(text: string, at: number): boolean {
  if (text[at - 1] !== "-" || !(text[at] >= "0" && text[at] <= "9")) return false;
  const lead = text[at - 2];
  return lead === undefined || lead === " " || lead === "\n" || NO_BREAK_AFTER.has(lead);
}

/**
 * Greedy word wrap on a character grid, matching CSS `pre-wrap` +
 * `overflow-wrap: break-word` (docs/app/formatting/formats-and-layout.md#FMT-198):
 * breaks at spaces (trailing spaces hang) and inside a word where
 * `breaksInsideWord` allows, after a dash or before an em dash; explicit
 * newlines force breaks; a unit longer than the column hard-breaks at the
 * grid edge.
 */
export function wrapText(text: string, cpl: number): WrappedLine[] {
  const lines: WrappedLine[] = [];
  for (const para of splitParagraphs(text)) {
    wrapParagraph(text, para.start, para.end, cpl, lines);
  }
  if (lines.length === 0) lines.push({ start: 0, end: 0 });
  return lines;
}

function splitParagraphs(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      out.push({ start, end: i });
      start = i + 1;
    }
  }
  out.push({ start, end: text.length });
  return out;
}

function wrapParagraph(
  text: string,
  from: number,
  to: number,
  cpl: number,
  lines: WrappedLine[],
): void {
  let lineStart = from;
  let col = 0;
  let i = from;
  while (i < to) {
    if (text[i] === " ") {
      // Spaces always attach to the current line; at a soft break they hang
      // past the column edge the way pre-wrap renders them.
      while (i < to && text[i] === " ") {
        i++;
        col++;
      }
      continue;
    }
    // A breakable unit: non-space chars up to the next break inside a word.
    let unitEnd = i;
    while (unitEnd < to && text[unitEnd] !== " ") {
      unitEnd++;
      if (unitEnd < to && text[unitEnd] !== " " && breaksInsideWord(text, unitEnd)) break;
    }
    const unitLen = unitEnd - i;
    if (col > 0 && col + unitLen > cpl) {
      lines.push({ start: lineStart, end: i });
      lineStart = i;
      col = 0;
    }
    if (unitLen > cpl) {
      // Hard-break an over-long unit at the grid edge.
      let rest = i;
      while (unitEnd - rest > cpl) {
        lines.push({ start: lineStart, end: rest + cpl });
        rest += cpl;
        lineStart = rest;
      }
      col = unitEnd - rest;
      i = unitEnd;
      continue;
    }
    col += unitLen;
    i = unitEnd;
  }
  lines.push({ start: lineStart, end: to });
}

/** A width a line may reach and still fit: float sums of exact widths. */
const FIT_EM = 1e-9;

/**
 * Greedy word wrap by measured widths
 * (docs/app/formatting/formats-and-layout.md#FMT-191): `wrapText`'s rules,
 * where each character is as wide as `ems` says (in em, tracking included)
 * and a line holds `capacity` em. Spaces hang at a break, a break may follow
 * a hyphen or dash, explicit newlines force breaks, and a word wider than the
 * column breaks at the last character that fits. `inset` takes room from the
 * first line only (a direction run into a speech). A line ended by a break
 * whose next word would have ended within TIGHT_BREAK_EM past the column is
 * marked `tight` (docs/app/formatting/formats-and-layout.md#FMT-192).
 */
export function wrapMeasured(
  text: string,
  ems: Float64Array,
  capacity: number,
  inset = 0,
): WrappedLine[] {
  const lines: WrappedLine[] = [];
  for (const para of splitParagraphs(text)) {
    wrapMeasuredParagraph(
      text,
      ems,
      para.start,
      para.end,
      capacity,
      lines.length ? 0 : inset,
      lines,
    );
  }
  if (lines.length === 0) lines.push({ start: 0, end: 0 });
  return lines;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Closing punctuation, which no line starts with even after a space (UAX #14 LB13). */
const CLOSES = new Set([",", ".", ";", ":", "!", "?", ")", "]", "}"]);
/** Opening brackets and quotation marks, which no line ends with even before a space (LB14, LB15a). */
const OPENS = new Set(["(", "[", "{", "“", "‘"]);

/**
 * Whether the spaces between `before` and `after` hold them on one line: a
 * web view never breaks there before closing punctuation or after an opening
 * bracket. Two em dashes with a space between them break at the space in
 * Chromium and WebKit alike, whatever LB17 says.
 */
function heldAcrossSpaces(before: string, after: string): boolean {
  return CLOSES.has(after) || OPENS.has(before);
}

function wrapMeasuredParagraph(
  text: string,
  ems: Float64Array,
  from: number,
  to: number,
  capacity: number,
  inset: number,
  lines: WrappedLine[],
): void {
  const breakAt = (start: number, end: number, over: number) =>
    lines.push(over <= TIGHT_BREAK_EM ? { start, end, tight: true } : { start, end });
  let lineStart = from;
  let col = inset;
  let i = from;
  while (i < to) {
    if (text[i] === " ") {
      while (i < to && text[i] === " ") {
        col += ems[i];
        i++;
      }
      continue;
    }
    let unitEnd = i;
    let unit = 0;
    while (unitEnd < to) {
      if (text[unitEnd] === " ") {
        // Spaces end the unit, unless what they part stays on one line.
        let next = unitEnd;
        while (next < to && text[next] === " ") next++;
        if (next >= to || !heldAcrossSpaces(text[unitEnd - 1], text[next])) break;
        for (; unitEnd < next; unitEnd++) unit += ems[unitEnd];
        continue;
      }
      unit += ems[unitEnd];
      unitEnd++;
      if (unitEnd < to && text[unitEnd] !== " " && breaksInsideWord(text, unitEnd)) break;
    }
    const over = col + unit - capacity;
    if (col > 0 && over > FIT_EM) {
      breakAt(lineStart, i, over);
      lineStart = i;
      col = 0;
    }
    if (unit > capacity + FIT_EM) {
      // A word wider than the column: break it at the last character that fits.
      let used = col;
      for (let k = i; k < unitEnd; k++) {
        const overflow = used + ems[k] - capacity;
        if (overflow > FIT_EM && k > lineStart && !isLowSurrogate(text.charCodeAt(k))) {
          breakAt(lineStart, k, overflow);
          lineStart = k;
          used = 0;
        }
        used += ems[k];
      }
      col = used;
      i = unitEnd;
      continue;
    }
    col += unit;
    i = unitEnd;
  }
  lines.push({ start: lineStart, end: to });
}

/**
 * The widths a direction run into a speech takes from the speech's first line
 * (docs/app/formatting/formats-and-layout.md#FMT-129, docs/app/formatting/formats-and-layout.md#FMT-191), in em: the
 * direction's printed text, and the space after it. The page view floats the
 * direction at the first and keeps the second as its margin.
 */
export function runInEms(
  spec: FormatSpec,
  widths: FaceWidthTable,
  block: LayoutBlock,
): { text: number; gap: number } {
  const el = spec.elements[block.type];
  return {
    text: sumEms(textEms(widths, block.text, el.fontStyle, block.runs, el.letterSpacing)),
    gap: charEm(widths, 0x20, "regular") + el.letterSpacing,
  };
}

/* ------------------------------------------------------------------ */
/* Pagination                                                           */
/* ------------------------------------------------------------------ */

/**
 * How many of a block's lines to leave on this page when it splits
 * (docs/app/formatting/formats-and-layout.md#FMT-158). The format's minimum
 * lines on either side of a break hold for the paragraph the break falls in,
 * not only for the block: a paragraph is a run of lines with no empty line in
 * it, and a break between two paragraphs is always one. So the opening word
 * of a paragraph is never left alone at the foot of a page. The most lines,
 * up to `most` and no fewer than `least`, that keep those minimums and put
 * words on the next page's first line; then the most that keep them with an
 * empty line opening the next page. Where neither is on the page, `fallback`:
 * 0, so the block moves to the next page whole, as one too short to split
 * always has; or, for a block taller than a fresh page, `most`, the progress
 * the page has to make. A lyric is verse, and may end at any line.
 */
function cleanBreak(
  entry: Prepared,
  most: number,
  least: number,
  minBefore: number,
  minAfter: number,
  fallback: number,
): number {
  if (entry.block.type === "lyric") return most;
  const { lines } = entry;
  const { text } = entry.block;
  const blank = (i: number) => !text.slice(lines[i].start, lines[i].end).trim();
  const keeps = (at: number) => {
    if (blank(at - 1) || blank(at)) return true;
    let before = 0;
    for (let i = at - 1; i >= entry.fromLine && !blank(i); i--) before++;
    let after = 0;
    for (let i = at; i < lines.length && !blank(i); i++) after++;
    return before >= minBefore && after >= minAfter;
  };
  let emptyFirst: number | null = null;
  for (let take = most; take >= least; take--) {
    const at = entry.fromLine + take;
    if (!keeps(at)) continue;
    if (!blank(at)) return take;
    emptyFirst ??= take;
  }
  return emptyFirst ?? fallback;
}

interface Prepared {
  block: LayoutBlock;
  el: ElementFormat;
  colLeftIn: number;
  colWidthIn: number;
  cpl: number;
  lines: WrappedLine[];
  /** Line index this entry starts at (>0 for a split continuation). */
  fromLine: number;
  besideNext?: boolean;
  firstLineInset?: number;
  /** A proportional face's widths of the block's text, in em (docs/app/formatting/formats-and-layout.md#FMT-191); null on the grid. */
  ems?: Float64Array | null;
  /** A proportional face's first-line inset, in inches, in place of `firstLineInset`'s cells. */
  insetIn?: number;
}

interface Placed {
  prepared: Prepared;
  gapRows: number;
  lineCount: number;
  atRow: number;
}

interface PageBuild {
  intro?: FrontMatterLine[];
  lines: LayoutLine[];
  placed: Placed[];
  rowsUsed: number;
  /** The act and scene in force where the page begins (docs/app/formatting/formats-and-layout.md#FMT-101). */
  at: PagePosition;
  breakBefore?: PageBreakInfo;
  pendingContd: string | null;
}

function isDialogueLike(type: BlockType): boolean {
  return type === "dialogue" || type === "parenthetical" || type === "lyric";
}

/** Fixed adjacent columns, shared with the editor decorations. A long cue
 * wraps in its own column; the following block starts beside its first row. */
export function besidePairs(blocks: LayoutBlock[], spec: FormatSpec): Set<number> {
  const paired = new Set<number>();
  for (let i = 0; i < blocks.length - 1; i++) {
    const block = blocks[i],
      next = blocks[i + 1];
    if (!spec.elements[block.type].besideNext || block.dual || next.dual) continue;
    // A dual pair has its own two columns; neither cue borrows the full-page
    // speech column (including the sequential fallback for an oversized pair).
    if (block.type === "character") {
      let end = i + 1;
      while (end < blocks.length && isDialogueLike(blocks[end].type)) end++;
      if (blocks[end]?.type === "character" && blocks[end].dual) continue;
    }
    if (
      !(
        (block.type === "character" && isDialogueLike(next.type)) ||
        (block.type === "act" && next.type === "scene")
      )
    )
      continue;
    const col = elementColumnIn(spec, block.type),
      after = elementColumnIn(spec, next.type);
    if (col.leftIn + col.widthIn <= after.leftIn + 1e-9) paired.add(block.sourceIndex);
  }
  return paired;
}

/** Short directions share a line with speech. A direction filling the whole
 * column retains its own paragraph so long directions remain readable. */
export function runInPairs(blocks: LayoutBlock[], spec: FormatSpec): Set<number> {
  const result = new Set<number>();
  const dual = new Set<number>();
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].type !== "character" || !blocks[i].dual) continue;
    let start = i - 1;
    while (start >= 0 && isDialogueLike(blocks[start].type)) start--;
    let end = i + 1;
    while (end < blocks.length && isDialogueLike(blocks[end].type)) end++;
    for (let k = Math.max(0, start); k < end; k++) dual.add(blocks[k].sourceIndex);
  }
  for (let i = 0; i < blocks.length - 1; i++) {
    const block = blocks[i],
      next = blocks[i + 1];
    if (
      block.type !== "parenthetical" ||
      next.type !== "dialogue" ||
      !spec.elements.parenthetical.runInNext ||
      dual.has(block.sourceIndex)
    )
      continue;
    const col = elementColumnIn(spec, "dialogue");
    if (
      elementColumnIn(spec, "parenthetical").leftIn !== col.leftIn ||
      spec.elements.parenthetical.letterSpacing !== spec.elements.dialogue.letterSpacing
    )
      continue;
    if (block.text.includes("\n")) continue;
    const widths = measuredFace(spec);
    if (widths) {
      // Room for at least one digit of speech after the direction and its space.
      const { text, gap } = runInEms(spec, widths, block);
      if (text + gap + charEm(widths, 0x30, "regular") <= inToEm(spec, col.widthIn) + FIT_EM)
        result.add(block.sourceIndex);
    } else if (
      block.text.length + 1 <
      charsPerLine(spec, col.widthIn, spec.elements.dialogue.letterSpacing)
    )
      result.add(block.sourceIndex);
  }
  return result;
}

/** A dual-dialogue pair laid side by side as one unsplittable unit. */
interface DualUnit {
  kind: "dual";
  left: Prepared[];
  right: Prepared[];
  /** Full-measure entries for the taller-than-a-page fallback (sequential). */
  seqFallback: Prepared[];
}

type QueueItem = Prepared | DualUnit;

function isDualUnit(item: QueueItem): item is DualUnit {
  return "kind" in item;
}

/** Vertical rows a chain occupies in its half (lines + collapsed gaps). */
function chainRows(chain: Prepared[]): number {
  let rows = 0;
  let prevAfter = 0;
  let prevType: BlockType | null = null;
  for (const e of chain) {
    const gap =
      rows === 0
        ? 0
        : prevType === e.block.type && e.el.tightStack
          ? 0
          : Math.max(prevAfter, e.el.spacingBefore);
    rows += gap + e.lines.length;
    prevAfter = e.el.spacingAfter;
    prevType = e.block.type;
  }
  return rows;
}

function chainTailAfter(chain: Prepared[]): number {
  return chain.length ? chain[chain.length - 1].el.spacingAfter : 0;
}

/** Lay a prepared document out into pages. */
export function paginate(
  blocks: LayoutBlock[],
  spec: FormatSpec,
  meta: LayoutMeta = {},
): LayoutResult {
  const maxRows = Math.max(1, maxLinesPerPage(spec));
  const rules = spec.pagination;
  const paired = besidePairs(blocks, spec);
  const runIns = runInPairs(blocks, spec);
  const firstLineInsets = new Map(
    blocks.flatMap((block, index) =>
      runIns.has(block.sourceIndex)
        ? [[blocks[index + 1].sourceIndex, block.text.length + 1] as const]
        : [],
    ),
  );
  const besideBodies = new Set(
    blocks
      .filter((_, index) => index > 0 && paired.has(blocks[index - 1].sourceIndex))
      .map((block) => block.sourceIndex),
  );

  const widths = measuredFace(spec);
  const runInWidths = new Map(
    widths
      ? blocks.flatMap((block, index) => {
          if (!runIns.has(block.sourceIndex)) return [];
          const { text, gap } = runInEms(spec, widths, block);
          return [[blocks[index + 1].sourceIndex, text + gap] as const];
        })
      : [],
  );
  /** A proportional face's preparation (docs/app/formatting/formats-and-layout.md#FMT-191): measured widths, the same columns. */
  const prepareMeasured = (
    block: LayoutBlock,
    table: FaceWidthTable,
    col: { leftIn: number; widthIn: number },
    inset: number,
  ): Prepared => {
    const el = spec.elements[block.type];
    const ems = textEms(table, block.text, el.fontStyle, block.runs, el.letterSpacing);
    const lines = wrapMeasured(block.text, ems, inToEm(spec, col.widthIn), inset);
    return {
      block,
      el,
      colLeftIn: col.leftIn,
      colWidthIn: col.widthIn,
      cpl: 0,
      lines: block.type === "pageBreak" ? [] : lines,
      fromLine: 0,
      ems,
      ...(inset ? { insetIn: emToIn(spec, inset) } : {}),
    };
  };

  const prepareFull = (block: LayoutBlock): Prepared => {
    const col = elementColumnIn(spec, block.type, !besideBodies.has(block.sourceIndex));
    if (widths)
      return {
        ...prepareMeasured(block, widths, col, runInWidths.get(block.sourceIndex) ?? 0),
        besideNext: paired.has(block.sourceIndex) || runIns.has(block.sourceIndex),
      };
    const cpl = charsPerLine(spec, col.widthIn, spec.elements[block.type].letterSpacing);
    const firstLineInset = firstLineInsets.get(block.sourceIndex) ?? 0;
    const lines = firstLineInset
      ? wrapText(" ".repeat(firstLineInset) + block.text, cpl).map((line) => ({
          start: Math.max(0, line.start - firstLineInset),
          end: Math.max(0, line.end - firstLineInset),
        }))
      : wrapText(block.text, cpl);
    return {
      block,
      el: spec.elements[block.type],
      colLeftIn: col.leftIn,
      colWidthIn: col.widthIn,
      cpl,
      lines: block.type === "pageBreak" ? [] : lines,
      fromLine: 0,
      besideNext: paired.has(block.sourceIndex) || runIns.has(block.sourceIndex),
      firstLineInset,
    };
  };
  const prepareHalf = (block: LayoutBlock, half: { leftIn: number; widthIn: number }): Prepared => {
    if (widths) return prepareMeasured(block, widths, half, 0);
    const cpl = charsPerLine(spec, half.widthIn, spec.elements[block.type].letterSpacing);
    return {
      block,
      el: spec.elements[block.type],
      colLeftIn: half.leftIn,
      colWidthIn: half.widthIn,
      cpl,
      lines: wrapText(block.text, cpl),
      fromLine: 0,
    };
  };

  // A speech chain: the cue plus its consecutive wrylies/dialogue.
  const chainEnd = (from: number): number => {
    let end = from + 1;
    while (end < blocks.length && isDialogueLike(blocks[end].type)) end++;
    return end; // exclusive
  };

  // Pair Fountain `^` cues with the speech chain immediately before them
  // (storage: the model marks only the RIGHT cue; the left partner is the
  // preceding chain). An unpaired `^` lays out sequentially.
  const duo = dualColumnsIn(spec);
  const queue: QueueItem[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block.type === "character" && !block.dual) {
      const leftEnd = chainEnd(i);
      const rightCue = blocks[leftEnd];
      if (rightCue && rightCue.type === "character" && rightCue.dual) {
        const rightEnd = chainEnd(leftEnd);
        const leftBlocks = blocks.slice(i, leftEnd);
        const rightBlocks = blocks.slice(leftEnd, rightEnd);
        queue.push({
          kind: "dual",
          left: leftBlocks.map((b) => prepareHalf(b, duo.left)),
          right: rightBlocks.map((b) => prepareHalf(b, duo.right)),
          seqFallback: [...leftBlocks, ...rightBlocks].map(prepareFull),
        });
        i = rightEnd;
        continue;
      }
    }
    queue.push(prepareFull(block));
    i++;
  }

  const pages: LayoutPage[] = [];
  let current: PagePosition = { ...START_POSITION };
  // Numbered once, in source order: a keep-with-next heading can be placed,
  // popped and placed again on the next page.
  const headingNumbers = numberHeadings(blocks);
  let currentCue: string | null = null;
  let lastAfter = 0;
  let lastType: BlockType | null = null;

  /**
   * The cue a new page re-prints when a speech runs onto it: whether the break
   * splits one of its paragraphs or falls between two of them (a parenthetical
   * or a second paragraph carried over whole), it is the same speech
   * (docs/app/formatting/formats-and-layout.md#FMT-188).
   */
  function continuedCue(type: BlockType): string | null {
    return isDialogueLike(type) && rules.repeatCharacterOnSplit && currentCue
      ? `${currentCue}${rules.continuedMarker}`
      : null;
  }

  let page = openPage();
  function openPage(breakBefore?: PageBreakInfo): PageBuild {
    return {
      lines: [],
      placed: [],
      rowsUsed: 0,
      at: { ...current },
      breakBefore,
      pendingContd: breakBefore?.contd ?? null,
    };
  }

  function lineXIn(entry: Prepared, text: string, start = 0): number {
    const trimmed = text.replace(/ +$/, "");
    const wIn = entry.ems
      ? emToIn(spec, sumEms(entry.ems, start, start + trimmed.length))
      : trimmed.length * charAdvanceIn(spec, entry.el.letterSpacing);
    if (entry.el.align === "center")
      return entry.colLeftIn + Math.max(0, (entry.colWidthIn - wIn) / 2);
    if (entry.el.align === "right") return entry.colLeftIn + Math.max(0, entry.colWidthIn - wIn);
    return entry.colLeftIn;
  }

  function emitContd(build: PageBuild): void {
    if (!build.pendingContd) return;
    const col = elementColumnIn(spec, "character");
    const el = spec.elements.character;
    const trimmed = build.pendingContd;
    const wIn = widths
      ? emToIn(spec, sumEms(textEms(widths, trimmed, el.fontStyle, [], el.letterSpacing)))
      : trimmed.length * charAdvanceIn(spec, el.letterSpacing);
    let xIn = col.leftIn;
    if (el.align === "center") xIn = col.leftIn + Math.max(0, (col.widthIn - wIn) / 2);
    else if (el.align === "right") xIn = col.leftIn + Math.max(0, col.widthIn - wIn);
    build.lines.push({
      kind: "contd",
      type: "character",
      sourceIndex: -1,
      start: 0,
      end: 0,
      text: trimmed,
      runs: [],
      row: 0,
      xIn,
    });
    build.rowsUsed = 1;
    build.pendingContd = null;
  }

  function clipRuns(block: LayoutBlock, wrapped: WrappedLine): StyleRun[] {
    const runs: StyleRun[] = [];
    for (const run of block.runs) {
      const start = Math.max(run.start, wrapped.start);
      const end = Math.min(run.end, wrapped.end);
      if (start < end) {
        runs.push({ ...run, start: start - wrapped.start, end: end - wrapped.start });
      }
    }
    return runs;
  }

  function placeLines(build: PageBuild, entry: Prepared, count: number, gapRows: number): void {
    emitContd(build);
    const previous = build.placed[build.placed.length - 1];
    const atRow =
      previous?.prepared.besideNext && entry.fromLine === 0
        ? previous.atRow
        : build.rowsUsed + gapRows;
    const { block } = entry;
    for (let i = 0; i < count; i++) {
      const wrapped = entry.lines[entry.fromLine + i];
      const text = block.text.slice(wrapped.start, wrapped.end);
      build.lines.push({
        kind: "text",
        type: block.type,
        sourceIndex: block.sourceIndex,
        start: wrapped.start,
        end: wrapped.end,
        text,
        runs: clipRuns(block, wrapped),
        row: atRow + i,
        xIn:
          lineXIn(entry, text, wrapped.start) +
          (entry.fromLine + i === 0
            ? (entry.insetIn ??
              (entry.firstLineInset ?? 0) * charAdvanceIn(spec, entry.el.letterSpacing))
            : 0),
        ...(wrapped.tight ? { tight: true as const } : {}),
      });
    }
    build.rowsUsed = Math.max(build.rowsUsed, atRow + count);
    build.placed.push({ prepared: entry, gapRows, lineCount: count, atRow });
  }

  /** Both halves of a dual pair from the same base row; the taller side wins. */
  function placeDual(build: PageBuild, unit: DualUnit, gapRows: number, unitRows: number): void {
    emitContd(build);
    const base = build.rowsUsed + gapRows;
    let emitted = 0;
    for (const chain of [unit.left, unit.right]) {
      let row = base;
      let prevAfter = 0;
      let prevType: BlockType | null = null;
      for (const entry of chain) {
        const gap =
          row === base
            ? 0
            : prevType === entry.block.type && entry.el.tightStack
              ? 0
              : Math.max(prevAfter, entry.el.spacingBefore);
        row += gap;
        const { block } = entry;
        entry.lines.forEach((wrapped, lineIdx) => {
          const text = block.text.slice(wrapped.start, wrapped.end);
          build.lines.push({
            kind: "text",
            type: block.type,
            sourceIndex: block.sourceIndex,
            start: wrapped.start,
            end: wrapped.end,
            text,
            runs: clipRuns(block, wrapped),
            row: row + lineIdx,
            xIn: lineXIn(entry, text, wrapped.start),
            ...(wrapped.tight ? { tight: true as const } : {}),
          });
        });
        row += entry.lines.length;
        emitted += entry.lines.length;
        prevAfter = entry.el.spacingAfter;
        prevType = entry.block.type;
      }
    }
    build.rowsUsed = base + unitRows;
    // One synthetic placed entry keeps popKeepChain/trailing-gap math coherent:
    // a completed pair ends in dialogue and never travels with what follows.
    const anchor = unit.left[0] ?? unit.right[0];
    build.placed.push({
      prepared: {
        ...anchor,
        el: {
          ...spec.elements.dialogue,
          keepWithNext: false,
          spacingAfter: Math.max(chainTailAfter(unit.left), chainTailAfter(unit.right)),
        },
      },
      gapRows,
      lineCount: emitted,
      atRow: base,
    });
  }

  /**
   * An act or scene heading has been placed: it is in force from here on, and
   * from the top of the page when nothing but headings came before it there —
   * the page that opens with ACT TWO is in Act Two.
   */
  function placedHeading(block: LayoutBlock): void {
    current = enterHeading(current, block, headingNumbers.get(block.sourceIndex) ?? null);
    const headingsOnly = page.lines.every(
      (line) => line.kind === "text" && (line.type === "act" || line.type === "scene"),
    );
    if (headingsOnly && !page.pendingContd) page.at = { ...current };
  }

  /** One page's header or footer, or null when it is suppressed or says nothing. */
  function resolveSlots(
    hf: FormatSpec["header"],
    pageNumber: number,
    build: PageBuild,
  ): HeaderText | null {
    if (pageNumber === 1 && hf.suppressOnFirstPage) return null;
    const values = slotValues({
      pageNumber,
      at: build.at,
      title: meta.title,
      author: meta.author,
      draftDate: meta.frontMatter?.draftDate,
      version: meta.frontMatter?.version,
    });
    const out: HeaderText = {};
    for (const slot of ["left", "center", "right"] as const) {
      const text = fillSlot(hf.content[slot] ?? "", values);
      if (text) out[slot] = text;
    }
    return out.left || out.center || out.right ? out : null;
  }

  function closePage(build: PageBuild, nextBreak?: PageBreakInfo): void {
    const pageNumber = pages.length + 1;
    const header = resolveSlots(spec.header, pageNumber, build);
    const footer = resolveSlots(spec.footer, pageNumber, build);
    const trailingAfter =
      build.placed.length > 0 ? build.placed[build.placed.length - 1].prepared.el.spacingAfter : 0;
    pages.push({
      pageNumber,
      header,
      footer,
      ...(build.intro?.length ? { intro: build.intro } : {}),
      lines: build.lines,
      usedRows: build.rowsUsed,
      fillRows: Math.max(0, maxRows - build.rowsUsed - trailingAfter),
      breakBefore: build.breakBefore,
    });
    lastAfter = 0;
    lastType = null;
    page = openPage(nextBreak);
  }

  /** Pop trailing keep-with-next blocks (cue, wryly, headings) off the page. */
  function popKeepChain(build: PageBuild): Prepared[] {
    const popped: Prepared[] = [];
    while (build.placed.length > 0) {
      const last = build.placed[build.placed.length - 1];
      if (!last.prepared.el.keepWithNext) break;
      build.placed.pop();
      build.lines.splice(build.lines.length - last.lineCount, last.lineCount);
      build.rowsUsed = last.atRow - last.gapRows;
      popped.unshift(last.prepared);
    }
    // Recompute the trailing spacing context for the block now at the end.
    const tail = build.placed[build.placed.length - 1];
    lastAfter = tail
      ? tail.prepared.el.spacingAfter
      : build.intro?.length
        ? spec.frontMatter.inlineGapRows
        : 0;
    lastType = tail ? tail.prepared.block.type : null;
    return popped;
  }

  if (spec.frontMatter.placement === "inline") {
    for (const [index, opening] of layoutFrontPages(
      frontPagesFor(meta.frontMatter, spec.frontMatter),
      spec,
    ).entries()) {
      if (index) closePage(page);
      page.intro = opening.lines;
      page.rowsUsed = Math.max(...opening.lines.map((line) => line.row)) + 1;
    }
    if (page.intro?.length) lastAfter = spec.frontMatter.inlineGapRows;
  }

  while (queue.length > 0) {
    const item = queue.shift()!;

    if (isDualUnit(item)) {
      const first = item.left[0] ?? item.right[0];
      const unitRows = Math.max(chainRows(item.left), chainRows(item.right));
      const pageEmpty = page.rowsUsed === 0 && page.lines.length === 0;
      const contdRow = page.pendingContd ? 1 : 0;
      const gap = pageEmpty || page.pendingContd ? 0 : Math.max(lastAfter, first.el.spacingBefore);
      const avail = maxRows - page.rowsUsed - contdRow - gap;
      if (unitRows <= avail) {
        placeDual(page, item, gap, unitRows);
        lastAfter = Math.max(chainTailAfter(item.left), chainTailAfter(item.right));
        lastType = "dialogue";
        currentCue = null;
        continue;
      }
      if (pageEmpty && !page.pendingContd) {
        // Taller than a whole fresh page: pairing is impossible — fall back
        // to sequential full-measure layout (progress guarantee).
        queue.unshift(...item.seqFallback);
        continue;
      }
      // Move the whole pair (with any keep-with-next chain above) to a new page.
      const chain = popKeepChain(page);
      if (chain.length > 0 && page.placed.length === 0) {
        chain[0] = { ...chain[0], el: { ...chain[0].el, keepWithNext: false } };
      }
      queue.unshift(...chain, item);
      const firstBlock = chain[0]?.block ?? first.block;
      closePage(page, { sourceIndex: firstBlock.sourceIndex, srcOffset: null, contd: null });
      continue;
    }

    const entry = item;
    const { block, el } = entry;

    if (block.type === "pageBreak") {
      if (page.rowsUsed > 0 || page.lines.length > 0) {
        closePage(page, { sourceIndex: block.sourceIndex, srcOffset: null, contd: null });
      }
      continue;
    }

    const beside = entry.fromLine === 0 && page.placed[page.placed.length - 1]?.prepared.besideNext;
    const afterAct =
      block.type === "scene" && page.placed[page.placed.length - 1]?.prepared.block.type === "act";
    if (el.startsNewPage && !beside && !afterAct && page.lines.length > 0) {
      closePage(page, { sourceIndex: block.sourceIndex, srcOffset: null, contd: null });
    }

    const remaining = entry.lines.length - entry.fromLine;
    const pageEmpty = page.rowsUsed === 0 && page.lines.length === 0;
    const contdRow = page.pendingContd ? 1 : 0;
    const gap =
      pageEmpty || page.pendingContd || beside
        ? 0
        : lastType === block.type && el.tightStack
          ? 0
          : Math.max(lastAfter, el.spacingBefore);
    const rowStart = beside ? page.placed[page.placed.length - 1].atRow : page.rowsUsed;
    // Whole rows only: a format may space elements by part of a line, which
    // leaves part of a row free, and a split that took "3.5 lines" read past
    // the block's last line and threw.
    const avail = Math.floor(maxRows - rowStart - contdRow - gap + 1e-9);

    if (remaining <= avail) {
      placeLines(page, entry, remaining, gap);
      lastAfter = el.spacingAfter;
      lastType = block.type;
      if (block.type === "character") currentCue = block.cueName ?? null;
      else if (!isDialogueLike(block.type)) currentCue = null;
      if (block.type === "act" || block.type === "scene") placedHeading(block);
      continue;
    }

    // Doesn't fit whole. Try a legal split.
    const splittable =
      block.type === "dialogue" || block.type === "action" || block.type === "lyric";
    const minBefore =
      block.type === "dialogue"
        ? rules.minDialogueLinesBeforeBreak
        : rules.minActionLinesEitherSide;
    const minAfter =
      block.type === "dialogue" ? rules.minDialogueLinesAfterBreak : rules.minActionLinesEitherSide;
    // A continuation chunk has already satisfied the "before" minimum on an
    // earlier page; only the remainder minimum still binds.
    const effMinBefore = entry.fromLine > 0 ? 1 : minBefore;
    const most = Math.min(avail, remaining - minAfter);
    const take =
      most >= effMinBefore ? cleanBreak(entry, most, effMinBefore, minBefore, minAfter, 0) : most;

    if (splittable && avail > 0 && take >= effMinBefore) {
      placeLines(page, entry, take, gap);
      const splitLine = entry.lines[entry.fromLine + take];
      const contd = continuedCue(block.type);
      const rest: Prepared = { ...entry, fromLine: entry.fromLine + take };
      queue.unshift(rest);
      closePage(page, {
        sourceIndex: block.sourceIndex,
        srcOffset: printOffsetToSrc(block, splitLine.start),
        contd,
      });
      continue;
    }

    if (pageEmpty && !page.pendingContd) {
      // A block that alone exceeds a fresh page: force-split at the sheet
      // edge (progress guarantee — minimums can't be satisfied).
      const forced = cleanBreak(
        entry,
        Math.max(1, Math.min(avail, remaining - 1)),
        1,
        minBefore,
        minAfter,
        Math.max(1, Math.min(avail, remaining - 1)),
      );
      placeLines(page, entry, forced, 0);
      const splitLine = entry.lines[entry.fromLine + forced];
      const contd = continuedCue(block.type);
      queue.unshift({ ...entry, fromLine: entry.fromLine + forced });
      closePage(page, {
        sourceIndex: block.sourceIndex,
        srcOffset: printOffsetToSrc(block, splitLine.start),
        contd,
      });
      continue;
    }

    // Move the block (and any keep-with-next chain above it) to a new page.
    const chain = popKeepChain(page);
    if (chain.length > 0 && page.placed.length === 0) {
      // The chain WAS the whole page (pathological: a page of nothing but
      // keep-with-next blocks). Un-keep its first block so the replay makes
      // progress instead of popping the same chain forever.
      chain[0] = { ...chain[0], el: { ...chain[0].el, keepWithNext: false } };
    }
    queue.unshift(...chain, entry);
    const first = chain[0]?.block ?? block;
    closePage(page, {
      sourceIndex: first.sourceIndex,
      srcOffset: null,
      contd: continuedCue(first.type),
    });
  }

  closePage(page);
  // Drop a completely empty trailing page (e.g. a doc ending in a pageBreak),
  // but always keep at least one page.
  if (pages.length > 1) {
    const last = pages[pages.length - 1];
    if (last.lines.length === 0 && !last.intro?.length) pages.pop();
  }
  return { pages, maxRows };
}

/** Convenience for the PDF path: document JSON straight to pages. */
export function paginateDoc(doc: Doc, spec: FormatSpec, meta: LayoutMeta = {}): LayoutResult {
  return paginate(blocksFromDoc(doc, spec), spec, meta);
}
