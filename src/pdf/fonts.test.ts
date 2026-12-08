// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The files a PDF embeds and the page draws for each face
 * (docs/app/formatting/formats-and-layout.md#FMT-193,
 * docs/app/formatting/formats-and-layout.md#FMT-192): the face's own four,
 * each the style it is loaded as. A file of one face under another's name
 * would set lines in widths the paginator never measured.
 */
import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { SCRIPT_FACES } from "../format";
import { loadPdfFonts } from "./fonts";

/** The PostScript name each face is drawn in begins with. */
const DRAWN_IN: Record<string, string> = {
  "courier-prime": "CourierPrime",
  "courier-new": "LiberationMono",
  "times-new-roman": "LiberationSerif",
  arial: "LiberationSans",
  georgia: "Gelasio",
  calibri: "Carlito",
  cambria: "Caladea",
};
/**
 * Each style's weight and slant, as the font's own OS/2 table gives them.
 * Not its subfamily name: Caladea's bold italic calls itself "Italic" there.
 */
const STYLE = {
  regular: "400 upright",
  bold: "700 upright",
  italic: "400 italic",
  boldItalic: "700 italic",
} as const;
type Font = {
  postscriptName: string;
  "OS/2": { usWeightClass: number; fsSelection: { italic: boolean } };
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("docs/app/formatting/formats-and-layout.md#FMT-193", () => {
  it("each face's PDF loads that face's four files, each in its own style", async () => {
    // Under bun a `?url` import is the file's path; the app fetches it.
    const asked: string[] = [];
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      return new Response(readFileSync(url));
    }) as unknown as typeof fetch;
    expect(SCRIPT_FACES.map((face): string => face.id).sort()).toEqual(
      Object.keys(DRAWN_IN).sort(),
    );
    for (const face of SCRIPT_FACES) {
      const files = await loadPdfFonts(face);
      for (const style of Object.keys(STYLE) as (keyof typeof STYLE)[]) {
        const font = fontkit.create(Buffer.from(files[style])) as unknown as Font;
        const os2 = font["OS/2"];
        const family = font.postscriptName.split("-")[0];
        const shape = `${os2.usWeightClass} ${os2.fsSelection.italic ? "italic" : "upright"}`;
        expect(`${face.id} ${style}: ${family} ${shape}`).toBe(
          `${face.id} ${style}: ${DRAWN_IN[face.id]} ${STYLE[style]}`,
        );
      }
    }
    expect(new Set(asked).size).toBe(SCRIPT_FACES.length * 4);
  });
});

describe("docs/app/formatting/formats-and-layout.md#FMT-192", () => {
  it("the page's name for each face draws that face's four files, each in its own style", () => {
    const css = readFileSync(new URL("../app/styles/tokens.css", import.meta.url), "utf8");
    const rules = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, body]) => ({
      family: /font-family:\s*"([^"]+)"/.exec(body)?.[1],
      style: /font-style:\s*(\w+)/.exec(body)?.[1],
      weight: /font-weight:\s*(\d+)/.exec(body)?.[1],
      file: /url\("[^"]*\/pdf\/fonts\/([^"]+)\.ttf"\)/.exec(body)?.[1],
    }));
    for (const face of SCRIPT_FACES) {
      if (!face.pageFamily) continue;
      const family = face.pageFamily.split(",")[0].replace(/"/g, "");
      const drawn = rules
        .filter((rule) => rule.family === family)
        .map((rule) => `${rule.weight} ${rule.style} ${rule.file}`)
        .sort();
      const stem = DRAWN_IN[face.id];
      expect(drawn).toEqual([
        `400 italic ${stem}-Italic`,
        `400 normal ${stem}-Regular`,
        `700 italic ${stem}-BoldItalic`,
        `700 normal ${stem}-Bold`,
      ]);
    }
  });
});
