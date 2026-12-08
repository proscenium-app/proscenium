// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { toolbarFold, wideBarNeeds } from "./use-media";

describe("the toolbar's fold", () => {
  it("is wide on a pointer at every width from 820 while it has room", () => {
    for (const width of [820, 1000, 1280, 2560]) expect(toolbarFold(false, width)).toBe("wide");
  });

  it("folds on any pointer when the wide bar is too cramped for its window, and is never compact for it", () => {
    for (const finger of [true, false]) {
      expect(toolbarFold(finger, 820, true)).toBe("folded");
      expect(toolbarFold(finger, 1100, true)).toBe("folded");
      expect(toolbarFold(finger, 600, true)).toBe("compact");
    }
  });

  it("folds on a finger in an iPad's portrait window, and not in its landscape one", () => {
    expect(toolbarFold(true, 820)).toBe("folded");
    expect(toolbarFold(true, 999)).toBe("folded");
    expect(toolbarFold(true, 1000)).toBe("wide");
    expect(toolbarFold(true, 1180)).toBe("wide");
  });

  it("is compact in a third of a Split View and a small Stage Manager window, on any pointer", () => {
    for (const finger of [true, false]) {
      expect(toolbarFold(finger, 320)).toBe("compact");
      expect(toolbarFold(finger, 600)).toBe("compact");
      expect(toolbarFold(finger, 699)).toBe("compact");
    }
    expect(toolbarFold(false, 700)).toBe("wide");
    expect(toolbarFold(true, 700)).toBe("folded");
  });
});

describe("the width the wide bar needs", () => {
  // A bar like a Mac window's: 28 of padding and 48 of gaps, a switcher of
  // 380, a left side of 70 for the window's buttons and 194 of controls and
  // title, and a right side with the changes switch.
  const mac = { frame: 76, centre: 380, left: 264, right: 420 };

  it("gives the left what it holds beside all of the right, when the right holds more", () => {
    expect(wideBarNeeds(mac)).toBe(76 + 380 + 264 + 420);
  });

  it("gives each side what the left holds, when the left holds more", () => {
    expect(wideBarNeeds({ ...mac, right: 120 })).toBe(76 + 380 + 2 * 264);
  });

  it("is more than the narrowest Mac window while the changes switch is shown, and less without it", () => {
    expect(wideBarNeeds(mac)).toBeGreaterThan(820);
    expect(wideBarNeeds({ frame: 76, centre: 380, left: 180, right: 255 })).toBeLessThanOrEqual(
      900,
    );
  });
});
