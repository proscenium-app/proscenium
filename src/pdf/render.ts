// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * PDF rendering: the layout engine's pages, drawn 1:1. No layout decisions
 * happen here — every break, row, and x-position comes from LayoutResult, so
 * the PDF can never disagree with the paginated editor view. The format's
 * face is embedded (subset) so margins and metrics survive on machines without
 * the font: Courier Prime on its grid, or a measured face with kerning and
 * ligatures off, each run placed at the measured width of the text before it
 * (docs/app/formatting/formats-and-layout.md#FMT-193).
 *
 * Font bytes are injected (PdfFontBytes) so this module stays runnable in
 * plain bun tests; the Vite asset loading lives in fonts.ts.
 */
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  popGraphicsState,
  rgb,
  pushGraphicsState,
  setCharacterSpacing,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

import { MONO_ADVANCE_EM } from "../format/metrics";
import type { FaceWidthTable } from "../format/faces";
import { emToIn, measuredFace, sumEms, textEms } from "../format/measure";
import { PAGE_SIZES, elementColumnIn, type ElementFontStyle, type FormatSpec } from "../format";
import type { FrontMatter } from "../fountain";
import {
  boxRule,
  paginateBackMatter,
  paginateFrontMatter,
  type FrontMatterLine,
  type FrontMatterPage,
  type LayoutMeta,
  type LayoutPage,
  type LayoutResult,
  type StyleRun,
} from "../layout";
import {
  pageLabelRanges,
  selectFrontMatter,
  styleSegments,
  type FrontSheet,
  type PageLabelRange,
} from "./plan";
import { TaggedPdf, type PdfElement } from "./tagged";
import { canonicalLanguage, DEFAULT_PLAY_LANGUAGE } from "../workspace/language";

const PT_PER_IN = 72;

export interface PdfFontBytes {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
  boldItalic: Uint8Array;
  /**
   * The font's licence forbids a subset: the PDF carries each file whole
   * (docs/app/formatting/formats-and-layout.md#FMT-202).
   */
  whole?: boolean;
}

interface Faces {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

function pick(faces: Faces, bold: boolean, italic: boolean): PDFFont {
  if (bold && italic) return faces.boldItalic;
  if (bold) return faces.bold;
  if (italic) return faces.italic;
  return faces.regular;
}

/** The catalog's /PageLabels number tree (ISO 32000-1 §12.4.2), so a viewer
 * calls each sheet what it prints rather than its position in the file. */
function setPageLabels(doc: PDFDocument, ranges: readonly PageLabelRange[]): void {
  const { context } = doc;
  const nums = ranges.flatMap((range) => {
    const label = context.obj({});
    if (range.start !== undefined) {
      label.set(PDFName.of("S"), PDFName.of("D"));
      label.set(PDFName.of("St"), PDFNumber.of(range.start));
    }
    if (range.prefix) label.set(PDFName.of("P"), PDFHexString.fromText(range.prefix));
    return [PDFNumber.of(range.index), label];
  });
  doc.catalog.set(PDFName.of("PageLabels"), context.obj({ Nums: context.obj(nums) }));
}

function baseStyle(style: ElementFontStyle): { bold: boolean; italic: boolean } {
  return {
    bold: style === "bold" || style === "bold-italic",
    italic: style === "italic" || style === "bold-italic",
  };
}

export async function renderPdf(args: {
  layout: LayoutResult;
  spec: FormatSpec;
  meta: LayoutMeta;
  frontMatter?: FrontMatter | null;
  /**
   * Which kinds of unnumbered sheet to draw: the front sheets in their own
   * stage order before the pages, and the sheets of the pages after the script
   * (`frontMatter.backPages`) after them. Omitted draws every one.
   */
  frontSheets?: readonly FrontSheet[] | null;
  language?: string;
  fonts: PdfFontBytes;
}): Promise<Uint8Array> {
  const { layout, spec, meta, frontMatter } = args;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const table = measuredFace(spec);
  // A measured face sets each character at its own width: no kerning, no
  // ligature, no contextual form, as the paginator measured (docs/app/formatting/formats-and-layout.md#FMT-189).
  const subset = !args.fonts.whole;
  const options = table
    ? {
        subset,
        features: { kern: false, liga: false, clig: false, calt: false, dlig: false },
      }
    : { subset };
  const faces: Faces = {
    regular: await doc.embedFont(args.fonts.regular, options),
    bold: await doc.embedFont(args.fonts.bold, options),
    italic: await doc.embedFont(args.fonts.italic, options),
    boldItalic: await doc.embedFont(args.fonts.boldItalic, options),
  };

  const { widthIn, heightIn } = PAGE_SIZES[spec.page.size];
  const pageW = widthIn * PT_PER_IN;
  const pageH = heightIn * PT_PER_IN;
  const m = spec.page.margins;
  const size = spec.type.size;
  const pitch = size * spec.type.lineHeight;
  const advance = MONO_ADVANCE_EM * size;
  const blockW = pageW - (m.left + m.right) * PT_PER_IN;
  // Real font metric: ascender height at size (baseline offset from line top).
  const ascent = faces.regular.heightAtSize(size, { descender: false });

  // The title names the document; the saved play language selects its voice.
  doc.setTitle(meta.title ?? "Untitled", { showInWindowTitleBar: true });
  const language = canonicalLanguage(args.language ?? DEFAULT_PLAY_LANGUAGE);
  if (!language) throw new Error("Invalid play language.");
  doc.setLanguage(language);
  if (meta.author) doc.setAuthor(meta.author);
  doc.setCreator("Proscenium");
  const tags = new TaggedPdf(doc);

  const frontSections = new Map<string, PdfElement>();
  const frontParagraphs = new Map<string, PdfElement>();
  /** Each text box's Div, which its paragraphs stand in, in reading order. */
  const frontBoxes = new Map<string, PdfElement>();
  let castList: PdfElement | null = null;
  const frontParagraph = (kind: string, line: FrontMatterLine): PdfElement => {
    let section = frontSections.get(kind);
    if (!section) {
      section = tags.element("Sect");
      frontSections.set(kind, section);
    }
    const key = `${kind}:${line.paragraphId}`;
    let paragraph = frontParagraphs.get(key);
    if (!paragraph) {
      let parent = section;
      if (line.role === "cast") {
        castList ??= tags.element("L", section);
        parent = tags.element("LBody", tags.element("LI", castList));
      }
      if (line.box) {
        const box = `${kind}:${line.box.id}`;
        parent = frontBoxes.get(box) ?? tags.element("Div", parent);
        frontBoxes.set(box, parent);
      }
      paragraph = tags.element(line.role === "heading" ? "H1" : "P", parent);
      frontParagraphs.set(key, paragraph);
    }
    return paragraph;
  };
  /** A text box's border: a thin ruled rectangle, which says nothing to a reader. */
  const drawBoxRules = (p: PDFPage, page: FrontMatterPage) => {
    for (const box of page.boxes ?? []) {
      if (!box.border) continue;
      const rule = boxRule(box, spec);
      const top = pageH - m.top * PT_PER_IN - rule.top * pitch;
      const height = (rule.bottom - rule.top) * pitch;
      tags.artifact(p, () =>
        p.drawRectangle({
          x: (m.left + rule.xIn) * PT_PER_IN,
          y: top - height,
          width: rule.widthIn * PT_PER_IN,
          height,
          borderColor: rgb(0, 0, 0),
          borderWidth: 0.6,
        }),
      );
    }
  };
  const drawFrontLine = (p: PDFPage, line: FrontMatterLine, kind: string) => {
    tags.content(p, frontParagraph(kind, line), () =>
      drawStyledLine(p, line.text, line.runs ?? [], {
        x0: (m.left + line.xIn) * PT_PER_IN,
        baseline: pageH - m.top * PT_PER_IN - line.row * pitch - ascent,
        size,
        advance,
        faces,
        base: baseStyle(line.fontStyle),
        ...(table ? { measured: { table, style: line.fontStyle, letterSpacing: 0 } } : {}),
      }),
    );
  };
  const frontPages = selectFrontMatter(paginateFrontMatter(frontMatter, spec), args.frontSheets);
  for (const page of frontPages) {
    const p = doc.addPage([pageW, pageH]);
    for (const line of page.lines) drawFrontLine(p, line, page.kind);
    drawBoxRules(p, page);
  }
  // The sheets after the script, chosen from the same list of kinds.
  const backPages = selectFrontMatter(paginateBackMatter(frontMatter, spec), args.frontSheets);
  setPageLabels(doc, pageLabelRanges(frontPages, layout.pages, backPages));
  // Establish the opening's semantic order before adding body paragraphs.
  for (const page of layout.pages)
    for (const line of page.intro ?? []) frontParagraph("opening", line);

  // Source order, not the page's x/y order: read the entire left speech before
  // the right speech in dual dialogue. Wrapped paragraphs keep one owner even
  // when they span pages. Continuation cues repeat existing content; only an
  // excerpt's leading cue needs its own paragraph to identify the speaker.
  const body = tags.element("Part");
  const paragraphs = new Map<number, PdfElement>();
  let section = body;
  let speech: PdfElement | null = null;
  const firstLines = new Map(
    layout.pages
      .flatMap((p) => p.lines)
      .filter((line) => line.kind === "text" && line.text)
      .reverse()
      .map((line) => [line.sourceIndex, line] as const),
  );
  for (const [index, line] of [...firstLines].sort(([a], [b]) => a - b)) {
    if (["act", "scene", "sceneHeading"].includes(line.type)) {
      section = tags.element("Sect", body);
      speech = null;
    }
    if (line.type === "character") speech = tags.element("Speech", section);
    const inSpeech = ["character", "dialogue", "parenthetical", "lyric"].includes(line.type);
    if (!inSpeech) speech = null;
    const tag =
      line.type === "act"
        ? "H1"
        : line.type === "scene"
          ? "H2"
          : line.type === "sceneHeading"
            ? "H3"
            : line.type === "character"
              ? "Speaker"
              : line.type === "dialogue" || line.type === "lyric"
                ? "Dialogue"
                : line.type === "action" || line.type === "parenthetical"
                  ? "StageDirection"
                  : "P";
    paragraphs.set(index, tags.element(tag, speech ?? section));
  }
  const leadingCue = layout.pages[0]?.lines.find((line) => line.text);
  // Prepend an excerpt-only continuation cue to its reading sequence.
  let excerptCue: PdfElement | null = null;
  if (leadingCue?.kind === "contd") {
    excerptCue = tags.element("Speaker", body);
    body.children.remove(body.children.size() - 1);
    body.children.insert(0, excerptCue.ref);
  }

  // The descender's depth at size, so a footer's text can SIT at its position
  // the way a header's hangs from its own.
  const descent = faces.regular.heightAtSize(size, { descender: true }) - ascent;

  /** Left, centre and right slots across the text block, on one baseline. */
  const drawSlots = (p: PDFPage, slots: NonNullable<LayoutPage["header"]>, baseline: number) => {
    const xFor = {
      left: () => m.left * PT_PER_IN,
      center: (w: number) => m.left * PT_PER_IN + (blockW - w) / 2,
      right: (w: number) => m.left * PT_PER_IN + blockW - w,
    };
    for (const slot of ["left", "center", "right"] as const) {
      const text = slots[slot];
      if (!text) continue;
      p.drawText(text, {
        x: xFor[slot](
          table
            ? emToIn(spec, sumEms(textEms(table, text, "regular"))) * PT_PER_IN
            : text.length * advance,
        ),
        y: baseline,
        size,
        font: faces.regular,
      });
    }
  };

  for (const page of layout.pages) {
    const p = doc.addPage([pageW, pageH]);

    // Header: its text's top `position` inches below the top edge.
    if (page.header)
      tags.artifact(p, () =>
        drawSlots(p, page.header!, pageH - spec.header.position * PT_PER_IN - ascent),
      );
    // Footer: its text's bottom `position` inches above the bottom edge.
    if (page.footer)
      tags.artifact(p, () =>
        drawSlots(p, page.footer!, spec.footer.position * PT_PER_IN + descent),
      );

    for (const line of page.intro ?? []) drawFrontLine(p, line, "opening");

    for (const line of page.lines) {
      if (line.type === "horizontalRule") {
        // A hairline through the middle of its row, across the column the
        // format gives it (docs/app/writing/editor-ux.md#EDIT-213). It says
        // nothing to a reader, so it is drawn as an artifact.
        const col = elementColumnIn(spec, line.type);
        const y = pageH - m.top * PT_PER_IN - (line.row + 0.5) * pitch;
        const x = (m.left + col.leftIn) * PT_PER_IN;
        tags.artifact(p, () =>
          p.drawLine({
            start: { x, y },
            end: { x: x + col.widthIn * PT_PER_IN, y },
            thickness: 0.6,
          }),
        );
        continue;
      }
      if (!line.text) continue;
      const el = spec.elements[line.type];
      const base = baseStyle(el.fontStyle);
      const baseline = pageH - m.top * PT_PER_IN - line.row * pitch - ascent;
      const x0 = m.left * PT_PER_IN + line.xIn * PT_PER_IN;
      const drawLine = () =>
        drawStyledLine(p, line.text, line.runs, {
          x0,
          baseline,
          size,
          advance: advance + el.letterSpacing * size,
          faces,
          base,
          ...(table
            ? { measured: { table, style: el.fontStyle, letterSpacing: el.letterSpacing } }
            : {}),
        });
      const paragraph =
        line === leadingCue && excerptCue ? excerptCue : paragraphs.get(line.sourceIndex);
      if (paragraph) tags.content(p, paragraph, drawLine);
      else tags.artifact(p, drawLine);
    }
  }

  // The pages after the script (docs/app/formatting/formats-and-layout.md#FMT-174),
  // drawn as the front sheets are: unnumbered, with no header or footer. Each
  // page's section is made here, after the script's part, so a reader that
  // follows the tags reads them last, as the paper has them.
  for (const page of backPages) {
    const p = doc.addPage([pageW, pageH]);
    for (const line of page.lines) drawFrontLine(p, line, page.kind);
    drawBoxRules(p, page);
  }

  return doc.save();
}

/** Draw one line from the shared style split (plan.ts), so the export preview
 * shows the same emphasis this draws. Monospace: x advances by cells, same as
 * the engine and the DOM. */
function drawStyledLine(
  p: PDFPage,
  text: string,
  runs: StyleRun[],
  o: {
    x0: number;
    baseline: number;
    size: number;
    advance: number;
    faces: Faces;
    base: { bold: boolean; italic: boolean };
    /** A proportional face: widths from its table, not the grid's advance. */
    measured?: { table: FaceWidthTable; style: ElementFontStyle; letterSpacing: number };
  },
): void {
  if (o.measured) {
    drawMeasuredLine(p, text, runs, { ...o, measured: o.measured });
    return;
  }
  for (const seg of styleSegments(text, runs, o.base)) {
    const x = o.x0 + seg.start * o.advance;
    const font = pick(o.faces, seg.bold, seg.italic);
    // Tc is a text-state parameter, retained across text objects. Scope it to
    // this run so following furniture/front matter cannot inherit tracking.
    // Use the face's actual advance (Courier Prime is just shy of 0.6 em) so
    // glyphs and styled-run starts stay on the same shared character grid.
    p.pushOperators(
      pushGraphicsState(),
      setCharacterSpacing(o.advance - font.widthOfTextAtSize("M", o.size)),
    );
    p.drawText(seg.text, {
      x,
      y: o.baseline,
      size: o.size,
      font,
    });
    p.pushOperators(popGraphicsState());
    if (seg.underline) {
      const w = seg.text.length * o.advance;
      p.drawLine({
        start: { x, y: o.baseline - 1.5 },
        end: { x: x + w, y: o.baseline - 1.5 },
        thickness: 0.6,
      });
    }
  }
}

/**
 * A line in a measured face (docs/app/formatting/formats-and-layout.md#FMT-193):
 * each run starts at the measured width of the text before it, which is where
 * the paginator and the page put it, and the tracking is the only spacing
 * added to the face's own widths.
 */
function drawMeasuredLine(
  p: PDFPage,
  text: string,
  runs: StyleRun[],
  o: {
    x0: number;
    baseline: number;
    size: number;
    faces: Faces;
    base: { bold: boolean; italic: boolean };
    measured: { table: FaceWidthTable; style: ElementFontStyle; letterSpacing: number };
  },
): void {
  const { table, style, letterSpacing } = o.measured;
  const ems = textEms(table, text, style, runs, letterSpacing);
  const toPt = (em: number) => em * o.size;
  for (const seg of styleSegments(text, runs, o.base)) {
    const x = o.x0 + toPt(sumEms(ems, 0, seg.start));
    const font = pick(o.faces, seg.bold, seg.italic);
    p.pushOperators(pushGraphicsState(), setCharacterSpacing(letterSpacing * o.size));
    p.drawText(seg.text, { x, y: o.baseline, size: o.size, font });
    p.pushOperators(popGraphicsState());
    if (seg.underline) {
      const w = toPt(sumEms(ems, seg.start, seg.start + seg.text.length));
      p.drawLine({
        start: { x, y: o.baseline - 1.5 },
        end: { x: x + w, y: o.baseline - 1.5 },
        thickness: 0.6,
      });
    }
  }
}
