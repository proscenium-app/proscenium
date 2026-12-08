// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { boxOf, placeOf, toDoc, type Node } from "../markdown/doc";
import type { BoxSettings, Place } from "../markdown/page-fields";
import type { ElementAlign } from "../format/spec";
import type { StyleRun } from "./engine";

export interface OpeningParagraph {
  text: string;
  heading: boolean;
  /** A heading's level, 1 to 6; 0 for any other paragraph. */
  level: number;
  align: ElementAlign;
  runs: StyleRun[];
  /**
   * Which of the document's top-level blocks it came from: the paragraph
   * itself, or the list or table that holds it. The prose editor's document
   * has the same blocks, so this is where its caret goes for a line of the
   * printed page (docs/app/formatting/formats-and-layout.md#FMT-161).
   */
  block: number;
  /** Where the writer put it on its page (docs/app/formatting/formats-and-layout.md#FMT-182). */
  place?: Place;
  /**
   * The text box it stands in (docs/app/formatting/formats-and-layout.md#FMT-216),
   * and whether it is the box's first paragraph: the box's place is that one's.
   */
  box?: { settings: BoxSettings; first: boolean };
}

/** The prose editor's marks enter the same measured line layout as every script. */
export function openingParagraphs(markdown: string): OpeningParagraph[] {
  const paragraphs: OpeningParagraph[] = [];
  let top = 0;
  let box: OpeningParagraph["box"];
  function block(node: Node, prefix = "") {
    if (["paragraph", "heading", "codeBlock"].includes(node.type)) {
      let text = prefix;
      const runs: StyleRun[] = [];
      const inline = (n: Node) => {
        if (n.type === "hardBreak") text += "\n";
        else if (n.text) {
          const start = text.length;
          text += n.text;
          runs.push({
            start,
            end: text.length,
            bold: !!n.marks?.some((m) => m.type === "bold"),
            italic: !!n.marks?.some((m) => m.type === "italic"),
            underline: !!n.marks?.some((m) => m.type === "underline"),
          });
        } else n.content?.forEach(inline);
      };
      node.content?.forEach(inline);
      const align = node.attrs?.textAlign;
      const place = box ? undefined : placeOf(node);
      paragraphs.push({
        text,
        heading: node.type === "heading",
        level: node.type === "heading" ? Number(node.attrs?.level ?? 1) : 0,
        runs,
        align: align === "center" || align === "right" ? align : "left",
        block: top,
        ...(place ? { place } : {}),
        ...(box ? { box } : {}),
      });
    } else if (node.type === "textBox") {
      const settings = boxOf(node);
      node.content?.forEach((child, j) => {
        box = { settings, first: !j };
        block(child);
      });
      box = undefined;
    } else if (node.type === "bulletList" || node.type === "orderedList") {
      node.content?.forEach((item, i) =>
        item.content?.forEach((child, j) =>
          block(
            child,
            j ? "" : node.type === "bulletList" ? "• " : `${Number(node.attrs?.start ?? 1) + i}. `,
          ),
        ),
      );
    } else if (node.type !== "managedMarker") node.content?.forEach((child) => block(child));
  }
  // A page prints a box as the words it is (doc.ts `checklists`).
  toDoc(markdown, { checklists: false, boxes: true }).content?.forEach((node, i) => {
    top = i;
    block(node);
  });
  return paragraphs;
}
