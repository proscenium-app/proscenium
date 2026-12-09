// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, test } from "bun:test";
import { foldedLabel, foldReplies, runsLong } from "./fold";

describe("foldReplies (docs/app/writing/comments.md#COMM-82)", () => {
  test("a conversation read whole draws every reply", () => {
    expect(foldReplies(5, true)).toEqual({ shown: [0, 1, 2, 3, 4], folded: 0 });
  });
  test("two replies or fewer never fold: folding one would save nothing", () => {
    expect(foldReplies(0, false)).toEqual({ shown: [], folded: 0 });
    expect(foldReplies(1, false)).toEqual({ shown: [0], folded: 0 });
    expect(foldReplies(2, false)).toEqual({ shown: [0, 1], folded: 0 });
  });
  test("from three, the last reply stands and the ones before it fold", () => {
    expect(foldReplies(3, false)).toEqual({ shown: [2], folded: 2 });
    expect(foldReplies(7, false)).toEqual({ shown: [6], folded: 6 });
  });
});

describe("runsLong (docs/app/writing/comments.md#COMM-83)", () => {
  test("three lines are a preview's whole, four run past it", () => {
    expect(runsLong(3 * 17.4, 17.4)).toBe(false);
    expect(runsLong(3 * 17.4 + 1, 17.4)).toBe(false);
    expect(runsLong(4 * 17.4, 17.4)).toBe(true);
  });
  test("an unmeasured line says nothing runs long", () => {
    expect(runsLong(400, 0)).toBe(false);
    expect(runsLong(400, Number.NaN)).toBe(false);
    expect(runsLong(Number.NaN, 17)).toBe(false);
  });
});

test("foldedLabel counts one reply and many", () => {
  expect(foldedLabel(1)).toBe("1 more reply");
  expect(foldedLabel(4)).toBe("4 more replies");
});
