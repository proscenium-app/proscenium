// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Scroll bars in the backdrop's colours (docs/engineering/design-system.md#UI-73).
 *
 * The system's own scroll bar, where it takes room (a Mac set to show them
 * always, or with a mouse plugged in; a PC), is a light lane with a grey
 * thumb whatever the backdrop: a white stripe down a grey rail, a slate
 * Settings, a dark desk. Where the bars take room, the page draws them itself
 * in the backdrop's colours (base.css), exactly as wide as the system's, so
 * nothing moves. An overlay bar, which comes and goes over the content, stays
 * the system's own, as does any bar under a forced-colours theme, whose
 * colours are the theme's.
 *
 * Which kind the system draws is the writer's setting, and can change while
 * the app is open (a mouse plugged in), so it is read from a bar of the
 * system's own: a hidden box that scrolls, which the drawn bars leave alone.
 * It is read again whenever the window comes forward or changes size.
 */

/** The hidden box whose scroll bar is always the system's. */
export const SCROLL_PROBE = "scrollprobe";

/**
 * The width a box's scroll bar takes from it: 0 where the bars lie over the
 * content. A forced-colours theme keeps the system's bars, so it reads as 0.
 */
export function scrollBarRoom(
  probe: { offsetWidth: number; clientWidth: number },
  forcedColours: boolean,
): number {
  if (forcedColours) return 0;
  return Math.max(0, probe.offsetWidth - probe.clientWidth);
}

/**
 * `data-scroll-bars="room"` on the document element, and `--scroll-bar` the
 * system bar's width, while the system's bars take room; neither otherwise.
 */
export function applyScrollBarRoom(root: HTMLElement, room: number): void {
  if (room > 0) {
    root.dataset.scrollBars = "room";
    root.style.setProperty("--scroll-bar", `${room}px`);
  } else {
    delete root.dataset.scrollBars;
    root.style.removeProperty("--scroll-bar");
  }
}

/** Starts reading the system's bars; returns the means to stop. */
export function startScrollBars(): () => void {
  if (typeof document === "undefined" || !document.body) return () => {};
  const probe = document.createElement("div");
  probe.className = SCROLL_PROBE;
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:100px;height:100px;overflow:scroll;" +
    "visibility:hidden;pointer-events:none;z-index:-1";
  document.body.append(probe);
  const forced = window.matchMedia?.("(forced-colors: active)");
  const read = () =>
    applyScrollBarRoom(document.documentElement, scrollBarRoom(probe, forced?.matches ?? false));
  read();
  window.addEventListener("focus", read);
  window.addEventListener("resize", read);
  forced?.addEventListener?.("change", read);
  return () => {
    window.removeEventListener("focus", read);
    window.removeEventListener("resize", read);
    forced?.removeEventListener?.("change", read);
    probe.remove();
    applyScrollBarRoom(document.documentElement, 0);
  };
}
