// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, test } from "bun:test";
import { helpOpens, step, whereWords } from "./tour";

describe("What's New's tour (docs/app/preferences-and-help/tutorials.md#TUT-18)", () => {
  test("a step moves one line, and stops at either end", () => {
    expect(step({ minor: "1.2", index: 1 }, 1, 5)).toEqual({ minor: "1.2", index: 2 });
    expect(step({ minor: "1.2", index: 1 }, -1, 5)).toEqual({ minor: "1.2", index: 0 });
    expect(step({ minor: "1.2", index: 0 }, -1, 5)).toBeNull();
    expect(step({ minor: "1.2", index: 4 }, 1, 5)).toBeNull();
  });

  test("Help opens the list while the tour is up", () => {
    const at = { minor: "1.2", index: 2 };
    expect(helpOpens("1.2", at, null, 5)).toEqual({ list: "1.2" });
    expect(helpOpens("1.2", at, { minor: "1.2", index: 3 }, 5)).toEqual({ list: "1.2" });
  });

  test("Help picks the tour up at the line it was closed at", () => {
    expect(helpOpens("1.2", null, { minor: "1.2", index: 3 }, 5)).toEqual({
      line: { minor: "1.2", index: 3 },
    });
  });

  test("with nothing left open, or another release's line, Help opens the list", () => {
    expect(helpOpens("1.2", null, null, 5)).toEqual({ list: "1.2" });
    expect(helpOpens("1.3", null, { minor: "1.2", index: 1 }, 4)).toEqual({ list: "1.3" });
    expect(helpOpens("1.2", null, { minor: "1.2", index: 7 }, 5)).toEqual({ list: "1.2" });
  });

  test("the bar's words say the line and how many", () => {
    expect(whereWords({ minor: "1.2", index: 1 }, 5, "Text boxes")).toBe(
      "What’s New, 2 of 5: Text boxes.",
    );
  });
});
