// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Every error the page shows or logs, reported as a crash is
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8).
 *
 * An error is noted where it is raised (`raised.ts`: `raisedError`, the
 * workspace's own errors), with the stack there and the command whose refusal
 * it carries, and reported when the writer is shown it (`reportShown`, from the
 * toast host and from practice's errors in place). An error shown with no
 * note is reported with the stack where it was shown, which for a toast is
 * where the toast was asked for. `reportLogged` reports one the app caught and
 * went on from.
 *
 * Only a fault is reported (`ERROR_SIDE` in error-codes.ts,
 * docs/app/keeping-work/privacy-and-telemetry.md#PRIV-108). A
 * refusal, the app rightly refusing the writer's choice or saying what their
 * computer did, is counted as every shown error is and goes no further: Rust
 * is told of it only to take the failure behind it as shown, so that failure
 * is not then reported as one nobody showed.
 *
 * What crosses to Rust is a code, how it was met, a kind from the closed list,
 * the stack as line and column numbers in the app's own bundle, and a command's
 * name from the closed list: never the words, which name plays and folders.
 * Rust adds the native failure behind it, the app's state and its trail, and
 * decides whether anything is sent at all.
 */
import { telemetry, type PageReportState } from "../storage/ipc";
import { isFault, type ErrorCode } from "./error-codes";
import { originOf, takeOrigin, type Origin } from "./raised";
import { errorWords } from "../storage/refusals";

function send(
  how: "shown" | "logged",
  code: ErrorCode | null,
  origin: Origin,
  fault: boolean,
): void {
  telemetry.reportError({
    code,
    how,
    kind: origin.kind,
    frames: origin.frames,
    command: origin.command ?? null,
    fault,
  });
}

/** The writer was shown an error with code `code` in the words `said` (a title, then its detail). */
export function reportShown(code: ErrorCode, ...said: (string | undefined)[]): void {
  send("shown", code, takeOrigin(said.filter((w): w is string => !!w)), isFault(code));
}

/** An error the app caught and went on from, unshown: always a fault. */
export function reportLogged(thrown: unknown): void {
  send("logged", null, originOf(errorWords(thrown), thrown), true);
}

/** Faults in the app's own code: what a catch written for a fallback never meant to catch. */
const FAULTS: ReadonlySet<string> = new Set([
  "TypeError",
  "RangeError",
  "ReferenceError",
  "EvalError",
  "URIError",
  "InternalError",
  "AggregateError",
]);

/**
 * A catch that goes on from what it caught. A command's refusal is the native
 * side's to report (src-tauri/src/telemetry/report.rs), and a value or a
 * feature that is not there is the fallback the catch was written for; a fault
 * in the app's own code is reported, as one logged.
 */
export function swallowed(caught: unknown): void {
  if (caught instanceof Error && FAULTS.has(caught.name)) reportLogged(caught);
}

/** What the page shows now, for the state a report says it was in. */
let lastState = "";
export function reportState(state: PageReportState): void {
  const said = `${state.surface} ${state.play}`;
  if (said === lastState) return;
  lastState = said;
  telemetry.state(state);
}
