// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, test } from "bun:test";
import {
  comingDownSentence,
  countPlaysDown,
  isStillDownloading,
  keepDownloadedHint,
  playsComingDown,
} from "./cloud-words";

const plays = [
  { dir: "Trifles", title: "Trifles" },
  { dir: "Hay Fever", title: "Hay Fever" },
  { dir: "Hay Fever 2", title: "Hay Fever 2" },
  { dir: "The Lighthouse", title: "The Lighthouse", away: true },
];

describe("what the app says about plays still in the cloud", () => {
  test("a read the vault gave up on is a wait, in its own words on every system", () => {
    expect(isStillDownloading("This file is in iCloud and has not finished downloading yet.")).toBe(
      true,
    );
    expect(
      isStillDownloading(
        new Error("Act One.fountain is in iCloud and has not finished downloading yet"),
      ),
    ).toBe(true);
    expect(isStillDownloading("No such file or directory (os error 2)")).toBe(false);
  });

  test("a play is coming down when a file inside it is named, or its play file is away", () => {
    const coming = playsComingDown(plays, ["Hay Fever/Act One.fountain", "notes.md"]);
    // "Hay Fever 2" only shares a prefix with "Hay Fever": it is not inside it.
    expect([...coming].sort()).toEqual(["Hay Fever", "The Lighthouse"]);
  });

  test("the count is of plays, from every file named since the wait began", () => {
    const count = countPlaysDown(plays, {
      seen: ["Hay Fever/Act One.fountain", "Trifles/Trifles.proscenium"],
      pending: ["Hay Fever/Act One.fountain"],
    });
    expect(count).toEqual({ total: 3, down: 1, only: null });
    expect(comingDownSentence(count, false, "iCloud Drive", "Mac")).toBe(
      "Downloading 3 plays from iCloud Drive… 1 of 3 done.",
    );
    expect(comingDownSentence(count, true, "OneDrive", "PC")).toBe(
      "Still downloading 3 plays from OneDrive. 1 of 3 done. If this PC is offline, they come down once it’s back online.",
    );
  });

  test("one play coming down is named", () => {
    const count = countPlaysDown(plays.slice(0, 3), {
      seen: ["Trifles/Act One.fountain"],
      pending: ["Trifles/Act One.fountain"],
    });
    expect(count).toEqual({ total: 1, down: 0, only: "Trifles" });
    expect(comingDownSentence(count, false, "iCloud Drive", "Mac")).toBe(
      "Downloading “Trifles” from iCloud Drive…",
    );
  });

  test("nothing coming down says nothing", () => {
    const count = countPlaysDown(plays.slice(0, 3), { seen: [], pending: [] });
    expect(comingDownSentence(count, false, "iCloud Drive", "Mac")).toBeNull();
  });

  test("the way to keep plays on this computer is said only where there is one", () => {
    expect(keepDownloadedHint("finder")).toContain("Keep Downloaded");
    expect(keepDownloadedHint("explorer")).toContain("Always keep on this device");
    expect(keepDownloadedHint(null)).toBeNull();
    expect(keepDownloadedHint(undefined)).toBeNull();
  });
});
