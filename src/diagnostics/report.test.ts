// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The page's error reports (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8):
 * a refusal is known by its command, an error by where it was raised, and
 * nothing the writer was shown crosses to Rust.
 */
import { beforeEach, expect, mock, test } from "bun:test";
import type { PageErrorReport, PageReportState } from "../storage/ipc";

const sent: PageErrorReport[] = [];
const states: PageReportState[] = [];
// The rest of the module stays as it is: the mock is the whole run's.
const ipc = await import("../storage/ipc");
mock.module("../storage/ipc", () => ({
  ...ipc,
  telemetry: {
    ...ipc.telemetry,
    reportError: (report: PageErrorReport) => sent.push(report),
    state: (state: PageReportState) => states.push(state),
  },
}));

const { forgetRefusals, noteRefusal, refusedCommand } = await import("../storage/refusals");
const { forgetNotes, noteRaised, takeOrigin } = await import("./raised");
const { reportLogged, reportShown, reportState, swallowed } = await import("./report");

const PLAY =
  "“Hamlet” couldn't be opened: /Users/writer/Plays/Hamlet is in use by another process.";

beforeEach(() => {
  sent.length = 0;
  states.length = 0;
  forgetRefusals();
  forgetNotes();
});

test("a refusal is known by its words in what the writer is shown, newest first, briefly", () => {
  const t = 1_000_000;
  noteRefusal("vault_list", "The folder is in use by another process.");
  noteRefusal("vault_open", "/Users/writer/Plays/Hamlet is in use by another process.");
  expect(refusedCommand(PLAY)).toBe("vault_open");
  expect(refusedCommand("Something else entirely.")).toBeUndefined();
  // Words too short to tell one refusal from another say nothing.
  forgetRefusals();
  noteRefusal("vault_read", "in");
  expect(refusedCommand(PLAY)).toBeUndefined();
  // A refusal half a minute old is not the one shown now.
  forgetRefusals();
  noteRefusal("vault_read", new Error("is in use by another process"));
  expect(refusedCommand(PLAY, Date.now() + 31_000)).toBeUndefined();
  expect(refusedCommand(PLAY, Date.now())).toBe("vault_read");
  expect(t).toBe(1_000_000);
});

test("an error noted where it is raised is reported with that note when it is shown", () => {
  noteRefusal("vault_open", "/Users/writer/Plays/Hamlet is in use by another process.");
  noteRaised(PLAY, PLAY);
  // The setter noting the same words after keeps the first, fuller note.
  noteRaised(PLAY);
  reportShown("E-PLAY-OPEN", PLAY);
  expect(sent).toEqual([
    {
      code: "E-PLAY-OPEN",
      how: "shown",
      kind: "CommandRefused",
      frames: expect.any(Array),
      command: "vault_open",
      fault: true,
    },
  ]);
  // Taken once: the same words shown again are where they were shown.
  reportShown("E-PLAY-OPEN", PLAY);
  expect(sent[1]?.command).toBe("vault_open");
  expect(sent[1]?.kind).toBe("CommandRefused");
});

test("a note is found by the toast's title, then its detail, and a stale one is not used", () => {
  noteRaised("The detail", new TypeError("x is undefined"));
  reportShown("E-SAVE", "A title", "The detail");
  expect(sent[0]).toMatchObject({ code: "E-SAVE", kind: "TypeError", command: null });
  const now = Date.now();
  noteRaised("Old words", new RangeError("too far"), now - 61_000);
  expect(takeOrigin(["Old words"], now).kind).toBe("Raised");
});

test("a thrown error's own name is its kind, and a name off the list is Error", () => {
  const odd = new Error("x");
  odd.name = "Ophelia";
  noteRaised("odd", odd);
  expect(takeOrigin(["odd"]).kind).toBe("Error");
  noteRaised("abort", new DOMException("stopped", "AbortError"));
  expect(takeOrigin(["abort"]).kind).toBe("AbortError");
  expect(takeOrigin(["never noted"]).kind).toBe("Raised");
});

test("nothing the writer was shown, nor the error's words, is in a report", () => {
  noteRefusal("vault_open", "/Users/writer/Plays/Hamlet is in use by another process.");
  noteRaised(PLAY, new Error(PLAY));
  reportShown("E-PLAY-OPEN", PLAY, "Hamlet's detail");
  reportLogged(new TypeError(`Cannot read properties of undefined reading ${PLAY}`));
  const said = JSON.stringify(sent);
  for (const word of ["Hamlet", "/Users", "writer", "in use", "Cannot read"])
    expect(said).not.toContain(word);
  expect(Object.keys(sent[0] ?? {}).sort()).toEqual([
    "code",
    "command",
    "fault",
    "frames",
    "how",
    "kind",
  ]);
  expect(sent[1]).toMatchObject({ code: null, how: "logged", kind: "TypeError" });
});

test("a refusal is told as one, so Rust takes its failure as shown and reports nothing", () => {
  noteRefusal("vault_write", "/Users/writer/Plays/Hamlet/script.fountain is locked.");
  reportShown(
    "E-SAVE-LOCKED",
    "“Hamlet” couldn't be saved: /Users/writer/Plays/Hamlet/script.fountain is locked.",
  );
  reportShown("E-NAME-TAKEN", "“Hamlet” is already there, so it was left alone.");
  reportShown("E-PLAY-CREATE", "The play could not be made.");
  expect(sent.map((r) => [r.code, r.fault])).toEqual([
    ["E-SAVE-LOCKED", false],
    ["E-NAME-TAKEN", false],
    ["E-PLAY-CREATE", true],
  ]);
  expect(sent[0]?.command).toBe("vault_write");
});

test("a swallowed fault in the app's own code is reported; a fallback's catch is not", () => {
  swallowed(new TypeError("undefined is not a function"));
  swallowed(new RangeError("Invalid array length"));
  // What a catch is written for: a refusal (the native side reports it), a
  // value that is not there, storage that is not available.
  swallowed("vault_read refused");
  swallowed(new SyntaxError("Unexpected token in JSON"));
  swallowed(new DOMException("denied", "SecurityError"));
  swallowed(new DOMException("full", "QuotaExceededError"));
  swallowed(new Error("plain"));
  expect(sent.map((r) => r.kind)).toEqual(["TypeError", "RangeError"]);
  expect(sent.every((r) => r.how === "logged" && r.code === null && r.fault)).toBe(true);
});

test("the page's state is told once per change", () => {
  reportState({ surface: "plays", play: "none" });
  reportState({ surface: "plays", play: "none" });
  reportState({ surface: "script", play: "practice" });
  expect(states).toEqual([
    { surface: "plays", play: "none" },
    { surface: "script", play: "practice" },
  ]);
});
