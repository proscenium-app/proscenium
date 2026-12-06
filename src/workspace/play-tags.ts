// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The play's tags, for the binder's tag bar
 * (docs/app/organizing/workspace-model.md#WORK-100).
 *
 * A tag lives in its page's front matter (`tags: [a, b]`,
 * docs/app/organizing/workspace-model.md#WORK-50), and
 * nowhere else: the binder holds names and paths, not what a page says about
 * itself. So the tags are read from the pages, kept by page, and the binder
 * asks this for the list it shows and for which rows a chosen tag keeps.
 */
import type { BinderItem } from "./play-file";
import { parseTags, split } from "./front-matter";

/** Tags by binder id: a page with none is not in it. */
export type PageTags = ReadonlyMap<string, readonly string[]>;

export const NO_TAGS: PageTags = new Map();

/** The rows whose files can carry tags: a Markdown page of any kind. */
export function taggableItems(binder: readonly BinderItem[]): BinderItem[] {
  const out: BinderItem[] = [];
  const walk = (items: readonly BinderItem[]) => {
    for (const it of items) {
      if (it.type !== "folder" && it.type !== "script" && /\.md$/i.test(it.path)) out.push(it);
      if (it.children) walk(it.children);
    }
  };
  walk(binder);
  return out;
}

/** A page's tags, from its file's text. */
export function tagsOfContent(content: string): string[] {
  return parseTags(split(content).fields.tags);
}

/** One tag, as two spellings of it are compared: "Act-1" is "act-1". */
export const tagKey = (tag: string): string => tag.trim().toLocaleLowerCase();

/**
 * Every tag in the play, each once, in the spelling first met in binder
 * order, sorted as a writer reads them ("act-2" before "act-10").
 */
export function playTagList(binder: readonly BinderItem[], tags: PageTags): string[] {
  const seen = new Map<string, string>();
  for (const it of taggableItems(binder))
    for (const t of tags.get(it.id) ?? []) if (!seen.has(tagKey(t))) seen.set(tagKey(t), t);
  return [...seen.values()].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }),
  );
}

/** Does this page carry the tag? */
export function hasTag(tags: PageTags, id: string, tag: string): boolean {
  const want = tagKey(tag);
  return (tags.get(id) ?? []).some((t) => tagKey(t) === want);
}

/**
 * The open pages' tags as they hold them now, over what was read from disk:
 * Edit Tags writes through the open page's store, and its chip should come
 * and go with the page's, not at the next read.
 */
export function withOpenTags(
  read: PageTags,
  open: Readonly<Record<string, { content: string }>>,
): PageTags {
  let out: Map<string, readonly string[]> | null = null;
  for (const [id, page] of Object.entries(open)) {
    const now = tagsOfContent(page.content);
    const was = read.get(id) ?? [];
    if (now.length === was.length && now.every((t, i) => t === was[i])) continue;
    out ??= new Map(read);
    if (now.length) out.set(id, now);
    else out.delete(id);
  }
  return out ?? read;
}
