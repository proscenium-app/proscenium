// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "bun:test";
import type { BinderItem } from "./play-file";
import { filterBinder } from "./binder";
import {
  hasTag,
  NO_TAGS,
  playTagList,
  tagsOfContent,
  taggableItems,
  withOpenTags,
  type PageTags,
} from "./play-tags";

const page = (id: string, path: string, type: BinderItem["type"] = "document"): BinderItem => ({
  id,
  type,
  path,
});
const folder = (id: string, path: string, children: BinderItem[]): BinderItem => ({
  id,
  type: "folder",
  path,
  children,
});

const tree: BinderItem[] = [
  { id: "s", type: "script", path: "Play.fountain" },
  folder("c", "Characters", [
    page("mara", "Characters/Mara.md", "character"),
    page("jonah", "Characters/Jonah.md", "character"),
  ]),
  folder("r", "Research", [
    page("flood", "Research/Flood.md"),
    page("pic", "Research/Map.png", "reference"),
  ]),
  page("notes", "Structure.md"),
];
const tags: PageTags = new Map([
  ["mara", ["protagonist", "act-1", "Act-10"]],
  ["jonah", ["act-2"]],
  ["flood", ["history"]],
]);

describe("docs/app/organizing/workspace-model.md#WORK-100: the play's tags", () => {
  test("only Markdown pages carry tags: not the script, a folder or a picture", () => {
    expect(taggableItems(tree).map((i) => i.id)).toEqual(["mara", "jonah", "flood", "notes"]);
  });

  test("a page's tags are read from its front matter", () => {
    expect(tagsOfContent("---\ntype: document\ntags: [water, history]\n---\n\nText.")).toEqual([
      "water",
      "history",
    ]);
    expect(tagsOfContent("No header here.")).toEqual([]);
  });

  test("the list holds each tag once, in the spelling met first, sorted as a writer reads", () => {
    const more = new Map(tags).set("notes", ["ACT-1", "outline"]);
    expect(playTagList(tree, more)).toEqual([
      "act-1",
      "act-2",
      "Act-10",
      "history",
      "outline",
      "protagonist",
    ]);
    expect(playTagList(tree, NO_TAGS)).toEqual([]);
  });

  test("a tag is matched whatever its case", () => {
    expect(hasTag(tags, "mara", "ACT-1")).toBe(true);
    expect(hasTag(tags, "jonah", "act-1")).toBe(false);
  });

  test("a chosen tag keeps its pages and their folders, and nothing else", () => {
    const out = filterBinder(tree, "", (it) => hasTag(tags, it.id, "act-1"));
    expect(out.map((i) => i.id)).toEqual(["c"]);
    expect(out[0].children?.map((i) => i.id)).toEqual(["mara"]);
  });

  test("a chosen tag and typed words must both hold, and a folder's name alone keeps nothing", () => {
    const keep = (it: BinderItem) => hasTag(tags, it.id, "history");
    expect(filterBinder(tree, "flood", keep).map((i) => i.id)).toEqual(["r"]);
    expect(filterBinder(tree, "mara", keep)).toEqual([]);
    expect(filterBinder(tree, "research", keep)).toEqual([]);
  });

  test("an open page's tags as it holds them stand over what was read", () => {
    const open = {
      jonah: { content: "---\ntags: [act-2, antagonist]\n---\n" },
      flood: { content: "No tags now." },
      mara: { content: "---\ntags: [protagonist, act-1, Act-10]\n---\n" },
    };
    const now = withOpenTags(tags, open);
    expect(now.get("jonah")).toEqual(["act-2", "antagonist"]);
    expect(now.has("flood")).toBe(false);
    expect(now.get("mara")).toEqual(["protagonist", "act-1", "Act-10"]);
    // Nothing changed: the same map back, so nothing downstream redraws.
    expect(withOpenTags(tags, { mara: open.mara })).toBe(tags);
  });
});
