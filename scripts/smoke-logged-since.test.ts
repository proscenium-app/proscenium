// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "bun:test";
import { loggedSince } from "./smoke-checks.mjs";

// The real apps keep the newest 50 entries of the error log, on disk across a
// pass's tries (src-tauri/src/telemetry/errors.rs): a check's second try met a
// full log, and counting by its length read the code it waited for as nothing.
describe("loggedSince", () => {
  const full = Array.from({ length: 50 }, (_, i) => (i % 2 ? "E-SAVE" : "E-VAULT-READ"));

  test("what follows a log that had room", () => {
    expect(loggedSince(["E-SAVE"], ["E-SAVE", "E-SCRIPT-OPEN"])).toEqual(["E-SCRIPT-OPEN"]);
    expect(loggedSince([], ["E-SCRIPT-OPEN"])).toEqual(["E-SCRIPT-OPEN"]);
    expect(loggedSince(["E-SAVE"], ["E-SAVE"])).toEqual([]);
  });

  test("what a full log took as it dropped its oldest", () => {
    const now = [...full.slice(1), "E-SCRIPT-OPEN"];
    expect(now.length).toBe(full.length);
    expect(loggedSince(full, now)).toEqual(["E-SCRIPT-OPEN"]);
    expect(loggedSince(full, [...full.slice(3), "E-SCRIPT-OPEN", "E-SAVE-LOCKED"])).toEqual([
      "E-SCRIPT-OPEN",
      "E-SAVE-LOCKED",
    ]);
  });

  test("a code shown again within the minute adds to the last entry", () => {
    expect(loggedSince(["E-SCRIPT-OPEN"], ["E-SCRIPT-OPEN", "E-SCRIPT-OPEN"])).toEqual([
      "E-SCRIPT-OPEN",
    ]);
  });

  test("a log that kept nothing of before is all new", () => {
    expect(loggedSince(["E-SAVE"], ["E-SCRIPT-OPEN"])).toEqual(["E-SCRIPT-OPEN"]);
  });
});
