// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The bench's reading of the host's power settings: what another process
 * holds off for a while is not a setting changed during a run.
 */
import { describe, expect, test } from "bun:test";
import { powerSettings } from "./bench.mjs";

const pmset = (sleep: string) =>
  [
    "System-wide power settings:",
    "Currently in use:",
    " standby              0",
    ` sleep                ${sleep}`,
    " displaysleep         10",
    "",
  ].join("\n");

describe("powerSettings", () => {
  test("the note beside a setting is not the setting", () => {
    expect(powerSettings(pmset("0 (sleep prevented by Claude)"))).toBe(powerSettings(pmset("0")));
  });

  test("a note pmset cut off before its close is dropped too", () => {
    const long = `0 (sleep prevented by ${Array(40).fill("appstoreagent").join(", ")}, appstore`;
    expect(powerSettings(pmset(long))).toBe(powerSettings(pmset("0")));
  });

  test("a setting that really moved still reads as moved", () => {
    expect(powerSettings(pmset("1"))).not.toBe(powerSettings(pmset("0")));
    expect(powerSettings(pmset("1 (sleep prevented by Claude"))).not.toBe(
      powerSettings(pmset("0")),
    );
  });
});
