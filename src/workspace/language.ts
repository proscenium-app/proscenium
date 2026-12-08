// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Writing and PDF language, saved per play independently of page format. */
import { swallowed } from "../diagnostics/report";
export const DEFAULT_PLAY_LANGUAGE = "en-US";

export type SpellingLanguage = "en-US" | "en-GB";

/** Never check another language against English. Bare English keeps the
 * existing American dictionary; regional variants need their own word list. */
export function spellingLanguage(value: string): SpellingLanguage | null {
  const canonical = canonicalLanguage(value);
  if (!canonical) return null;
  const locale = new Intl.Locale(canonical);
  if (locale.language !== "en") return null;
  if (locale.region === "GB") return "en-GB";
  if (!locale.region || locale.region === "US") return "en-US";
  return null;
}

export function languageHelp(value: string): string {
  const dictionary = spellingLanguage(value);
  return dictionary
    ? `${dictionary === "en-GB" ? "British" : "American"} spelling, screen readers and PDFs. Saved for this play.`
    : "Screen readers and PDFs use this language. No spelling dictionary is bundled for it.";
}

/** The two dictionaries' languages, named the same on every system. */
const SPELLING_NAMES: Record<SpellingLanguage, string> = {
  "en-US": "American English",
  "en-GB": "British English",
};

/**
 * A language's name in words: "American English", "British English",
 * "French". The code itself where the system cannot name it. The two the app
 * checks spelling in are named here, not asked of the system: Windows' web
 * view named en-GB "English (United Kingdom)" where a Mac's says "British
 * English", so one sheet said two things.
 */
export function languageName(code: string): string {
  const fixed = SPELLING_NAMES[code as SpellingLanguage];
  if (fixed) return fixed;
  try {
    const names =
      typeof Intl.DisplayNames === "function"
        ? new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "dialect" })
        : null;
    return names?.of(code) ?? code;
  } catch (caught) {
    swallowed(caught);
    return code;
  }
}

/**
 * What a play's language decides, one line each, in a writer's words: the
 * Play Language sheet says them (docs/app/formatting/formats-and-layout.md#FMT-32).
 * Its one line used to be "American spelling, screen readers and PDFs. Saved
 * for this play.", which named three things without saying what the
 * language did to any of them.
 */
export function languageUses(code: string): { spelling: string; speech: string; pdf: string } {
  const dictionary = spellingLanguage(code);
  const name = languageName(code);
  return {
    spelling: dictionary
      ? `Spelling is checked in ${languageName(dictionary)}.`
      : `Spelling is not checked: there is no ${name} dictionary.`,
    speech: `Screen readers read the play in ${name}.`,
    pdf: `The play’s PDFs say they are in ${name}.`,
  };
}

export function canonicalLanguage(value: string): string | null {
  const code = value.trim();
  if (!code || code.length > 100) return null;
  try {
    return Intl.getCanonicalLocales(code)[0] ?? null;
  } catch (caught) {
    swallowed(caught);
    return null;
  }
}
