// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What a paste from a web page or a word processor keeps
 * (docs/app/organizing/workspace-model.md#WORK-101).
 *
 * The editor reads pasted HTML by its own rules: headings, lists, bold,
 * italic, underline, links, quotations and tables come in as what they are,
 * and what the file cannot hold (a color, a font, an image, a strikethrough)
 * is left out, the words kept. Two sources need help first.
 *
 * - **A word processor's lists** are not lists in its HTML. Each item is a
 *   paragraph of its own, set in by a margin, whose first words are its bullet
 *   or its number and a run of spaces, and which says its level in a style
 *   only that word processor reads (`mso-list: l0 level2 lfo1`). Pasted as it
 *   is, a list came in as paragraphs that each began with a dot or a number.
 *   Here a run of them becomes a list again: bulleted or numbered as its first
 *   item's marker says, nested by the level the style gives or, where the
 *   pasting engine took that style away (a Mac's does), by the margin, and
 *   numbered from where its first item was.
 * - **A web page's checklists** (a box at the start of each item of a list)
 *   become a document's checklists, ticked as the boxes were.
 *
 * In a document, too, a pasted line keeps no alignment and a pasted empty
 * paragraph is left out: a document's file holds neither, so either would
 * show until the next opening and then be gone, and the bar has no control
 * for the first. A page before the script holds both, and keeps them.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/** A bullet as a word processor writes it, in its symbol fonts too. */
const BULLET = /^[·•▪◦‣∙○●■□\u00A7o\-–\uF0B7\uF0A7\uF06E\uF0D8\uF076\uF0FC]$/;
/** A number: 3. or 3) or (3), a letter, or a Roman numeral. */
const NUMBER = /^\(?([0-9]{1,9}|[ivxlcdm]{1,8}|[a-z])[.)]$/i;
const SPACE = /[\s\u00a0]/;

export interface Marker {
  ordered: boolean;
  /** The number the item has: 3 for `3.`, 2 for `b.`, 4 for `iv.`. */
  start: number;
  /** How many characters, the leading spaces, the marker and the spaces after it, to take away. */
  length: number;
}

/**
 * The marker a word processor's list item opens with, and the run of spaces
 * after it, which it always writes: null when the text does not open so.
 */
export function markerOf(text: string): Marker | null {
  const lead = /^[\s\u00a0]*/.exec(text)![0].length;
  const rest = text.slice(lead);
  const word = /^\S+/.exec(rest.replace(/\u00a0/g, " "))?.[0];
  if (!word) return null;
  const after = rest.slice(word.length);
  const gap = /^[\s\u00a0]+/.exec(after)?.[0].length ?? 0;
  if (!gap || !SPACE.test(after[0] ?? "")) return null;
  const length = lead + word.length + gap;
  if (BULLET.test(word)) return { ordered: false, start: 1, length };
  const n = NUMBER.exec(word)?.[1];
  if (!n) return null;
  return { ordered: true, start: numberOf(n), length };
}

function numberOf(n: string): number {
  if (/^\d+$/.test(n)) return Number.parseInt(n, 10);
  const lower = n.toLowerCase();
  // A lone letter other than i, v, x, l, c, d or m is the alphabet's.
  if (lower.length === 1 && !"ivxlcdm".includes(lower)) return lower.charCodeAt(0) - 96;
  const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let total = 0;
  for (let k = 0; k < lower.length; k++) {
    const here = values[lower[k]!]!;
    const next = values[lower[k + 1] ?? ""] ?? 0;
    total += here < next ? -here : here;
  }
  return Math.max(1, total);
}

/** The level a word processor's own style gives a list item: `mso-list: l0 level2 lfo1` is 2. */
export function msoLevel(style: string): number | null {
  const m = /mso-list:\s*l\d+\s+level(\d+)/i.exec(style);
  return m ? Number(m[1]) : null;
}

/** A list item's level by its margin: a word processor sets each level in by half an inch. */
export function marginLevel(style: string): number | null {
  const m = /margin-left:\s*([\d.]+)(in|pt|px|cm|mm)\b/i.exec(style);
  if (!m) return null;
  const per: Record<string, number> = { in: 1, pt: 72, px: 96, cm: 2.54, mm: 25.4 };
  const inches = Number(m[1]) / per[m[2]!.toLowerCase()]!;
  return Math.max(1, Math.round(inches / 0.5));
}

interface Item {
  p: HTMLElement;
  level: number;
  marker: Marker;
}

/** A paragraph that is a word processor's list item, its marker taken away. */
function wordItem(p: HTMLElement): Item | null {
  const style = p.getAttribute("style") ?? "";
  const mso = msoLevel(style);
  const own = mso !== null || /MsoListParagraph/i.test(p.className);
  // Without the word processor's own marks, only a paragraph hung by its
  // first line, as every list item is, can be one.
  if (!own && !/text-indent:\s*-/i.test(style)) return null;
  const marker = markerOf(p.textContent ?? "");
  if (!marker) return null;
  const level = mso ?? marginLevel(style) ?? 1;
  return { p, level, marker };
}

/** Take the marker away: the word processor's own block of it, or its first characters. */
function unmark(item: Item) {
  const doc = item.p.ownerDocument;
  const comments = doc.createTreeWalker(item.p, NodeFilter.SHOW_COMMENT);
  for (let c = comments.nextNode(); c; c = comments.nextNode()) {
    if (!/^\[if !supportLists\]/.test((c as Comment).data)) continue;
    let node = c.nextSibling;
    while (
      node &&
      !(node.nodeType === Node.COMMENT_NODE && /^\[endif\]/.test((node as Comment).data))
    ) {
      const next = node.nextSibling;
      node.remove();
      node = next;
    }
    return;
  }
  const texts = doc.createTreeWalker(item.p, NodeFilter.SHOW_TEXT);
  let left = item.marker.length;
  for (
    let t = texts.nextNode() as Text | null;
    t && left > 0;
    t = texts.nextNode() as Text | null
  ) {
    const take = Math.min(left, t.data.length);
    t.data = t.data.slice(take);
    left -= take;
  }
}

/** The next element after this one, past spaces and comments. */
function nextElement(el: Element): Element | null {
  let node = el.nextSibling;
  while (node && node.nodeType !== Node.ELEMENT_NODE) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return null;
    node = node.nextSibling;
  }
  return node as Element | null;
}

/** A word processor's list paragraphs, as the lists they are. */
export function wordLists(doc: Document) {
  const seen = new Set<Element>();
  for (const first of [...doc.body.querySelectorAll("p")]) {
    if (seen.has(first)) continue;
    const run: Item[] = [];
    for (let el: Element | null = first; el?.tagName === "P"; el = nextElement(el)) {
      const item = wordItem(el as HTMLElement);
      if (!item) break;
      run.push(item);
      seen.add(el);
    }
    if (run.length) build(doc, run);
  }
}

function build(doc: Document, run: Item[]) {
  const list = (ordered: boolean, start: number) => {
    const el = doc.createElement(ordered ? "ol" : "ul");
    if (ordered && start !== 1) el.setAttribute("start", String(start));
    return el;
  };
  const top = run[0]!;
  const base = Math.min(...run.map((item) => item.level));
  let root = list(top.marker.ordered, top.marker.start);
  top.p.before(root);
  const open: { el: HTMLElement; level: number; ordered: boolean; last: HTMLElement | null }[] = [
    { el: root, level: base, ordered: top.marker.ordered, last: null },
  ];
  for (const item of run) {
    const level = Math.max(base, item.level);
    while (open.length > 1 && open[open.length - 1]!.level > level) open.pop();
    let here = open[open.length - 1]!;
    if (level > here.level && here.last) {
      const nested = list(item.marker.ordered, item.marker.start);
      here.last.append(nested);
      here = { el: nested, level, ordered: item.marker.ordered, last: null };
      open.push(here);
    } else if (item.marker.ordered !== here.ordered) {
      // A numbered run after a bulleted one at the same level is a list of its own.
      const next = list(item.marker.ordered, item.marker.start);
      if (open.length === 1) {
        root.after(next);
        root = next;
      } else open[open.length - 2]!.last?.append(next);
      here = { el: next, level: here.level, ordered: item.marker.ordered, last: null };
      open[open.length - 1] = here;
    }
    unmark(item);
    const li = doc.createElement("li");
    item.p.removeAttribute("style");
    item.p.removeAttribute("class");
    li.append(item.p);
    here.el.append(li);
    here.last = li;
  }
}

/** A web page's checklists (a box opening each item of a list), as a document's. */
export function webChecklists(doc: Document) {
  for (const list of [...doc.body.querySelectorAll("ul")]) {
    const items = [...list.children].filter((el) => el.tagName === "LI");
    const boxes = items.map((li) => {
      if (li.getAttribute("role") === "checkbox")
        return { box: null, checked: li.getAttribute("aria-checked") === "true" };
      const first = li.firstElementChild;
      const leading =
        first && !(li.firstChild?.nodeType === Node.TEXT_NODE && li.firstChild.textContent?.trim());
      if (leading && first.tagName === "INPUT" && (first as HTMLInputElement).type === "checkbox")
        return {
          box: first,
          checked: (first as HTMLInputElement).checked || first.hasAttribute("checked"),
        };
      return null;
    });
    if (!items.length || boxes.some((b) => b === null)) continue;
    list.setAttribute("data-type", "taskList");
    items.forEach((li, k) => {
      const { box, checked } = boxes[k]!;
      box?.remove();
      // The item's words in a block of their own, which the editor reads as its text.
      const words = doc.createElement("div");
      words.append(...li.childNodes);
      li.append(words);
      li.setAttribute("data-type", "taskItem");
      li.setAttribute("data-checked", String(checked));
    });
  }
}

/** What a document's file cannot hold: a line's alignment, and an empty paragraph. */
export function forDocument(doc: Document) {
  for (const el of [...doc.body.querySelectorAll<HTMLElement>("p, h1, h2, h3, h4, h5, h6")]) {
    el.style.removeProperty("text-align");
    el.removeAttribute("align");
    if (
      el.tagName === "P" &&
      !(el.textContent ?? "").replace(/[\s\u00a0]/g, "") &&
      !el.querySelector("img")
    )
      el.remove();
  }
}

/**
 * The HTML a paste brings, made ready for the editor to read. A copy from a
 * page of this app is already the editor's own, and is left as it came.
 */
export function restructure(html: string, inDocument: boolean): string {
  if (typeof DOMParser === "undefined" || html.includes("data-pm-slice")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  wordLists(doc);
  if (inDocument) {
    webChecklists(doc);
    forDocument(doc);
  }
  return doc.body.innerHTML;
}

/** A paste into a document (`inDocument`) or onto a page before the script. */
export function PastedStructure(inDocument: boolean) {
  return Extension.create({
    name: "pastedStructure",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("pastedStructure"),
          props: { transformPastedHTML: (html) => restructure(html, inDocument) },
        }),
      ];
    },
  });
}
