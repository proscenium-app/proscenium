// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Plays screen's words, apart from its React: a play's status as the list
 * spells it (docs/app/organizing/workspace-model.md#WORK-105), and when it was
 * last changed, said as briefly as is still exact
 * (docs/app/organizing/workspace-model.md#WORK-107).
 */

/** Two statuses are one status when they differ only in case, as Settings › General already holds them. */
export function sameStatus(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * The statuses a play's control offers, and the one it shows.
 *
 * A play's word that matches the list but for case is shown in the list's
 * spelling: plays made before the statuses were capitalized carry
 * "drafting", and say Drafting without their play file being written. A word
 * not in the list at all (renamed or deleted there, or set by hand) is kept
 * and offered too, rather than dropped by the control that shows it.
 */
export function statusChoices(
  statuses: readonly string[],
  current?: string,
): { values: string[]; shown: string } {
  const values = ["", ...statuses];
  if (!current) return { values, shown: "" };
  const listed = statuses.find((s) => sameStatus(s, current));
  if (listed !== undefined) return { values, shown: listed };
  return { values: [...values, current], shown: current };
}

/**
 * When a play was last changed, for its row: the time when that was today or
 * yesterday, the date alone before that, and the year only when it is not
 * this year's. A dash when nothing says.
 */
export function modifiedLabel(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const dayOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((dayOf(now) - dayOf(d)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** The full date and time, for the row's tooltip and a screen reader. */
export function modifiedInFull(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleString(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  });
}
