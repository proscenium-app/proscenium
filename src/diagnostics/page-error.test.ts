// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { chunkNumber, pageErrorSignal, stackFrames } from "./page-error";
const ABC = chunkNumber("index-abc.js");
const A = chunkNumber("index-a.js");
test("WebKit stacks keep bounded numeric bundle locations, no names or paths", () => {
  expect(
    stackFrames(
      "save@tauri://localhost/assets/index-abc.js:12:34\nclick@tauri://localhost/assets/index-abc.js:56:78",
    ),
  ).toEqual([
    { lineno: 12, colno: 34, chunk: ABC },
    { lineno: 56, colno: 78, chunk: ABC },
  ]);
  expect(stackFrames("f@tauri://localhost/assets/index-a.js:1:2\n".repeat(100))).toHaveLength(64);
});
test("Chromium stacks skip the message and accept only this page's bundle", () => {
  const origin = "http://127.0.0.1:5000";
  expect(
    stackFrames(
      `Secret /Users/writer/Plays\n    at save (${origin}/assets/index-a.js:1:234)\n    at bad (https://other.invalid/assets/index-a.js:1:2)`,
      origin,
    ),
  ).toEqual([{ lineno: 1, colno: 234, chunk: A }]);
});
test("message text, source filenames and arbitrary stack locations never cross IPC", () => {
  for (const place of [
    "file:///Users/writer/Plays/Secret.js:1:2",
    "tauri://localhost/src/App.tsx:1:2",
    "tauri://localhost/assets/Secret.fountain:1:2",
    "tauri://localhost/assets/a.js:0:2",
    "tauri://localhost/assets/a.js?title=Secret:1:2",
  ])
    expect(stackFrames(`f@${place}`)).toEqual([]);
  const e = new TypeError("Could not save Secret");
  e.stack = "save@tauri://localhost/assets/index-a.js:1:2";
  expect(pageErrorSignal(e)).toEqual({
    name: "TypeError",
    frames: [{ lineno: 1, colno: 2, chunk: A }],
  });
});
test("a closed failure name and validated fallback are all an incomplete error can supply", () => {
  const e = new Error("Secret");
  e.name = "Ophelia";
  e.stack = "";
  expect(pageErrorSignal(e, "tauri://localhost/assets/index-a.js:9:9")).toEqual({
    name: "Error",
    frames: [{ lineno: 9, colno: 9, chunk: A }],
  });
  expect(pageErrorSignal("Secret", "", "UnhandledRejection")).toEqual({
    name: "UnhandledRejection",
    frames: [],
  });
});
test("a frame says its bundle file by a number its name gives, never the name", () => {
  // FNV-1a's own test vector, to the 16 bits a frame carries.
  expect(chunkNumber("a")).toBe((0xe40c292c % 65535) + 1);
  for (const name of ["index-BbH7WRml.js", "worker-b-4GyPfM.js", "fonts-BIqDNlIw.js"]) {
    const n = chunkNumber(name);
    expect(Number.isInteger(n) && n >= 1 && n <= 65535).toBe(true);
  }
  expect(chunkNumber("index-BbH7WRml.js")).not.toBe(chunkNumber("index-C9hygAlq.js"));
  const [f] = stackFrames("save@tauri://localhost/assets/index-BbH7WRml.js:3:40");
  expect(f).toEqual({ lineno: 3, colno: 40, chunk: chunkNumber("index-BbH7WRml.js") });
  expect(JSON.stringify(f)).not.toContain("index");
});
