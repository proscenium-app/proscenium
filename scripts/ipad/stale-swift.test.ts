// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropStaleSwift, NO_OBJCOPY, staleSwift } from "./stale-swift.mjs";

function profile() {
  const dir = mkdtempSync(join(tmpdir(), "stale-swift-"));
  const unit = (name, output) => {
    mkdirSync(join(dir, "build", name), { recursive: true });
    mkdirSync(join(dir, ".fingerprint", name), { recursive: true });
    if (output !== null) writeFileSync(join(dir, "build", name, "output"), output);
  };
  unit(
    "tauri-plugin-dialog-bd839b74080dea99",
    `cargo:rerun-if-env-changed=REMOVE_UNUSED_COMMANDS\ncargo:warning=${NO_OBJCOPY} (run \`rustup component add llvm-tools\`); @_cdecl symbols stay internalized on Xcode 27\n`,
  );
  unit("tauri-plugin-dialog-72525ac8fb56d450", null);
  unit("tauri-plugin-vault-picker-e0f2e81e387d41f5", "cargo:rerun-if-changed=permissions\n");
  return dir;
}

describe("a plugin's Swift built without llvm-objcopy", () => {
  test("is the run whose output carries swift-rs's warning", () => {
    const dir = profile();
    try {
      expect(staleSwift(dir)).toEqual(["tauri-plugin-dialog-bd839b74080dea99"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is dropped, its output and its fingerprint, and nothing else", () => {
    const dir = profile();
    try {
      expect(dropStaleSwift(dir)).toEqual(["tauri-plugin-dialog-bd839b74080dea99"]);
      expect(existsSync(join(dir, "build/tauri-plugin-dialog-bd839b74080dea99"))).toBe(false);
      expect(existsSync(join(dir, ".fingerprint/tauri-plugin-dialog-bd839b74080dea99"))).toBe(
        false,
      );
      expect(existsSync(join(dir, "build/tauri-plugin-dialog-72525ac8fb56d450"))).toBe(true);
      expect(existsSync(join(dir, ".fingerprint/tauri-plugin-dialog-72525ac8fb56d450"))).toBe(true);
      expect(existsSync(join(dir, "build/tauri-plugin-vault-picker-e0f2e81e387d41f5"))).toBe(true);
      expect(staleSwift(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a target never built has none", () => {
    expect(staleSwift(join(tmpdir(), "stale-swift-none"))).toEqual([]);
  });
});
