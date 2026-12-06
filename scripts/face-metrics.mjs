// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Writes the width table of a script face the app carries
 * (docs/app/formatting/formats-and-layout.md#FMT-189) from its bundled font
 * files: every character each style maps, with its advance in font units,
 * run-length coded over consecutive characters of the same width. The
 * paginator measures with this table, and `src/format/faces.test.ts` holds it
 * against the same files, so a font file replaced without the table fails.
 *
 * The measuring is src/format/face-table.ts's, which the app also measures a
 * font installed on the computer with
 * (docs/app/formatting/formats-and-layout.md#FMT-200).
 *
 *   node scripts/face-metrics.mjs          # write src/format/faces/*.json
 *   node scripts/face-metrics.mjs --check  # fail if a table differs from its files
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { faceTable as measure, styleWidths } from "../src/format/face-table.ts";

export { styleWidths };

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Each measured face: its table and the four files it is read from. */
export const MEASURED_FACES = [
  ["liberation-serif", "LiberationSerif"],
  ["liberation-sans", "LiberationSans"],
  ["gelasio", "Gelasio"],
  ["carlito", "Carlito"],
  ["caladea", "Caladea"],
].map(([table, stem]) => ({
  table: `src/format/faces/${table}.json`,
  files: {
    regular: `src/pdf/fonts/${stem}-Regular.ttf`,
    bold: `src/pdf/fonts/${stem}-Bold.ttf`,
    italic: `src/pdf/fonts/${stem}-Italic.ttf`,
    boldItalic: `src/pdf/fonts/${stem}-BoldItalic.ttf`,
  },
}));

/** A face's whole table, as the JSON file holds it. */
export function faceTable(files, read = (path) => readFileSync(`${ROOT}${path}`)) {
  return measure(
    Object.fromEntries(
      Object.entries(files).map(([style, path]) => [style, new Uint8Array(read(path))]),
    ),
  );
}

/** The table written one run to a line, so a diff of it reads. */
export function serializeTable(table) {
  const style = ([key, value]) =>
    `    ${JSON.stringify(key)}: {\n      "missing": ${value.missing},\n      "runs": [\n${value.runs
      .map((run) => `        [${run.join(", ")}]`)
      .join(",\n")}\n      ]\n    }`;
  return `{\n  "name": ${JSON.stringify(table.name)},\n  "unitsPerEm": ${table.unitsPerEm},\n  "styles": {\n${Object.entries(
    table.styles,
  )
    .map(style)
    .join(",\n")}\n  }\n}\n`;
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const face of MEASURED_FACES) {
    const text = serializeTable(faceTable(face.files));
    const path = `${ROOT}${face.table}`;
    if (check) {
      let current = "";
      try {
        current = readFileSync(path, "utf8");
      } catch {}
      if (current !== text) {
        console.error(
          `${face.table} differs from its font files: run node scripts/face-metrics.mjs`,
        );
        stale += 1;
      }
    } else {
      writeFileSync(path, text);
      console.log(`wrote ${face.table}`);
    }
  }
  if (stale) process.exit(1);
}
