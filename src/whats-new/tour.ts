// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What's New's tour: where it is, where a step goes, and where Help › What's
 * New in Proscenium picks it up (docs/app/preferences-and-help/tutorials.md#TUT-18).
 *
 * From the first Show Me until the writer closes it, a bar pinned to the
 * window says which line it is at and holds the way back, so a click
 * elsewhere, a scroll or a sheet closing never leaves a writer hunting for it.
 * Pure, so its rules are tested without a window.
 */

/** A line of a release's entry: its minor version and its place in the list. */
export interface TourAt {
  minor: string;
  index: number;
}

/** The line `by` steps from `at`, in a list of `count`; null past either end. */
export function step(at: TourAt, by: 1 | -1, count: number): TourAt | null {
  const index = at.index + by;
  return index >= 0 && index < count ? { minor: at.minor, index } : null;
}

/**
 * What Help › What's New in Proscenium opens: the list while the tour is up
 * (the bar's own Back to What's New), the line the writer closed the tour at
 * when it was this release's, and otherwise the list.
 */
export function helpOpens(
  newest: string,
  live: TourAt | null,
  left: TourAt | null,
  count: number,
): { list: string } | { line: TourAt } {
  if (live) return { list: newest };
  if (left && left.minor === newest && left.index >= 0 && left.index < count) return { line: left };
  return { list: newest };
}

/** What the bar says of where the tour is, as a screen reader hears it. */
export function whereWords(at: TourAt, count: number, lead: string): string {
  return `What’s New, ${at.index + 1} of ${count}: ${lead}.`;
}
