// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The sheets the cast binds to (docs/app/organizing/workspace-model.md#WORK-84).
 *
 * A character's sheet is the one the play keeps in its folder of sheets, at
 * any depth under it: Character Notes in a new play, Characters in a play made
 * before (docs/app/keeping-work/storage-and-file-format.md#STOR-213).
 * A sheet filed anywhere else is a file like any other: it opens from the
 * binder, and nothing reads it for the cast. The usual one is an old sheet put
 * away with an earlier draft. It still says `type: character` and still
 * carries the name, and binding to it had the Cast open a weeks-old sheet as
 * the character's own while the Characters folder sat empty, and had the
 * Appearances pass rewrite a filed-away sheet from the current script.
 */
import { pathKey } from "../storage/path-key";
import type { BinderItem } from "../workspace";
import { titleFromFileName } from "../workspace/filename";
import { CHARACTER_FOLDERS, defaultDirFor } from "./schema";

const FOLDER_KEYS = new Set(CHARACTER_FOLDERS.map(pathKey));

/** Whether a top-level folder's path is one a character's sheets are filed in. */
function isSheetFolder(path: string): boolean {
  return !path.includes("/") && FOLDER_KEYS.has(pathKey(path));
}

/** Whether `item` is a character sheet the cast reads: one under the play's Character Notes or Characters folder. */
export function isCastSheet(item: BinderItem): boolean {
  if (item.type !== "character") return false;
  const parts = item.path.split("/");
  return parts.length > 1 && isSheetFolder(parts[0]);
}

/**
 * Where a new sheet the Cast makes is filed: the play's Character Notes or
 * Characters folder, whichever its binder shows first at the top, under the
 * name it has on disk; Character Notes when it has neither.
 */
export function castFolder(binder: BinderItem[]): string {
  const folder = binder.find((item) => item.type === "folder" && isSheetFolder(item.path));
  return folder?.path ?? defaultDirFor("character");
}

/** Every cast sheet in a binder tree, in binder order. */
export function castSheets(items: BinderItem[], out: BinderItem[] = []): BinderItem[] {
  for (const item of items) {
    if (item.children) castSheets(item.children, out);
    else if (isCastSheet(item)) out.push(item);
  }
  return out;
}

/** The cast sheet for a cue name ("MARA"), or null when the play's folder of sheets has none. */
export function castSheetFor(binder: BinderItem[], name: string): BinderItem | null {
  const target = name.trim().toUpperCase();
  if (!target) return null;
  return (
    castSheets(binder).find((it) => titleFromFileName(it.path).trim().toUpperCase() === target) ??
    null
  );
}
