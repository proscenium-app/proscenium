// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { openSettings, takeSettingsSpot } from "./settings-open";

describe("a link to a place in Settings (docs/app/organizing/workspace-model.md#WORK-105)", () => {
  it("is taken once, by the place it names", () => {
    openSettings("general", "play-statuses");
    expect(takeSettingsSpot("play-statuses")).toBe(true);
    // Spent: the next open of General starts at its top again.
    expect(takeSettingsSpot("play-statuses")).toBe(false);
  });

  it("is forgotten by the next open that names no place", () => {
    openSettings("general", "play-statuses");
    openSettings("general");
    expect(takeSettingsSpot("play-statuses")).toBe(false);
  });
});
