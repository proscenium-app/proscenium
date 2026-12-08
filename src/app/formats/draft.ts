// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The format designer's working copy of a format.
 *
 * A `FormatDraft` is a FormatSpec with every number held as the TEXT in its
 * field. A spec cannot hold "1." or "" — and a writer typing 1.25 passes
 * through both — so the draft keeps what was typed, and `checkDraft` turns it
 * into a spec through `validateFormatSpec`, the same validation a hand-written
 * file gets. Nothing here re-implements a rule: an invalid value is whatever
 * validate.ts says it is, reported at the field it came from.
 *
 * The round trip the spec asks for — designer state → JSON → validate → the
 * same state — is `draftFromSpec(checkDraft(d).spec) = d` for any draft made
 * from a spec (draft.test.ts, over every built-in).
 */
import type { BlockType } from "../../fountain/model";
import {
  FORMAT_ELEMENT_KEYS,
  REQUIRED_FORMAT_ELEMENTS,
  faceOf,
  installedFontNamed,
  validateFormatSpec,
  type ElementAlign,
  type ElementFontStyle,
  type ElementFormat,
  type ElementTransform,
  type FormatSpec,
  type HeaderFooterSpec,
  type PageSizeName,
} from "../../format";

/** The printed elements, named the way the element bar names them. */
export const ELEMENT_LABELS: Record<(typeof REQUIRED_FORMAT_ELEMENTS)[number], string> = {
  act: "Act",
  scene: "Scene",
  sceneHeading: "Scene Heading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  lyric: "Lyric",
  centered: "Centered Text",
};

export interface SlotsDraft {
  left: string;
  center: string;
  right: string;
  /** Inches from the paper edge: the top for a header, the bottom for a footer. */
  position: string;
  suppressOnFirstPage: boolean;
}

export interface ElementDraft {
  indentFromMargin: string;
  /** True for "full" — from the indent to the right margin. */
  fullWidth: boolean;
  /** The cap in inches, when `fullWidth` is off. */
  maxWidth: string;
  align: ElementAlign;
  textTransform: ElementTransform;
  fontStyle: ElementFontStyle;
  letterSpacing: string;
  spacingBefore: string;
  spacingAfter: string;
  keepWithNext: boolean;
  parenWrap: boolean;
  besideNext: boolean;
  runInNext: boolean;
  standaloneIndentFromMargin: number | null;
  suffix: string;
  underline: boolean;
  startsNewPage: boolean;
  tightStack: boolean;
  print: boolean;
  capitalizeCastNames: boolean;
}

export interface FormatDraft {
  id: string;
  name: string;
  page: {
    size: PageSizeName;
    margins: { left: string; top: string; right: string; bottom: string };
  };
  type: { family: string; size: string; lineHeight: string };
  header: SlotsDraft;
  footer: SlotsDraft;
  elements: Record<BlockType, ElementDraft>;
  pagination: {
    continuedMarker: string;
    repeatCharacterOnSplit: boolean;
    minDialogueLinesBeforeBreak: string;
    minDialogueLinesAfterBreak: string;
    minActionLinesEitherSide: string;
  };
  dualDialogue: { gutterIn: string };
  frontMatter: FormatSpec["frontMatter"];
}

/** A number as a field shows it: no float noise, no trailing zeros. */
function text(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

function slotsFromSpec(hf: HeaderFooterSpec): SlotsDraft {
  return {
    left: hf.content.left ?? "",
    center: hf.content.center ?? "",
    right: hf.content.right ?? "",
    position: text(hf.position),
    suppressOnFirstPage: hf.suppressOnFirstPage,
  };
}

function elementFromSpec(el: ElementFormat): ElementDraft {
  return {
    indentFromMargin: text(el.indentFromMargin),
    fullWidth: el.maxWidth === "full",
    maxWidth: el.maxWidth === "full" ? "" : text(el.maxWidth),
    align: el.align,
    textTransform: el.textTransform,
    fontStyle: el.fontStyle,
    letterSpacing: text(el.letterSpacing),
    spacingBefore: text(el.spacingBefore),
    spacingAfter: text(el.spacingAfter),
    keepWithNext: el.keepWithNext,
    parenWrap: el.parenWrap,
    besideNext: el.besideNext,
    runInNext: el.runInNext,
    standaloneIndentFromMargin: el.standaloneIndentFromMargin,
    suffix: el.suffix,
    underline: el.underline,
    startsNewPage: el.startsNewPage,
    tightStack: el.tightStack,
    print: el.print,
    capitalizeCastNames: el.capitalizeCastNames,
  };
}

export function draftFromSpec(spec: FormatSpec): FormatDraft {
  const m = spec.page.margins;
  const elements = {} as Record<BlockType, ElementDraft>;
  for (const key of FORMAT_ELEMENT_KEYS) elements[key] = elementFromSpec(spec.elements[key]);
  return {
    id: spec.id,
    name: spec.name,
    page: {
      size: spec.page.size,
      margins: {
        left: text(m.left),
        top: text(m.top),
        right: text(m.right),
        bottom: text(m.bottom),
      },
    },
    type: {
      family: spec.type.family,
      size: text(spec.type.size),
      lineHeight: text(spec.type.lineHeight),
    },
    header: slotsFromSpec(spec.header),
    footer: slotsFromSpec(spec.footer),
    elements,
    pagination: {
      continuedMarker: spec.pagination.continuedMarker,
      repeatCharacterOnSplit: spec.pagination.repeatCharacterOnSplit,
      minDialogueLinesBeforeBreak: text(spec.pagination.minDialogueLinesBeforeBreak),
      minDialogueLinesAfterBreak: text(spec.pagination.minDialogueLinesAfterBreak),
      minActionLinesEitherSide: text(spec.pagination.minActionLinesEitherSide),
    },
    dualDialogue: { gutterIn: text(spec.dualDialogue.gutterIn) },
    frontMatter: { ...spec.frontMatter },
  };
}

/**
 * A field's text as validation should see it: a number when it is one, the
 * text itself when it is not — so validate.ts, not this file, says it is wrong.
 */
function num(value: string): number | string {
  const trimmed = value.trim();
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return value;
  return Number(trimmed);
}

function slotsToRaw(slots: SlotsDraft): Record<string, unknown> {
  const content: Record<string, string> = {};
  for (const slot of ["left", "center", "right"] as const)
    if (slots[slot]) content[slot] = slots[slot];
  return { content, position: num(slots.position), suppressOnFirstPage: slots.suppressOnFirstPage };
}

/** The draft as the JSON a format file would hold. */
export function draftToRaw(draft: FormatDraft): Record<string, unknown> {
  const elements: Record<string, unknown> = {};
  for (const key of FORMAT_ELEMENT_KEYS) {
    const el = draft.elements[key];
    elements[key] = {
      indentFromMargin: num(el.indentFromMargin),
      maxWidth: el.fullWidth ? "full" : num(el.maxWidth),
      align: el.align,
      textTransform: el.textTransform,
      fontStyle: el.fontStyle,
      letterSpacing: num(el.letterSpacing),
      spacingBefore: num(el.spacingBefore),
      spacingAfter: num(el.spacingAfter),
      keepWithNext: el.keepWithNext,
      parenWrap: el.parenWrap,
      besideNext: el.besideNext,
      runInNext: el.runInNext,
      standaloneIndentFromMargin: el.standaloneIndentFromMargin,
      suffix: el.suffix,
      underline: el.underline,
      startsNewPage: el.startsNewPage,
      tightStack: el.tightStack,
      print: el.print,
      // Action's alone: a format file takes it nowhere else (validate.ts).
      ...(key === "action" ? { capitalizeCastNames: el.capitalizeCastNames } : {}),
    };
  }
  const m = draft.page.margins;
  return {
    // An unsaved format has no id yet; validation still needs one to accept it.
    id: draft.id || "unsaved",
    name: draft.name,
    page: {
      size: draft.page.size,
      margins: { left: num(m.left), top: num(m.top), right: num(m.right), bottom: num(m.bottom) },
    },
    type: {
      family: draft.type.family,
      size: num(draft.type.size),
      lineHeight: num(draft.type.lineHeight),
    },
    header: slotsToRaw(draft.header),
    footer: slotsToRaw(draft.footer),
    elements,
    pagination: {
      continuedMarker: draft.pagination.continuedMarker,
      repeatCharacterOnSplit: draft.pagination.repeatCharacterOnSplit,
      minDialogueLinesBeforeBreak: num(draft.pagination.minDialogueLinesBeforeBreak),
      minDialogueLinesAfterBreak: num(draft.pagination.minDialogueLinesAfterBreak),
      minActionLinesEitherSide: num(draft.pagination.minActionLinesEitherSide),
    },
    dualDialogue: { gutterIn: num(draft.dualDialogue.gutterIn) },
    frontMatter: { ...draft.frontMatter },
  };
}

/**
 * Validation's message in a writer's words. The path is already the field, so
 * "expected a number, got string" can simply ask for a number.
 */
function plain(message: string): string {
  if (/^expected a number/.test(message)) return "Enter a number.";
  if (/^expected an integer/.test(message)) return "Enter a whole number.";
  const min = message.match(/^must be ≥ ([\d.]+)/);
  if (min) return `Enter ${min[1]} or more.`;
  const token = message.match(/^unknown token (\{[^}]*\})/);
  if (token)
    return `${token[1]} can’t be printed. Use Insert to add a page, act or scene number, the title, author or draft date.`;
  if (/left \+ right margins/.test(message))
    return "The left and right margins leave no room for text.";
  if (/top \+ bottom margins/.test(message))
    return "The top and bottom margins leave no room for text.";
  return message.charAt(0).toUpperCase() + message.slice(1);
}

export interface DraftCheck {
  /** The format, when every field is valid; null while anything is not. */
  spec: FormatSpec | null;
  /** Field path (`elements.character.indentFromMargin`) → what is wrong, in plain words. */
  errors: Map<string, string>;
}

export function checkDraft(draft: FormatDraft): DraftCheck {
  const errors = new Map<string, string>();
  if (!draft.name.trim()) errors.set("name", "Give the format a name.");
  const result = validateFormatSpec(draftToRaw(draft));
  if (!result.ok) {
    for (const line of result.errors) {
      const at = line.indexOf(": ");
      const path = at === -1 ? "format" : line.slice(0, at);
      const message = at === -1 ? line : line.slice(at + 2);
      // Header and footer tokens are reported on the slot; the path already is.
      if (!errors.has(path)) errors.set(path, plain(message));
    }
    return { spec: null, errors };
  }
  if (errors.size) return { spec: null, errors };
  return { spec: { ...result.spec, id: draft.id, name: draft.name.trim() }, errors };
}

/* ── A character's name beside the speech ───────────────────────────────── */

/**
 * The values the beside switch sets, as they were before it set them: what
 * turning it off puts back.
 */
export interface BesideBefore {
  character: Pick<ElementDraft, "indentFromMargin" | "fullWidth" | "maxWidth" | "align" | "suffix">;
  dialogueIndent: string;
  parenthetical: Pick<ElementDraft, "indentFromMargin" | "runInNext">;
}

/** The cue's column when the format gives it none: Stage UK's, 13 cells of Courier. */
const BESIDE_CUE_WIDTH = "1.3";
/** The air between the cue's column and the speech's. */
const BESIDE_GAP_IN = 0.2;

/**
 * The name beside its speech, "JANE: Hello." on one line
 * (docs/app/formatting/formats-and-layout.md#FMT-217). The paginator puts a
 * speech beside its cue only when the cue's column ends where the speech's
 * begins (docs/app/formatting/formats-and-layout.md#FMT-128), so one switch sets them
 * together: the cue at the margin in a column of its own, the speech and its
 * directions starting just past it, a one-line direction run into the speech,
 * and a colon after the name unless the format already prints something there.
 * Returns what it changed, for `besideOff`.
 */
export function besideOn(d: FormatDraft): BesideBefore {
  const c = d.elements.character;
  const speech = d.elements.dialogue;
  const direction = d.elements.parenthetical;
  const before: BesideBefore = {
    character: {
      indentFromMargin: c.indentFromMargin,
      fullWidth: c.fullWidth,
      maxWidth: c.maxWidth,
      align: c.align,
      suffix: c.suffix,
    },
    dialogueIndent: speech.indentFromMargin,
    parenthetical: {
      indentFromMargin: direction.indentFromMargin,
      runInNext: direction.runInNext,
    },
  };
  const width = !c.fullWidth && Number(c.maxWidth) > 0 ? c.maxWidth.trim() : BESIDE_CUE_WIDTH;
  c.besideNext = true;
  c.indentFromMargin = "0";
  c.fullWidth = false;
  c.maxWidth = width;
  c.align = "left";
  if (!c.suffix) c.suffix = ":";
  const past = Math.round((Number(width) + BESIDE_GAP_IN) * 100) / 100;
  const indent = Number(speech.indentFromMargin);
  if (!(indent >= past)) speech.indentFromMargin = text(past);
  direction.indentFromMargin = speech.indentFromMargin;
  direction.runInNext = true;
  return before;
}

/**
 * The name above its speech again. What the switch changed comes back as it
 * was; a format that came with its names beside (Stage UK) sets the name over
 * the speech, in the speech's column, with nothing printed after it.
 */
export function besideOff(d: FormatDraft, before: BesideBefore | null): void {
  const c = d.elements.character;
  const speech = d.elements.dialogue;
  const direction = d.elements.parenthetical;
  c.besideNext = false;
  if (before) {
    Object.assign(c, before.character);
    speech.indentFromMargin = before.dialogueIndent;
    Object.assign(direction, before.parenthetical);
    return;
  }
  c.indentFromMargin = speech.indentFromMargin;
  c.fullWidth = true;
  c.maxWidth = "";
  c.suffix = "";
  direction.runInNext = false;
}

/* ── The title page ─────────────────────────────────────────────────────── */

/** Where a separate title page's title starts, as a share of the paper's height. */
export const TITLE_HEIGHTS: { value: number; label: string; words: string }[] = [
  { value: 0.25, label: "A quarter of the way down", words: "Title a Quarter Down" },
  { value: 1 / 3, label: "A third of the way down", words: "Title a Third Down" },
  { value: 0.5, label: "Halfway down", words: "Title Halfway Down" },
];

/** A title height in a writer's words: a named one, or "38% of the way down". */
export function titleHeightLabel(fraction: number): string {
  const named = TITLE_HEIGHTS.find((h) => Math.abs(h.value - fraction) < 1e-6);
  return named ? named.label : `${Math.round(fraction * 100)}% of the way down`;
}

/* ── What changed, in words ─────────────────────────────────────────────── */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The parts of a format that differ between two drafts, named as the designer
 * names them — so closing with unsaved work says WHAT would be lost ("the
 * margins, Character and the header") rather than only that something would.
 */
export function changedParts(from: FormatDraft, to: FormatDraft): string[] {
  const out: string[] = [];
  if (from.name !== to.name) out.push("the name");
  if (from.page.size !== to.page.size) out.push("the page size");
  if (!same(from.page.margins, to.page.margins)) out.push("the margins");
  if (!same(from.type, to.type)) out.push("the type");
  if (!same(from.header, to.header)) out.push("the header");
  if (!same(from.footer, to.footer)) out.push("the footer");
  for (const key of REQUIRED_FORMAT_ELEMENTS) {
    if (!same(from.elements[key], to.elements[key])) out.push(ELEMENT_LABELS[key]);
  }
  if (!same(from.pagination, to.pagination)) out.push("page breaks");
  if (!same(from.dualDialogue, to.dualDialogue)) out.push("dual dialogue");
  if (!same(from.frontMatter, to.frontMatter)) out.push("the title page");
  return out;
}

/** "a", "a and b", "a, b and c". */
export function listInWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/* ── A copy named for its change ────────────────────────────────────────── */

const STYLE_WORDS: Record<ElementFontStyle, string> = {
  regular: "Regular",
  italic: "Italic",
  bold: "Bold",
  "bold-italic": "Bold Italic",
};

const lines = (value: string) => `${value.trim()} ${Number(value) === 1 ? "Line" : "Lines"}`;

/** The face a family sets, by the name the Face menu gives it. */
function faceName(family: string): string {
  return installedFontNamed(family) ?? faceOf({ type: { family } }).name;
}

function elementWords(label: string, from: ElementDraft, to: ElementDraft): string[] {
  const out: string[] = [];
  if (from.indentFromMargin !== to.indentFromMargin)
    out.push(`${label} Indent ${to.indentFromMargin.trim()} in`);
  if (from.fullWidth !== to.fullWidth || (!to.fullWidth && from.maxWidth !== to.maxWidth))
    out.push(to.fullWidth ? `${label} Full Width` : `${label} Width ${to.maxWidth.trim()} in`);
  if (from.align !== to.align)
    out.push(
      to.align === "center"
        ? `${label} Centered`
        : `${label} Aligned ${to.align === "left" ? "Left" : "Right"}`,
    );
  if (from.textTransform !== to.textTransform)
    out.push(
      to.textTransform === "uppercase" ? `${label} in Capitals` : `${label} Not in Capitals`,
    );
  if (from.fontStyle !== to.fontStyle) out.push(`${label} ${STYLE_WORDS[to.fontStyle]}`);
  if (from.spacingBefore !== to.spacingBefore)
    out.push(`${label} Space Before ${lines(to.spacingBefore)}`);
  if (from.spacingAfter !== to.spacingAfter)
    out.push(`${label} Space After ${lines(to.spacingAfter)}`);
  if (from.capitalizeCastNames !== to.capitalizeCastNames)
    out.push(to.capitalizeCastNames ? "Names in Capitals as Typed" : "Names as Typed");
  if (from.parenWrap !== to.parenWrap)
    out.push(to.parenWrap ? `${label} in Parentheses` : `${label} Not in Parentheses`);
  if (from.suffix !== to.suffix)
    out.push(
      to.suffix.trim()
        ? `${label} Followed by ${to.suffix.trim()}`
        : `${label} Followed by Nothing`,
    );
  if (from.startsNewPage !== to.startsNewPage)
    out.push(to.startsNewPage ? `${label} on a New Page` : `${label} Not on a New Page`);
  // What the designer has no field for, should it ever differ.
  if (!out.length && !same(from, to)) out.push(`Own ${label}`);
  return out;
}

function slotWords(part: "Header" | "Footer", from: SlotsDraft, to: SlotsDraft): string[] {
  const out: string[] = [];
  if (
    from.left !== to.left ||
    from.center !== to.center ||
    from.right !== to.right ||
    from.position !== to.position
  )
    out.push(`Own ${part}`);
  if (from.suppressOnFirstPage !== to.suppressOnFirstPage)
    out.push(`${part} ${to.suppressOnFirstPage ? "Hidden" : "Shown"} on First Page`);
  return out;
}

/**
 * A change to a format in a few words, for the name of the copy it makes
 * (docs/app/formatting/formats-and-layout.md#FMT-213): "Times New Roman",
 * "A4", "11 pt", "Left Margin 1.25 in", "Character Centered". Each part in the
 * designer's own words, in the order the designer shows them.
 */
export function changeWords(from: FormatDraft, to: FormatDraft): string[] {
  const out: string[] = [];
  if (from.type.family !== to.type.family) out.push(faceName(to.type.family));
  if (from.type.size !== to.type.size) out.push(`${to.type.size.trim()} pt`);
  if (from.type.lineHeight !== to.type.lineHeight)
    out.push(`Line Height ${to.type.lineHeight.trim()}`);
  if (from.page.size !== to.page.size) out.push(to.page.size === "a4" ? "A4" : "US Letter");
  for (const side of ["left", "right", "top", "bottom"] as const)
    if (from.page.margins[side] !== to.page.margins[side])
      out.push(
        `${side[0].toUpperCase()}${side.slice(1)} Margin ${to.page.margins[side].trim()} in`,
      );
  out.push(...slotWords("Header", from.header, to.header));
  out.push(...slotWords("Footer", from.footer, to.footer));
  // The beside switch moves three elements at once: one change, named once.
  const beside = from.elements.character.besideNext !== to.elements.character.besideNext;
  if (beside)
    out.push(to.elements.character.besideNext ? "Names Beside Speeches" : "Names Above Speeches");
  const moved = new Set<string>(beside ? ["character", "dialogue", "parenthetical"] : []);
  for (const key of REQUIRED_FORMAT_ELEMENTS)
    if (!moved.has(key))
      out.push(...elementWords(ELEMENT_LABELS[key], from.elements[key], to.elements[key]));
  const p = from.pagination;
  const q = to.pagination;
  if (p.continuedMarker !== q.continuedMarker)
    out.push(`Continued Marker ${q.continuedMarker.trim()}`.trim());
  if (p.repeatCharacterOnSplit !== q.repeatCharacterOnSplit)
    out.push(
      q.repeatCharacterOnSplit ? "Name Repeated After a Break" : "Name Not Repeated After a Break",
    );
  if (
    p.minDialogueLinesBeforeBreak !== q.minDialogueLinesBeforeBreak ||
    p.minDialogueLinesAfterBreak !== q.minDialogueLinesAfterBreak ||
    p.minActionLinesEitherSide !== q.minActionLinesEitherSide
  )
    out.push("Own Page Breaks");
  if (from.dualDialogue.gutterIn !== to.dualDialogue.gutterIn)
    out.push(`Dual Dialogue Gap ${to.dualDialogue.gutterIn.trim()} in`);
  const f = from.frontMatter;
  const g = to.frontMatter;
  if (f.placement !== g.placement)
    out.push(g.placement === "inline" ? "Title on Page 1" : "Title Page on Its Own");
  if (f.titleTopFraction !== g.titleTopFraction)
    out.push(
      TITLE_HEIGHTS.find((h) => Math.abs(h.value - g.titleTopFraction) < 1e-6)?.words ??
        "Own Title Height",
    );
  if (f.titleFontStyle !== g.titleFontStyle) out.push(`Title ${STYLE_WORDS[g.titleFontStyle]}`);
  if (f.contactAlign !== g.contactAlign)
    out.push(
      g.contactAlign === "center"
        ? "Contact Details Centered"
        : `Contact Details ${g.contactAlign === "left" ? "Left" : "Right"}`,
    );
  if (
    !same(
      { ...f, placement: 0, titleTopFraction: 0, titleFontStyle: 0, contactAlign: 0 },
      { ...g, placement: 0, titleTopFraction: 0, titleFontStyle: 0, contactAlign: 0 },
    )
  )
    out.push("Own Title Page");
  return out;
}

/**
 * The name a change to a built-in gives its copy: the name the writer typed,
 * if the change is its name, or the built-in's, then the change —
 * "Dramatists Guild — Modern, Times New Roman".
 */
export function copyName(from: FormatDraft, to: FormatDraft): string {
  const typed = to.name.trim();
  if (typed && typed !== from.name.trim()) return typed;
  const words = changeWords(from, to);
  return words.length ? `${from.name}, ${words.join(", ")}` : `${from.name} Copy`;
}

/**
 * The name with the usual numbering when it is taken — "X", "X 2", "X 3" —
 * or null when no number frees it (an id cut short at its length takes the
 * number off again).
 */
export function numberedName(name: string, taken: (name: string) => boolean): string | null {
  if (!taken(name)) return name;
  for (let n = 2; n < 1000; n++) if (!taken(`${name} ${n}`)) return `${name} ${n}`;
  return null;
}
