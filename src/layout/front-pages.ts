// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The pages before the script, as a list of pages of blocks
 * (docs/app/formatting/formats-and-layout.md#EDIT-D103).
 *
 * What a play's front matter holds becomes pages here, and nothing else: which
 * pages, in what order, and which paragraphs each prints, with the format's
 * gaps, styles and alignment already chosen. Where those paragraphs land on
 * the sheet is the engine's alone (`layoutFrontPages`, src/layout/engine.ts),
 * one loop for every page, so a page a writer adds is laid out by the same
 * rules as the title page.
 *
 * `frontPagesOf` reads today's front matter: the title page from its fields or
 * written freely, the Characters page from the cast list or written freely,
 * the opening notes (or the Setting, Time and Place fields they replaced) and
 * the production notes, in the order and the shape each has always printed.
 * Each block keeps the paragraph id the editor, the PDF's tags and the .docx
 * styles find it by (`cast-1`, `characters-prose-3`, `production-heading`).
 */
import type { FrontMatter } from "../fountain/model";
import type { ElementAlign, ElementFontStyle, FrontMatterSpec } from "../format/spec";
import type { FrontMatterLine, FrontSheetKind, StyleRun } from "./engine";
import { openingParagraphs } from "./opening-prose";

/** The heading the production notes page prints over the writer's notes
 * (docs/app/formatting/formats-and-layout.md#FMT-160). */
export const PRODUCTION_NOTES_HEADING = "PRODUCTION NOTES";

/**
 * A text box of a page (docs/app/formatting/formats-and-layout.md#FMT-216),
 * which each of its paragraphs carries: the engine lays them out as one block,
 * wrapped at its width.
 */
export interface FrontBox {
  /** The id of its first paragraph, which the box is known by. */
  key: string;
  /** The cell of the text block its left edge stands at; 0 when absent. */
  cell?: number;
  /** Its width in cells; half the text block when absent. */
  width?: number;
  /** A thin rule stands round it. */
  border?: true;
}

/** One paragraph of a page before the script, as the engine places it. */
export interface FrontBlock {
  text: string;
  /** Bold and italic over spans of `text`. */
  runs: StyleRun[];
  /** The id a printed line keeps, which the editor, the tags and the styles read. */
  id: string;
  role: FrontMatterLine["role"];
  align: ElementAlign;
  fontStyle: ElementFontStyle;
  /** Blank rows above it, when a line of the page already stands on its sheet. */
  gap: number;
  /** A heading: it goes to the next sheet with the line under it, never ends one. */
  keepWithNext: boolean;
  /** Set in the format's title style: a title page's own title, written as a page file. */
  titleStyle?: true;
  /**
   * A line with no words that the writer left on a page file: a blank row of
   * the page, with the gap any line has above it
   * (docs/app/formatting/formats-and-layout.md#FMT-182).
   */
  blank?: true;
  /** The blank rows above it, in place of `gap`: where the writer put it. */
  rows?: number;
  /** The cell of the text block its lines start at, in place of its alignment. */
  cell?: number;
  /**
   * It starts on the first row of the paragraph before it, `rows` under that
   * row, when no line of the two would meet; under it, as any block, when one
   * would.
   */
  beside?: true;
  /** Which of its band's top-level blocks it came from, for a page file's own editor. */
  top?: number;
  /** The text box it stands in: `rows` and `beside` on its first paragraph are the box's. */
  box?: FrontBox;
}

/** A page before the script: its blocks, where its first sheet starts, and its foot. */
export interface FrontPage {
  /** One of the four pages the fields and texts print, or a page file's own kind. */
  kind: string;
  /** A page file's name, which the sheets carry for an export to name them by. */
  label?: string;
  /**
   * Where the page's words are kept: a page file's binder id, or `legacy:` and
   * one of the four for a page the title page's fields and texts print. The
   * page view opens the page by it; print never reads it.
   */
  source?: string;
  /** The first sheet's first row: a third of the paper down, or the format's section top. */
  top: "title" | "section";
  /**
   * Blocks set from the top of the sheet, above where the page's own first
   * line stands: a page file's head
   * (docs/app/formatting/formats-and-layout.md#FMT-182).
   */
  head?: FrontBlock[];
  blocks: FrontBlock[];
  /**
   * Blocks set at the foot of the sheet, under the rest after at least the
   * format's gap: the title page's contact and draft date.
   */
  foot: FrontBlock[];
}

/** Today's front matter, as the pages it prints, in the order it prints them. */
export function frontPagesOf(
  fm: FrontMatter | null | undefined,
  policy: FrontMatterSpec,
): FrontPage[] {
  if (!fm) return [];
  const block = (
    text: string,
    id: string,
    role: FrontMatterLine["role"] = "paragraph",
    align: ElementAlign = "left",
    fontStyle: ElementFontStyle = policy.bodyFontStyle,
    gap = 0,
    keepWithNext = false,
    runs: StyleRun[] = [],
  ): FrontBlock => ({ text, runs, id, role, align, fontStyle, gap, keepWithNext });
  const page = (
    kind: FrontSheetKind,
    blocks: FrontBlock[],
    top: FrontPage["top"] = "section",
    foot: FrontBlock[] = [],
  ): FrontPage => ({ kind, source: `legacy:${kind}`, top, blocks, foot });

  /** A page written freely: its Markdown's paragraphs, the format's gap between each. */
  const prose = (value: string, kind: FrontSheetKind): FrontBlock[] =>
    openingParagraphs(value).map((p, i) =>
      block(
        p.text,
        `${kind}-prose-${i}`,
        p.heading ? "heading" : "paragraph",
        p.align,
        p.heading ? policy.headingFontStyle : policy.bodyFontStyle,
        i ? policy.fieldGapRows : 0,
        p.heading,
        p.runs,
      ),
    );

  /**
   * The production notes, under their heading. Each paragraph's id keeps its
   * place among the notes' paragraphs, which is how a double-click finds it in
   * the editor (docs/app/formatting/formats-and-layout.md#FMT-161).
   */
  const production = (separate: boolean): FrontBlock[] => {
    const notes = (fm.productionNotes?.trim() ? openingParagraphs(fm.productionNotes) : [])
      .map((p, index) => ({ ...p, index }))
      .filter((p) => p.text.trim());
    if (!notes.length) return [];
    return [
      block(
        PRODUCTION_NOTES_HEADING,
        "production-heading",
        "heading",
        separate ? "center" : "left",
        policy.headingFontStyle,
        policy.fieldGapRows,
        true,
      ),
      ...notes.map((p, i) =>
        block(
          p.text,
          `production-prose-${p.index}`,
          p.heading ? "heading" : "paragraph",
          p.align,
          p.heading ? policy.headingFontStyle : policy.bodyFontStyle,
          i ? policy.fieldGapRows : policy.headingGapRows,
          p.heading,
          p.runs,
        ),
      ),
    ];
  };

  // A compact opening on the first numbered page: one run of blocks
  // (docs/app/formatting/formats-and-layout.md#FMT-103).
  if (policy.placement === "inline") {
    const blocks: FrontBlock[] = [];
    if (fm.titlePage !== undefined) {
      if (fm.titlePage.trim()) blocks.push(...prose(fm.titlePage, "title"));
    } else {
      blocks.push(
        block(fm.title?.toUpperCase() ?? "", "title", "heading", "left", policy.titleFontStyle),
      );
      if (fm.subtitle)
        blocks.push(block(fm.subtitle, "subtitle", "paragraph", "left", policy.bodyFontStyle));
      const credit = fm.credit ?? (fm.authors?.length ? "by" : "");
      blocks.push(
        block(
          [credit, fm.authors?.join(", ")].filter(Boolean).join(" "),
          "authors",
          "paragraph",
          "left",
          policy.bodyFontStyle,
          policy.titleGapRows,
        ),
        block(fm.draftDate ?? "", "draft-date"),
        block(fm.version ?? "", "version"),
        ...(fm.contact ?? []).map((text, i) => block(text, `contact-${i}`)),
      );
    }
    const notes = fm.openingNotes;
    if (fm.openingNotesBeforeCharacters && notes?.trim()) blocks.push(...prose(notes, "setting"));
    if (fm.charactersPage !== undefined) {
      if (fm.charactersPage.trim()) blocks.push(...prose(fm.charactersPage, "characters"));
    } else if (fm.characters?.length) {
      const cast = fm.characters
        .map((c) => (c.description ? `${c.name} (${c.description})` : c.name))
        .join(", ");
      blocks.push(
        block(
          `Characters: ${cast}`,
          "characters",
          "paragraph",
          "left",
          policy.bodyFontStyle,
          policy.fieldGapRows,
        ),
      );
    }
    if (notes !== undefined) {
      if (!fm.openingNotesBeforeCharacters && notes.trim()) blocks.push(...prose(notes, "setting"));
    } else
      for (const [label, value] of [
        ["Setting", fm.setting],
        ["Time", fm.time],
        ["Place", fm.place],
      ] as const)
        if (value?.trim()) blocks.push(block(`${label}: ${value}`, label));
    blocks.push(...production(false));
    return [page("title", blocks)];
  }

  const pages: FrontPage[] = [];
  if (fm.titlePage !== undefined) {
    if (fm.titlePage.trim()) pages.push(page("title", prose(fm.titlePage, "title"), "title"));
  } else if (fm.title?.trim()) {
    // The contact lines, and the draft date under them, at the foot: a blank
    // contact line is a blank row there, and the date stands the format's gap
    // below the last of them.
    const foot: FrontBlock[] = [];
    let blanks = 0;
    (fm.contact ?? []).forEach((text, i) => {
      if (text.trim()) {
        foot.push(
          block(
            text,
            `contact-${i}`,
            "paragraph",
            policy.contactAlign,
            policy.bodyFontStyle,
            blanks,
          ),
        );
        blanks = 0;
      } else blanks++;
    });
    if (fm.draftDate)
      foot.push(
        block(
          fm.draftDate,
          "draft-date",
          "paragraph",
          policy.contactAlign,
          policy.bodyFontStyle,
          foot.length ? blanks + policy.fieldGapRows : 0,
        ),
      );
    // The version, the format's gap under the draft date, as the title
    // page's file sets its `{version}` (docs/app/formatting/formats-and-layout.md#FMT-185).
    if (fm.version)
      foot.push(
        block(
          fm.version,
          "version",
          "paragraph",
          policy.contactAlign,
          policy.bodyFontStyle,
          foot.length ? (fm.draftDate ? 0 : blanks) + policy.fieldGapRows : 0,
        ),
      );
    pages.push(
      page(
        "title",
        [
          block(fm.title.toUpperCase(), "title", "heading", "center", policy.titleFontStyle),
          block(
            fm.subtitle ?? "",
            "subtitle",
            "paragraph",
            "center",
            policy.bodyFontStyle,
            policy.titleGapRows,
          ),
          block(
            fm.credit ?? (fm.authors?.length ? "by" : ""),
            "credit",
            "paragraph",
            "center",
            policy.bodyFontStyle,
            policy.titleGapRows,
          ),
          block(
            fm.authors?.join(", ") ?? "",
            "authors",
            "paragraph",
            "center",
            policy.bodyFontStyle,
            policy.titleGapRows,
          ),
        ],
        "title",
        foot,
      ),
    );
  }
  const notes = fm.openingNotes;
  if (fm.openingNotesBeforeCharacters && notes?.trim())
    pages.push(page("setting", prose(notes, "setting")));
  if (fm.charactersPage !== undefined) {
    if (fm.charactersPage.trim())
      pages.push(page("characters", prose(fm.charactersPage, "characters")));
  } else if (fm.characters?.length)
    pages.push(
      page("characters", [
        block(
          "CHARACTERS",
          "characters-heading",
          "heading",
          "center",
          policy.headingFontStyle,
          0,
          true,
        ),
        ...fm.characters.map((character, i) =>
          block(
            character.description
              ? `${character.name.toUpperCase()} — ${character.description}`
              : character.name.toUpperCase(),
            `cast-${i}`,
            "cast",
            "left",
            policy.bodyFontStyle,
            i ? policy.castGapRows : policy.headingGapRows,
          ),
        ),
      ]),
    );
  if (notes !== undefined) {
    if (!fm.openingNotesBeforeCharacters && notes.trim())
      pages.push(page("setting", prose(notes, "setting")));
  } else {
    const fields = (
      [
        ["SETTING", fm.setting],
        ["TIME", fm.time],
        ["PLACE", fm.place],
      ] as const
    ).filter(([, value]) => value?.trim());
    if (fields.length)
      pages.push(
        page(
          "setting",
          fields.flatMap(([label, value]) => [
            block(
              label,
              `${label}-heading`,
              "heading",
              "left",
              policy.headingFontStyle,
              policy.fieldGapRows,
              true,
            ),
            block(value ?? "", label),
          ]),
        ),
      );
  }
  const productionBlocks = production(true);
  if (productionBlocks.length) pages.push(page("production", productionBlocks));
  return pages;
}
