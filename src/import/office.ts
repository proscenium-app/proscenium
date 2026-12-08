// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { InlineNode, MarkType } from "../fountain/model";
import {
  plain,
  paragraphText,
  styleKind,
  type ImportDocument,
  type Layout,
  type Paragraph,
} from "./model";
import { styleReading } from "./styles";
import { attr, child, children, decode, descendants, xml, zipParts, type Element } from "./xml";

const TWIPS = 1440;
const SPACE = 0.1;
const OFF = ["0", "false", "off", "none"];
/** A toggle property that is set and not switched off. */
const on = (props: Element | undefined, key: string) => {
  const e = props && child(props, key);
  return !!e && !OFF.includes(attr(e, "val"));
};
/** A toggle property switched off explicitly. */
const off = (props: Element | undefined, key: string) => {
  const e = props && child(props, key);
  return !!e && OFF.includes(attr(e, "val"));
};
/** Where a paragraph's properties place it, each only where they say. */
interface Placing {
  jc?: string;
  left?: number;
  hanging?: number;
  firstLine?: number;
  tabs: { at: number; clear: boolean }[];
  pageBreakBefore?: boolean;
}
function placing(pPr: Element | undefined): Placing {
  const out: Placing = { tabs: [] };
  if (!pPr) return out;
  const jc = child(pPr, "jc");
  if (jc) out.jc = attr(jc, "val");
  const ind = child(pPr, "ind");
  const twips = (name: string) => {
    const v = attr(ind, name);
    return v === "" ? undefined : Number(v) / TWIPS;
  };
  if (ind) {
    out.left = twips("left") ?? twips("start");
    out.hanging = twips("hanging");
    out.firstLine = twips("firstLine");
  }
  const tabs = child(pPr, "tabs");
  if (tabs)
    for (const t of children(tabs))
      if (t.localName === "tab")
        out.tabs.push({ at: Number(attr(t, "pos")) / TWIPS, clear: attr(t, "val") === "clear" });
  const pbb = child(pPr, "pageBreakBefore");
  if (pbb) out.pageBreakBefore = !OFF.includes(attr(pbb, "val"));
  return out;
}

export function readDocx(name: string, bytes: Uint8Array): ImportDocument {
  const parts = zipParts(
    bytes,
    new Set([
      "word/document.xml",
      "word/styles.xml",
      "word/settings.xml",
      "word/footnotes.xml",
      "word/endnotes.xml",
      "word/comments.xml",
      "docProps/core.xml",
    ]),
  );
  if (!parts["word/document.xml"])
    throw new Error(
      "This is not a readable Word document. Password-protected files need an unprotected copy.",
    );
  const root = xml(decode(parts["word/document.xml"]));
  if (root.localName !== "document") throw new Error("This file does not contain a Word document.");
  const styles = new Map<
    string,
    { name: string; base: string; marks: MarkType[]; caps?: boolean; placing: Placing }
  >();
  const marks = (r: Element | undefined): MarkType[] => {
    if (!r) return [];
    return [
      ...(on(r, "b") ? ["strong" as const] : []),
      ...(on(r, "i") ? ["em" as const] : []),
      ...(on(r, "u") ? ["underline" as const] : []),
    ];
  };
  let defaultTab = 0.5;
  if (parts["word/settings.xml"]) {
    const v = Number(attr(child(xml(decode(parts["word/settings.xml"])), "defaultTabStop"), "val"));
    if (v > 0) defaultTab = v / TWIPS;
  }
  if (parts["word/styles.xml"])
    for (const s of descendants(xml(decode(parts["word/styles.xml"])), "style")) {
      const rPr = child(s, "rPr");
      styles.set(attr(s, "styleId"), {
        name: attr(child(s, "name"), "val"),
        base: attr(child(s, "basedOn"), "val"),
        marks: marks(rPr),
        caps: on(rPr, "caps") ? true : off(rPr, "caps") ? false : undefined,
        placing: placing(child(s, "pPr")),
      });
    }
  /** A style's chain, itself first, each style once. */
  const chain = (id: string) => {
    const out: NonNullable<ReturnType<typeof styles.get>>[] = [];
    const seen = new Set<string>();
    for (let at = id; at && !seen.has(at); ) {
      seen.add(at);
      const s = styles.get(at);
      if (!s) break;
      out.push(s);
      at = s.base;
    }
    return out;
  };
  const inherited = (id: string): MarkType[] => [
    ...new Set(
      chain(id)
        .reverse()
        .flatMap((s) => s.marks),
    ),
  ];
  const inheritedCaps = (id: string) => chain(id).find((s) => s.caps !== undefined)?.caps ?? false;
  /** A style's element: an exact name anywhere up its chain before a loose one. */
  const inheritedKind = (id: string) => {
    const names = [...chain(id).map((s) => s.name), id].filter(Boolean);
    for (const n of names) {
      const exact = styleKind(n);
      if (exact) return { kind: exact, loose: false };
    }
    for (const n of names) {
      const read = styleReading(n);
      if (read) return read;
    }
    return undefined;
  };
  /** Where a paragraph's first line starts, and how it is aligned. */
  const place = (p: Element, styleId: string, lead: string): Layout => {
    const own = placing(child(p, "pPr"));
    const all = [own, ...chain(styleId).map((s) => s.placing)];
    const pick = <K extends keyof Placing>(key: K) => all.find((x) => x[key] !== undefined)?.[key];
    const jc = pick("jc") as string | undefined;
    const left = (pick("left") as number | undefined) ?? 0;
    const firstLine = (pick("firstLine") as number | undefined) ?? 0;
    const hanging = (pick("hanging") as number | undefined) ?? 0;
    // Tab stops: the style's, then the paragraph's, a cleared stop taken away.
    const stops = new Map<number, boolean>();
    for (const x of [...all].reverse()) for (const t of x.tabs) stops.set(t.at, !t.clear);
    const set = [...stops].filter(([, keep]) => keep).map(([at]) => at);
    // A hanging indent's own edge is a stop for the first line.
    if (hanging) set.push(left);
    set.sort((a, b) => a - b);
    let at = left + firstLine - hanging;
    for (const c of lead) {
      if (c === "\t") {
        const next = set.find((s) => s > at + 1e-6);
        at = next ?? (Math.floor(at / defaultTab + 1e-6) + 1) * defaultTab;
      } else if (c === " " || c === " ") at += SPACE;
    }
    return {
      ...(jc === "center" ? { align: "center" as const } : {}),
      ...(jc === "right" || jc === "end" ? { align: "right" as const } : {}),
      indent: Math.round(at * 100) / 100,
      ...(pick("pageBreakBefore") ? { breakBefore: true } : {}),
    };
  };
  // Each table cell's place, for speeches set side by side.
  const tables = new Map<Element, number>();
  const rows = new Map<Element, number>();
  const cellOf = (p: Element): Layout["cell"] => {
    for (let at = p.parentNode as Element | null; at; at = at.parentNode as Element | null) {
      if (at.localName === "txbxContent") return undefined;
      if (at.localName !== "tc") continue;
      const tr = at.parentNode as Element;
      const tbl = tr?.parentNode as Element;
      if (!tr || !tbl) return undefined;
      if (!tables.has(tbl)) tables.set(tbl, tables.size);
      if (!rows.has(tr)) rows.set(tr, rows.size);
      return {
        table: tables.get(tbl)!,
        row: rows.get(tr)!,
        column: children(tr)
          .filter((c) => c.localName === "tc")
          .indexOf(at),
      };
    }
    return undefined;
  };
  const PAGE = "\f";
  const paragraphs = (body: Element): Paragraph[] => {
    const read: (Paragraph & { breakAfter?: boolean })[] = [];
    for (const p of descendants(body, "p")) {
      let deleted = false;
      for (let at = p.parentNode; at && at !== body; at = at.parentNode)
        if ((at as Element).localName === "del" || (at as Element).localName === "moveFrom")
          deleted = true;
      if (deleted) continue;
      const pPr = child(p, "pPr");
      const styleId = attr(pPr && child(pPr, "pStyle"), "val");
      const content: InlineNode[] = [];
      const walk = (node: Element, current: MarkType[], caps: boolean) => {
        if (["del", "moveFrom", "instrText", "pPr", "rPr"].includes(node.localName ?? "")) return;
        // Nested text-box paragraphs are returned separately, in document order.
        if (node !== p && node.localName === "p") return;
        let active = current;
        let upper = caps;
        if (node.localName === "r") {
          const props = child(node, "rPr");
          const runStyle = attr(props && child(props, "rStyle"), "val");
          active = [...new Set([...current, ...inherited(runStyle), ...marks(props)])];
          for (const [tag, mark] of [
            ["b", "strong"],
            ["i", "em"],
            ["u", "underline"],
          ] as const)
            if (off(props, tag)) active = active.filter((m) => m !== mark);
          // All Caps shows what was typed in capitals; so does the import.
          if (runStyle && chain(runStyle).some((s) => s.caps !== undefined))
            upper = inheritedCaps(runStyle);
          if (on(props, "caps")) upper = true;
          else if (off(props, "caps")) upper = false;
        }
        const name = node.localName ?? "";
        const value =
          name === "t"
            ? upper
              ? (node.textContent ?? "").toUpperCase()
              : (node.textContent ?? "")
            : name === "tab"
              ? "\t"
              : name === "br"
                ? ["page", "column"].includes(attr(node, "type"))
                  ? PAGE
                  : "\n"
                : name === "cr"
                  ? "\n"
                  : name === "noBreakHyphen"
                    ? "-"
                    : "";
        if (value)
          content.push({
            type: "text",
            text: value,
            ...(active.length ? { marks: active.map((type) => ({ type })) } : {}),
          });
        if (name !== "t") for (const c of children(node)) walk(c, active, upper);
      };
      walk(p, inherited(styleId), inheritedCaps(styleId));
      const style = styles.get(styleId)?.name || styleId || "Unstyled";
      const reading = inheritedKind(styleId);
      const cell = cellOf(p);
      // A manual page break parts the paragraph where it falls.
      const text = paragraphText({ content, style });
      const breaks = [...text.matchAll(/\f/g)].map((m) => m.index ?? 0);
      let from = 0;
      for (const [n, to] of [...breaks, text.length].entries()) {
        const piece = slice(content, from, to);
        const lead = /^\s*/.exec(paragraphText({ content: piece, style }))![0];
        read.push({
          content: piece,
          style,
          kind: reading?.kind,
          ...(reading?.loose ? { uncertainty: `Read from the style name: ${style}` } : {}),
          layout: {
            ...place(p, styleId, lead),
            ...(n > 0 ? { breakBefore: true } : {}),
            ...(cell ? { cell } : {}),
          },
          ...(n < breaks.length ? { breakAfter: true } : {}),
        });
        from = to + 1;
      }
      // A section that starts a new page ends with this paragraph.
      const sect = pPr && child(pPr, "sectPr");
      if (sect && attr(child(sect, "type"), "val") !== "continuous")
        read[read.length - 1].breakAfter = true;
    }
    // An empty paragraph keeps no place, but the page break it carries does.
    const out: Paragraph[] = [];
    let pending = false;
    for (const { breakAfter, ...p } of read) {
      const empty = !paragraphText(p).trim() && p.kind !== "horizontalRule";
      if (empty) {
        pending ||= !!p.layout?.breakBefore || !!breakAfter;
        continue;
      }
      if (pending) p.layout = { ...p.layout, breakBefore: true };
      pending = !!breakAfter;
      out.push(p);
    }
    return out;
  };
  const body = child(root, "body");
  if (!body) throw new Error("This Word document has no body text.");
  const result: ImportDocument = {
    name,
    format: "Word",
    paragraphs: paragraphs(body),
    frontMatter: {},
    notices: [
      "Page layout, fonts, headers and footers are replaced by your Proscenium script format.",
    ],
  };
  if (descendants(body, "tbl").length)
    result.notices.push(
      "Tables are read cell by cell, in row order. Two speeches side by side in a row become dual dialogue; check them.",
    );
  if (descendants(body, "drawing").length || descendants(body, "pict").length)
    result.notices.push(
      "Images and drawings stay in the original file. Text in text boxes is included where available.",
    );
  if (["del", "ins", "moveFrom", "moveTo"].some((n) => descendants(body, n).length))
    result.notices.push(
      "The current text is imported: insertions included, tracked deletions omitted. Revision history stays in the original.",
    );
  if (parts["docProps/core.xml"]) {
    const core = xml(decode(parts["docProps/core.xml"]));
    const title = descendants(core, "title")[0]?.textContent?.trim();
    if (title) result.frontMatter.title = title;
  }
  for (const [path, tag, label] of [
    ["word/footnotes.xml", "footnote", "Footnotes"],
    ["word/endnotes.xml", "endnote", "Endnotes"],
    ["word/comments.xml", "comment", "Comments"],
  ]) {
    if (!parts[path]) continue;
    const notes = descendants(xml(decode(parts[path])), tag)
      .filter((n) => !attr(n, "type") && Number(attr(n, "id")) >= 0)
      .flatMap(paragraphs);
    if (!notes.length) continue;
    result.paragraphs.push(
      {
        content: plain(`${label} from the original document`),
        style: label,
        kind: "action",
      },
      ...notes.map((p) => ({ ...p, kind: "action" as const })),
    );
    result.notices.push(
      `${label} are included at the end of the script. Their original anchors stay in the Word file.`,
    );
  }
  return result;
}

/** The nodes between two offsets of a paragraph's words, with their marks. */
function slice(content: InlineNode[], from: number, to: number): InlineNode[] {
  const out: InlineNode[] = [];
  let at = 0;
  for (const n of content) {
    const length = n.type === "text" ? n.text.length : 0;
    const a = Math.max(from, at);
    const b = Math.min(to, at + length);
    if (n.type === "text") {
      if (b > a) out.push({ ...n, text: n.text.slice(a - at, b - at) });
    } else if (at >= from && at < to) out.push(n);
    at += length;
  }
  return out;
}

/** OpenDocument's lengths, in inches. */
const UNITS: Record<string, number> = {
  in: 1,
  cm: 1 / 2.54,
  mm: 1 / 25.4,
  pt: 1 / 72,
  pc: 1 / 6,
  px: 1 / 96,
};
const inches = (value: string): number | undefined => {
  const m = /^(-?\d*\.?\d+)(in|cm|mm|pt|pc|px)$/.exec(value.trim());
  return m ? Number(m[1]) * UNITS[m[2]] : undefined;
};
/** A style's name as OpenDocument escapes it: `Stage_20_Direction`. */
const unescaped = (name: string) =>
  name.replace(/_([\da-f]{2})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
const NBSP = String.fromCharCode(0xa0);

/** A style's own settings, each only where it sets it. */
interface OdtStyle {
  name: string;
  base: string;
  /** Written for one paragraph or run (`P1`, `T2`), named for its parent. */
  automatic: boolean;
  marks: MarkType[];
  caps?: boolean;
  align?: string;
  left?: number;
  first?: number;
  tabs?: number[];
  breakBefore?: boolean;
}

/** An OpenDocument text, read as a Word document is: where each paragraph
 * sits, its style's own name, All Caps, table cells, comments last and
 * tracked deletions left out (docs/app/importing/document-import.md#IMPT-112). */
export function readOdt(name: string, bytes: Uint8Array): ImportDocument {
  const parts = zipParts(bytes, new Set(["content.xml", "styles.xml", "settings.xml"]));
  if (!parts["content.xml"])
    throw new Error("This is not a readable OpenDocument text file. Export an unprotected copy.");
  const root = xml(decode(parts["content.xml"]));
  const body = descendants(root, "text")[0];
  if (!body) throw new Error("This OpenDocument file has no text body.");
  const styles = new Map<string, OdtStyle>();
  let defaultTab = 0.5;
  for (const source of [parts["styles.xml"] ? xml(decode(parts["styles.xml"])) : null, root]) {
    if (!source) continue;
    for (const d of descendants(source, "default-style")) {
      const v = inches(attr(child(d, "paragraph-properties") ?? undefined, "tab-stop-distance"));
      if (attr(d, "family") === "paragraph" && v && v > 0) defaultTab = v;
    }
    for (const s of descendants(source, "style")) {
      const pp = child(s, "paragraph-properties");
      const tp = child(s, "text-properties");
      const underline = attr(tp, "text-underline-style");
      const transform = attr(tp, "text-transform");
      const align = attr(pp, "text-align");
      const page = attr(pp, "break-before");
      const stops = pp && child(pp, "tab-stops");
      const left = inches(attr(pp, "margin-left"));
      const first = inches(attr(pp, "text-indent"));
      styles.set(`${attr(s, "family")}:${attr(s, "name")}`, {
        name: attr(s, "display-name") || unescaped(attr(s, "name")),
        base: attr(s, "parent-style-name"),
        automatic: (s.parentNode as Element | null)?.localName === "automatic-styles",
        marks: [
          ...(/^(bold|[6-9]00)$/.test(attr(tp, "font-weight")) ? ["strong" as const] : []),
          ...(attr(tp, "font-style") === "italic" ? ["em" as const] : []),
          ...(underline && underline !== "none" ? ["underline" as const] : []),
        ],
        ...(transform ? { caps: transform === "uppercase" } : {}),
        ...(align ? { align } : {}),
        ...(left !== undefined ? { left } : {}),
        ...(first !== undefined ? { first } : {}),
        ...(stops
          ? {
              tabs: children(stops)
                .filter((t) => t.localName === "tab-stop")
                .map((t) => inches(attr(t, "position")))
                .filter((at): at is number => at !== undefined),
            }
          : {}),
        // A paragraph style that starts a page style starts a page.
        ...(page === "page" || attr(s, "master-page-name")
          ? { breakBefore: true }
          : page
            ? { breakBefore: false }
            : {}),
      });
    }
  }
  // Tabs count from the paragraph's indent unless the document counts them
  // from the margin, as one opened from Word does.
  let relative = true;
  if (parts["settings.xml"])
    for (const item of descendants(xml(decode(parts["settings.xml"])), "config-item"))
      if (attr(item, "name") === "TabsRelativeToIndent")
        relative = item.textContent?.trim() !== "false";
  // A style written without a family is looked for in any.
  const lookup = (family: string, id: string) =>
    styles.get(`${family}:${id}`) ?? styles.get(`:${id}`);
  /** A style's chain, itself first, each style once. */
  const chain = (family: string, id: string) => {
    const out: OdtStyle[] = [];
    const seen = new Set<string>();
    for (let at = id; at && !seen.has(at); ) {
      seen.add(at);
      const s = lookup(family, at);
      if (!s) break;
      out.push(s);
      at = s.base;
    }
    return out;
  };
  const pick = <K extends keyof OdtStyle>(all: OdtStyle[], key: K): OdtStyle[K] | undefined =>
    all.find((s) => s[key] !== undefined)?.[key];
  const marksOf = (family: string, id: string): MarkType[] => [
    ...new Set(
      chain(family, id)
        .reverse()
        .flatMap((s) => s.marks),
    ),
  ];
  /** The name the writer gave a paragraph's style: an automatic style's parent's. */
  const named = (id: string) => {
    const seen = new Set<string>();
    for (let at = id; at && !seen.has(at); ) {
      seen.add(at);
      const s = lookup("paragraph", at);
      if (!s) return unescaped(at);
      if (!s.automatic) return s.name;
      at = s.base;
    }
    return "Unstyled";
  };
  /** A style's element: an exact name anywhere up its chain before a loose one. */
  const kindOf = (id: string) => {
    const names = [
      ...chain("paragraph", id)
        .filter((s) => !s.automatic)
        .map((s) => s.name),
      named(id),
    ];
    for (const n of names) {
      const exact = styleKind(n);
      if (exact) return { kind: exact, loose: false };
    }
    for (const n of names) {
      const read = styleReading(n);
      if (read) return read;
    }
    return undefined;
  };
  /** Where a paragraph's first line starts, and how it is aligned
   * (docs/app/importing/document-import.md#IMPT-112). */
  const place = (id: string, lead: string): Layout => {
    const all = chain("paragraph", id);
    const align = pick(all, "align");
    const left = pick(all, "left") ?? 0;
    const first = pick(all, "first") ?? 0;
    const origin = relative ? left : 0;
    const set = (pick(all, "tabs") ?? []).map((t) => origin + t);
    // A hanging indent's own edge is a stop for the first line.
    if (first < 0) set.push(left);
    set.sort((a, b) => a - b);
    let at = left + first;
    for (const c of lead) {
      if (c === "\t") {
        const next = set.find((s) => s > at + 1e-6);
        at = next ?? origin + (Math.floor((at - origin) / defaultTab + 1e-6) + 1) * defaultTab;
      } else if (c === " " || c === NBSP) at += SPACE;
    }
    return {
      ...(align === "center" ? { align: "center" as const } : {}),
      ...(align === "end" || align === "right" ? { align: "right" as const } : {}),
      indent: Math.round(at * 100) / 100,
      ...(pick(all, "breakBefore") ? { breakBefore: true } : {}),
    };
  };
  // Each table cell's place, for speeches set side by side.
  const tables = new Map<Element, number>();
  const rows = new Map<Element, number>();
  const cellOf = (p: Element): Layout["cell"] => {
    for (let at = p.parentNode as Element | null; at; at = at.parentNode as Element | null) {
      if (at.localName === "text-box") return undefined;
      if (at.localName !== "table-cell") continue;
      const tr = at.parentNode as Element | null;
      let tbl = tr?.parentNode as Element | null;
      while (tbl && tbl.localName !== "table") tbl = tbl.parentNode as Element | null;
      if (!tr || !tbl) return undefined;
      if (!tables.has(tbl)) tables.set(tbl, tables.size);
      if (!rows.has(tr)) rows.set(tr, rows.size);
      let column = 0;
      for (const c of children(tr)) {
        if (c === at) break;
        if (c.localName === "table-cell" || c.localName === "covered-table-cell")
          column += Math.max(1, Number(attr(c, "number-columns-repeated")) || 1);
      }
      return { table: tables.get(tbl)!, row: rows.get(tr)!, column };
    }
    return undefined;
  };
  const comments: Paragraph[] = [];
  const walk = (node: Element, active: MarkType[], caps: boolean, content: InlineNode[]) => {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        if (n.nodeValue)
          content.push({
            type: "text",
            text: caps ? n.nodeValue.toUpperCase() : n.nodeValue,
            marks: active.map((type) => ({ type })),
          });
        continue;
      }
      if (n.nodeType !== 1) continue;
      const e = n as Element;
      const special =
        e.localName === "tab"
          ? "\t"
          : e.localName === "line-break"
            ? "\n"
            : e.localName === "s"
              ? " ".repeat(Math.min(1000, Math.max(1, Number(attr(e, "c")) || 1)))
              : null;
      if (special !== null) content.push(...plain(special));
      else if (e.localName === "annotation") {
        // A comment goes to the end, as from Word; its author and date stay behind.
        for (const p of descendants(e, "p")) {
          const words: InlineNode[] = [];
          walk(p, [], false, words);
          if (paragraphText({ content: words, style: "" }).trim())
            comments.push({ content: words, style: "Comments", kind: "action" });
        }
      } else if (e.localName !== "annotation-end" && e.localName !== "tracked-changes") {
        const run = chain("text", attr(e, "style-name"));
        walk(
          e,
          [...new Set([...active, ...marksOf("text", attr(e, "style-name"))])],
          pick(run, "caps") ?? caps,
          content,
        );
      }
    }
  };
  const result: ImportDocument = {
    name,
    format: "OpenDocument",
    paragraphs: [],
    frontMatter: {},
    notices: [
      "Page layout, images, headers and footers stay in the original. Notes are included as text.",
    ],
  };
  // An empty paragraph keeps no place, but the page break it carries does.
  let pending = false;
  // Select outer paragraphs only: a note can itself contain paragraphs.
  const collect = (node: Element) => {
    for (const e of children(node)) {
      if (e.localName === "tracked-changes") continue;
      if (e.localName === "p" || e.localName === "h") {
        const id = attr(e, "style-name");
        const content: InlineNode[] = [];
        walk(e, marksOf("paragraph", id), pick(chain("paragraph", id), "caps") ?? false, content);
        const style = named(id);
        const text = paragraphText({ content, style });
        const layout = place(id, /^\s*/.exec(text)![0]);
        if (!text.trim() && styleKind(style) !== "horizontalRule") {
          pending ||= !!layout.breakBefore;
          continue;
        }
        const reading = kindOf(id);
        const cell = cellOf(e);
        result.paragraphs.push({
          content,
          style,
          kind: reading?.kind,
          ...(reading?.loose ? { uncertainty: `Read from the style name: ${style}` } : {}),
          layout: {
            ...layout,
            ...(pending ? { breakBefore: true } : {}),
            ...(cell ? { cell } : {}),
          },
        });
        pending = false;
      } else collect(e);
    }
  };
  collect(body);
  // The first page needs no break before it.
  const opening = result.paragraphs[0]?.layout;
  if (opening) delete opening.breakBefore;
  if (descendants(body, "table").length)
    result.notices.push(
      "Tables are read cell by cell, in row order. Two speeches side by side in a row become dual dialogue; check them.",
    );
  if (descendants(body, "tracked-changes").some((t) => children(t).length))
    result.notices.push(
      "The current text is imported: insertions included, tracked deletions omitted. Revision history stays in the original.",
    );
  if (comments.length) {
    result.paragraphs.push(
      { content: plain("Comments from the original document"), style: "Comments", kind: "action" },
      ...comments,
    );
    result.notices.push(
      "Comments are included at the end of the script. Their original anchors stay in the OpenDocument file.",
    );
  }
  return result;
}
