// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { crashes, parseEnvelope, CRASH_PATH, MAX_CRASH_BODY, type CrashEnv } from "../src/crashes";
import { forward, type Connect } from "../src/sentry-forward";
import { REPORTS } from "../src/reports";
import { admissionList, lists } from "./lists";
const encoder = new TextEncoder();
const sample = await Bun.file(new URL("./fixtures/crash.envelope", import.meta.url)).text();
const now = new Date("2026-09-18T23:00:00Z");
/** A published beta, and alpha's list, as the pipeline writes them to R2. */
const { source, objects, cache } = lists(
  new Map([
    ["beta/versions.json", JSON.stringify(["1.0.1-beta.1", "1.0.1-beta.2"])],
    ["alpha/versions.json", JSON.stringify(["1.0.1-alpha.57"])],
  ]),
);
/** The envelope, rebuilt after validation. */
const parse = (bytes: Uint8Array) => parseEnvelope(bytes, now).bytes;
const env: CrashEnv = {
  CRASHES_ENABLED: "true",
  CRASH_LIMIT: {
    async limit() {
      return { success: true };
    },
  },
  DB: undefined as unknown as D1Database,
  RELEASED_VERSIONS_JSON: '["1.0.0"]',
  SENTRY_DSN: `https://${"a".repeat(32)}@o123.ingest.us.sentry.io/123456`,
};
interface TestEvent extends Record<string, unknown> {
  timestamp: number;
  release: string;
  platform?: string;
  tags: Record<string, string>;
  exception: {
    values: Array<{
      type: string;
      stacktrace: { frames: Array<Record<string, unknown>> };
      [key: string]: unknown;
    }>;
  };
}
function altered(change: (event: TestEvent) => void): Uint8Array {
  const lines = sample.trim().split("\n"),
    event = JSON.parse(lines[2]);
  change(event);
  const body = JSON.stringify(event);
  return encoder.encode(
    `${lines[0]}\n${JSON.stringify({ type: "event", length: encoder.encode(body).length })}\n${body}\n`,
  );
}
function request(body: Uint8Array = encoder.encode(sample)): Request {
  return new Request(REPORTS + CRASH_PATH, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "CF-Connecting-IP": "192.0.2.123",
      "X-Forwarded-For": "192.0.2.234",
      Cookie: "secret",
    },
    body,
  });
}
test("the real Rust SDK fixture is accepted; native protocol defaults are accepted too", () => {
  expect(parse(encoder.encode(sample))).toEqual(encoder.encode(sample));
  const native = altered((e) => {
    delete e.platform;
    e.exception.values[0].type = "RustPanic";
    e.exception.values[0].stacktrace.frames = [
      { module: "native", function: "proscenium_lib::vault::save", lineno: 12 },
    ];
  });
  expect(() => parse(native)).not.toThrow();
});
test("a page frame may say its bundle file by number, never by name; a native frame says none (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-68)", () => {
  const page = (pkg: unknown) =>
    altered((e) => {
      e.exception.values[0].stacktrace.frames[0].package = pkg;
    });
  for (const ok of ["1", "48213", "65535"]) expect(() => parse(page(ok))).not.toThrow();
  for (const bad of ["0", "65536", "012", "index-a.js", "/Users/a", 48213, ""])
    expect(() => parse(page(bad))).toThrow();
  const native = altered((e) => {
    delete e.platform;
    e.exception.values[0].type = "RustPanic";
    e.exception.values[0].stacktrace.frames = [
      { module: "native", function: "proscenium_lib::vault::save", lineno: 12, package: "7" },
    ];
  });
  expect(() => parse(native)).toThrow();
});
test("every message, path, dump, identity, source or metadata extension is refused", () => {
  for (const key of [
    "message",
    "logentry",
    "user",
    "request",
    "breadcrumbs",
    "contexts",
    "extra",
    "threads",
    "debug_meta",
    "sdk",
    "server_name",
    "transaction",
    "fingerprint",
  ])
    expect(() =>
      parse(
        altered((e) => {
          e[key] = "Secret";
        }),
      ),
    ).toThrow();
  for (const key of ["value", "mechanism", "thread_id"])
    expect(() =>
      parse(
        altered((e) => {
          e.exception.values[0][key] = "Secret";
        }),
      ),
    ).toThrow();
  for (const key of [
    "filename",
    "abs_path",
    "vars",
    "context_line",
    "pre_context",
    "post_context",
    "instruction_addr",
    "image_addr",
    "symbol",
    "function",
  ])
    expect(() =>
      parse(
        altered((e) => {
          e.exception.values[0].stacktrace.frames[0][key] = "Secret";
        }),
      ),
    ).toThrow();
  for (const type of ["attachment", "minidump", "transaction", "session"])
    expect(() =>
      parse(encoder.encode(sample.replace('"type":"event"', `"type":"${type}"`))),
    ).toThrow();
  expect(() => parse(encoder.encode(sample + "{}\n"))).toThrow();
  for (const change of [
    (e: TestEvent) => e.timestamp++,
    (e: TestEvent) => (e.release = "4.0"),
    (e: TestEvent) => (e.release = "1.0.1-rc.1"),
    (e: TestEvent) => (e.release = "/Users/a/1.0.0"),
    (e: TestEvent) => (e.tags.os = "15.6.1"),
    (e: TestEvent) => (e.tags.os = "10.0.26100"),
    (e: TestEvent) => (e.tags.app_platform = "windows"),
    (e: TestEvent) => (e.tags.app_platform = "linux"),
    (e: TestEvent) => (e.exception.values[0].type = "Secret"),
    (e: TestEvent) => (e.exception.values[0].stacktrace.frames = []),
    (e: TestEvent) => (e.exception.values[0].stacktrace.frames[0].lineno = -1),
  ])
    expect(() => parse(altered(change))).toThrow();
});
test("a Windows copy's crash is taken with Windows' version and build, and its system's alone (docs/engineering/services-and-feedback.md#SERV-282)", () => {
  for (const [arch, os] of [
    ["x86_64", "10.0.19045"],
    ["aarch64", "10.0.26100"],
  ]) {
    const windows = altered((e) => {
      e.tags = { app_platform: "windows", arch, os };
    });
    expect(parse(windows)).toEqual(windows);
  }
  for (const os of ["10.0.19044", "10.0.26100.4652", "26.0"])
    expect(() =>
      parse(altered((e) => (e.tags = { app_platform: "windows", arch: "x86_64", os }))),
    ).toThrow();
});
test("an iPad's crash is taken with iPadOS's major and minor version, Apple silicon alone (docs/engineering/services-and-feedback.md#SERV-282)", () => {
  for (const os of ["17.0", "26.5"]) {
    const ipad = altered((e) => {
      e.tags = { app_platform: "ios", arch: "aarch64", os };
    });
    expect(parse(ipad)).toEqual(ipad);
  }
  for (const tags of [
    { app_platform: "ios", arch: "aarch64", os: "16.7" },
    { app_platform: "ios", arch: "aarch64", os: "26.5.1" },
    { app_platform: "ios", arch: "aarch64", os: "10.0.26100" },
    { app_platform: "ios", arch: "x86_64", os: "26.5" },
    { app_platform: "ipados", arch: "aarch64", os: "26.5" },
  ])
    expect(() => parse(altered((e) => (e.tags = tags))), JSON.stringify(tags)).toThrow();
});
function connection(status = 200) {
  const chunks: Uint8Array[] = [];
  let closed = 0;
  const destinations: unknown[] = [];
  const connect: Connect = (address, options) => {
    destinations.push({ address, options });
    return {
      opened: Promise.resolve(),
      writable: new WritableStream({
        write(bytes) {
          chunks.push(bytes);
        },
      }),
      readable: new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode(`HTTP/1.1 ${status} Result\r\nContent-Length: 0\r\n\r\n`));
          c.close();
        },
      }),
      async close() {
        closed++;
      },
    };
  };
  return {
    connect,
    destinations,
    text: () => chunks.map((b) => new TextDecoder().decode(b)).join(""),
    closed: () => closed,
  };
}
test("Sentry receives an explicit TLS request with no visitor address or forwarding header", async () => {
  const f = connection();
  const r = await crashes(
    request(),
    env,
    now,
    (bytes, dsn) => forward(bytes, dsn, f.connect),
    source,
  );
  expect(r.status).toBe(204);
  expect(f.destinations).toEqual([
    {
      address: { hostname: "o123.ingest.us.sentry.io", port: 443 },
      options: { secureTransport: "on" },
    },
  ]);
  const text = f.text(),
    head = text.split("\r\n\r\n")[0];
  expect(
    head
      .split("\r\n")
      .slice(1)
      .map((s) => s.split(":")[0].toLowerCase()),
  ).toEqual(["host", "content-type", "content-length", "x-sentry-auth", "connection"]);
  expect(text.endsWith(sample)).toBe(true);
  for (const leak of [
    "192.0.2.",
    "secret",
    "cookie",
    "forwarded",
    "cf-connecting",
    "user-agent",
    "referer",
  ])
    expect(text.toLowerCase()).not.toContain(leak);
  expect(f.closed()).toBe(1);
});
test("no redirects, arbitrary hosts or project routes can receive a crash", async () => {
  let sends = 0;
  const send = async () => {
    sends++;
    return 200;
  };
  expect(
    (
      await crashes(
        new Request(REPORTS + "/api/other/envelope/", { method: "POST" }),
        env,
        now,
        send,
        source,
      )
    ).status,
  ).toBe(404);
  expect(sends).toBe(0);
  const f = connection();
  for (const dsn of [
    "https://example.org/123",
    env.SENTRY_DSN + "?secret=1",
    env.SENTRY_DSN.replace(".sentry.io", ".sentry.io.evil.org"),
  ])
    await expect(forward(encoder.encode(sample), dsn, f.connect)).rejects.toThrow();
  expect(f.destinations).toHaveLength(0);
  for (const [status, result] of [
    [302, 503],
    [429, 429],
    [500, 503],
    [400, 400],
  ])
    expect((await crashes(request(), env, now, () => Promise.resolve(status), source)).status).toBe(
      result,
    );
});
test("crashes have unread body caps, consent-independent edge switches and rate limits", async () => {
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        pulls++;
        c.enqueue(new Uint8Array(1));
      },
    },
    { highWaterMark: 0 },
  );
  const r = new Request(REPORTS + CRASH_PATH, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "Content-Length": String(MAX_CRASH_BODY + 1),
    },
  });
  expect((await crashes(r, env, now, async () => 200, source)).status).toBe(413);
  expect(pulls).toBe(0);
  expect(
    (await crashes(request(), { ...env, CRASHES_ENABLED: "false" }, now, async () => 200, source))
      .status,
  ).toBe(503);
  expect(
    (
      await crashes(
        request(),
        {
          ...env,
          CRASH_LIMIT: {
            async limit() {
              return { success: false };
            },
          },
        },
        now,
        async () => 200,
        source,
      )
    ).status,
  ).toBe(429);
});
test("a published beta's crash reaches Sentry with its whole version as its release; an unpublished beta's or an alpha's does not (docs/engineering/services-and-feedback.md#SERV-272)", async () => {
  const sent: string[] = [];
  const send = async (bytes: Uint8Array) => {
    sent.push(JSON.parse(new TextDecoder().decode(bytes).split("\n")[2]).release);
    return 200;
  };
  const report = (release: string) =>
    crashes(
      request(
        altered((e) => {
          e.release = release;
        }),
      ),
      env,
      now,
      send,
      source,
    );
  expect((await report("1.0.1-beta.2")).status).toBe(204);
  expect((await report("1.0.0")).status).toBe(204);
  for (const release of ["1.0.1-beta.3", "1.0.1-alpha.57", "1.0.1", "4.0.0"])
    expect((await report(release)).status, release).toBe(400);
  // A release the release admitted in R2 is a release's, with no deploy.
  objects.set("admission.json", admissionList(["1.0.1"]));
  cache.clear();
  expect((await report("1.0.1")).status).toBe(204);
  objects.delete("admission.json");
  cache.clear();
  expect(sent).toEqual(["1.0.1-beta.2", "1.0.0", "1.0.1"]);
});
/** D1's prepare/bind/run over SQLite with the real migration; `fail` makes every write throw. */
const migration = await Bun.file(
  new URL("../migrations/0010_crash_answers.sql", import.meta.url),
).text();
function counting(fail = false) {
  const db = new Database(":memory:");
  db.exec(migration);
  const D1 = {
    prepare(sql: string) {
      return {
        bind(...args: (string | number)[]) {
          return {
            async run() {
              if (fail) throw new Error("D1 is down");
              db.query(sql).run(...args);
              return { success: true };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  const rows = () =>
    db.query("SELECT day, answer, reason, count FROM crash_answers ORDER BY answer, reason").all();
  return { env: { ...env, DB: D1 } as CrashEnv, rows };
}
test("every answer to a crash report is counted by day, status and reason (docs/engineering/services-and-feedback.md#SERV-292)", async () => {
  const ok = async () => 200;
  const cases: [string, number, (e: CrashEnv) => Promise<Response>][] = [
    ["forwarded", 204, (e) => crashes(request(), e, now, ok, source)],
    [
      "content-type",
      400,
      (e) =>
        crashes(
          new Request(REPORTS + CRASH_PATH, { method: "POST", body: sample }),
          e,
          now,
          ok,
          source,
        ),
    ],
    [
      "too-large",
      413,
      (e) => crashes(request(new Uint8Array(MAX_CRASH_BODY + 1)), e, now, ok, source),
    ],
    ["envelope", 400, (e) => crashes(request(encoder.encode(sample + "{}\n")), e, now, ok, source)],
    [
      "event",
      400,
      (e) => crashes(request(altered((ev) => (ev.release = "4.0"))), e, now, ok, source),
    ],
    ["day", 400, (e) => crashes(request(altered((ev) => ev.timestamp++)), e, now, ok, source)],
    [
      "system",
      400,
      (e) => crashes(request(altered((ev) => (ev.tags.os = "15.6.1"))), e, now, ok, source),
    ],
    [
      "exception",
      400,
      (e) =>
        crashes(
          request(altered((ev) => (ev.exception.values[0].type = "Secret"))),
          e,
          now,
          ok,
          source,
        ),
    ],
    ["invalid", 400, (e) => crashes(request(encoder.encode("a\nb\nc\n")), e, now, ok, source)],
    [
      "unreleased",
      400,
      (e) => crashes(request(altered((ev) => (ev.release = "1.0.1-alpha.57"))), e, now, ok, source),
    ],
    ["sentry-429", 429, (e) => crashes(request(), e, now, async () => 429, source)],
    ["sentry-5xx", 503, (e) => crashes(request(), e, now, async () => 502, source)],
    ["sentry-other", 400, (e) => crashes(request(), e, now, async () => 403, source)],
    [
      "failed",
      503,
      (e) =>
        crashes(
          request(),
          e,
          now,
          async () => {
            throw new Error("socket");
          },
          source,
        ),
    ],
  ];
  for (const [reason, answer, run] of cases) {
    const c = counting();
    const r = await run(c.env);
    expect(r.status, reason).toBe(answer);
    expect(c.rows(), reason).toEqual([{ day: "2026-09-18", answer, reason, count: 1 }]);
  }
});
test("an answer before the rate limit lets a request through is never counted: a flood cannot spend D1's writes", async () => {
  const ok = async () => 200;
  const off = counting();
  const r1 = await crashes(request(), { ...off.env, CRASHES_ENABLED: "false" }, now, ok, source);
  expect(r1.status).toBe(503);
  expect(off.rows()).toEqual([]);
  const limited = counting();
  const r2 = await crashes(
    request(),
    { ...limited.env, CRASH_LIMIT: { limit: async () => ({ success: false }) } },
    now,
    ok,
    source,
  );
  expect(r2.status).toBe(429);
  expect(limited.rows()).toEqual([]);
});
test("two of one answer on one day are a count of two", async () => {
  const c = counting();
  for (let i = 0; i < 2; i++) await crashes(request(), c.env, now, async () => 200, source);
  await crashes(request(), c.env, now, async () => 502, source);
  expect(c.rows()).toEqual([
    { day: "2026-09-18", answer: 204, reason: "forwarded", count: 2 },
    { day: "2026-09-18", answer: 503, reason: "sentry-5xx", count: 1 },
  ]);
});
test("a count write that throws, or no database at all, leaves the answer as it was", async () => {
  const c = counting(true);
  expect((await crashes(request(), c.env, now, async () => 200, source)).status).toBe(204);
  expect((await crashes(request(), c.env, now, async () => 429, source)).status).toBe(429);
  const none = { ...c.env, DB: undefined as never };
  expect((await crashes(request(), none, now, async () => 200, source)).status).toBe(204);
});
test("a wrong path is a 404 and records nothing", async () => {
  const c = counting();
  const r = await crashes(
    new Request(REPORTS + "/api/other/envelope/", { method: "POST" }),
    c.env,
    now,
    async () => 200,
    source,
  );
  expect(r.status).toBe(404);
  expect(c.rows()).toEqual([]);
});
