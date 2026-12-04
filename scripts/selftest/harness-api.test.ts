// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The native self-test runs smoke's checks inside the real app through its
 * own stand-in for Playwright's page and locator (harness.mjs). A check that
 * calls a Playwright method the stand-in lacks passes in Chromium and WebKit
 * and fails only in the real app, after it has landed: a locator's
 * `scrollIntoViewIfNeeded` did, and the next check timed out waiting behind it.
 * So every locator method of Playwright's that a check calls is one the
 * harness has.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/**
 * Playwright's Locator methods, by names no other object in a check answers
 * to: not `blur` (an element's too) or `check` (the font set's), and not
 * `tap`, which only the iPad acts call, and those run in Chromium and WebKit
 * alone.
 */
const LOCATOR_METHODS = [
  "allInnerTexts",
  "allTextContents",
  "ariaSnapshot",
  "boundingBox",
  "clear",
  "dblclick",
  "dispatchEvent",
  "dragTo",
  "evaluateAll",
  "getByLabel",
  "getByRole",
  "getByText",
  "getAttribute",
  "hover",
  "innerHTML",
  "innerText",
  "inputValue",
  "isChecked",
  "isDisabled",
  "isEditable",
  "isEnabled",
  "isHidden",
  "isVisible",
  "pressSequentially",
  "screenshot",
  "scrollIntoViewIfNeeded",
  "selectOption",
  "selectText",
  "setChecked",
  "setInputFiles",
  "textContent",
  "uncheck",
  "waitFor",
];

test("every Playwright locator method a smoke check calls is one the real app's harness has", () => {
  const checks = read("../smoke-checks.mjs");
  const harness = read("./harness.mjs");
  const locator = harness.slice(harness.indexOf("class Locator {"));
  const body = locator.slice(0, locator.indexOf("\n}\n"));
  const called = LOCATOR_METHODS.filter((name) => new RegExp(`\\.${name}\\(`).test(checks));
  const missing = called.filter(
    (name) => !new RegExp(`^\\s+(async\\s+)?${name}\\(`, "m").test(body),
  );
  expect(called).toContain("scrollIntoViewIfNeeded");
  expect(missing).toEqual([]);
});
