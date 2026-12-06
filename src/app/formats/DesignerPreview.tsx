// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The designer's preview: the layout engine's pages, drawn by the Export
 * dialog's own page renderer (`PreviewPage`). Nothing here decides where a line
 * goes — the engine does — so a format that looks right here prints the same.
 *
 * The pages get everything beside the form's column: they are what the
 * designer exists to show. **Whole Page** (the default) fits a whole page in
 * the pane, and two side by side when two fit at that size, so the bottom
 * margin, the footer and where a page ends are in view with the top — the
 * things a theatre's rules are about. Fitting the width alone showed 53–64 % of
 * one page at every window size writers use
 * (docs/app/formatting/formats-and-layout.md#FMT-219). **Fit Width** sets the
 * pages as wide as the pane, to read them at size.
 *
 * The sheets before the script come first, as they print: the sampler's title
 * page, or the open play's own, so where the title stands and where the
 * contact details sit are seen as they are changed
 * (docs/app/formatting/formats-and-layout.md#FMT-218).
 *
 * Each page carries its text alternative, and the lines the last change moved
 * are marked on the page, so a writer sees WHAT a value did as well as that
 * something changed.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { pageSizeIn, type FormatSpec } from "../../format";
import type { FrontMatterPage, LayoutResult } from "../../layout";
import { BlankSheet, FrontPreviewPage, PreviewPage } from "../ExportPanel";
import { measurePxPerInch } from "../use-zoom";
import { describeFrontPage, describePage, lineKey, type PreviewFit, previewScale } from "./preview";

/** How far below the fold a page is built before it scrolls into view. */
const LOOKAHEAD_PX = 900;

export function DesignerPreview(props: {
  layout: LayoutResult;
  /** The unnumbered sheets before the script, drawn ahead of its pages. */
  front: readonly FrontMatterPage[];
  spec: FormatSpec;
  moved: Set<string>;
  /** What the preview is of: the sampler, or the open play. */
  source: string;
  fit: PreviewFit;
}) {
  const { layout, front, spec, moved, fit } = props;
  const pane = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.6);
  const [two, setTwo] = useState(false);
  const [builtThrough, setBuiltThrough] = useState(2);
  const { widthIn, heightIn } = pageSizeIn(spec);
  const total = layout.pages.length;

  const solve = useCallback(() => {
    const el = pane.current;
    if (!el || el.clientWidth <= 0) return;
    const ppi = measurePxPerInch();
    const next = previewScale(
      fit,
      { width: el.clientWidth, height: el.clientHeight },
      { widthPx: widthIn * ppi, heightPx: heightIn * ppi },
    );
    if (next.scale > 0) {
      setScale(next.scale);
      setTwo(next.two);
    }
  }, [fit, widthIn, heightIn]);

  // A plain resize listener beside the observer, as the Export preview does:
  // observers are silent in a window that is not being painted.
  useLayoutEffect(() => {
    solve();
    const el = pane.current;
    if (!el) return;
    const ro = new ResizeObserver(solve);
    ro.observe(el);
    window.addEventListener("resize", solve);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", solve);
    };
  }, [solve]);

  const raise = useCallback(() => {
    const el = pane.current;
    if (!el) return;
    const limit = el.scrollTop + el.clientHeight + LOOKAHEAD_PX;
    let last = 0;
    for (const child of el.children) {
      if ((child as HTMLElement).offsetTop - el.offsetTop > limit) break;
      last++;
    }
    setBuiltThrough((prev) => Math.max(prev, last));
  }, []);
  useLayoutEffect(raise, [raise, scale, two, total, front.length]);

  return (
    <div className="designer__preview">
      {/* Focusable, so arrows and Space scroll the pages without a pointer. */}
      <div
        className={`designer__pane${two ? " designer__pane--two" : ""}`}
        data-fit={fit}
        ref={pane}
        tabIndex={0}
        role="region"
        aria-label={`Preview: ${props.source}, ${total} ${total === 1 ? "page" : "pages"}`}
        onScroll={raise}
      >
        {front.map((page, i) => (
          <div
            key={`front-${i}`}
            className="designer__page"
            role="img"
            aria-label={describeFrontPage(page, spec)}
          >
            {i <= builtThrough ? (
              <FrontPreviewPage page={page} spec={spec} scale={scale} />
            ) : (
              <BlankSheet spec={spec} scale={scale} />
            )}
          </div>
        ))}
        {layout.pages.map((page, i) => (
          <div
            key={page.pageNumber}
            className="designer__page"
            role="img"
            aria-label={describePage(page, total, spec)}
          >
            {front.length + i <= builtThrough ? (
              <PreviewPage
                page={page}
                spec={spec}
                scale={scale}
                lineClassName={(line) =>
                  moved.has(lineKey(line, page.pageNumber)) ? "is-moved" : undefined
                }
              />
            ) : (
              <BlankSheet spec={spec} scale={scale} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
