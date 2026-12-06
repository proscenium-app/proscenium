// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The brackets a format draws, and a line that already has its own
 * (docs/app/formatting/formats-and-layout.md#FMT-127).
 *
 * A bracketing format draws `(` and `)` around a stage direction (Dramatists
 * Guild — Traditional, Musical, Samuel French) or a parenthetical. A writer
 * who typed the brackets in a format that draws none, or a direction made of
 * a parenthetical with no cue over it, already has them, and the format drew
 * a second pair: `((JANE wipes the counter.))`, on the page and in the PDF.
 * So a format draws no brackets around a line that opens with `(` and closes
 * with the `)` that matches it. The file is not touched: the same play prints
 * single brackets in every format, through a change of format either way.
 *
 * The page (css.ts, by the `pl-own-brackets` class the editor puts on such a
 * line) and the paginator (layout/engine.ts) ask the same question here, so
 * the line the page draws is the line the PDF prints.
 */

/** The class the editor puts on a line that carries its own brackets. */
export const OWN_BRACKETS_CLASS = "pl-own-brackets";

/**
 * Does `text` open with `(` and close with the `)` that matches it? Spaces
 * around it are not counted. `(a) and (b)` does not: its first bracket closes
 * after `a`, and the format's pair is what makes it one bracketed line.
 */
export function hasOwnBrackets(text: string): boolean {
  const line = text.trim();
  if (line.length < 2 || !line.startsWith("(") || !line.endsWith(")")) return false;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0 && i < line.length - 1) return false;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}
