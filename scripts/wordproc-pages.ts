// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * wordproc-pages — where a word processor starts each page of an exported
 * .docx and .odt, against the engine's pages
 * (docs/app/formatting/formats-and-layout.md#FMT-157).
 *
 *   bun scripts/wordproc-pages.ts export <dir>
 *       The sample vault's plays, the sample play, the format sampler, a long
 *       seeded play and two plays that end a page on a dual pair, in every
 *       built-in format and in Dramatists Guild Modern set in Times New Roman:
 *       each as a .pdf, .docx and .odt, with the engine's pages in engine.json.
 *   bun scripts/wordproc-pages.ts web <dir> <address>
 *       Each .docx, read from <address>/<file> by the most common .docx
 *       reader's free online viewer, and saved as the PDF the viewer makes of
 *       it ("Download as PDF"), in rendered-web/. The viewer fetches the file
 *       itself, so <address> must be public: copies of the synthetic files
 *       exported here, taken down once the PDFs are saved. Headless Chromium,
 *       through Playwright; nothing is signed in.
 *   bun scripts/wordproc-pages.ts render <dir>
 *       Each .docx and .odt through a headless word processor (`soffice`) to a
 *       PDF, unless that PDF is there already, and every PDF's words with
 *       their boxes (`pdftotext -bbox`), the viewer's included. Both must be
 *       on PATH; it runs at low priority, with a profile of its own.
 *   bun scripts/wordproc-pages.ts compare <dir>
 *       Page counts, and how many rendered pages start on the word the
 *       engine's page starts on; each page that does not, by how many lines.
 *       The viewer's PDFs are the `web` columns.
 *
 * A rendered page's first words are found in the engine's word stream after
 * the previous page's, longest probe first, so a one-word cue repeated through
 * a scene does not match the wrong one. The engine's continued markers are
 * left out of the stream: the word processor repeats none
 * (docs/app/formatting/formats-and-layout.md#FMT-148).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Measured } from "./wordproc-pages-export";

function render(dir: string): void {
  const run = (cmd: string, args: string[]) =>
    execFileSync("nice", ["-n", "15", cmd, ...args], { cwd: dir, stdio: "pipe" });
  const bbox = join(dir, "bbox");
  mkdirSync(bbox, { recursive: true });
  const profile = `file://${join(dir, "profile")}`;
  for (const type of ["docx", "odt"]) {
    const files = readdirSync(dir).filter((f) => f.endsWith(`.${type}`));
    const pdfOf = (f: string) => join(dir, `rendered-${type}`, f.replace(/\.\w+$/, ".pdf"));
    const missing = files.filter((f) => !existsSync(pdfOf(f)));
    if (missing.length)
      run("soffice", [
        `-env:UserInstallation=${profile}`,
        "--headless",
        "--convert-to",
        "pdf",
        "--outdir",
        `rendered-${type}`,
        ...missing,
      ]);
    for (const f of files) run("pdftotext", ["-bbox", pdfOf(f), join(bbox, `${basename(f)}.html`)]);
  }
  const viewer = join(dir, "rendered-web");
  if (existsSync(viewer))
    for (const f of readdirSync(viewer).filter((f) => f.endsWith(".pdf")))
      run("pdftotext", ["-bbox", join(viewer, f), join(bbox, f.replace(/\.pdf$/, ".web.html"))]);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".pdf")))
    run("pdftotext", ["-bbox", f, join(bbox, `${basename(f)}.html`)]);
  const version = execFileSync("soffice", ["--version"], { encoding: "utf8" }).trim();
  writeFileSync(join(bbox, "version.txt"), `${version}\n`);
  console.log(`rendered with ${version}`);
}

/** The free online viewer of the most common .docx reader, given a file's public address. */
const VIEWER = "https://view.officeapps.live.com/op/view.aspx?src=";

async function web(dir: string, address: string): Promise<void> {
  const { chromium } = await import("playwright");
  const out = join(dir, "rendered-web");
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const files = readdirSync(dir).filter((f) => f.endsWith(".docx"));
    for (const [i, file] of files.entries()) {
      const pdf = join(out, file.replace(/\.docx$/, ".pdf"));
      if (existsSync(pdf)) continue;
      const page = await context.newPage();
      page.setDefaultTimeout(90_000);
      try {
        await page.goto(VIEWER + encodeURIComponent(`${address.replace(/\/$/, "")}/${file}`));
        const viewer = page.frameLocator("#wacframe");
        await viewer.getByRole("button", { name: "More", exact: true }).click();
        await viewer.getByRole("menuitem", { name: "Download as PDF" }).click();
        const saved = page.waitForEvent("download");
        await viewer
          .locator("[role=dialog] button, [role=alertdialog] button")
          .filter({ hasText: /^Download$/ })
          .click();
        await (await saved).saveAs(pdf);
        console.log(`${i + 1}/${files.length} ${file}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

interface Word {
  x: number;
  y: number;
  y2: number;
  w: string;
}

function pagesOf(file: string): { height: number; words: Word[] }[] {
  const html = readFileSync(file, "utf8");
  const entity: Record<string, string> = {
    "&amp;": "&",
    "&apos;": "'",
    "&quot;": '"',
    "&lt;": "<",
    "&gt;": ">",
  };
  return [...html.matchAll(/<page width="[\d.]+" height="([\d.]+)">([\s\S]*?)<\/page>/g)].map(
    (m) => ({
      height: +m[1],
      words: [
        ...m[2].matchAll(
          /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">([^<]*)<\/word>/g,
        ),
      ].map((w) => ({
        x: +w[1],
        y: +w[2],
        y2: +w[3],
        w: w[4].replace(/&\w+;/g, (e) => entity[e] ?? e),
      })),
    }),
  );
}

const norm = (w: string) => w.toUpperCase().replace(/[^A-Z0-9']/g, "");

/**
 * Each rendered page's first body words in reading order: rows top to bottom,
 * each left to right, cut at a wide gap (the second speech of a pair).
 */
function firstWords(file: string, margins: Measured["marginsPt"]): string[][] {
  return pagesOf(file).map((page) => {
    const body = page.words.filter(
      (w) => w.y >= margins.top - 3 && w.y2 <= page.height - margins.bottom + 3,
    );
    const rows: Word[][] = [];
    for (const w of [...body].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows.find((r) => Math.abs(r[0].y - w.y) < 3);
      if (row) row.push(w);
      else rows.push([w]);
    }
    const out: string[] = [];
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      for (const [i, w] of row.entries()) {
        if (i && w.x - row[i - 1].x > 150) break;
        out.push(norm(w.w));
      }
      if (out.length >= 12) break;
    }
    return out.filter(Boolean);
  });
}

/** Where `words` starts in `stream`, from `from` on: the longest probe that matches. */
function locate(stream: { w: string }[], words: string[], from: number): number {
  for (const n of [12, 8, 5, 3, 2, 1]) {
    const probe = words.slice(0, n);
    if (!probe.length || probe.length < Math.min(n, words.length)) continue;
    for (let i = from; i < stream.length; i++)
      if (probe.every((w, j) => stream[i + j]?.w === w)) return i;
  }
  return -1;
}

function compare(dir: string): void {
  const measured = JSON.parse(readFileSync(join(dir, "engine.json"), "utf8")) as Record<
    string,
    Measured
  >;
  const rows: Record<string, string | number>[] = [];
  const notes: string[] = [];
  for (const [key, { marginsPt, pages }] of Object.entries(measured)) {
    const stream: { w: string; page: number; line: number }[] = [];
    let line = 0;
    for (const p of pages)
      for (const l of p.lines) {
        if (l.k === "contd") continue;
        for (const w of l.x.split(/\s+/).map(norm).filter(Boolean))
          stream.push({ w, page: p.n, line });
        line++;
      }
    const starts = new Map<number, number>();
    for (const [i, x] of stream.entries()) if (!starts.has(x.page)) starts.set(x.page, i);
    const pdf = join(dir, "bbox", `${key}.pdf.html`);
    const row: Record<string, string | number> = {
      key,
      engine: pages.length,
      pdf: existsSync(pdf) ? pagesOf(pdf).length : "-",
    };
    for (const type of ["docx", "odt", "web"]) {
      const file = join(dir, "bbox", `${key}.${type}.html`);
      if (!existsSync(file)) continue;
      const firsts = firstWords(file, marginsPt);
      let from = 0;
      let same = 0;
      const off: string[] = [];
      firsts.forEach((words, i) => {
        const at = i === 0 ? 0 : locate(stream, words, from);
        if (at >= 0) from = at + 1;
        const engine = starts.get(i + 1);
        if (at === engine) same++;
        else if (at < 0) off.push(`p${i + 1} not found (${words.slice(0, 4).join(" ")})`);
        else {
          const delta = engine === undefined ? null : stream[at].line - stream[engine].line;
          off.push(
            `p${i + 1} ${delta === null ? "past the engine's last page" : `${delta > 0 ? "+" : ""}${delta} lines`}`,
          );
        }
      });
      row[type] = firsts.length;
      row[`${type} starts`] = `${same}/${Math.min(firsts.length, pages.length)}`;
      if (off.length)
        notes.push(
          `${key}.${type}: ${off.slice(0, 8).join(", ")}${off.length > 8 ? `, and ${off.length - 8} more` : ""}`,
        );
    }
    rows.push(row);
  }
  console.table(rows);
  if (notes.length) console.log(notes.join("\n"));
  const version = join(dir, "bbox", "version.txt");
  if (existsSync(version)) console.log(`rendered with ${readFileSync(version, "utf8").trim()}`);
}

const [command, target, address] = process.argv.slice(2);
if (
  !target ||
  !["export", "web", "render", "compare"].includes(command) ||
  (command === "web") !== Boolean(address)
) {
  console.error(
    "usage: bun scripts/wordproc-pages.ts export|render|compare <dir>, or web <dir> <address>",
  );
  process.exit(2);
}
const dir = resolve(target);
if (command === "export") await (await import("./wordproc-pages-export")).exportAll(dir);
else if (command === "web") await web(dir, address);
else if (command === "render") render(dir);
else compare(dir);
