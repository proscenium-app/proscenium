// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How a word processor's pasted list item is known
 * (docs/app/organizing/workspace-model.md#WORK-101): its marker and the run
 * of spaces after it, and its level, by the word processor's own style or by
 * its margin. The paste itself, HTML to the page, is held in both engines by
 * the smoke check that pastes a word processor's list and a web page's
 * checklist into a document.
 */
import { describe, expect, test } from "bun:test";
import { marginLevel, markerOf, msoLevel } from "./paste";

const NB = "\u00a0";

describe("a pasted list item's marker", () => {
  test("a bullet, in the symbol fonts too, with the spaces after it", () => {
    expect(markerOf(`·${NB.repeat(6)} One`)).toEqual({ ordered: false, start: 1, length: 8 });
    expect(markerOf(`o${NB.repeat(3)}Two`)).toEqual({ ordered: false, start: 1, length: 4 });
    expect(markerOf(`\uF0B7${NB}${NB}Three`)?.ordered).toBe(false);
    expect(markerOf(`\n  •${NB}Four`)).toEqual({ ordered: false, start: 1, length: 5 });
  });

  test("a number, a letter or a Roman numeral, and where the count stands", () => {
    expect(markerOf(`1.${NB.repeat(4)}One`)).toEqual({ ordered: true, start: 1, length: 6 });
    expect(markerOf(`3)${NB} x`)?.start).toBe(3);
    expect(markerOf(`(2)${NB}x`)?.start).toBe(2);
    expect(markerOf(`b.${NB}x`)?.start).toBe(2);
    expect(markerOf(`iv.${NB}x`)?.start).toBe(4);
    expect(markerOf(`i.${NB}x`)?.start).toBe(1);
    expect(markerOf(`xii.${NB}x`)?.start).toBe(12);
  });

  test("words that only begin like one are words", () => {
    expect(markerOf("Hello there")).toBeNull();
    expect(markerOf("1999 was a year")).toBeNull();
    expect(markerOf("·")).toBeNull();
    expect(markerOf("1.5 metres")).toBeNull();
  });
});

describe("a pasted list item's level", () => {
  test("by the word processor's own style", () => {
    expect(msoLevel("margin-left:.5in;text-indent:-.25in;mso-list:l0 level2 lfo1")).toBe(2);
    expect(msoLevel("mso-list: l3 level1 lfo4")).toBe(1);
    expect(msoLevel("mso-list:Ignore")).toBeNull();
  });

  test("by its margin, half an inch a level, in any unit", () => {
    expect(marginLevel("margin-left: 0.5in; text-indent: -0.25in")).toBe(1);
    expect(marginLevel("margin-left:1.0in")).toBe(2);
    expect(marginLevel("margin-left: 108pt")).toBe(3);
    expect(marginLevel("margin-left: 48px")).toBe(1);
    expect(marginLevel("margin-left: 2.54cm")).toBe(2);
    expect(marginLevel("color: red")).toBeNull();
  });
});
