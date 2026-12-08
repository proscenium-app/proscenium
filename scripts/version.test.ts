// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  datedChangelog,
  foldedChangelog,
  lineChangelog,
  lineVersion,
  mainTakenChangelog,
  sameEntry,
  takenChangelog,
  unreleasedInto,
} from "./version.mjs";

const CHANGELOG = `# Changelog

## [Unreleased]

### Fixed

- A thing.

## [1.0.0] - 2026-09-26

- The first.
`;

test("a release on its line: Unreleased's entries become its undated section, under a fresh Unreleased", () => {
  const lined = lineChangelog(CHANGELOG, "1.0.1");
  expect(lined).toContain("## [Unreleased]\n\n## [1.0.1]\n\n### Fixed\n\n- A thing.");
  expect(lineVersion(lined, "1.0.1")).toBe("1.0.1");
  expect(lineVersion(CHANGELOG, "1.0.0")).toBeNull();
  expect(() => lineChangelog(lined, "1.0.1")).toThrow(/already has a 1.0.1 section/);
  // A heading that named the next release names nothing once it is on its line.
  expect(
    lineChangelog(CHANGELOG.replace("## [Unreleased]", "## [Unreleased] 1.0.1"), "1.0.1"),
  ).toContain("## [Unreleased]\n\n## [1.0.1]\n");
});

test("the release's one change on its line is its section's date", () => {
  const lined = lineChangelog(CHANGELOG, "1.0.1");
  const dated = datedChangelog(lined, "1.0.1", "2026-10-14");
  expect(dated).toContain("## [1.0.1] - 2026-10-14\n\n### Fixed");
  expect(dated.split("\n").filter((l, i) => l !== lined.split("\n")[i])).toEqual([
    "## [1.0.1] - 2026-10-14",
  ]);
  expect(lineVersion(dated, "1.0.1")).toBeNull();
  expect(() => datedChangelog(dated, "1.0.1", "2026-10-15")).toThrow(/no undated 1.0.1 section/);
  expect(() => datedChangelog(lined, "1.0.1", "14 October")).toThrow(/not YYYY-MM-DD/);
});

test("a fix carried to the line moves its entries from Unreleased into the line's section, by kind", () => {
  const lined = lineChangelog(CHANGELOG, "1.0.1");
  const picked = lined.replace(
    "## [Unreleased]\n",
    "## [Unreleased]\n\n### Fixed\n\n- The fix.\n\n### Added\n\n- A word.\n",
  );
  const carried = unreleasedInto(picked, "1.0.1");
  expect(carried).toContain(
    "## [Unreleased]\n\n## [1.0.1]\n\n### Fixed\n\n- A thing.\n- The fix.\n\n### Added\n\n- A word.\n\n## [1.0.0]",
  );
  // Nothing under Unreleased: nothing moves.
  expect(unreleasedInto(lined, "1.0.1")).toBe(lined);
});

/** A changelog as the real one stood: 1.2.1 passed 1.2.0, and both sections are undated. */
const PASSED = `# Changelog

## [Unreleased]

### Fixed

- Main's next fix.

## [1.2.1]

### Added

- Running time: the play's length, act by act, in a sheet of its own.
- Backdrops: a picture behind the page.

### Fixed

- What's New: after an update, the window says what changed.
- Export keeps its file types
  with What's New up.

## [1.2.0]

### Added

- Running time: the play's length, act by act.
- Backdrops: a picture behind the page.
- Scene strip colors.

### Fixed

- What's New: after an update to a new version, the window says what changed.

## [1.1.2] - 2026-12-03

- Earlier.
`;

test("a release that goes to Stable under an earlier number: its sections folded into one, each entry once", () => {
  const folded = foldedChangelog(PASSED, { from: "1.2.1", into: "1.2.0" });
  expect(folded).toBe(`# Changelog

## [Unreleased]

### Fixed

- Main's next fix.

## [1.2.0]

### Added

- Running time: the play's length, act by act, in a sheet of its own.
- Backdrops: a picture behind the page.
- Scene strip colors.

### Fixed

- What's New: after an update, the window says what changed.
- Export keeps its file types
  with What's New up.

## [1.1.2] - 2026-12-03

- Earlier.
`);
  // Dated as the release's one change, under its stable name.
  expect(datedChangelog(folded, "1.2.0", "2026-12-14")).toContain(
    "## [1.2.0] - 2026-12-14\n\n### Added",
  );
  // The same words, or the same first five, are one entry; the later is kept.
  expect(
    sameEntry(
      ["- Backdrops: a picture behind the page."],
      ["- Backdrops — a picture behind the page"],
    ),
  ).toBe(true);
  expect(sameEntry(["- Export keeps its file types."], ["- Export keeps its page size."])).toBe(
    false,
  );
  // No section for the earlier number: the release's own becomes it.
  const alone = PASSED.replace(/## \[1\.2\.0\][\s\S]*?(?=## \[1\.1\.2\])/, "");
  expect(foldedChangelog(alone, { from: "1.2.1", into: "1.2.0" })).toContain(
    "## [1.2.0]\n\n### Added\n\n- Running time: the play's length, act by act, in a sheet of its own.",
  );
  // Never ahead of the beta, and never onto a number already released.
  expect(() => foldedChangelog(PASSED, { from: "1.2.1", into: "1.2.2" })).toThrow(
    /newer than 1.2.1/,
  );
  expect(() => foldedChangelog(PASSED, { from: "1.2.1", into: "1.1.2" })).toThrow(/is dated/);
});

/** Every scratch copy below is made in this folder, which goes with the file's tests. */
const top = mkdtempSync(join(tmpdir(), "version-"));
afterAll(() => rmSync(top, { recursive: true, force: true }));

/** A scratch copy of the version's places and its script, at `version`, with `changelog`. */
function scratch(version: string, changelog: string) {
  // Its real path: the script runs only when named by it, and macOS's tmpdir is a link.
  const dir = realpathSync(mkdtempSync(join(top, "scratch-")));
  const places: Record<string, string> = {
    "package.json": `{\n  "version": "${version}"\n}\n`,
    "src-tauri/tauri.conf.json": `{\n  "version": "${version}"\n}\n`,
    "src-tauri/Cargo.toml": `[package]\nname = "proscenium"\nversion = "${version}"\n`,
    "src-tauri/Cargo.lock": `[[package]]\nname = "proscenium"\nversion = "${version}"\n`,
    "src-tauri/gen/apple/project.yml": `CFBundleShortVersionString: ${version}\nCFBundleVersion: "${version}"\n`,
    "src-tauri/gen/apple/proscenium_iOS/Info.plist": `<key>CFBundleShortVersionString</key>\n<string>${version}</string>\n<key>CFBundleVersion</key>\n<string>${version}</string>\n`,
    "CHANGELOG.md": changelog,
    "scripts/version.mjs": readFileSync(join(import.meta.dir, "version.mjs"), "utf8"),
  };
  for (const [f, text] of Object.entries(places)) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  const run = (...args: string[]) => {
    const r = spawnSync("node", [join(dir, "scripts/version.mjs"), ...args], { encoding: "utf8" });
    return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() };
  };
  const read = (f: string) => readFileSync(join(dir, f), "utf8");
  return { dir, run, read, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("date --as gives the line its stable name; files keeps main's; next never goes back", () => {
  // The line: every file says 1.2.1, both sections undated, Unreleased empty.
  const line = scratch("1.2.1", PASSED.replace("### Fixed\n\n- Main's next fix.\n\n", ""));
  try {
    const dated = line.run("date", "1.2.1", "--as", "1.2.0", "--on", "2026-12-14");
    expect(dated.ok).toBe(true);
    for (const f of ["package.json", "src-tauri/Cargo.lock", "src-tauri/gen/apple/project.yml"])
      expect(line.read(f)).toContain("1.2.0");
    expect(line.read("package.json")).not.toContain("1.2.1");
    const log = line.read("CHANGELOG.md");
    expect(log).toContain("## [1.2.0] - 2026-12-14\n");
    expect(log).not.toContain("## [1.2.1]");
    // The tag's build reads its notes from the one section.
    expect(line.run("notes", "1.2.0").out).toContain("Scene strip colors.");
    // A line that says another number is refused.
    expect(line.run("date", "1.2.1", "--as", "1.2.0").err).toMatch(
      /the files say 1.2.0, not 1.2.1/,
    );
  } finally {
    line.done();
  }
  // Main: its files say 1.2.1, and its next is 1.2.2. Merged back, its files
  // keep 1.2.1 and its sections fold, and its next is 1.2.2 still.
  const main = scratch("1.2.1", PASSED);
  try {
    expect(main.run("next").out).toBe("1.2.2");
    writeFileSync(
      join(main.dir, "CHANGELOG.md"),
      datedChangelog(
        foldedChangelog(PASSED, { from: "1.2.1", into: "1.2.0" }),
        "1.2.0",
        "2026-12-14",
      ),
    );
    expect(main.run("next").out).toBe("1.2.2");
    // Had it taken the line's files, its next would have gone back: `files` puts main's back.
    expect(main.run("files", "1.2.0").ok).toBe(true);
    expect(main.run("next").out).toBe("1.2.1");
    expect(main.run("files", "1.2.1").ok).toBe(true);
    expect(main.run("next").out).toBe("1.2.2");
    expect(main.read("CHANGELOG.md")).toContain("## [1.2.0] - 2026-12-14");
  } finally {
    main.done();
  }
});

describe("a later beta's line, taken to a newer alpha", () => {
  const head = "# Changelog\n\n## [Unreleased]\n\n";
  const tail = "## [1.2.1]\n\n### Added\n\n- Export.\n\n## [1.2.0] - 2026-12-01\n\n- Old.\n";

  test("on the line: Unreleased's entries move into the release's undated section", () => {
    const alpha = `${head}### Fixed\n\n- A fix that\n  wraps.\n\n${tail}`;
    expect(takenChangelog(alpha, "1.2.1")).toBe(
      "# Changelog\n\n## [Unreleased]\n\n## [1.2.1]\n\n### Added\n\n- Export.\n\n### Fixed\n\n- A fix that\n  wraps.\n\n## [1.2.0] - 2026-12-01\n\n- Old.\n",
    );
    expect(() =>
      takenChangelog(alpha.replace("## [1.2.1]", "## [1.2.1] - 2026-12-09"), "1.2.1"),
    ).toThrow("no undated 1.2.1 section");
  });

  test("on main: what the alpha had moves, what landed after it stays, and an entry since reworded stays", () => {
    const alpha = `${head}### Fixed\n\n- A fix that\n  wraps.\n- Reworded later.\n\n${tail}`;
    const main = `${head}### Added\n\n- After the alpha.\n\n### Fixed\n\n- A fix that\n  wraps.\n- Reworded, later.\n\n${tail}`;
    expect(mainTakenChangelog({ main, alpha, version: "1.2.1" })).toBe(
      "# Changelog\n\n## [Unreleased]\n\n### Added\n\n- After the alpha.\n\n### Fixed\n\n- Reworded, later.\n\n## [1.2.1]\n\n### Added\n\n- Export.\n\n### Fixed\n\n- A fix that\n  wraps.\n\n## [1.2.0] - 2026-12-01\n\n- Old.\n",
    );
    // Nothing the alpha had, or no section of the release's on main: main as it is.
    expect(mainTakenChangelog({ main, alpha: `${head}${tail}`, version: "1.2.1" })).toBe(main);
    expect(mainTakenChangelog({ main, alpha, version: "1.2.2" })).toBe(main);
  });
});
