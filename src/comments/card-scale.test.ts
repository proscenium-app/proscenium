// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { cardScale } from "./stack";

// docs/app/writing/comments.md#COMM-80
describe("cardScale", () => {
  it("is the page's zoom once the page is zoomed in", () => {
    expect(cardScale(1.5)).toBe(1.5);
    expect(cardScale(4)).toBe(4);
  });
  it("keeps the chrome size at 100% and below", () => {
    expect(cardScale(1)).toBe(1);
    expect(cardScale(0.75)).toBe(1);
    expect(cardScale(0.25)).toBe(1);
  });
  it("keeps the chrome size for a zoom that is not a number", () => {
    expect(cardScale(Number.NaN)).toBe(1);
    expect(cardScale(Number.POSITIVE_INFINITY)).toBe(1);
  });
});
