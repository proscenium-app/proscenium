// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What the designer makes of the fonts installed on a computer
 * (docs/app/formatting/formats-and-layout.md#FMT-199,
 * docs/app/formatting/formats-and-layout.md#FMT-203): which it offers, which it
 * refuses and why, what a family without a style sets that style in, and what
 * is said where a format's font is not set here.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { COURIER_PRIME, TIMES_NEW_ROMAN, fontNameSupported, installedFamily } from "../../format";
import dgModernRaw from "../../../formats/dg-modern.json";
import { validateFormatSpec } from "../../format/validate";
import type { InstalledFamily } from "../../storage";
import { sheetStyle } from "../ExportPanel";
import { setSystemWords } from "../../ui/system-words";
import { faceNote } from "./FaceField";
import { REFUSALS, fontNotice, offeredFonts, refusalOf, stylesFrom } from "./installed-fonts";

const family = (name: string, more: Partial<InstalledFamily> = {}): InstalledFamily => ({
  name,
  regular: 0,
  bold: 0,
  italic: 0,
  boldItalic: 0,
  monospace: false,
  outlines: true,
  variable: false,
  ...more,
});

const MAC = { machine: "Mac", system: "macOS", fileManager: "Finder", trash: "Trash" };
afterEach(() => setSystemWords(MAC));

describe("docs/app/formatting/formats-and-layout.md#FMT-199", () => {
  test("a family that can set a script is offered as it is", () => {
    expect(refusalOf(family("Verdana"))).toBeNull();
    expect(
      refusalOf(family("Garamond Premier Pro", { italic: null, boldItalic: null })),
    ).toBeNull();
    // Preview and print (4), editable (8) and installable (0) all embed.
    expect(refusalOf(family("Optima", { regular: 4, bold: 8 }))).toBeNull();
  });

  test("each family refused says why", () => {
    expect(refusalOf(family("Locked", { bold: 2 }))).toBe(REFUSALS.licence);
    expect(refusalOf(family("Pixels", { outlines: false }))).toBe(REFUSALS.bitmaps);
    expect(refusalOf(family("Pixels Too", { regular: 0x0200 }))).toBe(REFUSALS.bitmaps);
    expect(refusalOf(family("Many Weights", { variable: true }))).toBe(REFUSALS.variable);
    expect(refusalOf(family("Leaning", { regular: null }))).toBe(REFUSALS.noRegular);
    for (const name of ['Quote "Me"', "Comma, Then", "ヒラギノ角ゴシック", " Padded", "serif"])
      expect({ name, why: refusalOf(family(name)) }).toEqual({ name, why: REFUSALS.name });
  });

  test("a font's name the menu takes is one a format's family holds", () => {
    for (const name of ["Verdana", "Iosevka Term", "Noto Sans CJK JP", "Source_Serif-4.0"])
      expect({ name, ok: fontNameSupported(name) }).toEqual({ name, ok: true });
    for (const name of ["", " ", "monospace", "System-UI", "A,B", "O'Hara"])
      expect({ name, ok: fontNameSupported(name) }).toEqual({ name, ok: false });
  });

  test("a family named like a face the app carries is never offered twice", () => {
    const list = [family("Georgia"), family("times new roman"), family("Verdana")];
    expect(offeredFonts(list).map((one) => one.name)).toEqual(["Verdana"]);
  });

  test("a style a family has no face of is set in its nearest", () => {
    const regular = new Uint8Array([1]);
    const bold = new Uint8Array([2]);
    const italic = new Uint8Array([3]);
    const two = stylesFrom(
      new Map([
        ["regular", regular],
        ["bold", bold],
      ]),
    );
    expect(two.files).toEqual({ regular, bold, italic: regular, boldItalic: bold });
    expect(two.nearest).toEqual(["italic", "boldItalic"]);
    const leaning = stylesFrom(
      new Map([
        ["regular", regular],
        ["italic", italic],
      ]),
    );
    expect(leaning.files.boldItalic).toBe(italic);
    expect(leaning.files.bold).toBe(regular);
    expect(stylesFrom(new Map([["regular", regular]])).nearest).toEqual([
      "bold",
      "italic",
      "boldItalic",
    ]);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-203", () => {
  const verdana = installedFamily("Verdana", TIMES_NEW_ROMAN);

  test("a font not set here says what the script is set in, and why", () => {
    expect(fontNotice(verdana, { kind: "missing" })).toEqual({
      short: "Set in Times New Roman",
      long: "Set in Times New Roman here: Verdana isn't on this Mac.",
    });
    expect(fontNotice(verdana, { kind: "refused", why: REFUSALS.licence })?.long).toBe(
      "Set in Times New Roman here: Verdana can't set a script (licence forbids embedding).",
    );
    expect(fontNotice(verdana, { kind: "unreadable" })?.long).toBe(
      "Set in Times New Roman here: Verdana couldn't be read on this Mac.",
    );
    setSystemWords({ ...MAC, machine: "PC" });
    expect(fontNotice(verdana, { kind: "missing" })?.long).toBe(
      "Set in Times New Roman here: Verdana isn't on this PC.",
    );
    setSystemWords({ ...MAC, machine: "iPad" });
    expect(fontNotice(installedFamily("Iosevka", COURIER_PRIME), { kind: "missing" })?.long).toBe(
      "Set in Courier Prime here: an iPad sets only the faces Proscenium carries.",
    );
  });

  test("the export's preview never names a font not set here", () => {
    for (const standIn of [COURIER_PRIME, TIMES_NEW_ROMAN]) {
      const v = validateFormatSpec({
        ...dgModernRaw,
        type: { ...dgModernRaw.type, family: installedFamily("Garamond Premier Pro", standIn) },
      });
      if (!v.ok) throw new Error(v.errors.join("\n"));
      const style = sheetStyle(v.spec, 1) as Record<string, string>;
      expect(style["--prev-font"]).not.toContain("Garamond");
    }
  });

  test("nothing is said where the font is set, is being read, or is not named", () => {
    expect(fontNotice(verdana, { kind: "ready", nearest: [] })).toBeNull();
    expect(fontNotice(verdana, { kind: "reading" })).toBeNull();
    expect(fontNotice(verdana, null)).toBeNull();
    expect(fontNotice(TIMES_NEW_ROMAN.family, { kind: "missing" })).toBeNull();
  });

  test("the designer's note: reading, then the stand-in, and the styles set in the nearest", () => {
    expect(faceNote(verdana, { name: "Verdana", state: { kind: "reading" } })).toBe(
      "Reading Verdana from this Mac…",
    );
    expect(faceNote(verdana, { name: "Verdana", state: { kind: "missing" } })).toBe(
      "Set in Times New Roman here: Verdana isn't on this Mac.",
    );
    // Not measured in this test, the face is the stand-in's; its note follows.
    const two = faceNote(verdana, {
      name: "Verdana",
      state: { kind: "ready", nearest: ["italic", "boldItalic"] },
    });
    expect(two).toEndWith("It has no italic or bold italic: those are set in its nearest style.");
    expect(faceNote(TIMES_NEW_ROMAN.family, { name: null, state: null })).toBe(
      TIMES_NEW_ROMAN.note,
    );
  });
});
