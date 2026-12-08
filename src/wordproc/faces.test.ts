// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The files of a format set in a face drawn in another
 * (docs/app/formatting/formats-and-layout.md#FMT-193,
 * docs/app/formatting/formats-and-layout.md#FMT-194): the PDF embeds the
 * bundled face it is drawn in, a Times New Roman format's Liberation Serif;
 * a .docx, .odt or .rtf names the face, Times New Roman, with its kind and
 * pitch and the face it is drawn in as its alternative, and carries no face.
 */
import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { DOMParser, type Element } from "@xmldom/xmldom";
import { unzipSync } from "fflate";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import dgModernRaw from "../../formats/dg-modern.json";
import { parse } from "../fountain";
import {
  COURIER_PRIME,
  FormatRegistry,
  SCRIPT_FACES,
  TIMES_NEW_ROMAN,
  addMeasuredFont,
  faceTable,
  installedFamily,
  removeMeasuredFont,
  type FaceId,
  type FormatSpec,
} from "../format";
import { validateFormatSpec } from "../format/validate";
import { paginateDoc } from "../layout";
import { renderScriptPdf } from "../pdf";
import { renderPdf } from "../pdf/render";
import { familyNames } from "./fonts";
import { writeScriptDocument } from "./index";
import type { WpInput } from "./model";

function format(family?: string): FormatSpec {
  const raw = structuredClone(dgModernRaw) as { type: { family: string } };
  if (family) raw.type.family = family;
  const v = validateFormatSpec(raw);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  return v.spec;
}
const SERIF = format(TIMES_NEW_ROMAN.family);

const ttf = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../pdf/fonts/${name}.ttf`, import.meta.url)));
const faceFiles = (stem: string) => ({
  regular: ttf(`${stem}-Regular`),
  bold: ttf(`${stem}-Bold`),
  italic: ttf(`${stem}-Italic`),
  boldItalic: ttf(`${stem}-BoldItalic`),
});
const LIBERATION = faceFiles("LiberationSerif");

/** The files each face drawn in another is drawn from, as src/pdf/fonts.ts loads them. */
const DRAWN_IN: Record<Exclude<FaceId, "courier-prime" | "installed">, string> = {
  "courier-new": "LiberationMono",
  "times-new-roman": "LiberationSerif",
  arial: "LiberationSans",
  georgia: "Gelasio",
  calibri: "Carlito",
  cambria: "Caladea",
};
const DRAWN = SCRIPT_FACES.filter((face) => !face.document.embeds);

async function baseFonts(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes);
  const names: string[] = [];
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (String(object.get(PDFName.of("Type"))) !== "/Font") continue;
    const base = object.get(PDFName.of("BaseFont"));
    if (base) names.push(String(base));
  }
  return names;
}

const PLAY = `Title: The Tide Table
Author: Jo Marlowe

# ACT ONE

## SCENE 1

A kitchen at dawn. The *tap* drips, and William's well-known kettle—never mind it—sings.

MARA
The pipe's been **crying** all night, and I'll mind it if you won't, which is the whole of it.
`;

function input(spec = SERIF): WpInput {
  const { doc, frontMatter } = parse(PLAY);
  return {
    doc,
    spec,
    meta: { title: "The Tide Table", author: "Jo Marlowe", frontMatter },
    language: "en-US",
  };
}

const xml = (bytes: Uint8Array | undefined): Element => {
  if (!bytes) throw new Error("no such part");
  return new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/xml")
    .documentElement as unknown as Element;
};
const all = (node: Element, name: string) => [
  ...(node.getElementsByTagName(name) as unknown as Element[]),
];

describe("docs/app/formatting/formats-and-layout.md#FMT-194", () => {
  it("a .docx names Times New Roman, roman and variable, with Liberation Serif as its alternative, and carries no face", () => {
    const parts = unzipSync(writeScriptDocument("docx", input(), null));
    const fonts = all(xml(parts["word/fontTable.xml"]), "w:font");
    const primary = fonts.find((f) => f.getAttribute("w:name") === "Times New Roman")!;
    expect(primary).toBeDefined();
    expect(all(primary, "w:altName")[0].getAttribute("w:val")).toBe("Liberation Serif");
    expect(all(primary, "w:family")[0].getAttribute("w:val")).toBe("roman");
    expect(all(primary, "w:pitch")[0].getAttribute("w:val")).toBe("variable");
    for (const embed of ["w:embedRegular", "w:embedBold", "w:embedItalic", "w:embedBoldItalic"])
      expect(all(primary, embed)).toHaveLength(0);
    expect(Object.keys(parts).filter((path) => /odttf|fontTable\.xml\.rels/.test(path))).toEqual(
      [],
    );
    const settings = new TextDecoder().decode(parts["word/settings.xml"]);
    expect(settings).not.toContain("embedTrueTypeFonts");
    expect(new TextDecoder().decode(parts["[Content_Types].xml"])).not.toContain("odttf");
    const styles = new TextDecoder().decode(parts["word/styles.xml"]);
    expect(styles).toContain('w:ascii="Times New Roman"');
  });

  it("an .odt declares Times New Roman with no face inside it", () => {
    const parts = unzipSync(writeScriptDocument("odt", input(), null));
    expect(Object.keys(parts).filter((path) => path.startsWith("Fonts/"))).toEqual([]);
    for (const path of ["styles.xml", "content.xml"]) {
      const decls = all(xml(parts[path]), "style:font-face");
      const primary = decls.find((d) => d.getAttribute("style:name") === "Times New Roman")!;
      expect(primary.getAttribute("style:font-family-generic")).toBe("roman");
      expect(primary.getAttribute("style:font-pitch")).toBe("variable");
      expect(all(primary, "svg:font-face-src")).toHaveLength(0);
      expect(decls.map((d) => d.getAttribute("style:name"))).toContain("Liberation Serif");
    }
    expect(new TextDecoder().decode(parts["META-INF/manifest.xml"])).not.toContain("Fonts/");
  });

  it("an .rtf names Times New Roman, roman and variable, with Liberation Serif as its alternative", () => {
    const text = new TextDecoder().decode(writeScriptDocument("rtf", input(), null));
    expect(text).toContain(
      "{\\fonttbl{\\f0\\froman\\fprq2\\fcharset0 Times New Roman{\\*\\falt Liberation Serif};}}",
    );
  });

  it("every face drawn in another is named, with its kind, pitch and alternative, in all three", () => {
    expect(DRAWN.map((face): string => face.id).sort()).toEqual(Object.keys(DRAWN_IN).sort());
    for (const face of DRAWN) {
      const spec = format(face.family);
      const { alternative, generic, pitch } = face.document;
      const docx = unzipSync(writeScriptDocument("docx", input(spec), null));
      const font = all(xml(docx["word/fontTable.xml"]), "w:font").find(
        (f) => f.getAttribute("w:name") === face.name,
      )!;
      expect(font).toBeDefined();
      expect(all(font, "w:altName")[0].getAttribute("w:val")).toBe(alternative);
      expect(all(font, "w:family")[0].getAttribute("w:val")).toBe(generic);
      expect(all(font, "w:pitch")[0].getAttribute("w:val")).toBe(pitch);
      expect(Object.keys(docx).some((path) => path.endsWith(".odttf"))).toBe(false);
      const odt = unzipSync(writeScriptDocument("odt", input(spec), null));
      const decl = all(xml(odt["styles.xml"]), "style:font-face").find(
        (d) => d.getAttribute("style:name") === face.name,
      )!;
      expect(decl.getAttribute("style:font-family-generic")).toBe(generic);
      expect(decl.getAttribute("style:font-pitch")).toBe(pitch);
      expect(Object.keys(odt).some((path) => path.startsWith("Fonts/"))).toBe(false);
      const rtf = new TextDecoder().decode(writeScriptDocument("rtf", input(spec), null));
      expect(rtf).toContain(
        `{\\fonttbl{\\f0\\f${generic}\\fprq${pitch === "fixed" ? 1 : 2}\\fcharset0 ${face.name}{\\*\\falt ${alternative}};}}`,
      );
    }
  });

  it("a Courier Prime format still embeds its four faces, and asks for them", () => {
    expect(() => writeScriptDocument("docx", input(format()), null)).toThrow();
    expect(() => writeScriptDocument("odt", input(format()), null)).toThrow();
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-193", () => {
  it("the PDF embeds Liberation Serif, and no Courier", async () => {
    const { doc, frontMatter } = parse(PLAY);
    const layout = paginateDoc(doc, SERIF, { frontMatter });
    const bytes = await renderPdf({
      layout,
      spec: SERIF,
      meta: { title: "The Tide Table" },
      frontMatter,
      fonts: LIBERATION,
    });
    const names = await baseFonts(bytes);
    expect(names.some((name) => name.includes("LiberationSerif"))).toBe(true);
    expect(names.some((name) => /Courier/i.test(name))).toBe(false);
  });

  it("each face's PDF embeds the face it is drawn in, and only that", async () => {
    const { doc, frontMatter } = parse(PLAY);
    for (const face of DRAWN) {
      const spec = format(face.family);
      const stem = DRAWN_IN[face.id as keyof typeof DRAWN_IN];
      const bytes = await renderPdf({
        layout: paginateDoc(doc, spec, { frontMatter }),
        spec,
        meta: { title: "The Tide Table" },
        frontMatter,
        fonts: faceFiles(stem),
      });
      const names = await baseFonts(bytes);
      expect({ face: face.name, all: names.every((name) => name.includes(stem)) }).toEqual({
        face: face.name,
        all: true,
      });
      expect(names.length).toBeGreaterThan(0);
    }
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-203", () => {
  it("a font installed elsewhere and not set here is named as its stand-in, never by its own name", () => {
    const mono = familyNames(format(installedFamily("Garamond Premier Pro", COURIER_PRIME)));
    expect(mono.primary).toBe("Courier Prime");
    expect(JSON.stringify(mono)).not.toContain("Garamond");
    expect(familyNames(format(installedFamily("Garamond Premier Pro", TIMES_NEW_ROMAN)))).toEqual({
      primary: "Times New Roman",
      fallback: "Liberation Serif",
    });
  });

  it("a font measured here is named, with its stand-in as the alternative, and carried by no document", () => {
    const sans = faceFiles("LiberationSans");
    addMeasuredFont({
      family: "Smoke Sans",
      files: sans,
      whole: false,
      widths: faceTable(sans),
      pageName: "Proscenium Installed 1",
      monospace: false,
    });
    try {
      const spec = format(installedFamily("Smoke Sans", TIMES_NEW_ROMAN));
      expect(familyNames(spec)).toEqual({ primary: "Smoke Sans", fallback: "Times New Roman" });
    } finally {
      removeMeasuredFont("Smoke Sans");
    }
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-211", () => {
  const registry = FormatRegistry.withBuiltins();
  const times = registry.get("dg-modern-times")!;
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  /** Under bun a font's `?url` import is the file's path; the app fetches it. */
  const fetchFiles = () => {
    globalThis.fetch = (async (url: string) =>
      new Response(readFileSync(url))) as unknown as typeof fetch;
  };
  const pdfOf = (spec: FormatSpec) => {
    const { doc, frontMatter } = parse(PLAY);
    return renderScriptPdf({ doc, spec, meta: { title: "The Tide Table" }, frontMatter });
  };

  it("the Times New Roman built-in's PDF embeds Liberation Serif alone, as the app loads it", async () => {
    fetchFiles();
    const names = await baseFonts(await pdfOf(times));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.includes("LiberationSerif"))).toBe(true);
  });

  it("Dramatists Guild — Modern's PDF still embeds Courier Prime alone", async () => {
    fetchFiles();
    const names = await baseFonts(await pdfOf(registry.get("dg-modern")!));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.includes("CourierPrime"))).toBe(true);
  });

  it("its .docx, .odt and .rtf name Times New Roman, with Liberation Serif as the alternative", () => {
    const docx = unzipSync(writeScriptDocument("docx", input(times), null));
    const font = all(xml(docx["word/fontTable.xml"]), "w:font").find(
      (f) => f.getAttribute("w:name") === "Times New Roman",
    )!;
    expect(all(font, "w:altName")[0].getAttribute("w:val")).toBe("Liberation Serif");
    expect(new TextDecoder().decode(docx["word/styles.xml"])).toContain(
      'w:ascii="Times New Roman"',
    );
    const odt = unzipSync(writeScriptDocument("odt", input(times), null));
    expect(
      all(xml(odt["styles.xml"]), "style:font-face").map((d) => d.getAttribute("style:name")),
    ).toContain("Times New Roman");
    expect(new TextDecoder().decode(writeScriptDocument("rtf", input(times), null))).toContain(
      "Times New Roman{\\*\\falt Liberation Serif}",
    );
  });
});
