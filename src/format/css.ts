// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * FormatSpec → editor stylesheet. This is the ONLY source of script-layout
 * numbers for the editing surface: stage-format.css keeps chrome (toolbars,
 * chips, page shadow), and everything the format owns — page geometry, type,
 * per-element columns, rhythm — is emitted here from the active spec.
 *
 * Two invariants keep the DOM and the layout engine in agreement:
 *  - element columns are emitted in `ch` units (one `ch` = one Courier cell),
 *    so the browser wraps on exactly the engine's character grid; a
 *    proportional face's columns are in `em`, a little wider than the
 *    engine's, with kerning and ligatures off, and the page view makes the
 *    breaks the browser might not (docs/app/formatting/formats-and-layout.md#FMT-192);
 *  - vertical rhythm is emitted in multiples of the line pitch, and CSS
 *    margin collapsing (max of adjacent margins) reproduces the engine's
 *    max(spacingAfter, spacingBefore) gap rule.
 */
import { OWN_BRACKETS_CLASS } from "./brackets";
import { pageFamilyOf } from "./faces";
import { PAGE_SLACK_EM, inToEm, measuredFace, textEms, sumEms } from "./measure";
import { inchesToCh } from "./metrics";
import {
  FORMAT_ELEMENT_KEYS,
  PAGE_SIZES,
  dualColumnsIn,
  elementColumnIn,
  textBlockWidthIn,
  type ElementAlign,
  type ElementFormat,
  type FormatSpec,
} from "./spec";

function n(value: number): string {
  // Trim float noise (25.000000000000004 → 25) without losing real precision.
  return String(Math.round(value * 1e4) / 1e4);
}

function fontRules(el: ElementFormat): string[] {
  const rules: string[] = [];
  if (el.fontStyle === "italic" || el.fontStyle === "bold-italic")
    rules.push("font-style: italic;");
  if (el.fontStyle === "bold" || el.fontStyle === "bold-italic") rules.push("font-weight: 700;");
  return rules;
}

/**
 * An EMPTY paren-wrapped block: "()" on one line, the caret between
 * (docs/app/writing/editor-ux.md#EDIT-58).
 *
 * The block holds only ProseMirror's trailing break, which would push ")" onto
 * a line of its own, so it is hidden. With nothing to draw against, WebKit and
 * Chromium both put the caret where an empty line of that alignment begins:
 * the left edge, the centre, the right edge. Centred, that is already between
 * the parens. Left or right it was outside them, and dg-modern's parentheticals
 * are left-aligned: the caret sat in front of the "(".
 *
 * So the line begins one character inward on that side, and the paren there is
 * pulled back over the gap. Each paren stays where a written line puts it, and
 * the caret lands between them. The page is set in ch on a monospace face, so
 * one ch is one paren. Checked by snapshotting the painted caret in WebKit and
 * in Chromium, all three alignments, before and after.
 */
function emptyParenWrap(sel: string, align: ElementAlign, paren = "1ch"): string[] {
  const hidden = `${sel} > br.ProseMirror-trailingBreak:only-child { display: none; }`;
  const empty = `${sel}:has(> br.ProseMirror-trailingBreak:only-child)`;
  if (align === "left") {
    return [
      hidden,
      `${empty} { text-indent: ${paren}; }`,
      `${empty}::before { margin-left: -${paren}; }`,
    ];
  }
  if (align === "right") {
    return [
      hidden,
      `${empty} { position: relative; left: -${paren}; padding-right: ${paren}; }`,
      `${empty}::after { margin-right: -${paren}; }`,
    ];
  }
  return [hidden];
}

/**
 * A line with its own brackets (brackets.ts, docs/app/formatting/formats-and-layout.md#FMT-214):
 * the format draws no brackets around it, only its suffix after it. Pushed
 * before lineEndAfterComment's rules, so a line that also ends in a comment
 * still draws nothing after itself: its line-end widget draws the suffix.
 */
function ownBrackets(sel: string, suffix: string): string[] {
  const own = `${sel}.${OWN_BRACKETS_CLASS}`;
  const after = suffix ? JSON.stringify(suffix) : "none";
  return [
    `${own}::before { content: none; }`,
    `${own}::after { content: ${after}; }`,
    `${own} > .pl-line-end::after { content: ${after}; }`,
  ];
}

/**
 * A block whose text ends in a comment: what the format draws after its text
 * (a closing paren, a suffix) is drawn by the comments' line-end widget instead
 * (docs/app/writing/comments.md#COMM-77).
 *
 * A line ending in a comment ends in a node that is not text, so the editor
 * puts a placeholder break after it, the caret's place after the comment. The
 * block's own ::after came after that break, on a line of its own. The widget
 * stands before the break, so the paren stays on the line and the break keeps
 * its job.
 */
function lineEndAfterComment(sel: string, after: string): string[] {
  return [
    `${sel}.pl-ends-in-comment::after { content: none; }`,
    `${sel} > .pl-line-end::after { content: ${JSON.stringify(after)}; }`,
  ];
}

/**
 * The format's physical geometry as custom properties — the page frame, the
 * margins, the header line, the line pitch.
 *
 * The generated stylesheet sets these on the editor surface. Anything else that
 * has to draw a sheet outside the editor (the export dialog's preview) sets the
 * same map inline, so there is still exactly one place these numbers come from.
 */
export function formatCssVars(spec: FormatSpec): Record<string, string> {
  const { widthIn, heightIn } = PAGE_SIZES[spec.page.size];
  const m = spec.page.margins;
  return {
    "--fmt-page-width": `${n(widthIn)}in`,
    "--fmt-page-height": `${n(heightIn)}in`,
    "--fmt-block-height": `${n(heightIn - m.top - m.bottom)}in`,
    "--fmt-margin-left": `${n(m.left)}in`,
    "--fmt-margin-right": `${n(m.right)}in`,
    "--fmt-margin-top": `${n(m.top)}in`,
    "--fmt-margin-bottom": `${n(m.bottom)}in`,
    "--fmt-header-pos": `${n(spec.header.position)}in`,
    "--fmt-footer-pos": `${n(spec.footer.position)}in`,
    "--fmt-line": `${n(spec.type.size * spec.type.lineHeight)}pt`,
  };
}

/** The complete per-format stylesheet, injected as a <style> by the editor. */
export function formatToCss(spec: FormatSpec): string {
  const out: string[] = [];
  const table = measuredFace(spec);

  // Page frame + the variables the page-view chrome positions itself with.
  out.push(
    `.editor-surface {`,
    ...Object.entries(formatCssVars(spec)).map(([k, v]) => `  ${k}: ${v};`),
    `}`,
    // The page scales itself by the zoom (`--page-scale`, PlayEditor), never by
    // CSS `zoom`: iPadOS sets a contenteditable element's type back to its
    // specified size, so under `zoom` the script's words kept their 100% size
    // while the sheet around them grew (docs/app/writing/editor-ux.md#EDIT-196).
    // Each length is the format's times the scale, and the type with them; what
    // is in `ch`, `em` and `lh` follows the type.
    `.play-page {`,
    ...Object.entries(formatCssVars(spec)).map(
      ([k, v]) => `  ${k}: calc(${v} * var(--page-scale, 1));`,
    ),
    `  width: var(--fmt-page-width);`,
    `  padding: var(--fmt-margin-top) var(--fmt-margin-right) var(--fmt-margin-bottom) var(--fmt-margin-left);`,
    `  font-family: ${pageFamilyOf(spec)};`,
    `  font-size: calc(${n(spec.type.size)}pt * var(--page-scale, 1));`,
    `  line-height: ${n(spec.type.lineHeight)};`,
    // A measured face: a line is the sum of its characters' widths (docs/app/formatting/formats-and-layout.md#FMT-189).
    ...(table
      ? [
          `  font-kerning: none;`,
          `  font-variant-ligatures: none;`,
          `  font-feature-settings: "kern" 0, "liga" 0, "clig" 0, "calt" 0;`,
          `  font-synthesis: none;`,
        ]
      : []),
    `}`,
  );
  /** A place across the page: `ch` on the grid, `em` for a measured face. */
  const at = (inches: number) =>
    table ? `${n(inToEm(spec, inches))}em` : `${n(inchesToCh(spec, inches))}ch`;
  /** A column's width: a measured face's is the slack wider than the engine's (docs/app/formatting/formats-and-layout.md#FMT-192). */
  const across = (inches: number) =>
    table ? `${n(inToEm(spec, inches) + PAGE_SLACK_EM)}em` : `${n(inchesToCh(spec, inches))}ch`;

  for (const key of FORMAT_ELEMENT_KEYS) {
    const el = spec.elements[key];
    const col = elementColumnIn(spec, key);
    const sel = `.play-page .pl-${key}`;
    const rules: string[] = [];
    if (col.leftIn > 0) rules.push(`margin-left: ${at(col.leftIn)};`);
    rules.push(`max-width: ${across(col.widthIn)};`);
    if (el.spacingBefore > 0)
      rules.push(`margin-top: calc(${n(el.spacingBefore)} * var(--fmt-line));`);
    if (el.spacingAfter > 0)
      rules.push(`margin-bottom: calc(${n(el.spacingAfter)} * var(--fmt-line));`);
    if (el.align !== "left") rules.push(`text-align: ${el.align};`);
    if (el.textTransform !== "none") rules.push(`text-transform: ${el.textTransform};`);
    rules.push(...fontRules(el));
    if (el.underline) rules.push("text-decoration: underline;");
    if (el.letterSpacing > 0) rules.push(`letter-spacing: ${n(el.letterSpacing)}em;`);
    out.push(`${sel} {`, ...rules.map((r) => `  ${r}`), `}`);
    if (el.standaloneIndentFromMargin !== null) {
      const standalone = elementColumnIn(spec, key, true);
      out.push(
        `${sel}:not(.pm-beside-body) { margin-left: ${at(standalone.leftIn)}; max-width: ${across(standalone.widthIn)}; }`,
      );
    }
    if (el.parenWrap) {
      out.push(`${sel}::before { content: "("; }`, `${sel}::after { content: ")"; }`);
      out.push(
        ...emptyParenWrap(
          sel,
          el.align,
          table ? `${n(sumEms(textEms(table, "(", el.fontStyle, [], el.letterSpacing)))}em` : "1ch",
        ),
      );
    }
    if (el.suffix)
      out.push(
        `${sel}::after { content: ${JSON.stringify((el.parenWrap ? ")" : "") + el.suffix)}; }`,
      );
    if (el.parenWrap) out.push(...ownBrackets(sel, el.suffix));
    const after = (el.parenWrap ? ")" : "") + el.suffix;
    if (after) out.push(...lineEndAfterComment(sel, after));
    if (el.besideNext) {
      out.push(
        `${sel}.pm-beside { float: left; width: ${across(col.widthIn)}; margin-top: 0; margin-bottom: 0; }`,
      );
    }
    if (el.tightStack) {
      out.push(`.play-page .pl-${key} + .pl-${key} { margin-top: 0; }`);
    }
    // A page break inside a block (a speech or direction split across sheets)
    // draws its chrome INSIDE that block, in its column — so the next sheet's
    // header and this sheet's footer would start at the element's indent. Pull
    // them back out to the text block's own edges.
    const rightGapIn = textBlockWidthIn(spec) - col.leftIn - col.widthIn;
    if (col.leftIn > 1e-9 || rightGapIn > 1e-9) {
      const outward = (inches: number) => (inches > 1e-9 ? `-${at(inches)}` : "0");
      out.push(
        `${sel} .pgchrome__header, ${sel} .pgchrome__footer {`,
        `  left: ${outward(col.leftIn)};`,
        `  right: ${outward(rightGapIn)};`,
        `}`,
      );
    }
    if (!el.print) {
      // Page view is print-faithful: non-printing elements collapse there
      // (edit them in the galley), so DOM geometry matches the engine's.
      out.push(`.play-page.is-paginated .pl-${key} { display: none; }`);
    }
  }

  // Inline notes are print-invisible (fountain [[ ]]): hidden in page view so
  // line wrapping matches the engine, which strips them from print text.
  out.push(`.play-page.is-paginated .pl-note { display: none; }`);

  // A block whose only content is comments (a standalone [[ ]] line) prints
  // nothing at all — the engine skips the whole block — so page view hides the
  // whole block too, trailing-break height included (docs/app/writing/comments.md#COMM-D4). The
  // class is a node decoration from the Comments plugin, chrome not document.
  out.push(`.play-page.is-paginated .pl-commentonly { display: none; }`);
  out.push(`.play-page .pm-beside-clear { clear: both; height: 0; }`);
  out.push(`.play-page .pm-beside-gap { clear: both; }`);
  out.push(`.play-page .pm-beside-body { margin-top: 0; }`);
  out.push(`.play-page .pm-before-beside { margin-bottom: 0; }`);
  // A direction run into a speech floats at its own width, and the space
  // after it is its margin: one cell on the grid, the face's space for a
  // measured face, as the engine takes it from the speech's first line.
  const runInGap = table
    ? `${n(sumEms(textEms(table, " ", "regular")) + spec.elements.parenthetical.letterSpacing)}em`
    : "1ch";
  out.push(
    `.play-page .pm-run-in { float: left; margin-top: 0; margin-bottom: 0; margin-right: ${runInGap}; }`,
  );
  if (table) {
    // Two speeches side by side, in the engine's own half-columns (docs/app/formatting/formats-and-layout.md#FMT-100).
    const duo = dualColumnsIn(spec);
    out.push(
      `.play-page .pm-dual { width: ${across(duo.left.widthIn)} !important; max-width: ${across(duo.left.widthIn)} !important; }`,
      `.play-page .pm-dual--right { margin-left: ${at(duo.right.leftIn)} !important; }`,
    );
  }
  out.push(`.play-page .pm-run-in-body { margin-top: 0; }`);
  // Continued cues already contain the engine's final print text, including
  // the marker's own case. Do not transform or punctuate them a second time.
  out.push(`.play-page .pgchrome__contd { text-transform: none; }`);
  out.push(
    `.play-page .pgchrome__contd::before, .play-page .pgchrome__contd::after { content: none; }`,
  );

  return out.join("\n");
}
