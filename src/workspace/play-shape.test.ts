// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";

import { defaultDirFor } from "../materials";
import { getSchema } from "@tiptap/core";
import { keptInCapitals } from "../editor/auto-caps";
import { ensureNonEmpty, fromEditorDoc, toEditorDoc } from "../editor/bridge";
import { playExtensions } from "../editor/schema";
import { parse, serialize } from "../fountain";
import { MATERIAL_FOLDERS, startingBinder, starterBody, starterFountain } from "./play-shape";
import type { BinderItem } from "./play-file";

const SCRIPT: BinderItem = {
  id: "s",
  type: "script",
  path: "A Play.fountain",
};

describe("play shape", () => {
  it("gives every material kind a folder its own writer will land in", () => {
    // The bug this file exists to prevent: a binder folder that `newMaterial`
    // never files into, so sheets pile up loose at the root.
    for (const type of ["character", "research", "logline", "note"] as const) {
      expect(MATERIAL_FOLDERS).toContain(defaultDirFor(type));
    }
  });

  it("has no generic bucket", () => {
    expect(MATERIAL_FOLDERS).not.toContain("Materials");
    expect(MATERIAL_FOLDERS).not.toContain("materials");
  });

  it("has no support directories at all", () => {
    // `script/`, `exports/` and `archive/` were scaffolded and then hidden from
    // the binder. They are gone: a second script lands beside the first, an
    // export goes through a save dialog, and there are no reserved folder
    // names left (docs/app/keeping-work/storage-and-file-format.md#STOR-D3).
    for (const gone of ["script", "exports", "archive", "Exports", "Archive"]) {
      expect(MATERIAL_FOLDERS).not.toContain(gone);
    }
  });

  it("lists each directory once, even where two kinds share a home", () => {
    // `document` and `outline` both live in Notes/.
    expect(new Set(MATERIAL_FOLDERS).size).toBe(MATERIAL_FOLDERS.length);
    expect(MATERIAL_FOLDERS).toContain("Notes");
  });

  it('files character sheets in Character Notes, so the binder has one "Characters", the page (docs/app/organizing/workspace-model.md#WORK-60)', () => {
    expect(MATERIAL_FOLDERS).toEqual(["Character Notes", "Notes"]);
  });

  it("starts the binder with the script, then a folder per material home", () => {
    const binder = startingBinder(SCRIPT);
    expect(binder[0]).toEqual(SCRIPT);
    const folders = binder.slice(1);
    expect(folders.map((f) => f.path)).toEqual(MATERIAL_FOLDERS);
    for (const f of folders) {
      expect(f.type).toBe("folder");
      expect(f.children).toEqual([]);
    }
  });

  it("carries no title on any entry — the filename is the title (docs/app/keeping-work/storage-and-file-format.md#STOR-D4)", () => {
    for (const item of startingBinder(SCRIPT)) {
      expect(item).not.toHaveProperty("title");
      expect(item.path).toBeTruthy();
    }
  });

  it("gives every folder a distinct id", () => {
    const ids = startingBinder(SCRIPT).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("a new script's text (docs/app/organizing/workspace-model.md#WORK-109)", () => {
  /** The script as the editor holds it, and the text its first save writes. */
  const throughTheEditor = (text: string) => {
    const parsed = parse(text);
    const doc = getSchema(playExtensions).nodeFromJSON(toEditorDoc(ensureNonEmpty(parsed.doc)));
    const saved = serialize({ frontMatter: parsed.frontMatter, doc: fromEditorDoc(doc.toJSON()) });
    return { doc, saved };
  };

  it("is written as the editor saves it, so the first save changes nothing nobody typed", () => {
    for (const shape of ["acts", "continuous"] as const) {
      const text = starterFountain("Closing Time", shape);
      const { doc, saved } = throughTheEditor(text);
      expect(saved).toBe(text);
      // Auto-caps keeps every act and scene line in capitals: a line written
      // in any other case was rewritten by the first keystroke anywhere.
      doc.forEach((line) => {
        if (keptInCapitals(line)) expect(line.textContent).toBe(line.textContent.toUpperCase());
      });
    }
  });

  it("begins in acts and scenes with one act, one scene and a stage direction", () => {
    expect(starterFountain("Hay Fever")).toBe(
      "Title: Hay Fever\nCredit: a play by\n\n# ACT ONE\n\n## SCENE 1\n\nA bare stage.\n",
    );
    expect(starterBody()).toBe("# ACT ONE\n\n## SCENE 1\n\nA bare stage.\n");
  });

  it("begins as one continuous play on one empty stage direction, which is no act and no scene", () => {
    const text = starterFountain("Closing Time", "continuous");
    expect(text).toBe("Title: Closing Time\nCredit: a play by\n");
    const { doc } = throughTheEditor(text);
    expect(doc.childCount).toBe(1);
    expect(doc.child(0).type.name).toBe("action");
    expect(doc.child(0).content.size).toBe(0);
  });
});
