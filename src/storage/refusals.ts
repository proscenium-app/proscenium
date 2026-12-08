// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The page's last few native refusals, so a report of an error can say which
 * command's refusal it was (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8).
 *
 * A command refuses with words: the system's, or the app's, and they may name
 * a play or a folder. They are kept here only to be recognised in the
 * sentence the writer is then shown, which often carries them whole; they
 * never leave the page. Only the command's name, from the app's own closed
 * list, goes into a report. No imports: `ipc.ts` notes every refusal here, and
 * the report's notes (src/diagnostics/raised.ts) read them.
 */

const KEPT = 20;
/** A refusal older than this is not the one an error now shown is about. */
const WITHIN_MS = 30_000;
/** Words this short are in too many sentences to tell one refusal by. */
const SHORTEST = 4;

const refusals: { words: string; command: string; at: number }[] = [];

function wordsOf(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  try {
    return String(e);
  } catch {
    return "";
  }
}

/** A command refused: its name, and the words it refused with. */
export function noteRefusal(command: string, e: unknown): void {
  refusals.push({ words: wordsOf(e), command, at: Date.now() });
  if (refusals.length > KEPT) refusals.shift();
}

/**
 * The command whose refusal `said` carries, newest first: the sentence a
 * writer is shown, or the error the page caught. None when no recent refusal's
 * words are in it.
 */
export function refusedCommand(said: string, now = Date.now()): string | undefined {
  for (let i = refusals.length - 1; i >= 0; i--) {
    const r = refusals[i];
    if (now - r.at > WITHIN_MS) break;
    if (r.words.length >= SHORTEST && said.includes(r.words)) return r.command;
  }
  return undefined;
}

/** What an error says, as the page has it: never sent. */
export const errorWords = wordsOf;

/** For tests: forget every refusal. */
export function forgetRefusals(): void {
  refusals.length = 0;
}
