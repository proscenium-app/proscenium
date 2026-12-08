// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codeView, OWN_FUNCTION, pdbIdentity, SYMBOLS_ENV, symbolsProblem } from "./symbols.mjs";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const GUID = Buffer.from("00112233445566778899aabbccddeeff", "hex");

/** A 64-bit executable of one section, whose debug directory holds one CodeView record. */
function executable(pdbName: string | null, guid = GUID, age = 1): Buffer {
  const pe = Buffer.alloc(0x800);
  pe.writeUInt16LE(0x5a4d, 0);
  pe.writeUInt32LE(0x40, 0x3c);
  pe.writeUInt32LE(0x00004550, 0x40);
  const coff = 0x44;
  pe.writeUInt16LE(0x8664, coff);
  pe.writeUInt16LE(1, coff + 2);
  pe.writeUInt16LE(240, coff + 16);
  const optional = 0x58;
  pe.writeUInt16LE(0x20b, optional);
  pe.writeUInt32LE(16, optional + 108);
  if (pdbName !== null) {
    pe.writeUInt32LE(0x1000, optional + 112 + 6 * 8);
    pe.writeUInt32LE(28, optional + 112 + 6 * 8 + 4);
  }
  const section = optional + 240;
  pe.write(".rdata", section, "latin1");
  pe.writeUInt32LE(0x200, section + 8);
  pe.writeUInt32LE(0x1000, section + 12);
  pe.writeUInt32LE(0x200, section + 16);
  pe.writeUInt32LE(0x400, section + 20);
  // The debug directory's one entry, at RVA 0x1000, and its record after it.
  pe.writeUInt32LE(2, 0x400 + 12);
  pe.writeUInt32LE(24 + (pdbName ?? "").length + 1, 0x400 + 16);
  pe.writeUInt32LE(0x400 + 28, 0x400 + 24);
  pe.write("RSDS", 0x400 + 28, "latin1");
  guid.copy(pe, 0x400 + 32);
  pe.writeUInt32LE(age, 0x400 + 48);
  pe.write(pdbName ?? "", 0x400 + 52, "utf8");
  return pe;
}

/** A program database of 512-byte blocks: its directory, its information stream, and `names`. */
function database(guid = GUID, age = 1, names = `proscenium_lib::${OWN_FUNCTION}`): Buffer {
  const block = 512;
  const msf = Buffer.alloc(block * 7);
  msf.write("Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0", 0, "latin1");
  msf.writeUInt32LE(block, 32);
  msf.writeUInt32LE(1, 36);
  msf.writeUInt32LE(7, 40);
  msf.writeUInt32LE(4 + 2 * 4 + 1 * 4, 44);
  msf.writeUInt32LE(3, 52);
  // The block map: the directory is block 4.
  msf.writeUInt32LE(4, 3 * block);
  // The directory: two streams, the first empty, the second (information) in block 5.
  msf.writeUInt32LE(2, 4 * block);
  msf.writeUInt32LE(0, 4 * block + 4);
  msf.writeUInt32LE(28, 4 * block + 8);
  msf.writeUInt32LE(5, 4 * block + 12);
  msf.writeUInt32LE(20000404, 5 * block);
  msf.writeUInt32LE(age, 5 * block + 8);
  guid.copy(msf, 5 * block + 12);
  msf.write(names, 6 * block, "latin1");
  return msf;
}

test("an executable's CodeView record names its database, its GUID and its age", () => {
  expect(codeView(executable("proscenium.pdb", GUID, 3))).toEqual({
    guid: GUID.toString("hex"),
    age: 3,
    name: "proscenium.pdb",
  });
  expect(codeView(executable(null))).toBeNull();
  expect(() =>
    codeView(Buffer.from("not a PE at all, and longer than sixty-four bytes.......")),
  ).toThrow();
});

test("a database says its own GUID and age", () => {
  expect(pdbIdentity(database(GUID, 2))).toEqual({ guid: GUID.toString("hex"), age: 2 });
  expect(() => pdbIdentity(Buffer.alloc(4096))).toThrow("not a program database");
});

test("only the database linked with the executable, naming the app's own functions, names it", () => {
  const exe = executable("proscenium.pdb");
  expect(symbolsProblem(exe, database(), "proscenium.pdb")).toBeNull();
  // Linked with another build's database.
  expect(symbolsProblem(exe, database(Buffer.alloc(16, 7)), "proscenium.pdb")).toMatch(
    /not the one the executable was linked with/,
  );
  // Public symbols alone: the mangled name, never the function's own words.
  const publics = database(
    GUID,
    1,
    "_ZN14proscenium_lib9telemetry5crash10name_check17h0123456789abcdefE",
  );
  expect(symbolsProblem(exe, publics, "proscenium.pdb")).toMatch(/public symbols alone/);
  // A build machine's folder written into the executable.
  expect(
    symbolsProblem(
      executable("D:\\a\\proscenium\\src-tauri\\target\\release\\deps\\proscenium.pdb"),
      database(),
      "proscenium.pdb",
    ),
  ).toMatch(/looks for/);
  expect(symbolsProblem(executable(null), database(), "proscenium.pdb")).toMatch(/names no/);
});

test("the function the database must name is the app's own check's", () => {
  // The words the app asks the build to name (src-tauri/src/telemetry/crash.rs).
  expect(read("src-tauri/src/telemetry/crash.rs")).toContain(`ends_with("${OWN_FUNCTION}")`);
});

test("both of a Windows build's scripts build its line tables, and the executable names its database alone", () => {
  expect(SYMBOLS_ENV).toEqual({ CARGO_PROFILE_RELEASE_DEBUG: "line-tables-only" });
  for (const script of ["scripts/windows/release-build.mjs", "scripts/build-app.mjs"])
    expect(read(script)).toContain("SYMBOLS_ENV");
  expect(read("src-tauri/build.rs")).toContain("/PDBALTPATH:%_PDB%");
  // The installer carries the name table beside the executable, never the
  // database, takes an earlier version's database away, and the table too.
  const hooks = read("src-tauri/windows/installer-hooks.nsh");
  expect(hooks).toContain('File "/oname=proscenium.names" "$%PROSCENIUM_NAMES_FILE%"');
  expect(hooks).not.toContain("PROSCENIUM_PDB");
  expect(hooks).toContain('Delete "$INSTDIR\\proscenium.names"');
  expect(hooks.match(/Delete "\$INSTDIR\\\$\{MAINBINARYNAME\}\.pdb"/g)).toHaveLength(2);
  // The release makes the table before it bundles, and the Store's package carries it.
  const release = read("scripts/windows/release-build.mjs");
  expect(release).toContain("JSON.stringify(NAMES_HOOK)");
  expect(release).toContain("copyFileSync(table, join(stage, NAMES_FILE))");
  expect(release).not.toContain('join(stage, "proscenium.pdb")');
});

/** A program database of 512-byte blocks holding `streams`, as the linker lays one out. */
function msf(streams: Buffer[]): Buffer {
  const block = 512;
  const blocks = (n: number) => Math.ceil(n / block);
  let next = 5;
  const placed = streams.map((s) => {
    const list = Array.from({ length: blocks(s.length) }, () => next++);
    return list;
  });
  const directory = Buffer.alloc(4 + streams.length * 4 + placed.flat().length * 4);
  directory.writeUInt32LE(streams.length, 0);
  streams.forEach((s, i) => directory.writeUInt32LE(s.length, 4 + i * 4));
  placed.flat().forEach((b, i) => directory.writeUInt32LE(b, 4 + streams.length * 4 + i * 4));
  if (directory.length > block) throw new Error("a test database's directory fits one block");
  const out = Buffer.alloc(next * block);
  out.write("Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0", 0, "latin1");
  out.writeUInt32LE(block, 32);
  out.writeUInt32LE(1, 36);
  out.writeUInt32LE(next, 40);
  out.writeUInt32LE(directory.length, 44);
  out.writeUInt32LE(3, 52);
  out.writeUInt32LE(4, 3 * block);
  directory.copy(out, 4 * block);
  streams.forEach((s, i) =>
    placed[i].forEach((b, j) => s.copy(out, b * block, j * block, (j + 1) * block)),
  );
  return out;
}

const record = (kind: number, body: Buffer) => {
  const r = Buffer.alloc(4 + body.length);
  r.writeUInt16LE(2 + body.length, 0);
  r.writeUInt16LE(kind, 2);
  body.copy(r, 4);
  return r;
};

/** S_GPROC32: a function's size, where it begins, and its name. */
function proc(offset: number, size: number, name: string): Buffer {
  const body = Buffer.alloc(35 + name.length + 1);
  body.writeUInt32LE(size, 12);
  body.writeUInt32LE(offset, 28);
  body.writeUInt16LE(1, 32);
  body.write(name, 35, "utf8");
  return record(0x1110, body);
}

/** S_PUB32: a public name at a place. */
function pub(offset: number, name: string): Buffer {
  const body = Buffer.alloc(10 + name.length + 1);
  body.writeUInt32LE(offset, 4);
  body.writeUInt16LE(1, 8);
  body.write(name, 10, "utf8");
  return record(0x110e, body);
}

/** A C13 lines subsection: a function's lines, as offsets in it and line numbers. */
function lines(offset: number, rows: [number, number][]): Buffer {
  const s = Buffer.alloc(8 + 12 + 12 + rows.length * 8);
  s.writeUInt32LE(0xf2, 0);
  s.writeUInt32LE(s.length - 8, 4);
  s.writeUInt32LE(offset, 8);
  s.writeUInt16LE(1, 12);
  s.writeUInt32LE(rows.length, 24);
  s.writeUInt32LE(12 + rows.length * 8, 28);
  rows.forEach(([off, line], i) => {
    s.writeUInt32LE(off, 32 + i * 8);
    s.writeUInt32LE((line | 0x80000000) >>> 0, 36 + i * 8);
  });
  return s;
}

/**
 * A database of one module: its functions' records and lines, and the public
 * names the linker kept, linked with `executable(...)`, whose one section is
 * loaded at 0x1000.
 */
function functionsDatabase(): Buffer {
  const symbols = Buffer.concat([
    Buffer.from([4, 0, 0, 0]),
    proc(0x10, 0x20, `proscenium_lib::${OWN_FUNCTION}`),
    // Two records at one start: the linker folded identical functions.
    proc(0x40, 0x10, "proscenium_lib::settings::drop_words"),
    proc(0x40, 0x10, "tauri_utils::acl::drop_commands"),
    // One record, and the public names of two functions the compiler merged.
    proc(0x60, 0x10, "proscenium_lib::a::merged"),
    // One record whose public names are one function's, twice.
    proc(0x80, 0x10, "proscenium_lib::b::alone"),
  ]);
  const c13 = Buffer.concat([
    lines(0x10, [
      [0, 240],
      [8, 0xfeefee],
      [12, 244],
    ]),
    lines(0x40, [[0, 7]]),
  ]);
  const module = Buffer.concat([symbols, c13]);
  const info = Buffer.alloc(64 + 2 + 2);
  info.writeUInt16LE(4, 34);
  info.writeUInt32LE(symbols.length, 36);
  info.writeUInt32LE(0, 40);
  info.writeUInt32LE(c13.length, 44);
  const dbi = Buffer.alloc(64);
  dbi.writeUInt16LE(5, 20);
  dbi.writeInt32LE(info.length, 24);
  const publics = Buffer.concat([
    pub(0x60, "_ZN14proscenium_lib1a6merged17h0123456789abcdefE"),
    pub(0x60, "_ZN14proscenium_lib1a5other17h0123456789abcdefE"),
    pub(0x80, "_ZN14proscenium_lib1b5alone17h0123456789abcdefE"),
    pub(0x80, "_ZN14proscenium_lib1b5alone17hfedcba9876543210E.llvm.12345"),
  ]);
  const informationStream = Buffer.alloc(28);
  informationStream.writeUInt32LE(20000404, 0);
  informationStream.writeUInt32LE(1, 8);
  GUID.copy(informationStream, 12);
  return msf([
    Buffer.alloc(0),
    informationStream,
    Buffer.alloc(0),
    Buffer.concat([dbi, info]),
    module,
    publics,
  ]);
}

test("a database's functions: each record's start, size, name and lines, and none named where two share code", async () => {
  const { pdbFunctions, windowsImage } = await import("./symbols.mjs");
  const { encodeTable, decodeTable, lookup, tableProblem } = await import("../name-table.mjs");
  const exe = executable("proscenium.pdb");
  const pdb = functionsDatabase();
  expect(pdbIdentity(pdb)).toEqual({ guid: GUID.toString("hex"), age: 1 });
  const functions = pdbFunctions(pdb, exe);
  expect(functions).toEqual([
    {
      start: 0x1010,
      size: 0x20,
      name: `proscenium_lib::${OWN_FUNCTION}`,
      lines: [
        [0, 240],
        [12, 244],
      ],
    },
    { start: 0x1040, size: 0x10, name: "proscenium_lib::settings::drop_words", lines: [[0, 7]] },
    { start: 0x1040, size: 0x10, name: "tauri_utils::acl::drop_commands", lines: [[0, 7]] },
    { start: 0x1060, size: 0x10, name: null, lines: [] },
    { start: 0x1080, size: 0x10, name: "proscenium_lib::b::alone", lines: [] },
  ]);
  const image = windowsImage(exe, pdb);
  expect(image.id).toEqual(GUID);
  const table = encodeTable([image]);
  expect(tableProblem(table, [image])).toBeNull();
  const [read] = decodeTable(table);
  expect(lookup(read, 0x101c)).toEqual({ name: `proscenium_lib::${OWN_FUNCTION}`, line: 244 });
  expect(lookup(read, 0x1040)).toEqual({ name: null, line: null });
  expect(lookup(read, 0x1060)).toEqual({ name: null, line: null });
  expect(lookup(read, 0x1080)).toEqual({ name: "proscenium_lib::b::alone", line: null });
  // Another build's database is never read for this executable's functions.
  expect(() => windowsImage(executable("proscenium.pdb", Buffer.alloc(16, 3)), pdb)).toThrow(
    /not the one the executable was linked with/,
  );
});
