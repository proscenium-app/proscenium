// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import {
  RELEASE_ENTRIES,
  atLaunch,
  compareMinor,
  entryProblems,
  minorOf,
  newestEntry,
  releaseOf,
  type Releases,
  type WhatsNewItem,
} from "./model";

const item = (place: WhatsNewItem["place"]): WhatsNewItem => ({
  lead: "Something",
  rest: "new to see.",
  place,
  say: "Here it is.",
});
const RELEASES: Releases = {
  "1.2": [item("export-type"), item("backdrop"), item("format-fit")],
  "1.4": [item("export-type"), item("backdrop"), item("running-time")],
};
const ONE: Releases = { "1.2": RELEASES["1.2"] };

/** The entries a release's build carries: its own and older ones, never a newer release's. */
const carriedBy = (version: string, releases: Releases): Releases =>
  Object.fromEntries(
    Object.entries(releases).filter(([m]) => compareMinor(m, minorOf(version) ?? "0.0") <= 0),
  );

/** Each launch in turn, carrying what the last one recorded, as settings.json does. */
function launches(versions: string[], releases: Releases = RELEASES) {
  let previous: string | null = null;
  let seen: string | null = null;
  return versions.map((version) => {
    const d = atLaunch({ version, previous, seen }, carriedBy(version, releases));
    if (d.record) seen = d.record;
    // Shown at once, as nothing stands in the way.
    if (d.due) seen = d.due;
    previous = version;
    return d.due;
  });
}

describe("What's New is due (docs/app/preferences-and-help/tutorials.md#TUT-13)", () => {
  it("reads a minor version out of a whole version", () => {
    expect(minorOf("1.2.0")).toBe("1.2");
    expect(minorOf("1.2.13")).toBe("1.2");
    expect(minorOf("1.2.0-beta.1")).toBe("1.2");
    expect(minorOf("1.2.0-alpha.57")).toBe("1.2");
    expect(minorOf("garbage")).toBeNull();
    expect(minorOf(null)).toBeNull();
    expect(compareMinor("1.9", "1.10")).toBeLessThan(0);
    expect(compareMinor("2.0", "1.10")).toBeGreaterThan(0);
  });

  it("shows once after an update that changes the minor version", () => {
    expect(launches(["1.1.2", "1.2.0", "1.2.0", "1.2.0"])).toEqual([null, "1.2", null, null]);
  });

  it("never shows on a first install, nor at that version's later launches", () => {
    expect(launches(["1.2.0", "1.2.0"])).toEqual([null, null]);
    const first = atLaunch({ version: "1.2.0", previous: null, seen: null }, ONE);
    expect(first).toEqual({ due: null, record: "1.2" });
  });

  it("never shows after a patch", () => {
    expect(launches(["1.2.0", "1.2.1", "1.2.2"])).toEqual([null, null, null]);
    expect(launches(["1.1.2", "1.2.0", "1.2.1"])).toEqual([null, "1.2", null]);
  });

  it("shows a beta's once, and not again when the release comes", () => {
    expect(launches(["1.1.2", "1.2.0-beta.1", "1.2.0-beta.2", "1.2.0"])).toEqual([
      null,
      "1.2",
      null,
      null,
    ]);
  });

  it("shows the newest after a writer skipped a release, and nothing for one with no entry", () => {
    expect(launches(["1.1.2", "1.4.0"])).toEqual([null, "1.4"]);
    expect(launches(["1.1.2", "1.3.0", "1.4.0"])).toEqual([null, null, "1.4"]);
  });

  it("takes a build of main before its beta as the release whose entry it carries", () => {
    // main says 1.1.3 until 1.2.0's beta is cut, and carries 1.2's entry.
    expect(releaseOf("1.1.3", ONE)).toBe("1.2");
    expect(releaseOf("1.2.0", ONE)).toBe("1.2");
    expect(releaseOf("1.3.0", ONE)).toBe("1.3");
    const only12 = ONE;
    expect(launches(["1.1.3", "1.1.3"], only12)).toEqual([null, null]);
    expect(atLaunch({ version: "1.1.3", previous: "1.1.3", seen: "1.1" }, only12).due).toBe("1.2");
    expect(newestEntry("1.1.3", only12)).toBe("1.2");
    // Launched again with its settings gone, as a test machine's are: no update.
    expect(atLaunch({ version: "1.1.3", previous: "1.1.3", seen: null }, only12)).toEqual({
      due: null,
      record: "1.2",
    });
  });

  it("never shows going back to an older version", () => {
    expect(launches(["1.4.0", "1.2.0"])).toEqual([null, null]);
  });

  it("stays due when a launch could not show it, and the version that ran last moves on", () => {
    const first = atLaunch({ version: "1.2.0", previous: "1.1.2", seen: null }, ONE);
    expect(first).toEqual({ due: "1.2", record: "1.1" });
    // Not shown: the writer began typing. Next launch, 1.2.0 ran last.
    const second = atLaunch({ version: "1.2.0", previous: "1.2.0", seen: "1.1" }, ONE);
    expect(second).toEqual({ due: "1.2", record: null });
    const after = atLaunch({ version: "1.2.0", previous: "1.2.0", seen: "1.2" }, ONE);
    expect(after).toEqual({ due: null, record: null });
  });

  it("writes what it has seen only when nothing is written yet", () => {
    expect(atLaunch({ version: "1.2.0", previous: "1.2.0", seen: "1.2" }, ONE).record).toBe(null);
    expect(atLaunch({ version: "nonsense", previous: null, seen: null }, ONE)).toEqual({
      due: null,
      record: null,
    });
  });
});

describe("Help › What's New in Proscenium (docs/app/preferences-and-help/tutorials.md#TUT-15)", () => {
  it("opens this version's entry, or the newest one before it", () => {
    expect(newestEntry("1.2.0", ONE)).toBe("1.2");
    expect(newestEntry("1.3.1", ONE)).toBe("1.2");
    expect(newestEntry("1.4.0-beta.2", RELEASES)).toBe("1.4");
    expect(newestEntry("nonsense", RELEASES)).toBeNull();
  });
});

describe("the entries the build carries (docs/app/preferences-and-help/tutorials.md#TUT-14)", () => {
  it("are three to five short lines, each with a known place, none twice", () => {
    for (const [minor, items] of Object.entries(RELEASE_ENTRIES))
      expect({ minor, problems: entryProblems(minor, items) }).toEqual({ minor, problems: [] });
  });

  it("include 1.2's", () => {
    expect(RELEASE_ENTRIES["1.2"]?.length ?? 0).toBeGreaterThan(0);
  });

  it("refuse an entry out of shape", () => {
    expect(entryProblems("1.2", [item("backdrop")])).toEqual(["1.2 has 1 items, not 3 to 5"]);
    const long = {
      ...item("backdrop"),
      rest: "and a great many more words than any one line on this sheet can ever hold",
    };
    expect(entryProblems("1.2", [long, item("export-type"), item("format-fit")])[0]).toMatch(
      /words, over 14/,
    );
    expect(entryProblems("1.2", [item("backdrop"), item("backdrop"), item("format-fit")])).toEqual([
      '"backdrop" is shown twice',
    ]);
    expect(
      entryProblems("1.2", [
        { ...item("backdrop"), place: "nowhere" as WhatsNewItem["place"] },
        item("export-type"),
        item("format-fit"),
      ]),
    ).toEqual(['"nowhere" is not a place']);
  });
});
