// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A Windows build's program database, made with the build and read into the
 * name table its executable ships with (scripts/name-table.mjs,
 * docs/engineering/frame-names.md), so the app names the functions on its own
 * stack in a report or a crash
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109). The database
 * itself ships nowhere.
 *
 * Both of a Windows build's scripts take `SYMBOLS_ENV`: the release's
 * (scripts/windows/release-build.mjs), whose installer and Store package carry
 * the table, and the test build's (scripts/build-app.mjs), so smoke's acts in
 * the real app run a build that names its frames as the shipped one does. The
 * executable names its database by file name alone (src-tauri/build.rs), so no
 * build machine's folder is written into what ships.
 */

import { OWN_FUNCTION } from "../name-table.mjs";

/**
 * Line tables and each function's name, and nothing of types or variables:
 * all a frame's name and line need, and the least the database is made with.
 */
export const SYMBOLS_ENV = Object.freeze({ CARGO_PROFILE_RELEASE_DEBUG: "line-tables-only" });

/**
 * A function only the app's own symbols name in full: a database of public
 * symbols alone carries its mangled name, never these words.
 */
export { OWN_FUNCTION };

const CODEVIEW = 2;
const MSF_MAGIC = Buffer.from("Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0", "latin1");

/**
 * The executable's CodeView record: the GUID and age of the database it was
 * linked with, and the name it looks for. Null when it names none.
 */
export function codeView(exe) {
  const pe = Buffer.from(exe);
  if (pe.length < 64 || pe.readUInt16LE(0) !== 0x5a4d) throw new Error("not an executable");
  const header = pe.readUInt32LE(0x3c);
  if (pe.readUInt32LE(header) !== 0x00004550) throw new Error("no PE header");
  const sections = pe.readUInt16LE(header + 6);
  const optionalSize = pe.readUInt16LE(header + 20);
  const optional = header + 24;
  const magic = pe.readUInt16LE(optional);
  if (magic !== 0x20b && magic !== 0x10b) throw new Error("an unknown optional header");
  const directories = optional + (magic === 0x20b ? 112 : 96);
  const count = pe.readUInt32LE(optional + (magic === 0x20b ? 108 : 92));
  if (count <= 6) return null;
  const debugRva = pe.readUInt32LE(directories + 6 * 8);
  const debugSize = pe.readUInt32LE(directories + 6 * 8 + 4);
  if (!debugRva || !debugSize) return null;
  const table = optional + optionalSize;
  const at = (rva) => {
    for (let i = 0; i < sections; i++) {
      const s = table + i * 40;
      const va = pe.readUInt32LE(s + 12);
      const span = Math.max(pe.readUInt32LE(s + 8), pe.readUInt32LE(s + 16));
      if (rva >= va && rva < va + span) return rva - va + pe.readUInt32LE(s + 20);
    }
    throw new Error(`no section holds ${rva.toString(16)}`);
  };
  const start = at(debugRva);
  for (let entry = start; entry + 28 <= start + debugSize; entry += 28) {
    if (pe.readUInt32LE(entry + 12) !== CODEVIEW) continue;
    const raw = pe.readUInt32LE(entry + 24);
    if (pe.toString("latin1", raw, raw + 4) !== "RSDS") continue;
    const end = pe.indexOf(0, raw + 24);
    return {
      guid: pe.subarray(raw + 4, raw + 20).toString("hex"),
      age: pe.readUInt32LE(raw + 20),
      name: pe.toString("utf8", raw + 24, end < 0 ? undefined : end),
    };
  }
  return null;
}

/** The GUID and age a program database says of itself (its information stream). */
export function pdbIdentity(pdb) {
  const { count, stream } = streamsOf(pdb);
  if (count < 2) throw new Error("a program database with no information stream");
  const info = stream(1);
  return { guid: info.subarray(12, 28).toString("hex"), age: info.readUInt32LE(8) };
}

/**
 * Why a database will not name an executable's functions beside it, or null:
 * the executable must look for it by file name alone, be linked with this very
 * database, and the database must name the app's own private functions.
 */
export function symbolsProblem(exe, pdb, pdbName) {
  const linked = codeView(exe);
  if (!linked) return "the executable names no program database";
  if (linked.name !== pdbName)
    return `the executable looks for ${JSON.stringify(linked.name)}, not ${pdbName} beside it`;
  const own = pdbIdentity(pdb);
  if (own.guid !== linked.guid)
    return `the program database (${own.guid}) is not the one the executable was linked with (${linked.guid})`;
  if (!Buffer.from(pdb).includes(Buffer.from(OWN_FUNCTION, "latin1")))
    return `the program database names no ${OWN_FUNCTION}: it holds public symbols alone`;
  return null;
}

/** Each section of an executable: where it is loaded, how long, and where its bytes are. */
export function peSections(exe) {
  const pe = Buffer.from(exe);
  if (pe.length < 64 || pe.readUInt16LE(0) !== 0x5a4d) throw new Error("not an executable");
  const header = pe.readUInt32LE(0x3c);
  if (pe.readUInt32LE(header) !== 0x00004550) throw new Error("no PE header");
  const count = pe.readUInt16LE(header + 6);
  const optionalSize = pe.readUInt16LE(header + 20);
  const table = header + 24 + optionalSize;
  return Array.from({ length: count }, (_, i) => {
    const s = table + i * 40;
    return {
      va: pe.readUInt32LE(s + 12),
      span: Math.max(pe.readUInt32LE(s + 8), pe.readUInt32LE(s + 16)),
      raw: pe.readUInt32LE(s + 20),
    };
  });
}

/** A program database's streams, each read whole on asking. */
function streamsOf(pdb) {
  const msf = Buffer.from(pdb);
  if (msf.length < 56 || !msf.subarray(0, 32).equals(MSF_MAGIC))
    throw new Error("not a program database");
  const block = msf.readUInt32LE(32);
  const directoryBytes = msf.readUInt32LE(44);
  const mapAt = msf.readUInt32LE(52) * block;
  const gather = (blocks, size) =>
    Buffer.concat(
      blocks.map((b) => {
        const at = b * block;
        if (at >= msf.length) throw new Error("a program database cut short");
        return msf.subarray(at, at + block);
      }),
    ).subarray(0, size);
  const directory = gather(
    Array.from({ length: Math.ceil(directoryBytes / block) }, (_, i) =>
      msf.readUInt32LE(mapAt + i * 4),
    ),
    directoryBytes,
  );
  const count = directory.readUInt32LE(0);
  const sizes = Array.from({ length: count }, (_, i) => directory.readUInt32LE(4 + i * 4));
  let at = 4 + count * 4;
  const blocksOf = sizes.map((size) => {
    const n = size === 0xffffffff ? 0 : Math.ceil(size / block);
    const list = Array.from({ length: n }, (_, i) => directory.readUInt32LE(at + i * 4));
    at += n * 4;
    return list;
  });
  return {
    count,
    stream(i) {
      if (i >= count || sizes[i] === 0xffffffff) return Buffer.alloc(0);
      return gather(blocksOf[i], sizes[i]);
    },
  };
}

const S_PUB32 = 0x110e;
const PROCS = new Set([0x1110, 0x110f, 0x1147, 0x1146]); // S_GPROC32, S_LPROC32 and their _ID forms
const LINES = 0xf2;

/** A public symbol's name with the compiler's own marks of one copy taken off. */
function publicWords(name) {
  return name.replace(/\.llvm\.\d+$/, "").replace(/17h[0-9a-f]{16}E$/, "");
}

/**
 * Every function a program database records in the executable's code: its
 * start (from where the image is loaded), size, name as the compiler wrote it
 * (`vault_read::async_fn$0`), and its lines. A function's own line table gives
 * a call site's line where another function was inlined into it, so each line
 * is the function's own. Code two functions share is named after neither: the
 * database then holds a record of each at one start, or one record and the
 * public names of several functions, where the compiler merged them.
 */
export function pdbFunctions(pdb, exe) {
  const { stream } = streamsOf(pdb);
  const sections = peSections(exe);
  const rva = (segment, offset) =>
    segment >= 1 && segment <= sections.length ? sections[segment - 1].va + offset : null;
  const dbi = stream(3);
  if (dbi.length < 64) throw new Error("a program database with no DBI stream");
  const symrec = dbi.readUInt16LE(20);
  const modules = dbi.readInt32LE(24);
  const functions = [];
  const lines = new Map();
  for (let p = 64; p < 64 + modules; ) {
    const moduleStream = dbi.readUInt16LE(p + 34);
    const symbolBytes = dbi.readUInt32LE(p + 36);
    const c11 = dbi.readUInt32LE(p + 40);
    const c13 = dbi.readUInt32LE(p + 44);
    const nameEnd = dbi.indexOf(0, p + 64);
    const objEnd = dbi.indexOf(0, nameEnd + 1);
    p = (objEnd + 1 + 3) & ~3;
    if (moduleStream === 0xffff) continue;
    const m = stream(moduleStream);
    for (let q = 4; q + 4 <= symbolBytes; ) {
      const length = m.readUInt16LE(q);
      const kind = m.readUInt16LE(q + 2);
      if (PROCS.has(kind)) {
        const size = m.readUInt32LE(q + 16);
        const offset = m.readUInt32LE(q + 32);
        const segment = m.readUInt16LE(q + 36);
        const end = m.indexOf(0, q + 39);
        const start = rva(segment, offset);
        if (start !== null)
          functions.push({ start, size, name: m.toString("utf8", q + 39, end), lines: [] });
      }
      q += 2 + length;
    }
    for (let q = symbolBytes + c11, end = symbolBytes + c11 + c13; q + 8 <= end; ) {
      const kind = m.readUInt32LE(q);
      const length = m.readUInt32LE(q + 4);
      if (kind === LINES) {
        const start = rva(m.readUInt16LE(q + 12), m.readUInt32LE(q + 8));
        const rows = lines.get(start) ?? [];
        for (let b = q + 20; b + 12 <= q + 8 + length; ) {
          const count = m.readUInt32LE(b + 4);
          const blockSize = m.readUInt32LE(b + 8);
          for (let i = 0; i < count; i++) {
            const line = m.readUInt32LE(b + 12 + i * 8 + 4) & 0xffffff;
            // 0xFEEFEE and 0xF00F00 mark code with no line of its own.
            if (line > 0 && line < 0xf00000) rows.push([m.readUInt32LE(b + 12 + i * 8), line]);
          }
          if (blockSize < 12) break;
          b += blockSize;
        }
        if (start !== null) lines.set(start, rows);
      }
      q += 8 + ((length + 3) & ~3);
    }
  }
  const publics = new Map();
  const records = stream(symrec);
  for (let q = 0; q + 4 <= records.length; ) {
    const length = records.readUInt16LE(q);
    if (records.readUInt16LE(q + 2) === S_PUB32) {
      const at = rva(records.readUInt16LE(q + 12), records.readUInt32LE(q + 8));
      const end = records.indexOf(0, q + 14);
      if (at !== null) {
        const names = publics.get(at) ?? new Set();
        names.add(publicWords(records.toString("utf8", q + 14, end)));
        publics.set(at, names);
      }
    }
    q += 2 + length;
  }
  return functions.map((f) => ({
    ...f,
    name: (publics.get(f.start)?.size ?? 0) > 1 ? null : f.name,
    lines: lines.get(f.start) ?? [],
  }));
}

/**
 * A Windows build's image for its name table (scripts/name-table.mjs): the
 * executable's own id, and every function its program database records. The
 * database must be the one the executable was linked with, or its functions
 * would be named at another build's addresses.
 */
export function windowsImage(exe, pdb) {
  const problem = symbolsProblem(exe, pdb, "proscenium.pdb");
  if (problem) throw new Error(problem);
  const linked = codeView(exe);
  return {
    arch: "windows",
    id: Buffer.from(linked.guid, "hex"),
    age: linked.age,
    functions: pdbFunctions(pdb, exe),
  };
}
