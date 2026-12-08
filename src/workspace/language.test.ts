// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { canonicalLanguage, languageName, languageUses } from "./language";

test("docs/app/preferences-and-help/accessibility.md#A11Y-13: export language accepts canonical BCP 47 codes and rejects invalid input", () => {
  expect(canonicalLanguage(" fr-ca ")).toBe("fr-CA");
  expect(canonicalLanguage("zh-Hant-TW")).toBe("zh-Hant-TW");
  for (const code of ["", "English (US)", "fr_CA", "e", "en-".repeat(100)]) {
    expect(canonicalLanguage(code)).toBeNull();
  }
});

test("docs/app/formatting/formats-and-layout.md#FMT-32: the language sheet says what a play's language decides, in words", () => {
  expect(languageUses("en-US")).toEqual({
    spelling: "Spelling is checked in American English.",
    speech: "Screen readers read the play in American English.",
    pdf: "The play’s PDFs say they are in American English.",
  });
  expect(languageUses("en-GB").spelling).toBe("Spelling is checked in British English.");
  // Bare English keeps the American dictionary, and is spoken as English.
  expect(languageUses("en")).toMatchObject({
    spelling: "Spelling is checked in American English.",
    speech: "Screen readers read the play in English.",
  });
  // No dictionary is bundled for any other language, and the sheet says so.
  expect(languageUses("fr").spelling).toBe(
    "Spelling is not checked: there is no French dictionary.",
  );
  expect(languageUses("en-AU").spelling).toBe(
    "Spelling is not checked: there is no Australian English dictionary.",
  );
  expect(languageName("x-unnamed")).toBe("x-unnamed");
});

test("docs/app/formatting/formats-and-layout.md#FMT-32: the two dictionaries' languages are named alike on every system", () => {
  // Windows' web view names en-GB "English (United Kingdom)" where a Mac's
  // says "British English": the sheet names the two itself, whatever the
  // system would call them.
  const intl = Intl as unknown as { DisplayNames: unknown };
  const system = intl.DisplayNames;
  class Regional {
    of(code: string) {
      return code === "en-GB"
        ? "English (United Kingdom)"
        : code === "en-US"
          ? "English (United States)"
          : code;
    }
  }
  intl.DisplayNames = Regional;
  try {
    expect(languageName("en-GB")).toBe("British English");
    expect(languageName("en-US")).toBe("American English");
    expect(languageUses("en-GB")).toEqual({
      spelling: "Spelling is checked in British English.",
      speech: "Screen readers read the play in British English.",
      pdf: "The play’s PDFs say they are in British English.",
    });
  } finally {
    intl.DisplayNames = system;
  }
});
