// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A plugin's Swift, built without `llvm-objcopy`, is built again.
 *
 * Xcode 27's SwiftPM makes a `@_cdecl` entry point local in a static library,
 * and swift-rs makes it global again only with rustup's `llvm-objcopy`
 * (rust-toolchain.toml's `llvm-tools`). Without it, swift-rs's build script
 * only warns, and a plugin whose entry is not `public` (the dialog plugin's
 * `init_plugin_dialog`) does not link. Cargo runs that script again only when
 * the files and variables it names change, and a tool added to the toolchain
 * is neither: a target built once without the tool kept replaying the same
 * unlinkable archive after the tool came, and the iPad's build failed on it
 * until the target was removed. So before an iPad build, each build script's
 * run whose output carries swift-rs's warning is dropped, its output and its
 * fingerprint, and Cargo runs it again, with the tool there now.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

/** swift-rs's warning, in a build script's output, when it found no `llvm-objcopy`. */
export const NO_OBJCOPY = "swift-rs: llvm-objcopy not found";

/**
 * The build scripts' runs under a Cargo profile folder (`target/<triple>/<profile>`)
 * whose output carries swift-rs's warning, by their folder's name (`<crate>-<hash>`).
 */
export function staleSwift(profileDir) {
  const build = join(profileDir, "build");
  if (!existsSync(build)) return [];
  return readdirSync(build)
    .filter((unit) => {
      const output = join(build, unit, "output");
      return existsSync(output) && readFileSync(output, "utf8").includes(NO_OBJCOPY);
    })
    .sort();
}

/**
 * Drops each such run, its output and its fingerprint, so Cargo runs its
 * script again; returns their names.
 */
export function dropStaleSwift(profileDir) {
  const stale = staleSwift(profileDir);
  for (const unit of stale) {
    rmSync(join(profileDir, "build", unit), { recursive: true, force: true });
    rmSync(join(profileDir, ".fingerprint", unit), { recursive: true, force: true });
  }
  return stale;
}
