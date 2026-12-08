// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The binder's tag bar (docs/app/organizing/workspace-model.md#WORK-100): the
 * play's tags under the Filter field, and only while some page carries one.
 * Pressing a tag shows only the pages that carry it, and their folders;
 * pressing it again, or Esc, shows every page. One tag at a time: a tag is a
 * writer's own label for a set of pages, and "the pages for act 2" is the
 * question asked of it, not "the pages for act 2 and research".
 *
 * One stop for Tab, arrows between the tags: the banner's answers' pattern
 * (src/app/BannerActions.tsx), which is the segmented control's. A play with
 * twenty tags would otherwise put twenty stops between the Filter field and
 * the binder's rows. Each tag is a toggle button, so a screen reader says
 * which one is pressed.
 */
import { useRef, useState } from "react";
import { CloseIcon } from "../ui";
import { tagKey } from "./play-tags";

export function TagBar({
  tags,
  chosen,
  onChoose,
}: {
  tags: readonly string[];
  chosen: string | null;
  onChoose: (tag: string | null) => void;
}) {
  const at = chosen === null ? -1 : tags.findIndex((t) => tagKey(t) === tagKey(chosen));
  const [stop, setStop] = useState(0);
  // The stop is the chosen tag, or the one last reached.
  const stopAt = at >= 0 ? at : Math.min(stop, tags.length - 1);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && at >= 0) {
      e.preventDefault();
      e.stopPropagation();
      onChoose(null);
      return;
    }
    const step =
      e.key === "ArrowLeft" || e.key === "ArrowUp"
        ? -1
        : e.key === "ArrowRight" || e.key === "ArrowDown"
          ? 1
          : 0;
    if (!step && e.key !== "Home" && e.key !== "End") return;
    const from = buttons.current.indexOf(document.activeElement as HTMLButtonElement | null);
    if (from < 0) return;
    e.preventDefault();
    const n = tags.length;
    const to = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (from + step + n) % n;
    setStop(to);
    buttons.current[to]?.focus();
  };

  return (
    <div className="binder__tags" role="toolbar" aria-label="Tags" onKeyDown={onKeyDown}>
      {tags.map((t, i) => {
        const on = i === at;
        return (
          <button
            key={tagKey(t)}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            className={`binder__tag${on ? " is-on" : ""}`}
            aria-pressed={on}
            tabIndex={i === stopAt ? 0 : -1}
            title={on ? "Show every page" : `Show only the pages tagged “${t}”`}
            onFocus={() => setStop(i)}
            onClick={() => onChoose(on ? null : t)}
          >
            <span className="binder__tagname">{t}</span>
            {on && <CloseIcon size={10} />}
          </button>
        );
      })}
    </div>
  );
}
