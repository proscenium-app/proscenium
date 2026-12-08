// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A text box of a page in the page's own editor
 * (docs/app/formatting/formats-and-layout.md#FMT-216): paragraphs and headings
 * of the page, set at a width of their own, that stand anywhere on the sheet a
 * block can. Its place is a block's (page-place.ts), its width a count of the
 * sheet's cells, and its file is two comment lines round its paragraphs
 * (doc.ts). Text Box in the page's bar makes one; its settings, beside it,
 * set its border and its width, take its words out of it or take it away.
 */
import { Extension, Node as TipTapNode, mergeAttributes, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export const TEXT_BOX = "textBox";
/** The narrowest a box is, in cells. */
export const MIN_BOX_CELLS = 8;
/** A field's words in a line, counted when a box is fitted to its words. */
const FIELD_CELLS = 12;

/** The box the caret or the selection is in, or the box selected: its node and where it starts. */
export function boxAt(state: EditorState): { node: PmNode; pos: number } | null {
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.node.type.name === TEXT_BOX)
    return { node: selection.node, pos: selection.from };
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth--)
    if ($from.node(depth).type.name === TEXT_BOX)
      return { node: $from.node(depth), pos: $from.before(depth) };
  return null;
}

/** How many cells the page's text block is, in its own type: measured beside the words, never among them. */
export function sheetCells(view: EditorView): number {
  const root = view.dom as HTMLElement;
  const host = root.parentElement ?? root;
  const probe = document.createElement("span");
  probe.textContent = "0000000000";
  probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
  host.appendChild(probe);
  const cell = probe.getBoundingClientRect().width / 10;
  probe.remove();
  const width = root.clientWidth;
  return cell > 0 && width > 0 ? Math.max(MIN_BOX_CELLS, Math.floor(width / cell + 0.01)) : 60;
}

/** The cells a paragraph's longest line takes: its characters, a field as a short line of words. */
function longestLine(node: PmNode): number {
  let longest = 0;
  let line = 0;
  node.forEach((child) => {
    if (child.type.name === "hardBreak") {
      longest = Math.max(longest, line);
      line = 0;
    } else if (child.isText) line += child.text?.length ?? 0;
    else line += FIELD_CELLS;
  });
  return Math.max(longest, line);
}

const clampWidth = (width: number, cells: number) =>
  Math.max(Math.min(MIN_BOX_CELLS, cells), Math.min(cells, Math.round(width)));

/** A box's width, in cells: its own, or half the text block, as the paginator sets one with none. */
export function boxWidth(node: PmNode, cells: number): number {
  const own = node.attrs.boxWidth;
  return clampWidth(typeof own === "number" ? own : cells / 2, cells);
}

/**
 * Whether lengths are said in inches here: where the system's region measures
 * in them (the United States, Liberia, Myanmar), and centimetres elsewhere.
 */
export function inchesHere(language: string = globalThis.navigator?.language ?? "en-US"): boolean {
  try {
    const region = new Intl.Locale(language).maximize().region;
    return region === undefined || region === "US" || region === "LR" || region === "MM";
  } catch {
    return true;
  }
}

/** A box's width as it is shown and as it is spoken: "2.4 in" and "2.4 inches", or centimetres. */
export function widthSaid(
  cells: number,
  cellIn: number,
  inches: boolean = inchesHere(),
): { short: string; spoken: string } {
  const length = inches ? cells * cellIn : cells * cellIn * 2.54;
  const shown = (Math.round(length * 10) / 10).toFixed(1);
  return inches
    ? { short: `${shown} in`, spoken: `${shown} inches` }
    : { short: `${shown} cm`, spoken: `${shown} centimetres` };
}

const PLACE_KEYS = ["placeRows", "placeCell", "placeBeside"] as const;

/** A block's attributes with no place: a paragraph of a box stands where the box does. */
function unplaced(node: PmNode): Record<string, unknown> {
  const attrs: Record<string, unknown> = { ...node.attrs };
  for (const key of PLACE_KEYS) if (key in attrs) attrs[key] = key === "placeBeside" ? false : null;
  return attrs;
}

/** Where the page's `index`th block starts. */
function startOf(doc: PmNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index && i < doc.childCount; i++) pos += doc.child(i).nodeSize;
  return pos;
}

/**
 * Whether Text Box can be made where the caret is: at the page's own level,
 * never in a box or a list, and from chosen lines only when every one is a
 * paragraph or a heading.
 */
export function canInsertTextBox(state: EditorState): boolean {
  if (!state.schema.nodes[TEXT_BOX] || boxAt(state)) return false;
  const { $from, $to, empty } = state.selection;
  if ($from.depth !== 1 || $to.depth !== 1) return false;
  if (empty) return true;
  for (let i = $from.index(0); i <= $to.index(0); i++) {
    const name = state.doc.child(i).type.name;
    if (name !== "paragraph" && name !== "heading") return false;
  }
  return true;
}

/**
 * Text Box: the chosen lines become a box where they stood, as wide as their
 * longest line; with none chosen, an empty box goes under the caret's line, at
 * the left, half the text block wide, with the caret in it. `cells` is the
 * text block's width.
 */
export function insertTextBox(editor: Editor, cells: number): boolean {
  const { state, view } = editor;
  const type = state.schema.nodes[TEXT_BOX];
  const paragraph = state.schema.nodes.paragraph;
  if (!type || !paragraph || !canInsertTextBox(state)) return false;
  const { $from, $to, empty } = state.selection;
  const tr = state.tr;
  if (!empty) {
    const first = $from.index(0);
    const last = $to.index(0);
    const lines: PmNode[] = [];
    for (let i = first; i <= last; i++) lines.push(state.doc.child(i));
    const head = lines[0]!;
    const place = Object.fromEntries(PLACE_KEYS.map((key) => [key, head.attrs[key]]));
    const width = clampWidth(Math.max(...lines.map(longestLine)), cells);
    const box = type.create(
      { ...place, boxWidth: width },
      lines.map((line) => line.type.create(unplaced(line), line.content, line.marks)),
    );
    const start = startOf(state.doc, first);
    tr.replaceWith(start, startOf(state.doc, last + 1), box);
    tr.setSelection(TextSelection.near(tr.doc.resolve(start + 2)));
  } else {
    const at = startOf(state.doc, $from.index(0) + 1);
    tr.insert(at, type.create({ boxWidth: clampWidth(cells / 2, cells) }, paragraph.create()));
    tr.setSelection(TextSelection.create(tr.doc, at + 2));
  }
  view.dispatch(closeHistory(tr).scrollIntoView());
  return true;
}

/**
 * Sets attributes of the box the caret is in; the caret, or the box selected,
 * stays as it was. Each is a step of its own to undo, however soon it
 * follows the last.
 */
function setBox(editor: Editor, attrs: Record<string, unknown>): boolean {
  const { state, view } = editor;
  const at = boxAt(state);
  if (!at) return false;
  const tr = closeHistory(
    state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...attrs }),
  );
  if (state.selection instanceof NodeSelection)
    tr.setSelection(NodeSelection.create(tr.doc, at.pos));
  view.dispatch(tr);
  return true;
}

/** Narrower or Wider by `by` cells, from 8 to the text block's width. The width it now has, or null. */
export function resizeBox(editor: Editor, by: number, cells: number): number | null {
  const at = boxAt(editor.state);
  if (!at) return null;
  const was = boxWidth(at.node, cells);
  const now = clampWidth(was + by, cells);
  if (now === was) return null;
  setBox(editor, { boxWidth: now });
  return now;
}

/** Fit to Words: as wide as its longest line. The width it now has. */
export function fitBoxToWords(editor: Editor, cells: number): number | null {
  const at = boxAt(editor.state);
  if (!at) return null;
  let longest = 0;
  at.node.forEach((child) => {
    longest = Math.max(longest, longestLine(child));
  });
  const now = clampWidth(longest, cells);
  setBox(editor, { boxWidth: now });
  return now;
}

/** Border: a thin rule round the box, or none. Whether it now has one. */
export function toggleBoxBorder(editor: Editor): boolean | null {
  const at = boxAt(editor.state);
  if (!at) return null;
  const now = at.node.attrs.boxBorder !== true;
  setBox(editor, { boxBorder: now });
  return now;
}

/** Remove Box, Keep Words: its paragraphs where it stood, the first standing where the box did. */
export function unwrapBox(editor: Editor): boolean {
  const { state, view } = editor;
  const at = boxAt(state);
  if (!at) return false;
  const lines: PmNode[] = [];
  at.node.forEach((child, _offset, i) => {
    const place = i ? {} : Object.fromEntries(PLACE_KEYS.map((key) => [key, at.node.attrs[key]]));
    lines.push(child.type.create({ ...child.attrs, ...place }, child.content, child.marks));
  });
  const tr = closeHistory(state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, lines));
  tr.setSelection(TextSelection.near(tr.doc.resolve(at.pos + 1)));
  view.dispatch(tr);
  return true;
}

/** Delete Box: the box and its words. */
export function deleteBox(editor: Editor): boolean {
  const { state, view } = editor;
  const at = boxAt(state);
  if (!at) return false;
  const tr = closeHistory(state.tr.delete(at.pos, at.pos + at.node.nodeSize));
  if (!tr.doc.childCount && state.schema.nodes.paragraph)
    tr.insert(0, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at.pos, tr.doc.content.size))));
  view.dispatch(tr);
  return true;
}

/**
 * Whether the caret is in a text box that is not selected whole, read from
 * the page: there Esc selects the box, and the editing of the page goes on.
 */
export function caretInBox(doc: Document = document): boolean {
  const at = doc.getSelection()?.anchorNode ?? null;
  const el = at instanceof Element ? at : (at?.parentElement ?? null);
  const box = el?.closest("[data-text-box]");
  return !!box && !box.classList.contains("ProseMirror-selectednode");
}

/** Selects the box the caret is in, as Esc does: its settings, its keys and ⌫ then act on it whole. */
export function selectBox(editor: Editor): boolean {
  const { state, view } = editor;
  const at = boxAt(state);
  if (!at || state.selection instanceof NodeSelection) return false;
  view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, at.pos)));
  return true;
}

/** Return on an empty last line of a box leaves the box, as it leaves a list: a line under it takes the caret. */
export function leaveBox(editor: Editor): boolean {
  const { state, view } = editor;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 2 || $from.node(1).type.name !== TEXT_BOX) return false;
  const box = $from.node(1);
  const line = $from.parent;
  if (line.type.name !== "paragraph" || line.content.size) return false;
  if ($from.index(1) !== box.childCount - 1 || box.childCount < 2) return false;
  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return false;
  const after = $from.before(1) + box.nodeSize - line.nodeSize;
  const tr = state.tr.delete($from.before(2), $from.after(2));
  tr.insert(after, paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** ⌫ on a box selected takes the box away, and in a box with no words, the box. */
export function backspaceBox(editor: Editor): boolean {
  const { state } = editor;
  const at = boxAt(state);
  if (!at) return false;
  if (state.selection instanceof NodeSelection) return deleteBox(editor);
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset || at.node.textContent || at.node.childCount > 1) return false;
  return deleteBox(editor);
}

/** The box with the caret in it, outlined while it is written in: the outline never prints. */
const current = new PluginKey("textBoxCurrent");

function outlined(state: EditorState): DecorationSet {
  const at = boxAt(state);
  if (!at) return DecorationSet.empty;
  return DecorationSet.create(state.doc, [
    Decoration.node(at.pos, at.pos + at.node.nodeSize, { class: "pagebox--current" }),
  ]);
}

/**
 * Whether the editor has text boxes: a page's. A bar can outlive its editor
 * for a render (a document's Source and back, or another document opened),
 * and a destroyed editor has no schema to ask: asked anyway, it threw as the
 * window drew, and nothing caught it.
 */
export function hasTextBoxes(editor: Editor): boolean {
  return !!editor.schema?.nodes[TEXT_BOX];
}

export const TextBox = TipTapNode.create({
  name: TEXT_BOX,
  group: "block",
  content: "(paragraph | heading)+",
  // Its words stay in it: Backspace at its first line's start, or Delete at
  // its last line's end, never pours them into the page.
  isolating: true,
  defining: true,

  addAttributes() {
    return {
      boxWidth: {
        default: null,
        parseHTML: (el) => {
          const n = Number(el.getAttribute("data-box-width"));
          return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.boxWidth === "number"
            ? { "data-box-width": attrs.boxWidth, style: `--box-width: ${attrs.boxWidth}` }
            : {},
      },
      boxBorder: {
        default: false,
        parseHTML: (el) => el.hasAttribute("data-box-border"),
        renderHTML: (attrs) => (attrs.boxBorder === true ? { "data-box-border": "" } : {}),
      },
      // A setting a later copy wrote, kept as it was (page-fields.ts).
      boxExtra: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-box-extra"),
        renderHTML: (attrs) =>
          typeof attrs.boxExtra === "string" ? { "data-box-extra": attrs.boxExtra } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-text-box]" }];
  },

  renderHTML({ HTMLAttributes }) {
    // A group a screen reader names, read where it stands among the page's words.
    return [
      "div",
      mergeAttributes(
        { "data-text-box": "", class: "pagebox", role: "group", "aria-label": "Text box" },
        HTMLAttributes,
      ),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => leaveBox(this.editor),
      Backspace: () => backspaceBox(this.editor),
    };
  },
});

/** The outline of the box being written in. */
export const TextBoxCurrent = Extension.create({
  name: "textBoxCurrent",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: current,
        props: { decorations: outlined },
      }),
    ];
  },
});
