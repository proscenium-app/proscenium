// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The menu bar (src-tauri/src/menu.rs) and the page's menus name the same
 * things the same way. The two live in different languages, so this reads
 * both sources: a sheet had two names, Edit Title Page… in the menu bar and
 * Edit Opening Pages… in the script-name menu, and nothing said so.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const menuBar = readFileSync(new URL("../../src-tauri/src/menu.rs", import.meta.url), "utf8");
const toolbar = readFileSync(new URL("./Toolbar.tsx", import.meta.url), "utf8");
const plays = readFileSync(new URL("./VaultScreen.tsx", import.meta.url), "utf8");

/** The label of a menu-bar item, from its `(id, label, accelerator)` row. */
const barItem = (id: string) => {
  // rustfmt puts a row too long for one line on several, with a trailing comma.
  const row = new RegExp(
    `\\(\\s*"${id}",\\s*"([^"]+)",\\s*(None|Some\\("([^"]+)"\\)),?\\s*\\)`,
  ).exec(menuBar);
  if (!row) throw new Error(`menu.rs has no item ${id}`);
  return { label: row[1], accelerator: row[3] ?? null };
};

describe("one name for one thing, in the menu bar and the page", () => {
  test("Add Page… is one name in both menus", () => {
    const gallery = /id: "add-front-page", label: "([^"]+)"/.exec(toolbar)?.[1];
    expect(gallery).toBe("Add Page…");
    expect(barItem("title-page").label).toBe(gallery!);
  });
  test("Edit Script Format… is one name in both menus, first in the script-name menu's section", () => {
    // docs/app/formatting/formats-and-layout.md#FMT-206
    const inPage = /id: "edit-format", label: "([^"]+)"/.exec(toolbar)?.[1];
    expect(inPage).toBe("Edit Script Format…");
    expect(barItem("edit-format").label).toBe(inPage!);
    const heading = '{ kind: "section", label: "Script format" }';
    const section = toolbar.indexOf(heading);
    expect(section).toBeGreaterThan(-1);
    // No row stands between the section's heading and the item.
    const between = toolbar.slice(section + heading.length, toolbar.indexOf('id: "edit-format"'));
    expect(between).not.toContain("label:");
  });
  test("the play's details have no form of their own: neither menu names one", () => {
    // They are written where they print, on the page
    // (docs/app/formatting/formats-and-layout.md#FMT-180).
    expect(toolbar).not.toContain("Play Details");
    expect(menuBar).not.toContain("Play Details");
  });
  test("Capitalize Character Names in Directions… is one name in both menus", () => {
    const inPage = /id: "cast-names",\s*label: "([^"]+)"/.exec(toolbar)?.[1];
    expect(inPage).toBe("Capitalize Character Names in Directions…");
    expect(barItem("cast-names").label).toBe(inPage!);
  });
  test("New Play… is ⌘N in the menu bar, as the Plays screen's New Play menu shows", () => {
    expect(barItem("new-play").accelerator).toBe("CmdOrCtrl+N");
    expect(/label: "Blank Play", shortcut: "⌘N"/.test(plays)).toBe(true);
  });
  test("the exports read the same in both menus: Export…, then PDF, .docx and the play", () => {
    // docs/app/formatting/formats-and-layout.md#FMT-221: one export screen,
    // and the three files a writer makes most often straight into it. A
    // .odt, an .rtf and a .fountain are chosen on the screen.
    const ids = ["export", "export-pdf", "export-docx", "export-play", "export-anonymous"];
    const file = menuBar.slice(
      menuBar.indexOf("const FILE"),
      menuBar.indexOf("];", menuBar.indexOf("const FILE")),
    );
    const inBar = [...file.matchAll(/\(\s*"(export[\w-]*)",/g)].map((m) => m[1]);
    const inPage = [...toolbar.matchAll(/id: "(export[\w-]*)"/g)].map((m) => m[1]);
    expect(inBar).toEqual(ids);
    expect(inPage).toEqual(ids);
    expect(barItem("export").label).toBe("Export…");
    expect(barItem("export").accelerator).toBeNull();
    expect(/id: "export",\s*label: "Export…",/.test(toolbar)).toBe(true);
    // One after another in the menu bar, with nothing between.
    const rows = menuBar.slice(
      menuBar.indexOf('("export",'),
      menuBar.indexOf('("export-anonymous"'),
    );
    expect(rows.match(/^\s*\("/gm)?.length).toBe(4);
  });
  test("Export Anonymous Copy… is one name in both menus, after Export Play…, with no chord", () => {
    // docs/app/formatting/formats-and-layout.md#FMT-208
    const inPage = /id: "export-anonymous",\s*label: "([^"]+)"/.exec(toolbar)?.[1];
    expect(inPage).toBe("Export Anonymous Copy…");
    expect(barItem("export-anonymous").label).toBe(inPage!);
    // No keyboard shortcut of its own: Export PDF…'s ⌘⇧E opens the same dialog.
    expect(barItem("export-anonymous").accelerator).toBeNull();
    // Directly after Export Play…: no other item stands between the two in either menu.
    const between = (text: string, first: string, second: string) => {
      const from = text.indexOf(first);
      const to = text.indexOf(second);
      expect(from).toBeGreaterThan(-1);
      expect(to).toBeGreaterThan(from);
      return text.slice(from + first.length, to);
    };
    expect(between(menuBar, '("export-play"', '("export-anonymous"')).not.toContain('("');
    // Export Play…'s own label alone: no row, with an id or without, between.
    const rows = between(toolbar, 'id: "export-play"', 'id: "export-anonymous"');
    expect(rows.match(/label:/g)?.length).toBe(1);
  });
  test("Find… and Find and Replace… are one name in both menus, at one chord", () => {
    // Edit's carry the chords, as a Mac's and a PC's Edit do; Play keeps the
    // items with none (src-tauri/src/menu.rs, FIND).
    expect(barItem("find")).toEqual({ label: "Find…", accelerator: "CmdOrCtrl+F" });
    expect(barItem("find-replace")).toEqual({
      label: "Find and Replace…",
      accelerator: "CmdOrCtrl+Alt+F",
    });
    expect(/label: "Find…", shortcut: "⌘F"/.test(toolbar)).toBe(true);
    expect(/label: "Find and Replace…", shortcut: "⌘⌥F"/.test(toolbar)).toBe(true);
  });
  test("no menu names the Plays folder a vault", () => {
    // The writer's word is the Plays folder, File › Open Plays Folder… too.
    expect(barItem("open-vault")).toEqual({
      label: "Open Plays Folder…",
      accelerator: "CmdOrCtrl+O",
    });
    for (const text of [menuBar, toolbar, plays])
      for (const [, inPage, inBar] of text.matchAll(/label: "([^"]+)"|\(\s*"[\w-]+",\s*"([^"]+)"/g))
        expect(inPage ?? inBar).not.toMatch(/vault/i);
  });
  test("Export PDF… is one item with one chord", () => {
    expect(barItem("export-pdf")).toEqual({
      label: "Export PDF…",
      accelerator: "CmdOrCtrl+Shift+E",
    });
    expect(
      /label: a\.exporting \? "Exporting…" : "Export PDF…",\s*shortcut: "⌘⇧E"/.test(toolbar),
    ).toBe(true);
  });
});
