#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The name table: every function of a build's own executable, where its code
 * lies, its name and its lines, made from the build's own debug tables as it
 * is built and shipped with the executable, so the app names the frames on its
 * own stack in a report or a crash (docs/engineering/frame-names.md,
 * docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109). The app reads it
 * in src-tauri/src/telemetry/names.rs.
 *
 * A Windows build's table is made from its program database
 * (scripts/windows/symbols.mjs `windowsImage`), a Mac's and an iPad's from
 * their dSYM (tools/dwarf-functions). Both give the same thing per image:
 *
 *   { id: Buffer (16 bytes), age, functions: [{ start, size, name, lines }] }
 *
 * `id` the image's own (a Windows executable's CodeView GUID and age, a Mach-O
 * slice's LC_UUID with age 0), `start` an offset from where the image is
 * loaded, `name` the function's name as the build writes it, or null where
 * code two functions share lies, and `lines` `[offset in the function, line]`
 * pairs: the function's own line at each place, a call site's where another
 * function was inlined there. No file's name is kept.
 *
 * The bytes, every number unsigned LEB128 unless said:
 *
 *   "PNAMES" 0x01 "\n"                 the format and its version
 *   u32 LE images
 *   each image: id (16 bytes), age (u32 LE), body length (u32 LE), body:
 *     names, then each name: its length, its UTF-8 bytes
 *     functions, then each, by its start:
 *       start less the previous one's, size, name's index + 1 (0: no name),
 *       lines, then each: offset less the previous one's, line less the
 *       previous one's (signed, zigzag)
 *
 * The command makes a build's table and checks it names the build's own
 * executable, or fails the build:
 *
 *   node scripts/name-table.mjs hook      from PROSCENIUM_NAMES, a JSON
 *                                         { kind, exe, symbols, out }, as a
 *                                         build's beforeBundleCommand runs it
 *   node scripts/name-table.mjs check <exe> <table>
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MAGIC = Buffer.from("PNAMES\x01\n", "latin1");
/** The table's file: beside the executable, or in a Mac app's Resources. */
export const FILE = "proscenium.names";
/**
 * A private function of the app's own (src-tauri/src/telemetry/crash.rs): a
 * table that names it, with its line, names the app's functions.
 */
export const OWN_FUNCTION = "telemetry::crash::name_check";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DWARF_TOOL = join(ROOT, "tools/dwarf-functions");

/**
 * The hook that makes a build's table once its executable is built and before
 * it is bundled, so the bundle carries it: Tauri configuration, for `tauri
 * build --config`. The build names what to read in PROSCENIUM_NAMES.
 */
export const NAMES_HOOK = Object.freeze({
  build: { beforeBundleCommand: { script: "node scripts/name-table.mjs hook", cwd: ROOT } },
});

function uv(n, out) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`not a count: ${n}`);
  do {
    let byte = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) byte |= 0x80;
    out.push(byte);
  } while (n > 0);
}

function sv(n, out) {
  uv(n < 0 ? -2 * n - 1 : 2 * n, out);
}

/**
 * The functions as the table keeps them: sorted by start, none empty, each
 * ending where the next begins at the latest, and those that begin at one
 * place made one, named only when every name there is the same. Lines past a
 * function's end, or of no line, are dropped, and a line the same as the one
 * before it is the one before it.
 */
export function normalized(functions) {
  const byStart = new Map();
  for (const f of functions) {
    if (!(f.size > 0) || !Number.isSafeInteger(f.start) || f.start < 0) continue;
    const at = byStart.get(f.start);
    if (!at) byStart.set(f.start, { ...f, names: new Set([f.name]) });
    else {
      at.names.add(f.name);
      at.size = Math.max(at.size, f.size);
      if (!at.lines.length) at.lines = f.lines;
    }
  }
  const sorted = [...byStart.values()].sort((a, b) => a.start - b.start);
  return sorted.map((f, i) => {
    const next = sorted[i + 1];
    const size = next ? Math.min(f.size, next.start - f.start) : f.size;
    const shared = f.names.size > 1 || f.names.has(null);
    const lines = shared
      ? []
      : [...f.lines]
          .filter(([off, line]) => off >= 0 && off < size && line > 0)
          .sort((a, b) => a[0] - b[0])
          .filter((l, j, all) => j === 0 || l[1] !== all[j - 1][1]);
    return { start: f.start, size, name: shared ? null : f.name, lines };
  });
}

/** The table's bytes for `images`. */
export function encodeTable(images) {
  const parts = [MAGIC];
  const count = Buffer.alloc(4);
  count.writeUInt32LE(images.length);
  parts.push(count);
  for (const image of images) {
    if (image.id.length !== 16) throw new Error("an image's id is 16 bytes");
    const functions = normalized(image.functions);
    const names = [...new Set(functions.map((f) => f.name).filter((n) => n !== null))];
    const index = new Map(names.map((n, i) => [n, i + 1]));
    const body = [];
    uv(names.length, body);
    for (const n of names) {
      const b = Buffer.from(n, "utf8");
      uv(b.length, body);
      for (const x of b) body.push(x);
    }
    uv(functions.length, body);
    let previous = 0;
    for (const f of functions) {
      uv(f.start - previous, body);
      previous = f.start;
      uv(f.size, body);
      uv(f.name === null ? 0 : index.get(f.name), body);
      uv(f.lines.length, body);
      let off = 0;
      let line = 0;
      for (const [o, l] of f.lines) {
        uv(o - off, body);
        sv(l - line, body);
        off = o;
        line = l;
      }
    }
    const head = Buffer.alloc(24);
    image.id.copy(head, 0);
    head.writeUInt32LE(image.age >>> 0, 16);
    head.writeUInt32LE(body.length, 20);
    parts.push(head, Buffer.from(body));
  }
  return Buffer.concat(parts);
}

/** A table's images, read back as the app reads them. */
export function decodeTable(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.length < 12 || !buf.subarray(0, 8).equals(MAGIC)) throw new Error("not a name table");
  let at = 8;
  const count = buf.readUInt32LE(at);
  at += 4;
  const images = [];
  for (let i = 0; i < count; i++) {
    if (at + 24 > buf.length) throw new Error("a name table cut short");
    const id = buf.subarray(at, at + 16);
    const age = buf.readUInt32LE(at + 16);
    const length = buf.readUInt32LE(at + 20);
    at += 24;
    const end = at + length;
    if (end > buf.length) throw new Error("a name table cut short");
    let p = at;
    const u = () => {
      let n = 0;
      let scale = 1;
      for (;;) {
        if (p >= end) throw new Error("a name table cut short");
        const b = buf[p++];
        n += (b & 0x7f) * scale;
        if (!(b & 0x80)) return n;
        scale *= 128;
      }
    };
    const s = () => {
      const z = u();
      return z % 2 ? -(z + 1) / 2 : z / 2;
    };
    const names = [];
    for (let n = u(); n > 0; n--) {
      const len = u();
      names.push(buf.toString("utf8", p, p + len));
      p += len;
    }
    const functions = [];
    let start = 0;
    for (let n = u(); n > 0; n--) {
      start += u();
      const size = u();
      const name = u();
      const lines = [];
      let off = 0;
      let line = 0;
      for (let k = u(); k > 0; k--) {
        off += u();
        line += s();
        lines.push([off, line]);
      }
      functions.push({ start, size, name: name ? names[name - 1] : null, lines });
    }
    if (p !== end) throw new Error("a name table's image is longer than it says");
    images.push({ id: Buffer.from(id), age, functions });
    at = end;
  }
  if (at !== buf.length) throw new Error("a name table with bytes after its images");
  return images;
}

/** The function and line at `offset` of an image, as the app finds them. */
export function lookup(image, offset) {
  const fs = image.functions;
  let lo = 0;
  let hi = fs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fs[mid].start <= offset) lo = mid + 1;
    else hi = mid;
  }
  const f = fs[lo - 1];
  if (!f || offset >= f.start + f.size) return null;
  const within = offset - f.start;
  let line = null;
  for (const [o, l] of f.lines) {
    if (o > within) break;
    line = l;
  }
  return { name: f.name, line };
}

/**
 * A Mac's Rust built with its line tables, which go into a dSYM beside the
 * executable and are taken out of the executable itself: the table is made
 * from the dSYM, and no build machine's folder ships in the executable's debug
 * map.
 */
export const APPLE_SYMBOLS_ENV = Object.freeze({
  CARGO_PROFILE_RELEASE_DEBUG: "line-tables-only",
  CARGO_PROFILE_RELEASE_SPLIT_DEBUGINFO: "packed",
  CARGO_PROFILE_RELEASE_STRIP: "debuginfo",
});

/**
 * An iPad's Rust: its line tables, kept in the static library Xcode links, and
 * from there in Xcode's dSYM of the app, which the table is made from.
 */
export const IOS_SYMBOLS_ENV = Object.freeze({ CARGO_PROFILE_RELEASE_DEBUG: "line-tables-only" });

/** Cargo's name for the app's executable (src-tauri/Cargo.toml). */
const BINARY = "proscenium";

/**
 * A Mac build's table: what its environment and Tauri configuration take so
 * the build makes it before it bundles and carries it in Contents/Resources,
 * for `target` (a Rust target, `universal-apple-darwin`, or none for this
 * Mac's own) under Cargo's `targetDir`.
 */
export function macBuild({ targetDir, target }) {
  const release = (t) => (t ? join(targetDir, t, "release") : join(targetDir, "release"));
  const slices =
    target === "universal-apple-darwin"
      ? ["aarch64-apple-darwin", "x86_64-apple-darwin"]
      : [target];
  const out = join(release(target), FILE);
  return {
    out,
    env: {
      ...APPLE_SYMBOLS_ENV,
      PROSCENIUM_NAMES: JSON.stringify({
        kind: "apple",
        exe: join(release(target), BINARY),
        symbols: slices.map((t) => join(release(t), `${BINARY}.dSYM`)),
        out,
      }),
    },
    config: {
      ...NAMES_HOOK,
      bundle: { macOS: { files: { [`Resources/${FILE}`]: out } } },
    },
  };
}

const FAT_MAGIC = 0xcafebabe;
const FAT_MAGIC_64 = 0xcafebabf;
const MH_MAGIC_64 = 0xfeedfacf;
const LC_UUID = 0x1b;
const CPU = { 0x01000007: "x86_64", 0x0100000c: "arm64" };

/** Each slice of a Mach-O executable, thin or universal: its architecture and LC_UUID. */
export function machoImages(file) {
  const buf = Buffer.from(file);
  const magic = buf.readUInt32BE(0);
  if (magic === FAT_MAGIC || magic === FAT_MAGIC_64) {
    const wide = magic === FAT_MAGIC_64;
    return Array.from({ length: buf.readUInt32BE(4) }, (_, i) => {
      const at = 8 + i * (wide ? 32 : 20);
      const offset = wide ? Number(buf.readBigUInt64BE(at + 8)) : buf.readUInt32BE(at + 8);
      return machoImage(buf.subarray(offset));
    });
  }
  return [machoImage(buf)];
}

function machoImage(buf) {
  if (buf.readUInt32LE(0) !== MH_MAGIC_64) throw new Error("not a 64-bit Mach-O executable");
  const arch = CPU[buf.readUInt32LE(4)] ?? `cpu ${buf.readUInt32LE(4).toString(16)}`;
  let at = 32;
  for (let n = buf.readUInt32LE(16); n > 0; n--) {
    if (buf.readUInt32LE(at) === LC_UUID)
      return { arch, id: Buffer.from(buf.subarray(at + 8, at + 24)) };
    at += buf.readUInt32LE(at + 4);
  }
  throw new Error(`the ${arch} slice has no LC_UUID`);
}

/**
 * Why a table will not name the frames of the images given, or null: it must
 * hold each image by its id, and name the app's own private function there
 * with a line, as only the app's own debug tables do.
 */
export function tableProblem(table, images) {
  let decoded;
  try {
    decoded = decodeTable(table);
  } catch (e) {
    return `the name table cannot be read: ${e.message}`;
  }
  for (const want of images) {
    const label = want.arch ?? want.id.toString("hex");
    const image = decoded.find((i) => i.id.equals(want.id) && i.age === (want.age ?? 0));
    if (!image)
      return `the name table holds no image of the ${label} executable (${want.id.toString("hex")})`;
    const own = image.functions.find((f) => f.name?.endsWith(OWN_FUNCTION));
    if (!own) return `the name table names no ${OWN_FUNCTION} in the ${label} image`;
    if (!own.lines.length)
      return `the name table gives ${OWN_FUNCTION} no line in the ${label} image`;
  }
  return null;
}

/**
 * A Mac's or an iPad's images from its dSYMs, read by tools/dwarf-functions,
 * which is built here first (it is a workspace of its own, pinned and locked).
 */
export function appleImages(dsyms) {
  const target = join(DWARF_TOOL, "target");
  execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--locked",
      "--quiet",
      "--manifest-path",
      join(DWARF_TOOL, "Cargo.toml"),
    ],
    { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, CARGO_TARGET_DIR: target } },
  );
  const tool = join(target, "release", "dwarf-functions");
  return dsyms.flatMap((dsym) => {
    const out = execFileSync(tool, [dsym], {
      maxBuffer: 1 << 30,
      stdio: ["ignore", "pipe", "inherit"],
    });
    return JSON.parse(out.toString("utf8")).images.map((image) => ({
      arch: image.arch,
      id: Buffer.from(image.uuid, "hex"),
      age: 0,
      functions: image.functions,
    }));
  });
}

/** The table of a build, as its kind makes it, written to `out`; it is checked against `exe`. */
export async function makeTable({ kind, exe, symbols, out }) {
  const executable = readFileSync(exe);
  let images;
  let own;
  if (kind === "windows") {
    const { windowsImage } = await import("./windows/symbols.mjs");
    const image = windowsImage(executable, readFileSync(symbols[0]));
    images = [image];
    own = [image];
  } else if (kind === "apple") {
    images = appleImages(symbols);
    own = machoImages(executable);
  } else throw new Error(`no name table for a build of kind ${JSON.stringify(kind)}`);
  const table = encodeTable(images);
  const problem = tableProblem(table, own);
  if (problem) throw new Error(problem);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, table);
  return table;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === "hook") {
    const spec = process.env.PROSCENIUM_NAMES;
    if (!spec) throw new Error("PROSCENIUM_NAMES names no build to make a name table of");
    const parsed = JSON.parse(spec);
    const table = await makeTable(parsed);
    console.log(`name table: ${parsed.out}, ${(table.length / 1e6).toFixed(2)} MB`);
    return;
  }
  if (command === "check" && rest.length === 2) {
    const [exe, table] = rest.map((p) => readFileSync(p));
    let images;
    if (exe.readUInt16LE(0) === 0x5a4d) {
      const { codeView } = await import("./windows/symbols.mjs");
      const linked = codeView(exe);
      if (!linked) throw new Error("the executable carries no CodeView record");
      images = [{ arch: "windows", id: Buffer.from(linked.guid, "hex"), age: linked.age }];
    } else images = machoImages(exe);
    const problem = tableProblem(table, images);
    if (problem) throw new Error(problem);
    console.log(`name table: names ${images.map((i) => i.arch).join(" and ")}`);
    return;
  }
  throw new Error("usage: name-table.mjs hook | check <exe> <table>");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`name-table: ${e.message}`);
    process.exit(1);
  });
}
