// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where the writer was in a script they left for another script of the same
 * play (docs/app/organizing/workspace-model.md#WORK-99).
 *
 * One editor shows every script of a play, so going to another script
 * replaces the document under the same scroll. The caret came back with the
 * script (caret-memory.ts), scrolled to the middle of the view, but the view
 * did not: a writer reading a page past the caret came back to the caret,
 * and a script never yet opened came up at whatever offset the last one was
 * left at.
 *
 * So the view is held by its line, not its pixels: the first block of the
 * script in view and how far above or below the view's top edge it stood.
 * The page's chrome between sheets is drawn again as the layout likes, and
 * the same line at the same height is what the writer sees as the same place.
 */
import type { EditorView } from "@tiptap/pm/view";
import { scrollerOf } from "../ui/zoom-anchor";

export interface ScriptPlace {
  /** The first top-level block in view, by its position in the document. */
  block: number;
  /** That block's top, in px below the view's top edge (negative above it). */
  offset: number;
  /** Where the caret was. */
  caret: number;
  /** The document's size when left: a script changed since is not the place it was. */
  size: number;
}

/** What a script opened in place of another takes up: its place, or its top. */
export type ComingBack = ScriptPlace | "top";

/** The view's top edge in the page's coordinates, or null when it shows nothing. */
function viewTop(scroller: HTMLElement): number | null {
  if (scroller.clientHeight === 0) return null;
  return scroller.getBoundingClientRect().top + scroller.clientTop;
}

/** The writer's place in the script `view` shows, or null when it is not on screen. */
export function takeScriptPlace(view: EditorView): ScriptPlace | null {
  const scroller = view.dom.isConnected ? scrollerOf(view.dom) : null;
  const top = scroller ? viewTop(scroller) : null;
  if (top === null) return null;
  const { doc, selection } = view.state;
  for (let i = 0, pos = 0; i < doc.childCount; pos += doc.child(i).nodeSize, i++) {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof Element)) continue;
    const box = dom.getBoundingClientRect();
    if (box.height === 0 || box.bottom <= top) continue;
    return { block: pos, offset: box.top - top, caret: selection.from, size: doc.content.size };
  }
  return null;
}

/**
 * Put the view back at `place`: its block at the height it stood. False when
 * the block is gone or not drawn, which leaves the view where it is.
 */
export function restoreScriptPlace(view: EditorView, place: ScriptPlace): boolean {
  if (place.size !== view.state.doc.content.size) return false;
  const scroller = view.dom.isConnected ? scrollerOf(view.dom) : null;
  const top = scroller ? viewTop(scroller) : null;
  if (!scroller || top === null) return false;
  const dom = view.nodeDOM(place.block);
  if (!(dom instanceof Element)) return false;
  const box = dom.getBoundingClientRect();
  if (box.height === 0) return false;
  scroller.scrollTop += box.top - (top + place.offset);
  return true;
}

/** The view at the script's top, as a script with no place of its own opens. */
export function scriptToTop(view: EditorView): void {
  const scroller = view.dom.isConnected ? scrollerOf(view.dom) : null;
  if (scroller) scroller.scrollTop = 0;
}
