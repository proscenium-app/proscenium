// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The page map, once the running-time strip.
 *
 * Length in pages was only ever visible on the board, which means it was only
 * visible when you had stopped writing. This puts pacing under the writer's
 * hands while they write: one segment per scene, width proportional to its
 * pages, coloured as the writer's style says, with the scene on screen marked and
 * the acts divided by a tick.
 *
 * It was named for the minutes it claimed, one page to a minute. That
 * translation is gone: a page is not a minute, so the strip says
 * pages and calls itself what it is. The component, its classes and the
 * `runningTimeStrip` setting keep the old name, because renaming a settings key
 * means a migration and nothing a writer reads says it.
 *
 * It reads `scenePages`, which comes from the same `paginate()` the editor and
 * the PDF use — so a scene's width here and its page breaks in the script can
 * never disagree. Nothing is stored and nothing is computed twice.
 *
 * **To a screen reader it is one picture with a sentence, and to a keyboard it
 * is not a stop** (docs/app/preferences-and-help/accessibility.md#A11Y-6). It was a button per scene: thirty Tab stops at
 * the foot of the page for a jump that ⌘⇧J, ⌥⌘↑/↓ and the binder's scene rows
 * already make, and 6px-tall targets no pointer-impaired hand could hit. The
 * segments stay clickable for the mouse — a minimap, not a control — and the
 * strip says what it shows: how many pages the play runs and where the writer
 * is.
 *
 * **Inside the lit scene, a mark says where in it** (docs/app/preferences-and-help/settings.md#SET-45):
 * a thin upright line at the share of the scene above the reading point, so a
 * long scene says "nearly done" as well as "this one". It is part of the
 * picture, not a second sentence: the strip's label is unchanged.
 *
 * **Its scenes are drawn in the writer's style**
 * (docs/app/preferences-and-help/settings.md#SET-49): the accent, a softer
 * accent, the accent up to the writer's place and grey after it, grey, or
 * each in the colour the writer gave its card, the rest outlined (Scene
 * colors). Only Scene colors shows a card's colour: in the other four a
 * coloured scene is drawn as one with none, so the style reads whole. The
 * strip carries the style, marks the scenes before the one on screen and, in
 * Progress, fills that one as far as the place in it; stage-format.css does
 * the rest, so that no two styles draw the strip alike.
 *
 * **It stands clear of a sideways scroll bar drawn over the pane's foot.** With
 * the page wider than its pane the pane scrolls sideways, and where its scroll
 * bar takes no room (the Mac draws one over the content) it lay over the strip,
 * which sticks to the same foot: it darkened the scenes and took every press
 * on them, so a press on a scene moved the page sideways instead. Then the
 * strip stands on a band of its own ground as tall as the scroll bar
 * (`.rts.is-over-scrollbar`), and the bar lies over the band.
 */
import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { pageCountLabel, pageRangeLabel, type ScenePageMap } from "../layout";
import type { SceneStripStyle } from "../storage/settings-model";
import type { SceneCard } from "../workspace";
import { useSceneProgress } from "./caret-scene";

/**
 * Whether the pane the strip is in scrolls sideways under a scroll bar that
 * takes no room, so is drawn over the pane's foot where the strip sticks. A
 * scroll bar that takes room stands under the strip already. Read again as the
 * pane or the page (its zoom) changes size, and as the script moves from pane
 * to pane. Read a frame later: the answer changes the strip's height, and a
 * size changed while the observer is delivering is a loop it reports.
 */
function useOverScrollBar(strip: HTMLElement | null): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!strip) return;
    let scroller: HTMLElement | null = null;
    let frame = 0;
    const read = () => {
      frame = 0;
      const now = strip.closest<HTMLElement>(".pane__body");
      if (now !== scroller) {
        if (scroller) watch?.unobserve(scroller);
        if (now) watch?.observe(now);
        scroller = now;
      }
      if (!scroller) {
        setOver(false);
        return;
      }
      const { borderTopWidth, borderBottomWidth } = getComputedStyle(scroller);
      const barRoom =
        scroller.offsetHeight -
        scroller.clientHeight -
        Number.parseFloat(borderTopWidth) -
        Number.parseFloat(borderBottomWidth);
      setOver(scroller.scrollWidth > scroller.clientWidth + 1 && barRoom < 1);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    const page = strip.parentElement?.querySelector(".play-page");
    if (page) watch?.observe(page);
    // Moved from pane to pane (or out of App's park) with no size changed.
    const shown =
      typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(schedule);
    shown?.observe(strip);
    read();
    return () => {
      cancelAnimationFrame(frame);
      watch?.disconnect();
      shown?.disconnect();
    };
  }, [strip]);
  return over;
}

/**
 * What the scene on screen draws of the place in it: Progress's fill up to
 * it, the place marker at it, or both. Its own component, so a scroll redraws
 * these spans alone.
 */
function PlaceInScene({
  editor,
  ordinal,
  fill,
  mark,
}: {
  editor: Editor;
  ordinal: number;
  fill: boolean;
  mark: boolean;
}) {
  const through = useSceneProgress(editor, ordinal);
  if (through === null) return null;
  const at = `${through * 100}%`;
  return (
    <>
      {fill && <span className="rts__fill" style={{ width: at }} aria-hidden="true" />}
      {mark && <span className="rts__place" style={{ left: at }} aria-hidden="true" />}
    </>
  );
}

export function RunningTimeStrip({
  cards,
  scenePages,
  caretOrdinal,
  onJump,
  editor,
  showPlace = true,
  stripStyle = "progress",
}: {
  cards: SceneCard[];
  scenePages: ScenePageMap;
  caretOrdinal: number | null;
  onJump: (ordinal: number) => void;
  /** The script, for the place marker; without it the marker is not drawn. */
  editor?: Editor | null;
  /** Settings › Writing › Show your place in the scene (docs/app/preferences-and-help/settings.md#SET-45). */
  showPlace?: boolean;
  /** Settings › Appearance › Scene navigation strip, while it is shown (docs/app/preferences-and-help/settings.md#SET-49). */
  stripStyle?: SceneStripStyle;
}) {
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const overScrollBar = useOverScrollBar(strip);
  if (scenePages.scenes.length === 0) return null;
  const cardFor = new Map(cards.map((c) => [c.anchor.ordinal, c]));

  let lastAct: string | null | undefined;
  const cells: React.ReactNode[] = [];
  const here = scenePages.scenes.findIndex((s) => s.ordinal === caretOrdinal);

  for (const [i, s] of scenePages.scenes.entries()) {
    // A tick between acts, so the strip reads as a shape and not a bar chart.
    if (lastAct !== undefined && s.act !== lastAct) {
      cells.push(<span key={`tick-${s.ordinal}`} className="rts__tick" aria-hidden="true" />);
    }
    lastAct = s.act;
    const card = cardFor.get(s.ordinal);
    const hue = stripStyle === "colors" ? (card?.card.color ?? "cream") : "cream";
    const heading = card?.heading ?? `Scene ${s.ordinal + 1}`;
    const lit = i === here;
    cells.push(
      <span
        key={s.ordinal}
        className={`rts__seg rts__seg--${hue}${lit ? " is-here" : i < here ? " is-before" : ""}`}
        style={{ flexGrow: Math.max(1, s.pages) }}
        title={`${heading} · ${pageRangeLabel(s)} · ${pageCountLabel(s.pages)}`}
        onClick={() => onJump(s.ordinal)}
      >
        {lit && editor && (showPlace || stripStyle === "progress") && (
          <PlaceInScene
            editor={editor}
            ordinal={s.ordinal}
            fill={stripStyle === "progress"}
            mark={showPlace}
          />
        )}
      </span>,
    );
  }

  const hereCard = here >= 0 ? cardFor.get(scenePages.scenes[here].ordinal) : undefined;
  const where =
    here >= 0
      ? ` On screen: ${hereCard?.heading ?? `scene ${here + 1}`}, scene ${here + 1} of ${scenePages.scenes.length}.`
      : "";

  return (
    <div
      ref={setStrip}
      className={`rts${overScrollBar ? " is-over-scrollbar" : ""}`}
      data-strip-style={stripStyle}
      role="img"
      aria-label={`Scene navigation: ${scenePages.totalPages} page${
        scenePages.totalPages === 1 ? "" : "s"
      }.${where}`}
    >
      {cells}
    </div>
  );
}
