// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What's New: when it is due, and what it says
 * (docs/app/preferences-and-help/tutorials.md#TUT-13, docs/app/preferences-and-help/tutorials.md#TUT-14).
 *
 * Pure, so the rule is tested without a window. A release's words live in
 * `releases.json`, which the build carries: one entry per minor version,
 * three to five lines, each naming the place its Show Me opens.
 *
 * **Due** means: this build's minor version has an entry, and this copy has
 * not seen it. What a copy has seen is `whatsNewSeen` in settings.json. Before
 * a launch has ever written it, it is the minor version that ran before this
 * launch (`previousVersion`, from the app), and on a first launch, when
 * nothing ran before, the minor version running now, so a first install never
 * sees What's New: a new writer gets the welcome and the tutorials. A patch
 * keeps the minor version, so it never makes What's New due again, and the
 * same build launched again is never an update.
 *
 * **The release a build is at** is its own minor version, or the newest entry
 * it carries when that is newer. A release's builds carry no entry newer than
 * themselves, so for them it is their own; a build of `main` between releases
 * still says the last release's version until its beta is cut, while it
 * carries the coming release's entry, and is at that one.
 */
import RELEASES from "./releases.json";

/** A place a Show Me can open, and the control it points at there (places.ts). */
export type PlaceId = "export-type" | "text-box" | "running-time" | "backdrop" | "format-fit";
export const PLACE_IDS: readonly PlaceId[] = [
  "export-type",
  "text-box",
  "running-time",
  "backdrop",
  "format-fit",
];

export interface WhatsNewItem {
  /** The bold start of the line: what it is. */
  lead: string;
  /** The rest of the line. */
  rest: string;
  /** Where Show Me goes. */
  place: PlaceId;
  /** The one sentence the pointer says at the control. */
  say: string;
}

export type Releases = Readonly<Record<string, readonly WhatsNewItem[]>>;

export const RELEASE_ENTRIES: Releases = RELEASES as Releases;

/** The most items, and the most words in a line (lead and rest together) or in what the pointer says. */
export const MOST_ITEMS = 5;
export const LEAST_ITEMS = 3;
export const LINE_WORDS = 14;
export const SAY_WORDS = 24;

/** "1.2" of "1.2.0", "1.2.3" or "1.2.0-beta.1"; null for what is not a version. */
export function minorOf(version: string | null | undefined): string | null {
  const m = /^(\d{1,4})\.(\d{1,4})\.\d{1,6}(?:-[0-9A-Za-z.]+)?$/.exec(version ?? "");
  return m ? `${Number(m[1])}.${Number(m[2])}` : null;
}

/** Negative when `a` is the older minor version, zero when the same. */
export function compareMinor(a: string, b: string): number {
  const [am, an] = a.split(".").map(Number);
  const [bm, bn] = b.split(".").map(Number);
  return am !== bm ? am - bm : an - bn;
}

/** The minor versions with an entry, oldest first. */
function carried(releases: Releases): string[] {
  return Object.keys(releases)
    .filter((m) => (releases[m]?.length ?? 0) > 0)
    .sort(compareMinor);
}

/** The release a build is at: its own minor version, or the newest entry it carries if newer. */
export function releaseOf(version: string, releases: Releases = RELEASE_ENTRIES): string | null {
  const own = minorOf(version);
  if (!own) return null;
  const all = carried(releases);
  const newest = all[all.length - 1];
  return newest && compareMinor(newest, own) > 0 ? newest : own;
}

export interface LaunchFacts {
  /** This build's whole version. */
  version: string;
  /** The version that ran before this launch; null on a first launch. */
  previous: string | null;
  /** `whatsNewSeen` as settings.json holds it; null when never written. */
  seen: string | null;
}

export interface LaunchDecision {
  /** The minor version whose What's New to show at this launch, or null. */
  due: string | null;
  /** What to write to `whatsNewSeen` now, or null to write nothing. */
  record: string | null;
}

/**
 * At launch: what is due, and what to record so the answer holds at the next
 * launch too. A due What's New that waits (the writer began typing first)
 * stays due: the seen version is recorded before the version that ran last
 * moves on to this one.
 */
export function atLaunch(facts: LaunchFacts, releases: Releases = RELEASE_ENTRIES): LaunchDecision {
  const now = releaseOf(facts.version, releases);
  if (!now) return { due: null, record: null };
  // The same build launched again is no update, whatever its version says:
  // a build of main says the last release's version while it is at the next.
  const before = facts.previous === facts.version ? now : minorOf(facts.previous);
  const seen = facts.seen ?? before ?? now;
  const record = facts.seen === null ? seen : null;
  const due = (releases[now]?.length ?? 0) > 0 && compareMinor(seen, now) < 0 ? now : null;
  return { due, record };
}

/**
 * Help's What's New: this build's minor version's entry, or the newest one
 * before it when this one has none. Null when the build carries none at all.
 */
export function newestEntry(version: string, releases: Releases = RELEASE_ENTRIES): string | null {
  const now = releaseOf(version, releases);
  if (!now) return null;
  const upTo = carried(releases).filter((m) => compareMinor(m, now) <= 0);
  return upTo[upTo.length - 1] ?? null;
}

/** The number of words in a line, as a reader counts them. */
export function wordsIn(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * What is wrong with an entry, or an empty list: three to five items, a
 * known place each and no place twice, a short line and a short sentence.
 */
export function entryProblems(minor: string, items: readonly WhatsNewItem[]): string[] {
  const problems: string[] = [];
  if (!/^\d{1,4}\.\d{1,4}$/.test(minor)) problems.push(`"${minor}" is not a minor version`);
  if (items.length < LEAST_ITEMS || items.length > MOST_ITEMS)
    problems.push(`${minor} has ${items.length} items, not ${LEAST_ITEMS} to ${MOST_ITEMS}`);
  const places = new Set<string>();
  for (const item of items) {
    if (!PLACE_IDS.includes(item.place)) problems.push(`"${item.place}" is not a place`);
    if (places.has(item.place)) problems.push(`"${item.place}" is shown twice`);
    places.add(item.place);
    if (!item.lead.trim() || !item.rest.trim() || !item.say.trim())
      problems.push(`an item of ${minor} has an empty part`);
    const line = wordsIn(`${item.lead} ${item.rest}`);
    if (line > LINE_WORDS) problems.push(`"${item.lead}" is ${line} words, over ${LINE_WORDS}`);
    const say = wordsIn(item.say);
    if (say > SAY_WORDS)
      problems.push(`what "${item.lead}" says is ${say} words, over ${SAY_WORDS}`);
  }
  return problems;
}
