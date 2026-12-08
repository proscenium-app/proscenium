// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The import read against drafts set the ways playwrights set plays in a word
 * processor (docs/app/importing/document-import.md#IMPT-105): every element,
 * name, parenthetical and title-page field each sample's writer meant, held
 * against what the created play holds.
 */
import { describe, expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { parse } from "../fountain";
import { LOW_WATER, WORD_SAMPLES } from "../../scripts/word-samples.mjs";
import { documentMarkdown, looksLikeScript } from "./document";
import { measure, type Miss } from "./fidelity";
import {
  documentTitle,
  EMPTY_CORRECTIONS,
  makeScript,
  paragraphText,
  readingParagraphs,
  readingsAlign,
  reviewLines,
} from "./model";
import { readDocument } from "./read";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dir, "fixtures", name)));
const said = (misses: Miss[]) =>
  misses.map((m) => `${m.expected.as} “${m.expected.text}” → ${m.got}`);
const sample = (file: string) => {
  const s = WORD_SAMPLES.find((x) => x.file === file);
  if (!s) throw new Error(`no sample ${file}`);
  return { file, ...s.build() };
};
const text = (s: string) => new TextEncoder().encode(s);
const last = <T>(xs: T[]) => xs[xs.length - 1];

describe("drafts set as playwrights set them", () => {
  for (const s of WORD_SAMPLES)
    test(`${s.file}: ${s.about}`, () => {
      const { bytes, expected } = s.build();
      expect(said(measure(s.file, bytes, expected))).toEqual([]);
    });

  // A writer outside this repository's builder: the files macOS's own
  // TextEdit writes, as Word, as RTF, and the same play as plain text.
  for (const file of ["low-water.docx", "low-water.rtf", "low-water.txt"])
    test(`Low Water, ${file}`, () => {
      expect(said(measure(file, fixture(file), LOW_WATER))).toEqual([]);
    });

  // The same drafts as other writing apps save them
  // (docs/app/importing/document-import.md#IMPT-111). Each file was made by the
  // app itself from the draft above: Google Docs opened the Word file (Low
  // Water's RTF) and downloaded it as Word, and LibreOffice opened it and saved
  // it as OpenDocument, RTF and Word.
  const meant = (file: string) => {
    const stem = basename(file, extname(file));
    if (stem === "low-water") return LOW_WATER;
    const s = WORD_SAMPLES.find((x) => x.file === `${stem}.docx`);
    if (!s) throw new Error(`no sample for ${file}`);
    return s.build().expected;
  };
  for (const app of ["google-docs", "libreoffice"])
    for (const file of readdirSync(join(import.meta.dir, "fixtures", app)).sort())
      test(`${app}: ${file}`, () => {
        let expected = meant(file);
        // Google Docs keeps no style's name but the built-in ones, so the end
        // of the template's play is centred, as its writer set it.
        if (app === "google-docs" && file.startsWith("Tide Clock (template names)"))
          expected = expected.map((e) =>
            e.text === "END OF PLAY" ? { ...e, as: "centered" as const } : e,
          );
        expect(said(measure(file, fixture(`${app}/${file}`), expected))).toEqual([]);
      });

  test("the measure finds a miss when there is one", () => {
    const { file, bytes } = sample("Parking Validation.docx");
    const misses = measure(file, bytes, [
      { as: "dialogue", text: "WENDELL" },
      { as: "omit", text: "Mine’s the blue one." },
      { as: "characters", text: "CLERK", description: "a different description" },
    ]);
    expect(said(misses)).toEqual([
      "dialogue “WENDELL” → character",
      "omit “Mine’s the blue one.” → kept as dialogue",
      "characters “CLERK” → a character described “any age. Unflappable.”",
    ]);
  });
});

describe("the opening pages", () => {
  test("a capital title page names the play in its file's case and keeps its capitals", () => {
    const { file, bytes } = sample("Parking Validation.docx");
    const doc = readDocument(file, bytes);
    expect(documentTitle(doc)).toBe("Parking Validation");
    const out = parse(makeScript(doc, documentTitle(doc), "detect", EMPTY_CORRECTIONS));
    expect(out.frontMatter.title).toBe("PARKING VALIDATION");
    expect(out.frontMatter.authors).toEqual(["Ash Penhallow"]);
    expect(out.frontMatter.characters?.map((c) => c.name)).toEqual(["WENDELL", "CLERK"]);
  });

  test("each line is the writer's to move between the opening pages and the script", () => {
    const { file, bytes } = sample("Parking Validation.docx");
    const doc = readDocument(file, bytes);
    const lines = reviewLines(doc, "detect", EMPTY_CORRECTIONS);
    const wendell = lines.findIndex((l) => paragraphText(l).startsWith("WENDELL:"));
    const atRise = lines.findIndex((l) => paragraphText(l).startsWith("AT RISE"));
    expect(lines[wendell]).toMatchObject({ front: "cast", review: true });
    expect(lines[atRise]).toMatchObject({ kind: "action" });
    expect(lines[atRise].front).toBeUndefined();
    const corrections = {
      lines: { [wendell]: "action", [atRise]: "front:notes" } as const,
      styles: {},
    };
    const corrected = reviewLines(doc, "detect", corrections);
    expect(corrected[wendell]).toMatchObject({ kind: "action", reason: "Your choice" });
    expect(corrected[wendell].front).toBeUndefined();
    expect(corrected[atRise]).toMatchObject({ front: "notes", review: false });
    const out = parse(makeScript(doc, "Parking Validation", "detect", corrections));
    expect(out.frontMatter.characters?.map((c) => c.name)).toEqual(["CLERK"]);
    expect(out.frontMatter.productionNotes).toContain("AT RISE");
    expect(out.doc.content[0]).toMatchObject({ type: "action" });
    expect(
      out.doc.content.some((b) =>
        b.content?.some((n) => n.type === "text" && n.text.startsWith("AT RISE")),
      ),
    ).toBe(false);
  });

  test("a style named for the title page or the Characters page is read without a guess", () => {
    const { file, bytes } = sample("Tide Clock (template names).docx");
    const lines = reviewLines(readDocument(file, bytes), "detect", EMPTY_CORRECTIONS);
    const cast = lines.find((l) => paragraphText(l).startsWith("MARA\t"));
    expect(cast).toMatchObject({ front: "cast", reason: "Source style: Cast List", review: false });
  });

  test("a style named loosely is read from its name and marked for review", () => {
    const { file, bytes } = sample("Tide Clock (template names).docx");
    const lines = reviewLines(readDocument(file, bytes), "detect", EMPTY_CORRECTIONS);
    const wryly = lines.find((l) => l.style === "Parenthetical (wryly)");
    expect(wryly).toMatchObject({ kind: "parenthetical", review: true });
    expect(wryly?.reason).toBe("Read from the style name: Parenthetical (wryly)");
  });
});

describe("the two readings", () => {
  test("Keep as Stage Directions reads the paragraphs as they are, and opens no title page", () => {
    const { file, bytes } = sample("Trifles (reading edition).docx");
    const doc = readDocument(file, bytes);
    const lines = reviewLines(doc, "directions", EMPTY_CORRECTIONS);
    expect(lines.length).toBe(doc.paragraphs.length);
    expect(lines.every((l) => l.kind === "action" && !l.front)).toBe(true);
    expect(paragraphText(last(lines))).toBe("SHERIFF. [Looking about.] It’s just the same.");
    // Recognizing makes a cue and a speech of each of those paragraphs.
    expect(readingParagraphs(doc, "detect").length).toBeGreaterThan(doc.paragraphs.length);
    expect(readingsAlign(doc)).toBe(false);
  });

  test("a draft whose lines are its paragraphs numbers them alike in both readings", () => {
    const { file, bytes } = sample("Tide Clock (DG Modern styles).docx");
    expect(readingsAlign(readDocument(file, bytes))).toBe(true);
  });
});

describe("notes stay notes", () => {
  const notes = [
    "Notes from the reading",
    "TODO: fix the ending",
    "TODO: cut scene two",
    "MARA: too long in the middle",
    "MARA: earn the turn",
    "JONAH: louder",
    "Dinner after: Thursday.",
  ];

  test("names before colons in notes are not speeches", () => {
    const doc = readDocument("Notes.txt", text(notes.join("\n")));
    const lines = reviewLines(doc, "detect", EMPTY_CORRECTIONS);
    expect(lines.map(paragraphText)).toEqual(notes);
    expect(lines.every((l) => l.kind === "action")).toBe(true);
    expect(looksLikeScript(doc, lines)).toBe(false);
  });

  test("a binder document keeps every paragraph whole, even where a script reading splits it", () => {
    const { file, bytes } = sample("Trifles (reading edition).docx");
    const doc = readDocument(file, bytes);
    const markdown = documentMarkdown(doc);
    expect(markdown).toContain("\n\nSHERIFF. [Looking about.] It’s just the same.\n");
  });
});

describe("OpenDocument", () => {
  const NS = [
    `xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"`,
    `xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"`,
    `xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"`,
    `xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"`,
    `xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"`,
    `xmlns:dc="http://purl.org/dc/elements/1.1/"`,
  ].join(" ");
  const odt = (styles: string, automatic: string, body: string) =>
    zipSync({
      "styles.xml": strToU8(
        `<office:document-styles ${NS}><office:styles><style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="0.5in"/></style:default-style>${styles}</office:styles></office:document-styles>`,
      ),
      "content.xml": strToU8(
        `<office:document-content ${NS}><office:automatic-styles>${automatic}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`,
      ),
    });

  test("says where each paragraph sits, in the style's own name", () => {
    const doc = readDocument(
      "Hush.odt",
      odt(
        `<style:style style:name="Character" style:family="paragraph"><style:paragraph-properties fo:margin-left="2.5in"/><style:text-properties fo:text-transform="uppercase"/></style:style><style:style style:name="Stage_20_Direction" style:display-name="Stage Direction" style:family="paragraph"/>`,
        `<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center" fo:break-before="page"/></style:style><style:style style:name="P2" style:family="paragraph"><style:paragraph-properties fo:margin-left="1in"><style:tab-stops><style:tab-stop style:position="1.5in"/></style:tab-stops></style:paragraph-properties></style:style><style:style style:name="P3" style:family="paragraph" style:parent-style-name="Stage_20_Direction"/>`,
        `<text:p text:style-name="P1">HUSH</text:p><text:p/><text:p text:style-name="P1">CHARACTERS</text:p><text:p text:style-name="P2"><text:tab/>WREN, a ghost.</text:p><text:p text:style-name="Character">wren</text:p><text:p text:style-name="P3">She waits.</text:p>`,
      ),
    );
    expect(doc.paragraphs.map((p) => [paragraphText(p), p.style, p.layout])).toEqual([
      ["HUSH", "Standard", { align: "center", indent: 0 }],
      ["CHARACTERS", "Standard", { align: "center", indent: 0, breakBefore: true }],
      // Tabs count from the indent in a document LibreOffice made itself.
      ["\tWREN, a ghost.", "Unstyled", { indent: 2.5 }],
      ["WREN", "Character", { indent: 2.5 }],
      ["She waits.", "Stage Direction", { indent: 0 }],
    ]);
    expect(doc.paragraphs.map((p) => p.kind)).toEqual([
      undefined,
      undefined,
      undefined,
      "character",
      "action",
    ]);
  });

  test("two cues side by side in a table are spoken at once, and a comment goes last", () => {
    const cell = (cue: string, line: string) =>
      `<table:table-cell><text:p text:style-name="C">${cue}</text:p><text:p>${line}</text:p></table:table-cell>`;
    const doc = readDocument(
      "Both.odt",
      odt(
        "",
        `<style:style style:name="C" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>`,
        `<text:p text:style-name="C">MARA</text:p><text:p>Go.<office:annotation><dc:creator>Reader</dc:creator><text:p>Cut this?</text:p></office:annotation></text:p><table:table><table:table-column table:number-columns-repeated="2"/><table:table-row>${cell("MARA", "No.")}${cell("JONAH", "No.")}</table:table-row></table:table>`,
      ),
    );
    const lines = reviewLines(doc, "detect", EMPTY_CORRECTIONS);
    expect(lines.map((l) => [paragraphText(l), l.kind, l.attrs?.dual ?? false])).toEqual([
      ["MARA", "character", false],
      ["Go.", "dialogue", false],
      ["MARA", "character", false],
      ["No.", "dialogue", false],
      ["JONAH", "character", true],
      ["No.", "dialogue", false],
      ["Comments from the original document", "action", false],
      ["Cut this?", "action", false],
    ]);
  });
});

describe("plain text and RTF", () => {
  test("a form feed starts a new page", () => {
    const doc = readDocument("Page.txt", text("HUSH\nby Wren Ode\n\fCHARACTERS\nWREN, a ghost."));
    expect(doc.paragraphs.map((p) => !!p.layout?.breakBefore)).toEqual([false, false, true, false]);
  });

  test("the end of a play is centred where a draft centres nothing", () => {
    const doc = readDocument("End.txt", text("MARA\nGo.\nShe goes.\nEND OF PLAY"));
    const lines = reviewLines(doc, "detect", EMPTY_CORRECTIONS);
    expect(last(lines)).toMatchObject({ kind: "centered" });
    // A blackout is a stage direction, centred or not by the draft.
    const blackout = readDocument("End.txt", text("MARA\nGo.\nBlackout."));
    expect(last(reviewLines(blackout, "detect", EMPTY_CORRECTIONS))).toMatchObject({
      kind: "action",
    });
  });

  test("two cues side by side in an RTF table are spoken at once", () => {
    const doc = readDocument(
      "Both.rtf",
      text(
        String.raw`{\rtf1\ansi \pard MARA\par\pard\li1440 Go.\par\trowd\cellx4680\cellx9360 \pard\intbl\qc MARA\par\pard\intbl No.\cell\pard\intbl\qc JONAH\par\pard\intbl No.\cell\row\pard She goes.\par}`,
      ),
    );
    expect(doc.paragraphs.map((p) => p.layout?.cell)).toEqual([
      undefined,
      undefined,
      { table: 0, row: 0, column: 0 },
      { table: 0, row: 0, column: 0 },
      { table: 0, row: 0, column: 1 },
      { table: 0, row: 0, column: 1 },
      undefined,
    ]);
    const lines = reviewLines(doc, "detect", EMPTY_CORRECTIONS);
    expect(lines[4]).toMatchObject({ kind: "character", attrs: { dual: true } });
    expect(lines[2].attrs?.dual).toBeUndefined();
  });

  test("RTF leaves tracked deletions out, shows All Caps in capitals and puts comments last", () => {
    const doc = readDocument(
      "Revised.rtf",
      text(
        String.raw`{\rtf1\ansi \pard{\caps mara}\par\pard Since {\deleted April}{\revised March}.{\chatn{\*\annotation{\*\atndate 1} Cut this?}}\par\pard{\deleted Gone.}\par\pard door\_to\_dock\par}`,
      ),
    );
    expect(doc.paragraphs.map((p) => paragraphText(p))).toEqual([
      "MARA",
      "Since March.",
      "door-to-dock",
      "Comments from the original document",
      "Cut this?",
    ]);
    expect(doc.notices.some((n) => n.startsWith("The current text is imported"))).toBe(true);
  });

  test("a non-breaking hyphen typed as its own character is a hyphen", () => {
    const doc = readDocument("Dock.txt", text(`door${String.fromCharCode(0x2011)}to-dock`));
    expect(paragraphText(doc.paragraphs[0])).toBe("door-to-dock");
  });

  test("RTF says where each paragraph sits: centred, indented, after a page break", () => {
    const doc = readDocument(
      "Placed.rtf",
      text(
        String.raw`{\rtf1\ansi\deftab720 \pard\qc HUSH\par\page\pard\li3600 WREN\par\pard\li1440\fi-720 Hanging.\page After.\par\pard\tab\tab Tabbed.\par}`,
      ),
    );
    expect(doc.paragraphs.map((p) => [paragraphText(p), p.layout])).toEqual([
      ["HUSH", { indent: 0, align: "center" }],
      ["WREN", { indent: 2.5, breakBefore: true }],
      ["Hanging.", { indent: 0.5 }],
      ["After.", { indent: 0.5, breakBefore: true }],
      ["\t\tTabbed.", { indent: 1 }],
    ]);
  });
});
