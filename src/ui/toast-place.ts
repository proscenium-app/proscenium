// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where a toast stands while a sheet or an alert is up
 * (docs/engineering/design-system.md#UI-66).
 *
 * A toast's corner is the window's bottom right, which is also where a large
 * sheet keeps its buttons: the format designer's Save toast stood over Use for
 * This Play, and a press on the button landed on the toast. A toast waits while
 * the pointer rests on it, and the pointer rested on the button the writer meant
 * to press, so the toast never left. Now a toast that would cover a sheet's
 * footer, or an alert, stands just above it, and at the top of the window when
 * there is no room above.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where to stand: so far from the window's bottom, or from its top. Null: where it is. */
export type ToastPlace = { bottom: number } | { top: number } | null;

/** Between a toast and what it stands clear of. */
export const TOAST_GAP = 8;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The place clear of every box a toast at `toast` would cover: lifted just
 * above each in turn, or at the top of the window when that runs past it.
 */
export function clearOf(toast: Box, keepOut: readonly Box[], windowHeight: number): ToastPlace {
  // Each edge by name: a DOMRect's are getters, which a spread does not copy.
  let at: Box = { left: toast.left, top: toast.top, right: toast.right, bottom: toast.bottom };
  let lifted = false;
  // Each lift can only meet a box higher up, so as many passes as boxes ends it.
  for (let pass = 0; pass <= keepOut.length; pass++) {
    const hit = keepOut.find((box) => overlaps(at, box));
    if (!hit) break;
    const by = at.bottom - (hit.top - TOAST_GAP);
    at = { ...at, top: at.top - by, bottom: at.bottom - by };
    lifted = true;
  }
  if (!lifted) return null;
  if (at.top < TOAST_GAP || keepOut.some((box) => overlaps(at, box))) return { top: TOAST_GAP };
  return { bottom: windowHeight - at.bottom };
}

/** What a toast must not cover: the open sheets' footers, the alerts, and What's New's bar. */
const KEEP_OUT = ".modal-scrim .sheet__foot, .modal-scrim .alert, .whatsnew-tour";

/** Stands the toast where it covers no sheet's buttons and no alert. */
export function placeToast(el: HTMLElement): void {
  el.style.removeProperty("top");
  el.style.removeProperty("bottom");
  const keepOut = [...document.querySelectorAll<HTMLElement>(KEEP_OUT)]
    .map((box) => box.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0);
  if (!keepOut.length) return;
  const place = clearOf(el.getBoundingClientRect(), keepOut, window.innerHeight);
  if (!place) return;
  if ("top" in place) {
    el.style.top = `${place.top}px`;
    el.style.bottom = "auto";
  } else {
    el.style.bottom = `${place.bottom}px`;
  }
}
