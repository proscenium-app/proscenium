// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A handled error's report (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8):
 * the real envelope the app's Rust writes (src-tauri/src/telemetry/envelope.rs
 * writes the fixtures), and every field it carries held to its list. Nothing
 * beyond error-vocabulary.json and the usage table's codes can pass.
 */
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { crashes, parseEnvelope, summary, CRASH_PATH, type CrashEnv } from "../src/crashes";
import { REPORTS } from "../src/reports";
import words from "../error-vocabulary.json";
import { lists } from "./lists";

const encoder = new TextEncoder();
const mac = await Bun.file(new URL("./fixtures/error.envelope", import.meta.url)).text();
const windows = await Bun.file(
  new URL("./fixtures/error.windows.envelope", import.meta.url),
).text();
/** The fixture's day, 2026-12-03, an hour before its end. */
const now = new Date("2026-12-03T23:00:00Z");
const { source } = lists(new Map());

interface Exception {
  type: string;
  value?: string;
  stacktrace: { frames: Record<string, unknown>[] };
  [key: string]: unknown;
}
interface Event extends Record<string, unknown> {
  timestamp: number;
  platform: string;
  tags: Record<string, string>;
  fingerprint: string[];
  exception: { values: Exception[] };
  breadcrumbs: {
    values: {
      timestamp: number;
      category: string;
      message: string;
      data: Record<string, unknown>;
      [key: string]: unknown;
    }[];
  };
}
/** The fixture, changed, its item length and summary line kept true unless the change is to them. */
function altered(change: (event: Event) => void, { keepValue = false } = {}): Uint8Array {
  const lines = mac.trim().split("\n");
  const event = JSON.parse(lines[2]) as Event;
  change(event);
  const last = event.exception?.values?.at(-1);
  if (!keepValue && last && typeof last === "object" && "value" in last)
    last.value = summary(event.tags);
  const body = JSON.stringify(event);
  return encoder.encode(
    `${lines[0]}\n${JSON.stringify({ type: "event", length: encoder.encode(body).length })}\n${body}\n`,
  );
}
const parse = (bytes: Uint8Array) => parseEnvelope(bytes, now);
const refused = (change: (event: Event) => void, why: string, options = {}) =>
  expect(() => parse(altered(change, options)), why).toThrow();

test("each system's real envelope from the app is taken as a handled error and rebuilt byte for byte", () => {
  for (const sample of [mac, windows]) {
    const parsed = parse(encoder.encode(sample));
    expect(parsed.level).toBe("error");
    expect(new TextDecoder().decode(parsed.bytes)).toBe(sample);
  }
  const event = JSON.parse(mac.trim().split("\n")[2]) as Event;
  expect(event.exception.values.at(-1)?.value).toBe(summary(event.tags));
});

test("nothing outside the published fields is taken: no message, user, request, context or extra", () => {
  for (const key of [
    "message",
    "logentry",
    "user",
    "request",
    "contexts",
    "extra",
    "server_name",
    "environment",
    "modules",
    "debug_meta",
    "threads",
    "transaction",
    "culprit",
    "sdk",
  ])
    refused((e) => (e[key] = key === "user" ? { ip_address: "192.0.2.1" } : "Hamlet"), key);
  // A level said out loud is not the app's: a handled error leaves it to Sentry's default.
  refused((e) => (e.level = "error"), "an explicit level");
  refused((e) => (e.level = "warning"), "another level");
  refused((e) => {
    delete (e as Partial<Event>).fingerprint;
  }, "no fingerprint");
  refused((e) => (e.exception.values[0].mechanism = { type: "os" }), "a mechanism");
  refused((e) => (e.exception.values[0].module = "Hamlet"), "an exception module");
});

test("every tag is one of its list's words, and the copy's own system and channel", () => {
  const cases: [string, (t: Record<string, string>) => void][] = [
    ["code", (t) => (t.code = "E-HAMLET")],
    ["how", (t) => (t.how = "whispered")],
    ["a logged error with a code", (t) => (t.how = "logged")],
    ["a shown error without one", (t) => (t.code = "none")],
    ["command", (t) => (t.command = "open_hamlet")],
    ["step", (t) => (t.step = "/Users/x")],
    ["surface", (t) => (t.surface = "Act One")],
    ["play", (t) => (t.play = "Hamlet")],
    ["provider", (t) => (t.provider = "MyNAS")],
    ["a Windows channel on a Mac", (t) => (t.channel = "microsoft-store")],
    ["a local build", (t) => (t.channel = "local")],
    ["a native kind as an I/O kind", (t) => (t.io_kind = "RustError")],
    ["os error 0", (t) => (t.os_error = "0")],
    ["an os error in words", (t) => (t.os_error = "sharing violation")],
    ["an os error past 32 bits", (t) => (t.os_error = "99999999999")],
    ["an os error with a leading zero", (t) => (t.os_error = "032")],
    ["an unknown tag", (t) => (t.user = "alex")],
    ["a precise system version", (t) => (t.os = "15.6.1")],
  ];
  for (const [why, change] of cases) refused((e) => change(e.tags), why);
  // The optional ones may be left out; their line follows.
  expect(() =>
    parse(
      altered((e) => {
        delete e.tags.command;
        delete e.tags.step;
        delete e.tags.os_error;
      }),
    ),
  ).not.toThrow();
  expect(() => parse(altered((e) => (e.tags.os_error = "-2147024864")))).not.toThrow();
});

test("the title line says only what the tags say, and the grouping is by the code", () => {
  refused(
    (e) => (e.exception.values[1].value = "E-PLAY-OPEN · shown · /Users/writer/Hamlet.fountain"),
    "a line of its own",
    { keepValue: true },
  );
  refused((e) => (e.exception.values[0].value = summary(e.tags)), "a line on the cause");
  refused((e) => (e.fingerprint = ["{{ default }}", "E-SAVE"]), "another code's group");
  refused((e) => (e.fingerprint = ["Hamlet"]), "a group of its own");
  expect(
    summary({ code: "none", how: "unshown", io_kind: "PermissionDenied", os_error: "1" }),
  ).toBe("no code · unshown · os error 1 (PermissionDenied)");
});

test("the causes are a native one then the page's, each with its own kind of frames", () => {
  expect(() =>
    parse(altered((e) => (e.exception.values[1].stacktrace.frames[0].package = "48213"))),
  ).not.toThrow();
  refused((e) => e.exception.values.reverse(), "the page first");
  refused((e) => (e.exception.values[1] = { ...e.exception.values[0] }), "two native causes");
  refused((e) => (e.exception.values[1].type = "Ophelia"), "a page kind off the list");
  refused((e) => (e.exception.values[0].type = "Ophelia"), "a native kind off the list");
  refused((e) => (e.exception.values[0].type = "TypeError"), "a page kind as the native cause");
  refused(
    (e) => (e.exception.values[1].stacktrace.frames[0].function = "Hamlet::act"),
    "a page frame with a name",
  );
  refused(
    (e) => (e.exception.values[1].stacktrace.frames[0].filename = "/Users/x/Hamlet.js"),
    "a page frame with a file",
  );
  refused(
    (e) => (e.exception.values[1].stacktrace.frames[0].package = "index-a.js"),
    "a page frame's bundle file by name",
  );
  refused(
    (e) => (e.exception.values[0].stacktrace.frames[0].package = "7"),
    "a native frame with a bundle file",
  );
  refused(
    (e) => delete e.exception.values[1].stacktrace.frames[0].colno,
    "a page frame without its column",
  );
  refused(
    (e) => (e.exception.values[0].stacktrace.frames[0].function = "/Users/x/Hamlet"),
    "a native frame with a path",
  );
  refused(
    (e) => (e.exception.values[0].stacktrace.frames[0].abs_path = "/Users/x"),
    "a native frame's path",
  );
  refused((e) => (e.exception.values[0].stacktrace.frames = []), "a cause without frames");
  refused(
    (e) =>
      (e.exception.values[0].stacktrace.frames = Array(words.limits.frames + 1).fill({
        module: "native",
        function: "proscenium_lib::x",
      })),
    "too many frames",
  );
  refused((e) => (e.tags.io_kind = "NotFound"), "an I/O kind that is not the cause's");
  refused((e) => (e.platform = "native"), "a page's report called native");
  // The page's report alone, or the native failure alone.
  expect(() =>
    parse(
      altered((e) => {
        e.exception.values.shift();
        delete e.tags.io_kind;
        delete e.tags.os_error;
        delete e.tags.step;
      }),
    ),
  ).not.toThrow();
  expect(() =>
    parse(
      altered((e) => {
        e.exception.values.pop();
        e.exception.values[0].value = "";
        e.platform = "native";
        e.tags.how = "unshown";
        e.tags.code = "none";
        e.fingerprint = ["{{ default }}", "none"];
      }),
    ),
  ).not.toThrow();
});

test("the trail holds the app's own steps from the closed lists, at the report's day", () => {
  const crumb = (e: Event) => e.breadcrumbs.values[1];
  refused((e) => (crumb(e).message = "Hamlet"), "a command off the list");
  refused((e) => (crumb(e).category = "diary"), "a category off the list");
  refused((e) => (crumb(e).timestamp = e.timestamp + 3600), "a precise time");
  refused((e) => (crumb(e).data.path = "/Users/x"), "data off the list");
  refused((e) => (crumb(e).data.before = words.limits.before + 1), "too long before");
  refused((e) => (crumb(e).data.times = 1), "once counted as a repeat");
  refused((e) => (crumb(e).level = "error"), "a crumb level");
  refused(
    (e) => (e.breadcrumbs.values = Array(words.limits.trail + 1).fill(e.breadcrumbs.values[0])),
    "too long a trail",
  );
  for (const [category, message] of [
    ["shown", "E-SAVE"],
    ["surface", "script"],
    ["play", "practice"],
    ["refused", "PermissionDenied"],
  ])
    expect(() =>
      parse(
        altered((e) => {
          crumb(e).category = category;
          crumb(e).message = message;
        }),
      ),
    ).not.toThrow();
  expect(() =>
    parse(
      altered((e) => {
        delete (e as Partial<Event>).breadcrumbs;
      }),
    ),
  ).not.toThrow();
});

test("a handled error is forwarded and counted as a crash is, and a refusal says which part", async () => {
  const migration = await Bun.file(
    new URL("../migrations/0010_crash_answers.sql", import.meta.url),
  ).text();
  const db = new Database(":memory:");
  db.exec(migration);
  const D1 = {
    prepare: (sql: string) => ({
      bind: (...args: (string | number)[]) => ({
        run: async () => {
          db.query(sql).run(...args);
          return { success: true };
        },
      }),
    }),
  } as unknown as D1Database;
  const env: CrashEnv = {
    CRASHES_ENABLED: "true",
    CRASH_LIMIT: { limit: async () => ({ success: true }) },
    DB: D1,
    RELEASED_VERSIONS_JSON: '["1.1.3"]',
    SENTRY_DSN: `https://${"a".repeat(32)}@o123.ingest.us.sentry.io/123456`,
  };
  const sent: string[] = [];
  const send = (body: Uint8Array) =>
    crashes(
      new Request(REPORTS + CRASH_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/x-sentry-envelope" },
        body,
      }),
      env,
      now,
      async (bytes) => {
        sent.push(new TextDecoder().decode(bytes));
        return 200;
      },
      source,
    );
  expect((await send(encoder.encode(mac))).status).toBe(204);
  expect(sent).toEqual([mac]);
  expect((await send(altered((e) => (e.tags.surface = "Act One")))).status).toBe(400);
  expect((await send(altered((e) => (e.breadcrumbs.values[0].message = "Hamlet")))).status).toBe(
    400,
  );
  expect(db.query("SELECT answer, reason, count FROM crash_answers ORDER BY reason").all()).toEqual(
    [
      { answer: 400, reason: "context", count: 1 },
      { answer: 204, reason: "forwarded", count: 1 },
      { answer: 400, reason: "trail", count: 1 },
    ],
  );
});

test("the public contract names every word an error report may hold (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-107)", async () => {
  const spec = await Bun.file(
    new URL("../../../docs/app/keeping-work/privacy-and-telemetry.md", import.meta.url),
  ).text();
  const facts = spec.split('<a id="PRIV-D7"></a>')[1] ?? "";
  for (const list of [
    "hows",
    "pageKinds",
    "nativeKinds",
    "commands",
    "steps",
    "surfaces",
    "plays",
    "providers",
    "crumbs",
    "appMoments",
  ] as const)
    for (const word of words[list]) expect(facts, `${list}: ${word}`).toContain(`\`${word}\``);
  expect(facts).toContain(`up to ${words.limits.trail}, each with a \`category\``);
});
