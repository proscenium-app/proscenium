// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The editor's CSS against the paginator, in real Chromium. One browser serves
 * every test in the file: two launches in one `bun test` process hung now and
 * then at the second. `ENGINE=webkit bun test ./src/format/metrics.browser.test.ts`
 * runs the same tests in Playwright's WebKit instead.
 *
 * docs/app/formatting/formats-and-layout.md#FMT-192: the page view holds the
 * paginator's lines in a measured face. Many paragraphs of narrow and wide
 * words, bold and italic among them, are set by the editor's own CSS in each
 * measured face's bundled files, with the page view's breaks at the lines the
 * paginator marked, at three zooms; every line Chromium draws holds the words
 * of the paginator's line, no more and no fewer. WebKit is held to the same
 * lines by the smoke check of the measured faces, in Playwright's WebKit and
 * in the real app.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { type Browser, chromium, type Page, webkit } from "playwright";
import dgModernRaw from "../../formats/dg-modern.json";
import type { BlockNode, TextNode } from "../fountain/model";
import { paginateDoc } from "../layout";
import { formatToCss } from "./css";
import { ARIAL, CALIBRI, CAMBRIA, GEORGIA, type ScriptFace, TIMES_NEW_ROMAN } from "./faces";
import { charsPerLine } from "./metrics";
import { builtinFormats } from "./registry";
import { elementColumnIn } from "./spec";
import { validateFormatSpec } from "./validate";

let browser: Browser;
beforeAll(async () => {
  browser = await (process.env.ENGINE === "webkit" ? webkit : chromium).launch();
});
afterAll(async () => {
  await browser?.close();
});

/** The editor's own CSS, its fonts embedded. */
const EDITOR_CSS =
  readFileSync(new URL("../app/styles.css", import.meta.url), "utf8").replace(
    /url\("\.\.\/ui\/fonts\/([^"/]+)"\)/g,
    (_, file: string) =>
      `url("data:font/woff2;base64,${readFileSync(new URL(`../ui/fonts/${file}`, import.meta.url)).toString("base64")}")`,
  ) + readFileSync(new URL("../editor/stage-format.css", import.meta.url), "utf8");

/** Each paragraph's lines as the page draws them, read character by character. */
function drawnLines(page: Page): Promise<string[][]> {
  return page.evaluate(() => {
    const range = document.createRange();
    return [...document.querySelectorAll(".pl")].map((block) => {
      const lines: string[] = [];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let line = "";
      let top: number | null = null;
      for (
        let node = walker.nextNode() as Text | null;
        node;
        node = walker.nextNode() as Text | null
      ) {
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.height && (top === null || rect.top > top + 4)) {
            if (top !== null) lines.push(line);
            line = "";
            top = rect.top;
          }
          line += node.data[i];
        }
      }
      if (line) lines.push(line);
      return lines.map((text) => text.replace(/\s+/g, " ").trim());
    });
  });
}

test("docs/app/formatting/formats-and-layout.md#FMT-123: actual editor CSS and embedded fonts wrap at the engine's boundaries in every built-in", async () => {
  const css = EDITOR_CSS;
  const page = await browser.newPage();
  try {
    for (const spec of builtinFormats()) {
      for (const type of ["act", "scene", "character", "dialogue", "action"] as const) {
        const cpl = charsPerLine(
          spec,
          elementColumnIn(spec, type).widthIn,
          spec.elements[type].letterSpacing,
        );
        const cases = [
          "W".repeat(cpl - 1),
          "W".repeat(cpl),
          "W".repeat(cpl + 1),
          "WORD ".repeat(12).trim(),
        ];
        for (const text of cases) {
          const layout = paginateDoc(
            { type: "doc", content: [{ type, content: [{ type: "text", text }] }] },
            spec,
          );
          const engineLines = layout.pages.flatMap((p) => p.lines).length;
          await page.setContent(
            `<style>${css}\n${formatToCss(spec)}</style><main class="editor-surface"><section class="play-page"><div class="tiptap"><p class="pl pl-${type}">${text}</p></div></section></main>`,
          );
          await page.evaluate(() => document.fonts.ready);
          const measured = await page.locator(".pl").evaluate((p) => {
            const style = getComputedStyle(p);
            return {
              rows: Math.round(p.getBoundingClientRect().height / parseFloat(style.lineHeight)),
              width: p.clientWidth,
              spacing: style.letterSpacing,
            };
          });
          expect({ format: spec.id, type, text, rows: measured.rows }).toEqual({
            format: spec.id,
            type,
            text,
            rows: engineLines,
          });
        }
      }
    }
  } finally {
    await page.close();
  }
}, 30000);

/**
 * Text that puts its break inside a word at every column: an em dash after a
 * word, two that touch, two a space apart, a dash before the punctuation that
 * closes after it, one after an opening bracket, and a hyphen before a digit.
 */
const DASHES = [
  "a storm—never again",
  "the storm——never again",
  "a storm — — never",
  "(going to—) said",
  "\u201Cgoing to—\u201D he said",
  "(—aside) then",

  "a well-known fact",
  "call 555-1234 now",
  "pages 1–2 and 9—10",
  "at -40 below",
  "ok —40 or x-y",
  "ok x-5 or (-5) or -abc",
];

test("docs/app/formatting/formats-and-layout.md#FMT-198: the page breaks Courier inside a word where the paginator does, at every em dash", async () => {
  const page = await browser.newPage();
  try {
    for (const spec of builtinFormats()) {
      for (const type of ["dialogue", "action"] as const) {
        const cpl = charsPerLine(
          spec,
          elementColumnIn(spec, type).widthIn,
          spec.elements[type].letterSpacing,
        );
        // Each case slid across every column of the line, so its break falls everywhere.
        const texts = DASHES.flatMap((dash) =>
          Array.from({ length: cpl + 1 }, (_, pad) => `${"x".repeat(pad + 1)} ${dash} and on`),
        );
        // A direction prints its brackets, which the page draws by CSS; and capitals by CSS too.
        const expected = texts.map((text) => {
          const lines = paginateDoc(
            { type: "doc", content: [{ type, content: [{ type: "text", text }] }] },
            spec,
          )
            .pages.flatMap((p) => p.lines)
            .map((l) => l.text.replace(/\s+/g, " ").trim().toLowerCase());
          return spec.elements[type].parenWrap ? unwrapped(lines) : lines;
        });
        await page.setContent(
          `<style>${EDITOR_CSS}\n${formatToCss(spec)}</style><main class="editor-surface"><section class="play-page"><div class="tiptap">${texts
            .map((text) => `<p class="pl pl-${type}">${text}</p>`)
            .join("")}</div></section></main>`,
        );
        await page.evaluate(() => document.fonts.ready);
        const drawn = await drawnLines(page);
        for (const [i, text] of texts.entries()) {
          expect({
            format: spec.id,
            type,
            text,
            lines: drawn[i].map((l) => l.toLowerCase()),
          }).toEqual({
            format: spec.id,
            type,
            text,
            lines: expected[i],
          });
        }
      }
    }
  } finally {
    await page.close();
  }
}, 60000);

/** Each measured face, and the files the page draws it from (src/app/styles/tokens.css). */
const MEASURED: [ScriptFace, string][] = [
  [TIMES_NEW_ROMAN, "LiberationSerif"],
  [ARIAL, "LiberationSans"],
  [GEORGIA, "Gelasio"],
  [CALIBRI, "Carlito"],
  [CAMBRIA, "Caladea"],
];

function specIn(face: ScriptFace) {
  const raw = structuredClone(dgModernRaw) as { type: { family: string } };
  raw.type.family = face.family;
  const checked = validateFormatSpec(raw);
  if (!checked.ok) throw new Error(checked.errors.join("\n"));
  return checked.spec;
}

const file = (path: string) => readFileSync(new URL(path, import.meta.url));
/** The page's own name for a face: its alias, unquoted. */
const alias = (face: ScriptFace) => face.pageFamily!.split(",")[0].replace(/"/g, "");
function cssIn(face: ScriptFace, stem: string, spec: ReturnType<typeof specIn>): string {
  const rule = (name: string, weight: number, style: string) =>
    `@font-face { font-family: "${alias(face)}"; font-weight: ${weight}; font-style: ${style}; src: url("data:font/ttf;base64,${file(`../pdf/fonts/${stem}-${name}.ttf`).toString("base64")}") format("truetype"); }`;
  return [
    rule("Regular", 400, "normal"),
    rule("Bold", 700, "normal"),
    rule("Italic", 400, "italic"),
    rule("BoldItalic", 700, "italic"),
    file("../../node_modules/prosemirror-view/style/prosemirror.css").toString(),
    file("../editor/stage-format.css").toString(),
    formatToCss(spec),
  ].join("\n");
}

const WORDS =
  "Iced tea, William whatever's WWII Mmm, lit illicit well-known storm—never minimum jiffy quay harbour lighthouse keeper's if I'll mind it. Twenty-seven years of rain on slate; whose kettle? MMXXVI fill ill wall mummy Wimbledon — a I".split(
    " ",
  );

function paragraphs(count: number): TextNode[][] {
  let seed = 3;
  const pick = () => WORDS[(seed = (seed * 1103515245 + 12345) % 2147483648) % WORDS.length];
  const words = (n: number) => Array.from({ length: n }, pick).join(" ");
  return Array.from({ length: count }, (_, i) => {
    const out: TextNode[] = [{ type: "text", text: `${words(8 + ((i * 11) % 50))} ` }];
    if (i % 3)
      out.push({
        type: "text",
        text: words(2 + (i % 6)),
        marks: [{ type: i % 2 ? "em" : "strong" }],
      });
    out.push({ type: "text", text: ` ${words(3 + ((i * 7) % 40))}` });
    return out;
  });
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The paragraph as the page view draws it: its runs, and a break at each line the paginator marked. */
function html(type: BlockNode["type"], content: TextNode[], breaks: Set<number>): string {
  let at = 0;
  let out = "";
  for (const node of content) {
    let inner = "";
    for (const char of node.text) {
      if (breaks.has(at)) inner += '<br class="pm-tight-break">';
      inner += escape(char);
      at += char.length;
    }
    const mark = node.marks?.[0]?.type;
    out +=
      mark === "strong" ? `<strong>${inner}</strong>` : mark === "em" ? `<em>${inner}</em>` : inner;
  }
  return `<p class="pl pl-${type}" data-pl="${type}">${out}</p>`;
}

/** A direction's lines without the brackets the paginator prints and the page draws by CSS. */
function unwrapped(lines: string[]): string[] {
  return lines.map((line, i) => {
    let out = line;
    if (i === 0) out = out.replace(/^\(/, "");
    if (i === lines.length - 1) out = out.replace(/\)$/, "");
    return out.trim();
  });
}

test.each(MEASURED.map(([face, stem]) => [face.name, face, stem] as const))(
  "docs/app/formatting/formats-and-layout.md#FMT-192: Chromium wraps %s where the paginator does, at every zoom",
  async (_name, face, stem) => {
    const SPEC = specIn(face);
    const CSS = cssIn(face, stem, SPEC);
    const page = await browser.newPage();
    try {
      const cases: {
        type: BlockNode["type"];
        content: TextNode[];
        lines: string[];
        breaks: number[];
      }[] = [];
      for (const type of ["dialogue", "action", "parenthetical"] as const) {
        for (const content of paragraphs(40)) {
          const layout = paginateDoc({ type: "doc", content: [{ type, content }] }, SPEC);
          const lines = layout.pages.flatMap((p) => p.lines).filter((l) => l.kind === "text");
          cases.push({
            type,
            content,
            lines: lines.map((l) => l.text.replace(/\s+/g, " ").trim()),
            // Print offsets to the paragraph's own: a direction prints after its "(".
            breaks: lines
              .filter((l) => l.tight)
              .map((l) => l.end - (SPEC.elements[type].parenWrap ? 1 : 0)),
          });
        }
      }
      const tight = cases.reduce((n, c) => n + c.breaks.length, 0);
      for (const scale of [1, 1.37, 0.85]) {
        await page.setContent(
          `<style>${CSS}</style><main class="editor-surface"><section class="play-page" style="--page-scale: ${scale}"><div class="tiptap ProseMirror">${cases
            .map((c) => html(c.type, c.content, new Set(c.breaks)))
            .join("")}</div></section></main>`,
        );
        await page.evaluate(async (family) => {
          for (const style of ["", "bold ", "italic ", "italic bold "])
            await document.fonts.load(`${style}12pt "${family}"`);
        }, alias(face));
        // The face drawn is the bundled one, all four styles of it, not a fallback.
        expect(
          await page.evaluate(
            (family) =>
              [...document.fonts].filter(
                (f) => f.family.replace(/"/g, "") === family && f.status === "loaded",
              ).length,
            alias(face),
          ),
        ).toBe(4);
        const drawn = await drawnLines(page);
        for (const [i, c] of cases.entries()) {
          expect({ face: face.name, scale, type: c.type, lines: drawn[i] }).toEqual({
            face: face.name,
            scale,
            type: c.type,
            lines: c.type === "parenthetical" ? unwrapped(c.lines) : c.lines,
          });
        }
      }
      expect(tight).toBeGreaterThan(0);
    } finally {
      await page.close();
    }
  },
  60000,
);
