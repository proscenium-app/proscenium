// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The plays and files `bun scripts/wordproc-pages.ts export` writes, kept apart
 * so rendering and comparing need none of the app's source.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FORMAT_SAMPLER } from "../src/app/formats/sampler";
import { faceOf, type FormatSpec, TIMES_NEW_ROMAN } from "../src/format";
import { maxLinesPerPage } from "../src/format/spec";
import { validateFormatSpec } from "../src/format/validate";
import { parse } from "../src/fountain";
import { paginateDoc } from "../src/layout";
import { renderPdf } from "../src/pdf/render";
import { writeScriptDocument } from "../src/wordproc";
import { SAMPLE_PLAY } from "../src/workspace/sample-play";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/** The PDF's faces by the face a format names: the files the renderer embeds. */
const STEM: Record<string, string> = {
  "courier-prime": "CourierPrime",
  "courier-new": "LiberationMono",
  "times-new-roman": "LiberationSerif",
  arial: "LiberationSans",
  georgia: "Gelasio",
  calibri: "Carlito",
  cambria: "Caladea",
};

const BUILT_IN = [
  "dg-modern",
  "dg-traditional",
  "dg-musical",
  "samuel-french",
  "sketch-comedy",
  "stage-uk",
  "stage-us-modern",
];

/** What the engine made of one play in one format, for `compare`. */
export interface Measured {
  marginsPt: { top: number; bottom: number };
  pages: { n: number; rows: number; lines: { k: string; x: string }[] }[];
}

function format(id: string, change?: (raw: Record<string, unknown>) => void): FormatSpec {
  const raw = JSON.parse(readFileSync(join(ROOT, `formats/${id}.json`), "utf8"));
  change?.(raw);
  const v = validateFormatSpec(raw);
  if (!v.ok) throw new Error(`${id}: ${v.errors.join("; ")}`);
  return v.spec;
}

/** A long play from a fixed seed: speeches of every length, directions, pairs and lyrics. */
function seededPlay(): string {
  let seed = 20261204;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const WORDS = (
    "the a of and to in that it was for on with as at be this from have or had by not but what " +
    "all were when we there can an your which their said if do will each about how up out them " +
    "then she many some so would other into more two like see time could no make than first been " +
    "who now people made over did down only way find use may water long little very after words " +
    "called just where most know get through back much before go good new write our used man too " +
    "any day same right look think also around another came come work three word must because " +
    "does part even place well such here take why things help put years different away again off " +
    "went old number great tell say small every found still between name should home big give " +
    "air line set own under read last never left end along while might next sound below saw " +
    "something thought both few those always looked show large often together asked house world"
  ).split(" ");
  const sentence = (min: number, max: number) => {
    const w = Array.from({ length: min + Math.floor(rnd() * (max - min + 1)) }, () => pick(WORDS));
    w[0] = w[0][0].toUpperCase() + w[0].slice(1);
    return `${w.join(" ")}${pick([".", ".", ".", "?", "!", "—"])}`;
  };
  const para = (n: number) => Array.from({ length: n }, () => sentence(3, 14)).join(" ");
  const CAST = ["ANNA", "BEN", "CLARA", "DESMOND", "EVELYN"];
  const lines = [
    "Title: The Long Table",
    "Credit: a play in two acts by",
    "Author: A. Playwright",
    "Draft date: 2026-12-04",
    "",
  ];
  for (const [act, scenes] of [
    ["ONE", 5],
    ["TWO", 4],
  ] as const) {
    lines.push(`# ACT ${act}`, "");
    for (let s = 1; s <= scenes; s++) {
      lines.push(`## SCENE ${s}`, "", para(2 + Math.floor(rnd() * 4)), "");
      const speeches = 22 + Math.floor(rnd() * 18);
      for (let i = 0; i < speeches; i++) {
        const r = rnd();
        if (r < 0.12) lines.push(para(1 + Math.floor(rnd() * 6)), "");
        else if (r < 0.17) {
          const a = pick(CAST);
          const b = pick(CAST.filter((c) => c !== a));
          lines.push(a, sentence(3, 12), "", `${b} ^`, sentence(3, 12), "");
        } else if (r < 0.2) {
          lines.push(pick(CAST), ...Array.from({ length: 4 }, () => `~${sentence(4, 8)}`), "");
        } else {
          lines.push(pick(CAST));
          if (rnd() < 0.25)
            lines.push(
              `(${sentence(2, 6)
                .replace(/[.?!—]$/, "")
                .toLowerCase()})`,
            );
          const len = rnd();
          const n =
            len < 0.5 ? 1 : len < 0.8 ? 2 + Math.floor(rnd() * 3) : 6 + Math.floor(rnd() * 14);
          lines.push(para(n), "");
        }
      }
      lines.push(s === scenes ? "> CURTAIN." : "> BLACKOUT.", "");
    }
  }
  return lines.join("\n");
}

/**
 * A play whose first page a dual pair fills to its last row, followed by
 * `tail`: an act that opens a page, or nothing. The case that once ended a
 * word processor's file on a page the PDF does not have
 * (docs/app/formatting/formats-and-layout.md#FMT-209).
 */
function pairFillsPage(spec: FormatSpec, tail: string): string {
  const capacity = maxLinesPerPage(spec);
  for (let n = 0; n < capacity; n++) {
    for (let left = 1; left <= 4; left++) {
      const body = Array.from({ length: n }, (_, i) => `Line ${i + 1} of the room.\n`).join("\n");
      const said = Array.from({ length: left }, (_, i) => `Left ${i + 1}.`).join("\n");
      const src = `Title: Edge\n\n# ACT ONE\n\n## SCENE 1\n\n${body}\nMARA\n${said}\n\nJONAH ^\nRight.\n\n${tail}`;
      const { doc, frontMatter } = parse(src);
      const pages = paginateDoc(doc, spec, { title: "Edge", frontMatter }).pages;
      const last = pages[0].lines[pages[0].lines.length - 1];
      const after = pages[1]?.lines[0]?.text ?? "";
      if (
        pages[0].usedRows === capacity &&
        /RIGHT|LEFT/i.test(last.text) &&
        (tail ? /ACT TWO/.test(after) : pages.length === 1)
      )
        return src;
    }
  }
  throw new Error(`no play fills a page with a pair in ${spec.id}`);
}

export async function exportAll(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const ttf = (name: string) =>
    new Uint8Array(readFileSync(join(ROOT, `src/pdf/fonts/${name}.ttf`)));
  const faces = (stem: string) => ({
    regular: ttf(`${stem}-Regular`),
    bold: ttf(`${stem}-Bold`),
    italic: ttf(`${stem}-Italic`),
    boldItalic: ttf(`${stem}-BoldItalic`),
  });
  const vault = (name: string) =>
    readFileSync(join(ROOT, `sample-vault/${name}/${name}.fountain`), "utf8");

  const formats: Record<string, FormatSpec> = Object.fromEntries(
    BUILT_IN.map((id) => [id, format(id)]),
  );
  formats["dg-modern-tnr"] = format("dg-modern", (raw) => {
    (raw.type as { family: string }).family = TIMES_NEW_ROMAN.family;
  });
  // The act and scene in the header: a .docx or .rtf section at each heading.
  const numbered = format("dg-modern", (raw) => {
    raw.id = "dg-numbered";
    (raw.header as { content: unknown }).content = { right: "{actRoman}-{sceneNumber}-{page}" };
  });

  const runs: { play: string; source: string; formats: Record<string, FormatSpec> }[] = [
    ...Object.entries({
      water: vault("The Weight of Water"),
      lighthouse: vault("The Lighthouse"),
      sample: SAMPLE_PLAY,
      sampler: FORMAT_SAMPLER,
      long: seededPlay(),
    }).map(([play, source]) => ({ play, source, formats })),
    {
      play: "pair-before-act",
      source: pairFillsPage(numbered, "# ACT TWO\n\n## SCENE 1\n\nMARA\nOn.\n"),
      formats: { "dg-numbered": numbered },
    },
    {
      play: "pair-at-end",
      source: pairFillsPage(formats["dg-modern"], ""),
      formats: { "dg-modern": formats["dg-modern"] },
    },
  ];

  const measured: Record<string, Measured> = {};
  for (const run of runs) {
    for (const [id, spec] of Object.entries(run.formats)) {
      const key = `${run.play}__${id}`;
      const { doc, frontMatter } = parse(run.source);
      const meta = { title: frontMatter.title, frontMatter };
      const fonts = faces(STEM[faceOf(spec).id]);
      const layout = paginateDoc(doc, spec, meta);
      const common = { doc, spec, meta, frontMatter, frontSheets: [], language: "en-US" };
      writeFileSync(join(dir, `${key}.pdf`), await renderPdf({ ...common, layout, fonts }));
      const embeds = faceOf(spec).document.embeds ? fonts : null;
      for (const type of ["docx", "odt"] as const)
        writeFileSync(join(dir, `${key}.${type}`), writeScriptDocument(type, common, embeds));
      measured[key] = {
        marginsPt: { top: spec.page.margins.top * 72, bottom: spec.page.margins.bottom * 72 },
        pages: layout.pages.map((p) => ({
          n: p.pageNumber,
          rows: p.usedRows,
          lines: p.lines.map((l) => ({ k: l.kind, x: l.text })),
        })),
      };
    }
  }
  writeFileSync(join(dir, "engine.json"), JSON.stringify(measured));
  console.log(`${Object.keys(measured).length} plays and formats exported to ${dir}`);
}
