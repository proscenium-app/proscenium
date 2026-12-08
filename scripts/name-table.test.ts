// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  decodeTable,
  encodeTable,
  FILE,
  lookup,
  MAGIC,
  machoImages,
  normalized,
  OWN_FUNCTION,
  tableProblem,
} from "./name-table.mjs";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const OWN = `proscenium_lib::${OWN_FUNCTION}`;
const ID = Buffer.alloc(16, 7);

const FUNCTIONS = [
  {
    start: 0x1000,
    size: 0x40,
    name: OWN,
    lines: [
      [0, 240],
      [0x10, 244],
      [0x20, 243],
    ],
  },
  // Two functions at one start: the linker's folding, or the compiler's merge.
  { start: 0x1040, size: 0x20, name: "a::folded", lines: [[0, 9]] },
  { start: 0x1040, size: 0x20, name: "b::folded", lines: [] },
  { start: 0x2000, size: 0x10, name: "app::other", lines: [] },
];

/**
 * The bytes of that table, beside another build's empty image: the app's
 * reader holds the same (src-tauri/src/telemetry/names.rs `WRITTEN`).
 */
const WRITTEN =
  "504e414d4553010a02000000090909090909090909090909090909090000000002000000000007070707070707070707070707070707030000004f000000022c70726f7363656e69756d5f6c69623a3a74656c656d657472793a3a63726173683a3a6e616d655f636865636b0a6170703a3a6f7468657203802040010300e0031008100140200000c01f100200";

test("the table's bytes are the ones the app reads", () => {
  const bytes = encodeTable([
    { id: Buffer.alloc(16, 9), age: 0, functions: [] },
    { id: ID, age: 3, functions: FUNCTIONS },
  ]);
  expect(bytes.toString("hex")).toBe(WRITTEN);
  const names = read("src-tauri/src/telemetry/names.rs");
  expect(names).toContain(`const WRITTEN: &str = "${WRITTEN}";`);
  expect(names).toContain(`pub const FILE: &str = "${FILE}";`);
  expect(names).toContain(`const MAGIC: &[u8; 8] = b"PNAMES\\x01\\n";`);
  expect(MAGIC.toString("latin1")).toBe("PNAMES\x01\n");
});

test("a table read back names each function and its line, and code two share after neither", () => {
  const [, image] = decodeTable(
    encodeTable([
      { id: Buffer.alloc(16, 9), age: 0, functions: [] },
      { id: ID, age: 3, functions: FUNCTIONS },
    ]),
  );
  expect(image.id).toEqual(ID);
  expect(image.age).toBe(3);
  expect(lookup(image, 0x1000)).toEqual({ name: OWN, line: 240 });
  expect(lookup(image, 0x1018)).toEqual({ name: OWN, line: 244 });
  expect(lookup(image, 0x103f)).toEqual({ name: OWN, line: 243 });
  expect(lookup(image, 0x1040)).toEqual({ name: null, line: null });
  expect(lookup(image, 0x1060)).toBeNull();
  expect(lookup(image, 0xfff)).toBeNull();
  expect(lookup(image, 0x2000)).toEqual({ name: "app::other", line: null });
});

test("functions are kept by start, cut at the next, with only their own lines", () => {
  expect(
    normalized([
      {
        start: 0x30,
        size: 0x100,
        name: "b",
        lines: [
          [0, 5],
          [0x8, 5],
          [0x10, 6],
          [0x40, 7],
        ],
      },
      {
        start: 0x10,
        size: 0x8,
        name: "a",
        lines: [
          [0x4, 0],
          [0x2, 3],
        ],
      },
      { start: 0x50, size: 0x10, name: "c", lines: [] },
      { start: 0x50, size: 0x20, name: "c", lines: [[0, 1]] },
      { start: 0x90, size: 0, name: "empty", lines: [] },
      { start: 0xa0, size: 0x10, name: null, lines: [[0, 2]] },
    ]),
  ).toEqual([
    { start: 0x10, size: 0x8, name: "a", lines: [[0x2, 3]] },
    // Cut where c begins; its line at 0x40 lies in c, and a repeated line is dropped.
    {
      start: 0x30,
      size: 0x20,
      name: "b",
      lines: [
        [0, 5],
        [0x10, 6],
      ],
    },
    // One function written twice is one function, with the lines of either.
    { start: 0x50, size: 0x20, name: "c", lines: [[0, 1]] },
    // An unnamed function is code two share: no name, no line.
    { start: 0xa0, size: 0x10, name: null, lines: [] },
  ]);
});

test("a table cut short or spoiled is refused, never read wrongly", () => {
  const bytes = encodeTable([{ id: ID, age: 0, functions: FUNCTIONS }]);
  for (const len of [0, 8, 12, 30, bytes.length - 1])
    expect(() => decodeTable(bytes.subarray(0, len))).toThrow();
  expect(() => decodeTable(Buffer.concat([bytes, Buffer.from([0])]))).toThrow(/after its images/);
  expect(() => encodeTable([{ id: Buffer.alloc(8), age: 0, functions: [] }])).toThrow(/16 bytes/);
});

test("a table must hold each executable's image and name the app's own check there with a line", () => {
  const table = encodeTable([{ id: ID, age: 3, functions: FUNCTIONS }]);
  expect(tableProblem(table, [{ id: ID, age: 3 }])).toBeNull();
  expect(tableProblem(table, [{ arch: "arm64", id: Buffer.alloc(16, 1), age: 0 }])).toMatch(
    /no image of the arm64 executable/,
  );
  expect(tableProblem(table, [{ id: ID, age: 4 }])).toMatch(/no image/);
  const unnamed = encodeTable([{ id: ID, age: 0, functions: FUNCTIONS.slice(1) }]);
  expect(tableProblem(unnamed, [{ id: ID }])).toMatch(/names no telemetry::crash::name_check/);
  const lineless = encodeTable([
    { id: ID, age: 0, functions: [{ ...FUNCTIONS[0], lines: [] }, ...FUNCTIONS.slice(1)] },
  ]);
  expect(tableProblem(lineless, [{ id: ID }])).toMatch(/no line/);
  expect(tableProblem(Buffer.from("not a table at all"), [{ id: ID }])).toMatch(/cannot be read/);
});

/** A 64-bit Mach-O header of one load command, its LC_UUID. */
function slice(cpu: number, uuid: Buffer): Buffer {
  const b = Buffer.alloc(32 + 24);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(cpu, 4);
  b.writeUInt32LE(2, 12);
  b.writeUInt32LE(1, 16);
  b.writeUInt32LE(24, 20);
  b.writeUInt32LE(0x1b, 32);
  b.writeUInt32LE(24, 36);
  uuid.copy(b, 40);
  return b;
}

test("each slice of a Mac's executable says its own id", () => {
  const arm = slice(0x0100000c, Buffer.alloc(16, 1));
  const intel = slice(0x01000007, Buffer.alloc(16, 2));
  expect(machoImages(arm)).toEqual([{ arch: "arm64", id: Buffer.alloc(16, 1) }]);
  const fat = Buffer.alloc(0x2000);
  fat.writeUInt32BE(0xcafebabe, 0);
  fat.writeUInt32BE(2, 4);
  fat.writeUInt32BE(0x01000007, 8);
  fat.writeUInt32BE(0x1000, 16);
  fat.writeUInt32BE(intel.length, 20);
  fat.writeUInt32BE(0x0100000c, 28);
  fat.writeUInt32BE(0x1800, 36);
  fat.writeUInt32BE(arm.length, 40);
  intel.copy(fat, 0x1000);
  arm.copy(fat, 0x1800);
  expect(machoImages(fat)).toEqual([
    { arch: "x86_64", id: Buffer.alloc(16, 2) },
    { arch: "arm64", id: Buffer.alloc(16, 1) },
  ]);
  const none = slice(0x0100000c, Buffer.alloc(16));
  none.writeUInt32LE(0x19, 32);
  expect(() => machoImages(none)).toThrow(/no LC_UUID/);
});

test("the function the table must name is the app's own check's", () => {
  expect(read("src-tauri/src/telemetry/crash.rs")).toContain(`ends_with("${OWN_FUNCTION}")`);
});
