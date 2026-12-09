// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How much of a conversation is drawn when nobody is reading it
 * (docs/app/writing/comments.md#COMM-D17). The pure half: which replies stand
 * and which fold into "N more replies", and when a comment's words run past
 * the lines a preview shows. Measuring belongs to Thread.tsx.
 */

/** The lines of a comment's words a conversation shows before it is read. */
export const PREVIEW_LINES = 3;

/** A conversation with this many replies or more folds the middle ones away. */
export const FOLD_REPLIES_AT = 3;

export interface Fold {
  /** The replies drawn, by their index in the conversation. */
  shown: number[];
  /** How many replies stand folded between the comment and the last reply. */
  folded: number;
}

/**
 * Which replies a conversation draws. Read whole, all of them. Otherwise the
 * comment and its last reply, which is where the conversation stands now and
 * where the next reply is written, with the ones between folded: folding one
 * would save nothing, so a conversation folds only from three replies.
 */
export function foldReplies(count: number, whole: boolean): Fold {
  const all = Array.from({ length: Math.max(0, count) }, (_, i) => i);
  if (whole || count < FOLD_REPLIES_AT) return { shown: all, folded: 0 };
  return { shown: [count - 1], folded: count - 1 };
}

/**
 * Do a comment's words run past the preview's lines? `height` is the words'
 * whole height, which a clamped block still reports as its scroll height;
 * half a line's slack keeps a rounding from calling three lines four.
 */
export function runsLong(height: number, lineHeight: number, lines = PREVIEW_LINES): boolean {
  if (!(lineHeight > 0) || !Number.isFinite(height)) return false;
  return height > lineHeight * (lines + 0.5);
}

/** "1 more reply", "4 more replies". */
export function foldedLabel(folded: number): string {
  return `${folded} more ${folded === 1 ? "reply" : "replies"}`;
}
