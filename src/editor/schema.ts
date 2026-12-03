// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The TipTap/ProseMirror schema for the play document (docs/engineering/fountain-model.md#FOUN-D100
 * docs/engineering/fountain-model.md#FOUN-D102).
 *
 * Node and mark names + attrs match src/fountain/model.ts EXACTLY, so a parsed
 * script (which is already ProseMirror-shaped JSON) loads straight into the
 * editor, and `editor.getJSON()` feeds the serializer with no translation. The
 * document is flat — node order = line order — which is what keeps round-trip
 * trivial.
 */
import { Mark, Node, mergeAttributes } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Text from "@tiptap/extension-text";
import { COMMENT_RANGE, COMMENT_RANGE_END } from "../comments/ranges";
import { PlayHistory } from "./history";

/**
 * Elements where a spell check would only nag (docs/app/writing/editor-ux.md#EDIT-83): cue names,
 * headings, and transitions are names and ALL-CAPS conventions, not prose.
 *
 * The set is the contract for BOTH checkers. The app's own one skips these
 * blocks (spellcheck.ts), and the `spellcheck="false"` attribute keeps the OS
 * off them too — the root turns the native check off (PlayEditor), so the attr
 * is belt-and-braces for a webview that decides to check anyway.
 */
export const NO_SPELLCHECK: ReadonlySet<string> = new Set([
  "character",
  "sceneHeading",
  "transition",
  "act",
  "scene",
]);

/** A block element that holds inline content and renders as a classed div. */
function blockNode(name: string, opts: { attrs?: Record<string, unknown> } = {}) {
  return Node.create({
    name,
    group: "block",
    content: "inline*",
    addAttributes: opts.attrs ? () => opts.attrs! : undefined,
    parseHTML() {
      return [{ tag: `div[data-pl="${name}"]` }];
    },
    renderHTML({ HTMLAttributes }) {
      return [
        "div",
        mergeAttributes(HTMLAttributes, {
          "data-pl": name,
          class: `pl pl-${name}`,
          ...(NO_SPELLCHECK.has(name) ? { spellcheck: "false" } : {}),
        }),
        0,
      ];
    },
  });
}

/** A persisted attribute carried on the DOM as `data-*` (survives copy/paste). */
function dataAttr(dataName: string, def: unknown = null) {
  return {
    default: def,
    parseHTML: (el: HTMLElement) => el.getAttribute(dataName),
    renderHTML: (attrs: Record<string, unknown>) => {
      const key = dataName;
      const val = attrs[camel(dataName)];
      return val === null || val === undefined || val === false
        ? {}
        : { [key]: val === true ? "" : String(val) };
    },
  };
}

/**
 * A yes-or-no attribute: on the DOM as a bare `data-*`, there or not, and read
 * back by whether it is there. `getAttribute` answers a bare attribute with the
 * empty string, which is no to everything that asks: a cue cut and pasted came
 * back with `forced: ""` and was upper-cased where it landed, and a right-hand
 * cue came back with `dual: ""`, still showing its quiet `^` and saved without
 * it (docs/app/writing/editor-ux.md#EDIT-177).
 */
function flagAttr(dataName: string) {
  return {
    ...dataAttr(dataName, false),
    parseHTML: (el: HTMLElement) => el.hasAttribute(dataName),
  };
}

function camel(dataName: string): string {
  return dataName.replace(/^data-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

// --- structural ---
export const Act = blockNode("act");
export const Scene = blockNode("scene", {
  attrs: { level: { default: null } },
});
export const SceneHeading = blockNode("sceneHeading", {
  attrs: { sceneNumber: dataAttr("data-scene-number") },
});

// --- body ---
export const Action = blockNode("action");
export const Character = blockNode("character", {
  attrs: {
    extension: dataAttr("data-extension"),
    dual: flagAttr("data-dual"),
    // A cue that keeps its case: auto-caps skips it. Set by typing `@`, and by
    // the bridge for a cue read with lower case in it
    // (docs/app/writing/editor-ux.md#EDIT-176). The script never holds it:
    // serialize writes the `@` from the cue's letters.
    forced: flagAttr("data-forced"),
  },
});
export const Parenthetical = blockNode("parenthetical");
export const Dialogue = blockNode("dialogue");
export const Transition = blockNode("transition");
export const Lyric = blockNode("lyric");
export const Centered = blockNode("centered");
export const Synopsis = blockNode("synopsis");

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-pl="pageBreak"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-pl": "pageBreak",
        class: "pl pl-pageBreak",
      }),
    ];
  },
});

/**
 * A horizontal line across the text block (docs/app/writing/editor-ux.md#EDIT-213),
 * Fountain's `---` on a line of its own. An atom like the page break, but one
 * that prints: it holds a row of the page, and the format spaces it. A pasted
 * `<hr>` is one too.
 */
export const HorizontalRule = Node.create({
  name: "horizontalRule",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-pl="horizontalRule"]' }, { tag: "hr" }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-pl": "horizontalRule",
        class: "pl pl-horizontalRule",
        role: "separator",
      }),
    ];
  },
});

/** Omitted content (Fountain `/* … *\/`) — rendered collapsed, never discarded. */
export const Boneyard = Node.create({
  name: "boneyard",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  parseHTML() {
    return [{ tag: 'div[data-pl="boneyard"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-pl": "boneyard", class: "pl pl-boneyard" }),
      0,
    ];
  },
});

/** Inline annotation chip — invisible in print output. */
export const Note = Node.create({
  name: "note",
  group: "inline",
  inline: true,
  content: "inline*",
  parseHTML() {
    return [{ tag: "span.pl-note" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "pl-note" }), 0];
  },
});

/**
 * A line break INSIDE a block — Shift+Enter, and Enter inside a speech. It is
 * a node rather than a "\n" in the text because contenteditable normalizes a
 * trailing newline back into whitespace: a break typed at the end of a block
 * would silently vanish. The model never sees this node; bridge.ts converts it
 * to and from "\n" at the editor boundary (fountain, engine and PDF are
 * unchanged).
 */
export const LineBreak = Node.create({
  name: "lineBreak",
  group: "inline",
  inline: true,
  selectable: false,
  parseHTML() {
    return [{ tag: "br" }];
  },
  renderHTML() {
    return ["br"];
  },
});

// --- marks ---
export const Strong = Mark.create({
  name: "strong",
  parseHTML() {
    return [{ tag: "strong" }, { tag: "b" }];
  },
  renderHTML() {
    return ["strong", 0];
  },
});
export const Em = Mark.create({
  name: "em",
  parseHTML() {
    return [{ tag: "em" }, { tag: "i" }];
  },
  renderHTML() {
    return ["em", 0];
  },
});
export const Underline = Mark.create({
  name: "underline",
  parseHTML() {
    return [{ tag: "u" }];
  },
  renderHTML() {
    return ["u", 0];
  },
});

/**
 * The words a comment is about (comments/ranges.ts,
 * docs/app/writing/comments.md#COMM-D13). It paints nothing; the Comments
 * plugin draws the highlight from it. The script never holds it: the bridge
 * writes it as two marker notes and reads it back.
 *
 * `excludes: ""`: a word may be in two stretches at once. It is inclusive, as
 * marks are: words typed over a marked stretch are the stretch.
 */
export const CommentRange = Mark.create({
  name: COMMENT_RANGE,
  excludes: "",
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-range"),
        renderHTML: (attrs) => ({ "data-comment-range": attrs.id as string }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-range]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes, 0];
  },
});

/**
 * The comment a marked stretch belongs to, by the same `id`. A mark of its
 * own, so the comment is never drawn inside the words' element: a browser
 * that deletes the words would take the hidden comment with them.
 * `inclusive: false`: text typed after the comment carries nothing of it.
 */
export const CommentRangeEnd = Mark.create({
  name: COMMENT_RANGE_END,
  inclusive: false,
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-range-end"),
        renderHTML: (attrs) => ({ "data-comment-range-end": attrs.id as string }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-range-end]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes, 0];
  },
});

/**
 * A character's name in a direction, and whose case it is in
 * (names-in-directions.ts, docs/app/writing/editor-ux.md#EDIT-205): `castCaps`
 * on capitals the editor made as the writer typed, `castKept` on an occurrence
 * the writer kept in their own case. They paint nothing and are never written
 * to the script (fountain/inline.ts drops them). Neither reaches past its
 * letters: text typed after a name carries neither, so the next name typed is
 * capitalized as the first was. On the clipboard as a bare `data-*`, so a cut
 * and a paste keeps them (docs/app/writing/editor-ux.md#EDIT-177).
 */
function caseMark(name: string, dataName: string) {
  return Mark.create({
    name,
    group: "castCase",
    excludes: "castCase",
    inclusive: false,
    parseHTML() {
      return [{ tag: `span[${dataName}]` }];
    },
    renderHTML() {
      return ["span", { [dataName]: "" }, 0];
    },
  });
}
export const CastCaps = caseMark("castCaps", "data-cast-caps");
export const CastKept = caseMark("castKept", "data-cast-kept");

/**
 * Capitals auto-caps made when a line became one it keeps in capitals (a
 * Character, an Act, a Scene, a Transition), and the letters they were
 * (auto-caps.ts, docs/app/writing/editor-ux.md#EDIT-220). The line that
 * leaves capitals again has them back. It paints nothing and is never written
 * to the script (the bridge drops it). Nothing reads it back from the
 * clipboard: text copied out of a cue is pasted in the capitals it shows.
 */
export const CapsFrom = Mark.create({
  name: "capsFrom",
  inclusive: false,
  addAttributes() {
    return { was: { default: "", rendered: false } };
  },
  renderHTML() {
    return ["span", { "data-caps-from": "" }, 0];
  },
});

/** The element type names that carry inline content, in keymap-ring order. */
export const BODY_ELEMENTS = [
  "action",
  "character",
  "dialogue",
  "parenthetical",
  "sceneHeading",
  "transition",
] as const;

/**
 * Every extension that defines the play schema, in dependency order.
 *
 * **Action comes first among the blocks, and that ordering is load-bearing.**
 * ProseMirror's `defaultBlockAt` picks the FIRST block type the content
 * expression allows, and it reaches for that type every time it needs a block
 * nobody named: each paragraph after the first in a plain-text paste, a
 * `clearNodes`, an empty-block lift. With `Act` first, pasting three paragraphs
 * of stage directions turned two of them into ACT headings — and auto-caps then
 * uppercased them, so the writer's own casing was gone for good. A stage
 * direction is the neutral thing an unlabelled block should be (it is what
 * `emptyEditorDoc()` already uses), so Action leads.
 */
export const playExtensions = [
  Document,
  Text,
  Action,
  Act,
  Scene,
  SceneHeading,
  Character,
  Parenthetical,
  Dialogue,
  Transition,
  Lyric,
  Centered,
  Synopsis,
  PageBreak,
  HorizontalRule,
  Boneyard,
  Note,
  LineBreak,
  Strong,
  Em,
  Underline,
  CommentRange,
  CommentRangeEnd,
  CastCaps,
  CastKept,
  CapsFrom,
];

/** The same set plus editor behavior (undo/redo). Used by the live editor. */
export function editorExtensions() {
  return [...playExtensions, PlayHistory];
}
