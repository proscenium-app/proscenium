// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Whether the wide top bar is too cramped for its window
 * (docs/engineering/design-system.md#UI-65). Its left side holds the window's
 * own buttons on a Mac, the binder's button, All Plays and the play's title,
 * which is also the document menu; its right side holds Help & Tutorials,
 * Feedback, the changes switch while there are changes, the split and the
 * inspector; the view switcher stands centred between them. In a Mac window
 * under about 1030 points, and wider while the changes switch is shown, the
 * left side had less room than it holds and the switcher lay
 * over the title: a writer saw the play's name gone, and a click on what was
 * left of it chose Script.
 *
 * So the wide bar is measured as it stands, and when its left side has no
 * room for its controls and a few letters of the title, the bar folds (Help,
 * Feedback and the changes switch into More, All Plays to its chevron). A
 * folded bar cannot be measured as a wide one, so the width the wide one
 * needed is kept, and the bar is wide again once the window is that wide, or
 * once what the wide bar would hold changes (`holds`), when it is measured
 * again before anything is painted.
 */
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { wideBarNeeds } from "../ui/use-media";

/** The fewest letters of the play's title the wide bar keeps in sight. */
const TITLE_LEAST_EM = 4;

/** The width the wide bar in `bar` needs, from what it holds as drawn. */
export function wideBarWidth(bar: HTMLElement): number | null {
  const left = bar.querySelector<HTMLElement>(".toolbar__left");
  const centre = bar.querySelector<HTMLElement>(".toolbar__centre");
  const right = bar.querySelector<HTMLElement>(".toolbar__right");
  if (!left || !centre || !right) return null;
  const style = getComputedStyle(bar);
  const frame =
    parseFloat(style.paddingLeft) +
    parseFloat(style.paddingRight) +
    2 * parseFloat(style.columnGap);
  const boxes = (group: HTMLElement) =>
    [...group.children].map((child) => child.getBoundingClientRect()).filter((r) => r.width > 0);
  // The left side from its own edge, so the window's buttons' inset (its
  // padding) counts, to the right edge of its last control, wherever that
  // overflowed to; the title's name at its least, not as squeezed.
  const start = left.getBoundingClientRect().left;
  const leftBoxes = boxes(left);
  let leftHolds = leftBoxes.length ? Math.max(...leftBoxes.map((r) => r.right)) - start : 0;
  const label = left.querySelector<HTMLElement>(".doctitle__label");
  if (label) {
    const least = Math.min(
      label.scrollWidth,
      TITLE_LEAST_EM * parseFloat(getComputedStyle(label).fontSize),
    );
    leftHolds += least - label.getBoundingClientRect().width;
  }
  const rightBoxes = boxes(right);
  const rightHolds = rightBoxes.length
    ? Math.max(...rightBoxes.map((r) => r.right)) - Math.min(...rightBoxes.map((r) => r.left))
    : 0;
  return Math.ceil(
    wideBarNeeds({
      frame,
      centre: centre.getBoundingClientRect().width,
      left: leftHolds,
      right: rightHolds,
    }),
  );
}

export function useCrampedBar(bar: RefObject<HTMLElement | null>, holds: string): boolean {
  // The width the wide bar was found to need, while it is folded for it.
  const [needs, setNeeds] = useState<number | null>(null);
  const [width, setWidth] = useState(() =>
    typeof window === "undefined" ? Number.POSITIVE_INFINITY : window.innerWidth,
  );
  const cramped = needs !== null && width < needs;
  useEffect(() => {
    const read = () => setWidth(window.innerWidth);
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  // What sizes the bar is set on the document: the text size (`--ui-scale`,
  // which Settings sets, and so may anything else) and the room a Mac's window
  // buttons take (`.is-macos`). Kept to what Settings named, the bar stayed
  // folded after the scale went back by any other way. Measure it again.
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setNeeds(null));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });
    return () => observer.disconnect();
  }, []);
  // The wide bar would hold something else: measure it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `holds` is the reason to run
  useLayoutEffect(() => setNeeds(null), [holds]);
  useLayoutEffect(() => {
    const el = bar.current;
    // Measured only as the wide bar, neither folded nor compact.
    if (
      !el ||
      el.classList.contains("toolbar--folded") ||
      el.classList.contains("toolbar--compact") ||
      typeof ResizeObserver === "undefined"
    )
      return;
    const check = () => {
      const need = wideBarWidth(el);
      if (need !== null && window.innerWidth < need) {
        setWidth(window.innerWidth);
        setNeeds(need);
      }
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    for (const part of el.querySelectorAll(
      ".toolbar__left > *, .toolbar__right > *, .toolbar__centre",
    ))
      observer.observe(part);
    return () => observer.disconnect();
  });
  return cramped;
}
