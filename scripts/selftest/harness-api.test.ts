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
import { ACTS, actRunsIn, smokeChecks } from "../smoke-checks.mjs";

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
  // `page.screenshot` is the page's, not a locator's: the test below holds it.
  const called = LOCATOR_METHODS.filter((name) =>
    new RegExp(`(?<!\\bpage)\\.${name}\\(`).test(checks),
  );
  const missing = called.filter(
    (name) => !new RegExp(`^\\s+(async\\s+)?${name}\\(`, "m").test(body),
  );
  expect(called).toContain("scrollIntoViewIfNeeded");
  expect(missing).toEqual([]);
});

/**
 * The harness's page takes no screenshot: its captures of the real window are
 * the run's evidence, never handed back to a check. A check that reads the
 * page's painted pixels from one (the gap between two sheets is the desk's
 * colour) is in an act whose `engines` leave the native self-test out, with
 * `elsewhere` saying why.
 */
test("a check that reads a screenshot is in no act the real app's harness runs", () => {
  const checks = smokeChecks({ audit: async () => {}, hold: async () => {} });
  const shooting = checks
    // readGap is smoke-checks.mjs's screenshot of the gap between two sheets.
    .filter((check: { run: () => unknown }) =>
      /\bpage\.screenshot\(|\breadGap\(/.test(String(check.run)),
    )
    .map((check: { name: string }) => check.name);
  const native = shooting.filter((name: string) =>
    ACTS.some((act) => act.checks.includes(name) && actRunsIn(act, "native")),
  );
  expect(shooting.length).toBeGreaterThan(1);
  expect(native).toEqual([]);
});

/**
 * So too the page: a check in an act the real app runs calls only page
 * methods its harness has, and asks its window for a colour scheme alone. A
 * check that read every surface by day and at night through `emulateMedia`
 * passed in Chromium and WebKit and failed in the real app after it landed,
 * when the harness had no such method.
 */
test("every page method a check in the real app's acts calls is one its harness has", () => {
  const harness = read("./harness.mjs");
  const start = harness.indexOf("const page = {");
  const body = harness.slice(start, harness.indexOf("\n};\n", start));
  const checks = smokeChecks({ audit: async () => {}, hold: async () => {} });
  const native = checks.filter((check: { name: string }) =>
    ACTS.some((act) => act.checks.includes(check.name) && actRunsIn(act, "native")),
  );
  const missing = new Set<string>();
  for (const check of native as { name: string; run: () => unknown }[]) {
    const run = String(check.run);
    for (const [, name] of run.matchAll(/\bpage\.(\w+)\(/g))
      if (!new RegExp(`^  (async\\s+)?${name}(\\(|:)`, "m").test(body))
        missing.add(`${check.name}: page.${name}`);
    if (/\bpage\.emulateMedia\(\{(?!\s*colorScheme\b[^,}]*\})/.test(run))
      missing.add(`${check.name}: page.emulateMedia with more than a colour scheme`);
  }
  expect(start).toBeGreaterThan(-1);
  expect(native.length).toBeGreaterThan(100);
  expect([...missing]).toEqual([]);
});

/**
 * A native press or drag reached the page when the page heard its button let
 * go. A handle that takes the pointer (a page's block grip, a text box's side)
 * prevents its `pointerdown`, and by the Pointer Events spec the press then
 * sends no mouse events at all: the page hears `pointerup` and never
 * `mouseup`, in WebKit and Chromium alike. A harness that waited for `mouseup`
 * alone failed the drag of a text box's side in the real app, after the drag
 * had narrowed the box.
 */
test("the real app's harness hears a native release by its pointerup as well as its mouseup", () => {
  const harness = read("./harness.mjs");
  const start = harness.indexOf("function clickSeen(");
  const body = harness.slice(start, harness.indexOf("\n}\n", start));
  expect(start).toBeGreaterThan(-1);
  expect(body).toContain('window.addEventListener("pointerup", onUp, true)');
  expect(body).toContain('window.addEventListener("mouseup", onUp, true)');
});
