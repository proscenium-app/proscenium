// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { pcPress } from "./smoke-webview2.mjs";

const MODIFIERS = new Set(["Control", "Meta", "Alt", "Shift"]);
const KEY =
  /^(?:[a-z0-9[\]\\/;,.=`'-]|Key[A-Z]|Digit\d|Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown|Enter|Escape|Tab|Backspace|Delete|Space|F\d{1,2})$/;

/** Whether a string is a key press as Playwright writes one, and not words. */
function isPress(combo: string): boolean {
  const parts = combo.replace(/^PC:/, "").split("+");
  const key = parts.pop() ?? "";
  return KEY.test(key) && parts.every((mod) => MODIFIERS.has(mod));
}

/**
 * Every pair of presses a check chooses between with `said(mac, pc)`, a
 * template's `${…}` taken as each arrow, as the keys that move a block of a
 * page are written.
 */
function pressesChosen(): { mac: string; pc: string }[] {
  const source = readFileSync(new URL("./smoke-checks.mjs", import.meta.url), "utf8");
  const pairs: { mac: string; pc: string }[] = [];
  const call = /\bsaid\(\s*(["`])((?:(?!\1).)*)\1\s*,\s*(["`])((?:(?!\3).)*)\3\s*,?\s*\)/g;
  for (const [, , mac, , pc] of source.matchAll(call)) {
    const each = /\$\{/.test(mac + pc)
      ? ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].map((arrow) => ({
          mac: mac.replace(/\$\{[^}]*\}/g, arrow),
          pc: pc.replace(/\$\{[^}]*\}/g, arrow),
        }))
      : [{ mac, pc }];
    pairs.push(...each.filter((pair) => isPress(pair.mac) && isPress(pair.pc)));
  }
  return pairs;
}

test("the driver presses a Mac's keys as a PC's, and a PC's own chord, marked so, as written", () => {
  // ⌥⇧→ on a Mac selects to the word's end, which a PC does with Ctrl+Shift+→.
  expect(pcPress("Alt+Shift+ArrowRight")).toBe("Control+Shift+ArrowRight");
  expect(pcPress("Meta+ArrowRight")).toBe("End");
  expect(pcPress("Meta+z")).toBe("Control+z");
  // Alt+Shift+→ on a PC moves a block of a page: the PC's own chord, no Mac's.
  expect(pcPress("PC:Alt+Shift+ArrowRight")).toBe("Alt+Shift+ArrowRight");
});

test("every PC press a check chooses with `said` reaches the real Windows app as written", () => {
  // The driver takes a check's every press for a Mac's and translates it, so
  // a PC chord it would read as a Mac's text key is written `PC:`. Unmarked,
  // the text box's Alt+Shift+→ went to the app as Ctrl+Shift+→, which selects
  // a word: the box never moved, on the PC alone.
  const pairs = pressesChosen();
  // Read from a string (Undo) and from a template (a block's move keys).
  expect(pairs).toContainEqual({ mac: "Meta+z", pc: "Control+z" });
  expect(pairs).toContainEqual({ mac: "Control+Meta+ArrowDown", pc: "PC:Alt+Shift+ArrowDown" });
  expect(pairs.length).toBeGreaterThan(8);
  const changed = pairs
    .map(({ pc }) => ({ pc, sent: pcPress(pc) }))
    .filter(({ pc, sent }) => sent !== pc.replace(/^PC:/, ""));
  expect(changed).toEqual([]);
});

test("the driver wipes an act's folders through fs/promises' rm, never Node's native rmSync", () => {
  // Node 24's rmSync is C++, and an exception it leaves uncaught ends node as a
  // silent fail-fast (0xC0000409) between one act and the next, as it did twice
  // in one run on GitHub's x64 machine; the promise's rm fails as an error.
  const source = readFileSync(new URL("./smoke-webview2.mjs", import.meta.url), "utf8");
  const code = source.replace(/^\s*(\/\/|\*).*$/gm, "");
  expect(code).not.toMatch(/\brmSync\b/);
  expect(code).toMatch(/import \{ rm \} from "node:fs\/promises"/);
  expect(code).toMatch(/await wipe\(run\)/);
});
