// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "bun:test";
import { insetFindings } from "./smoke-checks.mjs";

// Every audit measures each open sheet's text against the sheet's inset
// (docs/engineering/design-system.md#UI-76): a sheet whose text ran to its
// sides passed every other check, since nothing measured where it stood.
describe("insetFindings", () => {
  test("a sheet with nothing too near its sides says nothing", () => {
    expect(insetFindings([], "a surface")).toEqual([]);
  });

  test("one finding a sheet, its nearest first, six at most", () => {
    const near = Array.from({ length: 8 }, (_, i) => ({
      what: `"line ${i}"`,
      side: i % 2 ? "right" : "left",
      gap: 8 - i,
      want: 24,
    }));
    const [one, ...rest] = insetFindings([{ sheet: "Running Time", near }], "the account");
    expect(rest).toEqual([]);
    expect(one).toStartWith(
      "the account · Running Time: 8 pieces of text nearer the sheet's side than its inset",
    );
    expect(one).toContain("docs/engineering/design-system.md#UI-76");
    const lines = one
      .split("\n")
      .slice(1)
      .map((l) => l.trim());
    expect(lines).toEqual([
      '"line 7" 1px from the right, inset 24px',
      '"line 6" 2px from the left, inset 24px',
      '"line 5" 3px from the right, inset 24px',
      '"line 4" 4px from the left, inset 24px',
      '"line 3" 5px from the right, inset 24px',
      '"line 2" 6px from the left, inset 24px',
    ]);
  });

  test("one piece is one piece", () => {
    const [one] = insetFindings(
      [{ sheet: "Delete", near: [{ what: '"Cancel"', side: "left", gap: 0, want: 18 }] }],
      "an alert",
    );
    expect(one).toStartWith("an alert · Delete: 1 piece of text nearer");
  });
});
