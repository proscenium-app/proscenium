// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { modifiedInFull, modifiedLabel, sameStatus, statusChoices } from "./plays-ledger";

const LIST = ["Idea", "Drafting", "Submitted"] as const;

describe("a play's status in its row's menu (docs/app/organizing/workspace-model.md#WORK-105)", () => {
  it("offers No Status, then the list in its order", () => {
    expect(statusChoices(LIST)).toEqual({
      values: ["", "Idea", "Drafting", "Submitted"],
      shown: "",
    });
  });

  it("shows a listed status as listed", () => {
    expect(statusChoices(LIST, "Drafting").shown).toBe("Drafting");
  });

  it("shows a play's word that differs only in case in the list's spelling, and offers nothing more", () => {
    // A play made before the shipped words were capitalized says "drafting".
    const { values, shown } = statusChoices(LIST, "drafting");
    expect(shown).toBe("Drafting");
    expect(values).toEqual(["", "Idea", "Drafting", "Submitted"]);
  });

  it("keeps a word the list does not have, offered last, as the play spells it", () => {
    const { values, shown } = statusChoices(LIST, "in rehearsal");
    expect(shown).toBe("in rehearsal");
    expect(values).toEqual(["", "Idea", "Drafting", "Submitted", "in rehearsal"]);
  });

  it("follows a writer's own lowercase list", () => {
    expect(statusChoices(["idea", "drafting"], "Drafting").shown).toBe("drafting");
  });

  it("offers a play's word even when the list is empty", () => {
    expect(statusChoices([], "Idea")).toEqual({ values: ["", "Idea"], shown: "Idea" });
  });

  it("holds two words one status when they differ only in case", () => {
    expect(sameStatus("Workshop", "workshop")).toBe(true);
    expect(sameStatus("Workshop", "Workshopped")).toBe(false);
  });
});

describe("Modified, as briefly as is exact (docs/app/organizing/workspace-model.md#WORK-107)", () => {
  // Local times, as the row reads them.
  const now = new Date(2026, 11, 5, 15, 30);
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  it("says Today and the time for today", () => {
    const d = new Date(2026, 11, 5, 9, 4);
    expect(modifiedLabel(d.toISOString(), now)).toBe(`Today, ${time(d)}`);
  });

  it("says Yesterday and the time for yesterday, even across a month", () => {
    const d = new Date(2026, 11, 4, 23, 59);
    expect(modifiedLabel(d.toISOString(), now)).toBe(`Yesterday, ${time(d)}`);
    const first = new Date(2026, 11, 1, 8, 0);
    const lastOfNov = new Date(2026, 10, 30, 22, 0);
    expect(modifiedLabel(lastOfNov.toISOString(), first)).toBe(`Yesterday, ${time(lastOfNov)}`);
  });

  it("says the month and day before that, with no time and no year this year", () => {
    const d = new Date(2026, 5, 18, 17, 10);
    const label = modifiedLabel(d.toISOString(), now);
    expect(label).toBe(d.toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(label).not.toContain("2026");
    expect(label).not.toContain(":");
  });

  it("adds the year for another year", () => {
    const d = new Date(2025, 11, 20, 12, 0);
    expect(modifiedLabel(d.toISOString(), now)).toContain("2025");
  });

  it("says a dash when nothing says when", () => {
    expect(modifiedLabel(undefined, now)).toBe("—");
    expect(modifiedLabel("not a date", now)).toBe("—");
  });

  it("gives the full date and time for the pointer's rest", () => {
    const d = new Date(2026, 5, 18, 17, 10);
    const full = modifiedInFull(d.toISOString());
    expect(full).toContain("2026");
    expect(full).toContain(time(d));
    expect(modifiedInFull(undefined)).toBeUndefined();
    expect(modifiedInFull("garbage")).toBeUndefined();
  });
});
