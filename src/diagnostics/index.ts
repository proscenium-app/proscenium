// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The page's side of docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D100: what it tells Rust, and the two
 * Help items a writer uses to hand diagnostics to someone.
 *
 * Nothing here sends anything. `telemetry` asks Rust to record an event from
 * its closed list, and Rust decides — by the switch in Settings › Privacy, and
 * by whether this build can send at all — whether it goes anywhere.
 */
import { formatRegistrySnapshot } from "../format";
import {
  diagnostics as ipc,
  telemetry,
  type LessonMoment,
  type Surface,
  type TutorialChoice,
} from "../storage/ipc";
import type { LessonId, Task } from "../tutorial/lessons";
import type { ToastSpec } from "../ui";
import type { ErrorCode } from "./error-codes";
import { reportShown } from "./report";

export {
  ERROR_CODES,
  raisedError,
  workspaceErrorCode,
  type ErrorCode,
  type ShownError,
} from "./error-codes";
export { pageErrorSignal } from "./page-error";
export { noteRaised } from "./raised";
export { reportLogged, reportState } from "./report";

/**
 * An error was shown: kept in the local log by its code, and reported, with
 * where it was raised, if reports are on (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8).
 * The words only find where it was raised; they never leave the page.
 */
export function errorShown(code: ErrorCode, title = "", detail?: string): void {
  telemetry.record({ name: "error_shown", code });
  reportShown(code, title, detail);
}

/** A surface came on screen. Rust reports each one once a launch. */
export function surfaceShown(surface: Surface): void {
  telemetry.record({ name: "surface_shown", surface });
}

/** A play opened, with the number of plays in the Plays folder — which Rust buckets. */
export function playOpened(playsInFolder: number): void {
  telemetry.record({ name: "play_opened", playsInFolder });
}

/** A PDF was written. */
export function pdfExported(kind: "whole" | "range" | "sides", formatId: string): void {
  telemetry.record({ name: "pdf_exported", kind, format: formatForReports(formatId) });
}

/** A format was saved from the designer. */
export function formatSaved(): void {
  telemetry.record({ name: "format_saved" });
}

/**
 * The tutorials' use (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-95): the one-time
 * invitation, and where each lesson got to. A lesson and a step go by the
 * course's own ids; nothing written in practice does.
 */
export const tutorialUse = {
  offered: (choice: TutorialChoice): void => telemetry.record({ name: "tutorial_offered", choice }),
  lesson: (lesson: LessonId, moment: LessonMoment): void =>
    telemetry.record({ name: "lesson_progress", lesson, moment }),
  stopped: (lesson: LessonId, step: Task): void =>
    telemetry.record({ name: "lesson_stopped", lesson, step }),
};

/**
 * A format as reports and diagnostics name it: a built-in by its id, and a
 * writer's own — including one that overrides a built-in's id — as `user`.
 */
export function formatForReports(id: string): string {
  return formatRegistrySnapshot().isBuiltin(id) ? id : "user";
}

/** The formats in use, as reports name them, each once. */
export function formatsInUse(ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => !!id).map(formatForReports))];
}

type Toast = (t: ToastSpec) => void;

/** Help › Copy Diagnostics, and the button in Settings › About. */
export async function copyDiagnostics(formats: string[], toast: Toast): Promise<void> {
  try {
    await ipc.copy(formats);
    toast({
      kind: "ok",
      title: "Diagnostics copied",
      detail:
        "They include no play, file or folder names. Read them before you paste them anywhere.",
    });
  } catch (e) {
    toast({
      kind: "error",
      title: "The diagnostics could not be copied.",
      detail: String(e),
      code: "E-OTHER",
    });
  }
}
