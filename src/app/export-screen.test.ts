// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The export screen's words and choices that hold without a page: every file
 * the app writes is one of its File types, which of them are made of the
 * script's pages, and what Include says once its ticks are folded
 * (docs/app/formatting/formats-and-layout.md#FMT-221,
 * docs/app/formatting/formats-and-layout.md#FMT-222).
 */
import { describe, expect, test } from "bun:test";
import {
  EXPORT_TYPE_LABEL,
  EXPORT_TYPES,
  INCLUDE_INLINE_MOST,
  REMEMBERED_HINT,
  hasPages,
  includeSummary,
  type ExportFormat,
} from "./ExportPanel";

describe("the export screen", () => {
  test("names every file type by its extension, but PDF and the play", () => {
    expect(EXPORT_TYPE_LABEL).toEqual({
      pdf: "PDF",
      docx: ".docx",
      odt: ".odt",
      rtf: ".rtf",
      fountain: ".fountain",
      play: "Play",
    });
  });
  test("offers every type it names under File type, in that order", () => {
    expect(EXPORT_TYPES.map((type) => type.id)).toEqual(
      Object.keys(EXPORT_TYPE_LABEL) as ExportFormat[],
    );
  });
  test("shows each type by its extension, and the play as what it is", () => {
    expect(EXPORT_TYPES.map((type) => type.label)).toEqual([
      "PDF",
      ".docx",
      ".odt",
      ".rtf",
      ".fountain",
      "Play (.zip)",
    ]);
  });
  test("says when it opened on the type last exported, and that any other can be chosen", () => {
    expect(REMEMBERED_HINT).toBe("The type you last exported. Choose any other here.");
  });
  test("shapes the files made of pages, and leaves the .fountain and the .zip whole", () => {
    const paged = (Object.keys(EXPORT_TYPE_LABEL) as ExportFormat[]).filter(hasPages);
    expect(paged).toEqual(["pdf", "docx", "odt", "rtf"]);
  });
});

describe("Include, folded", () => {
  test("folds past six pages", () => {
    expect(INCLUDE_INLINE_MOST).toBe(6);
  });
  test("says all, none, or how many of how many", () => {
    expect(includeSummary(16, 16)).toBe("All 16 pages");
    expect(includeSummary(0, 16)).toBe("No pages");
    expect(includeSummary(13, 16)).toBe("13 of 16 pages");
    expect(includeSummary(5, 5)).toBe("All 5 pages");
  });
});
