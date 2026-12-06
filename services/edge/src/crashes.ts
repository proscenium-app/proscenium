// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { boundedBytes, releasedOn, response, type Source } from "./updates";
import {
  CHANNELS,
  REPORTS,
  REPORTING,
  buildVersion,
  object,
  keys,
  system,
  type ReportingSystem,
} from "./reports";
import names from "../crash-kinds.json";
import words from "../error-vocabulary.json";
import events from "../events.json";
export const CRASH_PATH = "/api/proscenium/envelope/";
export const MAX_CRASH_BODY = 64 * 1024;
export interface CrashEnv {
  DB: D1Database;
  CRASHES_ENABLED: string;
  CRASH_LIMIT: RateLimit;
  RELEASED_VERSIONS_JSON: string;
  SENTRY_DSN: string;
}
const encoder = new TextEncoder();
const id = /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/;
const symbol = /^[A-Za-z0-9_:<>, &\[\](){}#;!?=-]{1,256}$/;
const number = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10_000_000;
/** The error codes a report may carry: the usage table's own (events.json). */
const CODES: readonly string[] = events.error_shown.props.code;
const among = (list: readonly string[], v: unknown): v is string =>
  typeof v === "string" && list.includes(v);
/** A system's own error number, as Rust's `raw_os_error` gives it: never 0. */
const OS_ERROR = /^-?[1-9]\d{0,9}$/;
const osError = (v: unknown): v is string =>
  typeof v === "string" && OS_ERROR.test(v) && Number(v) >= -2147483648 && Number(v) <= 2147483647;
/**
 * The line Sentry titles a handled error with, built from its tags alone,
 * as the app builds it (report.rs `summary`): a report whose line says
 * anything else is refused, so the line can carry nothing the tags do not.
 */
export function summary(tags: Record<string, string>): string {
  const parts = [tags.code === "none" ? "no code" : tags.code, tags.how];
  if (tags.command !== undefined) parts.push(tags.command);
  if (tags.step !== undefined) parts.push(tags.step);
  if (tags.os_error !== undefined && tags.io_kind !== undefined)
    parts.push(`os error ${tags.os_error} (${tags.io_kind})`);
  else if (tags.os_error !== undefined) parts.push(`os error ${tags.os_error}`);
  else if (tags.io_kind !== undefined) parts.push(tags.io_kind);
  return parts.join(" · ");
}
/** A breadcrumb's message, held to its category's own list. */
function crumbAllowed(category: unknown, message: unknown): boolean {
  switch (category) {
    case "command":
      return among(words.commands, message);
    case "refused":
      return among(words.nativeKinds, message);
    case "surface":
      return among(words.surfaces, message);
    case "play":
      return among(words.plays, message);
    case "shown":
      return among(CODES, message);
    case "app":
      return among(words.appMoments, message);
    default:
      return false;
  }
}
/** A stack's frames: a native one's compiled names, a page's numbers alone. */
/**
 * A page frame's bundle file, by the number its name gives (1 to 65535), in
 * Sentry's `package`: never the file's name
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-68).
 */
const chunk = (v: unknown): boolean =>
  typeof v === "string" && /^[1-9]\d{0,4}$/.test(v) && Number(v) <= 65535;
function framesAllowed(frames: unknown, native: boolean): boolean {
  if (!Array.isArray(frames) || frames.length < 1 || frames.length > words.limits.frames)
    return false;
  return frames.every(
    (frame: unknown) =>
      object(frame) &&
      keys(frame, ["module"], ["function", "lineno", "colno", "package"]) &&
      frame.module === (native ? "native" : "webview") &&
      (frame.package === undefined || (!native && chunk(frame.package))) &&
      (frame.function === undefined ||
        (native &&
          typeof frame.function === "string" &&
          symbol.test(frame.function) &&
          frame.function.includes("::"))) &&
      (frame.lineno === undefined || number(frame.lineno)) &&
      (frame.colno === undefined || number(frame.colno)) &&
      (native
        ? frame.function !== undefined || frame.lineno !== undefined
        : frame.lineno !== undefined && frame.colno !== undefined),
  );
}
/**
 * A handled error's own parts (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8),
 * each held to the vocabulary the app sends from (error-vocabulary.json):
 * its tags, its fingerprint, its chained causes and its trail. Throws the
 * part that is off the rules.
 */
function handled(event: Record<string, unknown>): void {
  const tags = event.tags;
  if (
    !object(tags) ||
    !keys(
      tags,
      ["app_platform", "arch", "os", "channel", "code", "how", "surface", "play", "provider"],
      ["command", "step", "io_kind", "os_error"],
    ) ||
    !system(tags.app_platform, tags.arch, tags.os)
  )
    throw new Error("Invalid system");
  const t = tags as Record<string, string>;
  if (
    !(CHANNELS[t.app_platform as ReportingSystem] ?? []).includes(t.channel) ||
    !(t.code === "none" || among(CODES, t.code)) ||
    !among(words.hows, t.how) ||
    (t.how === "shown") !== (t.code !== "none") ||
    !among(words.surfaces, t.surface) ||
    !among(words.plays, t.play) ||
    !among(words.providers, t.provider) ||
    (t.command !== undefined && !among(words.commands, t.command)) ||
    (t.step !== undefined && !among(words.steps, t.step)) ||
    (t.io_kind !== undefined &&
      (!among(words.nativeKinds, t.io_kind) || t.io_kind === "RustError")) ||
    (t.os_error !== undefined && !osError(t.os_error))
  )
    throw new Error("Invalid context");
  if (
    !Array.isArray(event.fingerprint) ||
    event.fingerprint.length !== 2 ||
    event.fingerprint[0] !== "{{ default }}" ||
    event.fingerprint[1] !== t.code
  )
    throw new Error("Invalid event");
  if (
    !object(event.exception) ||
    !keys(event.exception, ["values"]) ||
    !Array.isArray(event.exception.values) ||
    event.exception.values.length < 1 ||
    event.exception.values.length > 2
  )
    throw new Error("Invalid exception");
  const values = event.exception.values as unknown[];
  // The native cause first, the page's report of it last: at most one of each.
  const sides = values.map((ex) =>
    object(ex) && among(words.nativeKinds, ex.type)
      ? "native"
      : object(ex) && among(words.pageKinds, ex.type)
        ? "page"
        : null,
  );
  if (
    sides.includes(null) ||
    (sides.length === 2 && (sides[0] !== "native" || sides[1] !== "page"))
  )
    throw new Error("Invalid exception");
  values.forEach((ex, i) => {
    const last = i === values.length - 1;
    if (
      !object(ex) ||
      !keys(ex, ["type", "stacktrace"], last ? ["value"] : []) ||
      (last && ex.value !== summary(t)) ||
      !object(ex.stacktrace) ||
      !keys(ex.stacktrace, ["frames"]) ||
      !framesAllowed(ex.stacktrace.frames, sides[i] === "native")
    )
      throw new Error("Invalid stack");
    if (sides[i] === "native" && t.io_kind !== (ex.type === "RustError" ? undefined : ex.type))
      throw new Error("Invalid context");
  });
  if (event.platform !== (sides.at(-1) === "page" ? "javascript" : "native"))
    throw new Error("Invalid event");
  if (event.breadcrumbs === undefined) return;
  const crumbs = event.breadcrumbs;
  if (
    !object(crumbs) ||
    !keys(crumbs, ["values"]) ||
    !Array.isArray(crumbs.values) ||
    crumbs.values.length > words.limits.trail ||
    !crumbs.values.every(
      (c: unknown) =>
        object(c) &&
        keys(c, ["timestamp", "category", "message", "data"]) &&
        c.timestamp === event.timestamp &&
        crumbAllowed(c.category, c.message) &&
        object(c.data) &&
        keys(c.data, ["before"], ["times"]) &&
        Number.isInteger(c.data.before) &&
        (c.data.before as number) >= 0 &&
        (c.data.before as number) <= words.limits.before &&
        (c.data.times === undefined ||
          (Number.isInteger(c.data.times) &&
            (c.data.times as number) >= 2 &&
            (c.data.times as number) <= words.limits.times)),
    )
  )
    throw new Error("Invalid trail");
}
/**
 * Rebuild the envelope after validation. Never forward unparsed bytes. Whether
 * its `release` was released is asked of the lists afterwards ([`crashes`]).
 * A crash is `fatal`; a handled error carries no level, which Sentry reads as
 * `error`, its default.
 */
export function parseEnvelope(
  bytes: Uint8Array,
  now: Date,
): { bytes: Uint8Array; release: string; level: "fatal" | "error" } {
  const lines = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false })
    .decode(bytes)
    .split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length !== 3) throw new Error("Invalid envelope");
  const head: unknown = JSON.parse(lines[0]),
    item: unknown = JSON.parse(lines[1]),
    event: unknown = JSON.parse(lines[2]);
  if (
    !object(head) ||
    !keys(head, ["event_id"]) ||
    typeof head.event_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(head.event_id) ||
    !object(item) ||
    !keys(item, ["type", "length"]) ||
    item.type !== "event" ||
    item.length !== encoder.encode(lines[2]).byteLength ||
    !object(event) ||
    !(event.level === "fatal"
      ? keys(
          event,
          ["event_id", "release", "timestamp", "level", "exception", "tags"],
          ["platform"],
        )
      : keys(
          event,
          ["event_id", "release", "timestamp", "exception", "tags", "fingerprint", "platform"],
          ["breadcrumbs"],
        )) ||
    typeof event.event_id !== "string" ||
    !id.test(event.event_id) ||
    event.event_id !== head.event_id.replaceAll("-", "") ||
    !buildVersion(event.release) ||
    !(
      event.platform === undefined ||
      event.platform === "native" ||
      event.platform === "javascript"
    )
  )
    throw new Error("Invalid event");
  const today = Math.floor(now.getTime() / 86400_000) * 86400;
  if (
    typeof event.timestamp !== "number" ||
    !Number.isInteger(event.timestamp) ||
    event.timestamp % 86400 !== 0 ||
    event.timestamp > today ||
    event.timestamp < today - 7 * 86400
  )
    throw new Error("Invalid day");
  if (event.level === undefined) {
    handled(event);
    return rebuilt(head.event_id, event as Record<string, unknown> & { release: string }, "error");
  }
  if (
    !object(event.tags) ||
    !keys(event.tags, ["app_platform", "arch", "os"]) ||
    !system(event.tags.app_platform, event.tags.arch, event.tags.os)
  )
    throw new Error("Invalid system");
  if (
    !object(event.exception) ||
    !keys(event.exception, ["values"]) ||
    !Array.isArray(event.exception.values) ||
    event.exception.values.length !== 1
  )
    throw new Error("Invalid exception");
  const ex: unknown = event.exception.values[0];
  const native = event.platform !== "javascript";
  if (
    !object(ex) ||
    !keys(ex, ["type", "stacktrace"]) ||
    typeof ex.type !== "string" ||
    (native ? ex.type !== "RustPanic" : !names.includes(ex.type)) ||
    !object(ex.stacktrace) ||
    !keys(ex.stacktrace, ["frames"]) ||
    !Array.isArray(ex.stacktrace.frames) ||
    ex.stacktrace.frames.length < 1 ||
    ex.stacktrace.frames.length > 64
  )
    throw new Error("Invalid stack");
  for (const frame of ex.stacktrace.frames as unknown[]) {
    if (
      !object(frame) ||
      !keys(frame, ["module"], ["function", "lineno", "colno", "package"]) ||
      frame.module !== (native ? "native" : "webview") ||
      (frame.package !== undefined && (native || !chunk(frame.package))) ||
      (frame.function !== undefined &&
        (!native ||
          typeof frame.function !== "string" ||
          !symbol.test(frame.function) ||
          !frame.function.includes("::"))) ||
      (frame.lineno !== undefined && !number(frame.lineno)) ||
      (frame.colno !== undefined && !number(frame.colno)) ||
      (frame.function === undefined && frame.lineno === undefined)
    )
      throw new Error("Invalid frame");
  }
  return rebuilt(head.event_id, event as Record<string, unknown> & { release: string }, "fatal");
}
/** The validated event, in an envelope written here: never the bytes that came. */
function rebuilt(
  eventId: string,
  event: Record<string, unknown> & { release: string },
  level: "fatal" | "error",
): { bytes: Uint8Array; release: string; level: "fatal" | "error" } {
  const body = JSON.stringify(event);
  return {
    bytes: encoder.encode(
      `${JSON.stringify({ event_id: eventId })}\n${JSON.stringify({ type: "event", length: encoder.encode(body).length })}\n${body}\n`,
    ),
    release: event.release,
    level,
  };
}
/**
 * Every answer the Worker gives a crash report, counted by its UTC day, its
 * status and one of these reasons, so a refused report is seen and the reports
 * forwarded compare with what Sentry received
 * (docs/engineering/services-and-feedback.md#SERV-292). A closed set: nothing of
 * the copy is a reason. Only answers given once the Worker's own rate limit has
 * let a request through are counted: a 503 while reports are switched off and
 * the limit's own 429 come before it, and counting them would let one address
 * spend the database's writes, which usage counts and feedback share.
 */
export const CRASH_REASONS = [
  "forwarded",
  "content-type",
  "too-large",
  "envelope",
  "event",
  "day",
  "system",
  "exception",
  "context",
  "trail",
  "invalid",
  "unreleased",
  "sentry-429",
  "sentry-5xx",
  "sentry-other",
  "failed",
] as const;
export type CrashReason = (typeof CRASH_REASONS)[number];
/** Which part of the envelope a refusal was about: `parseEnvelope`'s throw, named. */
function refusal(error: unknown): CrashReason {
  switch (error instanceof Error ? error.message : "") {
    case "Invalid envelope":
      return "envelope";
    case "Invalid event":
      return "event";
    case "Invalid day":
      return "day";
    case "Invalid system":
      return "system";
    case "Invalid exception":
    case "Invalid stack":
    case "Invalid frame":
      return "exception";
    case "Invalid context":
      return "context";
    case "Invalid trail":
      return "trail";
    default:
      return "invalid";
  }
}
/** Add one to the answer's row. A failed write is swallowed: the answer is the report's. */
async function count(
  db: D1Database | undefined,
  now: Date,
  status: number,
  reason: CrashReason,
): Promise<void> {
  try {
    await db
      ?.prepare(
        `INSERT INTO crash_answers (day, answer, reason, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(day, answer, reason) DO UPDATE SET count = count + 1`,
      )
      .bind(now.toISOString().slice(0, 10), status, reason)
      .run();
  } catch {
    // Counting never changes the answer.
  }
}
export async function crashes(
  request: Request,
  env: CrashEnv,
  now: Date,
  forward: (bytes: Uint8Array, dsn: string) => Promise<number>,
  source: Source,
): Promise<Response> {
  const url = new URL(request.url);
  if (
    url.origin !== REPORTS ||
    url.pathname !== CRASH_PATH ||
    url.search ||
    request.method !== "POST"
  )
    return response(404);
  const [status, reason] = await decide(request, env, now, forward, source);
  if (reason) await count(env.DB, now, status, reason);
  return response(status);
}
async function decide(
  request: Request,
  env: CrashEnv,
  now: Date,
  forward: (bytes: Uint8Array, dsn: string) => Promise<number>,
  source: Source,
): Promise<[number, CrashReason | null]> {
  // Before the limit lets it through: answered, never counted.
  if (env.CRASHES_ENABLED !== "true") return [503, null];
  try {
    if (
      !(await env.CRASH_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" }))
        .success
    )
      return [429, null];
    if (request.headers.get("Content-Type") !== "application/x-sentry-envelope")
      return [400, "content-type"];
    let bytes: Uint8Array;
    try {
      bytes = await boundedBytes(
        new Response(request.body, { headers: request.headers }),
        MAX_CRASH_BODY,
      );
    } catch {
      return [413, "too-large"];
    }
    let parsed: ReturnType<typeof parseEnvelope>;
    try {
      parsed = parseEnvelope(bytes, now);
    } catch (error) {
      return [400, refusal(error)];
    }
    // A release's, or a published beta's: Sentry tells them apart by the whole
    // version the report carries as its release
    // (docs/engineering/services-and-feedback.md#SERV-272).
    if ((await releasedOn(env, source, parsed.release, REPORTING)) === null)
      return [400, "unreleased"];
    const status = await forward(parsed.bytes, env.SENTRY_DSN);
    if (status >= 200 && status < 300) return [204, "forwarded"];
    if (status === 429) return [429, "sentry-429"];
    if (status >= 500 || (status >= 300 && status < 400)) return [503, "sentry-5xx"];
    return [400, "sentry-other"];
  } catch {
    return [503, "failed"];
  }
}
