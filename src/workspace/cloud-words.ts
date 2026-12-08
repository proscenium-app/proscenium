// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What the app says about files still in the cloud: a play the system sent to
 * iCloud Drive or OneDrive to save space, or one not brought down yet
 * (docs/app/keeping-work/storage-and-file-format.md#STOR-209 to
 * docs/app/keeping-work/storage-and-file-format.md#STOR-212).
 *
 * A writer meets it as a wait, never as an error: nothing is wrong with the
 * play, it is somewhere else for a moment, and the app is bringing it back.
 */
import type { CloudState } from "./cloud-download";

/**
 * A read refused because its file is still coming down from the cloud, in the
 * vault's own words (docs/engineering/cross-platform.md#PLAT-31): the read
 * waited as long as it may, and the file is still on its way.
 */
export function isStillDownloading(error: unknown): boolean {
  return /has not finished downloading/i.test(String(error));
}

/** A play on the Plays screen, as far as its files' whereabouts go. */
export interface PlaceOfPlay {
  dir: string;
  /** Its play file is in the cloud, so it was listed without being read. */
  away?: boolean;
}

/** Whether `path` (folder-relative) belongs to the play in folder `dir`. */
const inPlay = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);

/**
 * The plays with a file still coming down: named by a Mac's or a PC's passes,
 * or listed without being read because their play file is away.
 */
export function playsComingDown(
  plays: readonly PlaceOfPlay[],
  pending: readonly string[],
): Set<string> {
  return new Set(
    plays.filter((p) => p.away || pending.some((path) => inPlay(path, p.dir))).map((p) => p.dir),
  );
}

/** How far the plays coming down in this wait have come. */
export interface PlaysCount {
  /** Plays with a file named since the wait began. */
  total: number;
  /** Of those, the ones with nothing left to come. */
  down: number;
  /** The one play's title, when only one is coming. */
  only: string | null;
}

/** The plays touched by this wait, and how many of them are down. */
export function countPlaysDown(
  plays: readonly (PlaceOfPlay & { title: string })[],
  state: Pick<CloudState, "pending" | "seen">,
): PlaysCount {
  const touched = plays.filter((p) => p.away || state.seen.some((path) => inPlay(path, p.dir)));
  const still = playsComingDown(touched, state.pending);
  return {
    total: touched.length,
    down: touched.filter((p) => !still.has(p.dir)).length,
    only: touched.length === 1 ? touched[0].title : null,
  };
}

/**
 * What the Plays screen says while a Mac's or a PC's passes bring plays down
 * (docs/app/keeping-work/storage-and-file-format.md#STOR-209): which, and how
 * far, and once it has been a while, that a computer offline brings them down
 * when it is back. `where` is the sync service's name, `machine` the
 * computer's ("Mac", "PC").
 */
export function comingDownSentence(
  count: PlaysCount,
  slow: boolean,
  where: string,
  machine: string,
): string | null {
  if (count.total === 0) return null;
  if (count.only !== null) {
    return slow
      ? `Still downloading “${count.only}” from ${where}. If this ${machine} is offline, it comes down once it’s back online.`
      : `Downloading “${count.only}” from ${where}…`;
  }
  const done = count.down > 0 ? ` ${count.down} of ${count.total} done.` : "";
  return slow
    ? `Still downloading ${count.total} plays from ${where}.${done} If this ${machine} is offline, they come down once it’s back online.`
    : `Downloading ${count.total} plays from ${where}…${done}`;
}

/** What a mark on something not on this computer yet says to a screen reader and in its tooltip. */
export function comingDownLabel(where: string): string {
  return `Downloading from ${where}`;
}

/**
 * Where the writer can keep every play on this computer, when their sync
 * service lets them (docs/app/keeping-work/storage-and-file-format.md#STOR-212).
 * No app may do it for them on a Mac (Finder's Keep Downloaded is Finder's
 * alone), and on a PC what the disk holds is the writer's choice.
 */
export function keepDownloadedHint(where: "finder" | "explorer" | null | undefined): string | null {
  if (where === "finder")
    return "To keep every play on this Mac, choose Keep Downloaded for your Plays folder in Finder.";
  if (where === "explorer")
    return "To keep every play on this PC, choose “Always keep on this device” for your Plays folder in File Explorer.";
  return null;
}
