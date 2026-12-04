// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where an error the page is about to show was raised
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8): its kind, its
 * stack as numbers in the app's own bundle, and the command whose refusal it
 * carries. `report.ts` takes the note when the writer is shown the error.
 *
 * Notes are keyed by the words the error is shown with, and those words never
 * leave the page. Nothing here sends anything, and nothing here reaches the
 * IPC layer, so `error-codes.ts` notes each error it names without pulling it in.
 */
import words from "../../services/edge/error-vocabulary.json";
import { stackFrames, type PageFrame } from "./page-error";
import { errorWords, refusedCommand } from "../storage/refusals";

const PAGE_KINDS: ReadonlySet<string> = new Set(words.pageKinds);

export interface Origin {
  kind: string;
  frames: PageFrame[];
  command?: string;
  at: number;
}

/** Notes by the words they are shown with; a few, briefly. */
const raised = new Map<string, Origin>();
const NOTES_KEPT = 20;
/** A note older than this is not the error being shown now. */
const NOTE_MS = 60_000;

/** The kind, stack and command of an error raised here and now, or caught as `thrown`. */
export function originOf(said: string, thrown?: unknown, now = Date.now()): Origin {
  const command =
    refusedCommand(said, now) ??
    (thrown === undefined ? undefined : refusedCommand(errorWords(thrown), now));
  let kind = command ? "CommandRefused" : "Raised";
  let frames: PageFrame[] = [];
  if (thrown instanceof Error) {
    kind = PAGE_KINDS.has(thrown.name) ? thrown.name : "Error";
    if (typeof thrown.stack === "string") frames = stackFrames(thrown.stack);
  }
  if (!frames.length) frames = stackFrames(new Error().stack ?? "");
  return { kind, frames, command, at: now };
}

/**
 * An error about to be shown with the words `said`, noted where it is raised.
 * A note already made with the error itself is kept: it says more.
 */
export function noteRaised(said: string, thrown?: unknown, now = Date.now()): void {
  if (!said) return;
  const had = raised.get(said);
  if (had && thrown === undefined && now - had.at < NOTE_MS) return;
  raised.delete(said);
  raised.set(said, originOf(said, thrown, now));
  while (raised.size > NOTES_KEPT) {
    const oldest = raised.keys().next().value;
    if (oldest === undefined) break;
    raised.delete(oldest);
  }
}

/**
 * The note for an error shown now with the words `said` (a title, then its
 * detail), taken once; else where it is shown.
 */
export function takeOrigin(said: readonly string[], now = Date.now()): Origin {
  for (const words of said) {
    const noted = raised.get(words);
    if (!noted) continue;
    raised.delete(words);
    if (now - noted.at < NOTE_MS) return noted;
  }
  return originOf(said.join("\n"), undefined, now);
}

/** For tests: forget every note. */
export function forgetNotes(): void {
  raised.clear();
}
