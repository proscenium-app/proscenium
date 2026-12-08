// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What a line of a play says it is, read from its words alone: a character's
 * cue, an act or scene heading, the closing line, a Characters page's heading
 * and entries, its time and place. The readers' shaping (shape.ts), the
 * title-page reading (front.ts) and the review's guesses (model.ts) share
 * these, so the three agree on what a cue is
 * (docs/app/importing/document-import.md#IMPT-61).
 */

/** An act heading: ACT ONE, Act II, ACT 3. */
export const ACT = /^ACT\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b/i;
/** A scene heading: Scene 1, SCENE TWO, a prologue, and an act's scene named with it. */
export const SCENE =
  /^(?:(?:ACT\s+\S+?[,.:]?\s+)?SCENE\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b|(?:PROLOGUE|EPILOGUE|INTERLUDE)\b)/i;
/** The lines that end a play, an act or a scene, or stand between them. */
export const CLOSING =
  /^(?:END OF (?:THE )?(?:PLAY|ACT(?:\s+\S+)?|SCENE(?:\s+\S+)?)|THE END|CURTAIN|INTERMISSION|LIGHTS (?:UP|DOWN|OUT)|BLACKOUT)[.!]?$/i;
/** The lines that end a play, an act or a scene, which every play's form centres. */
export const ENDING =
  /^(?:END OF (?:THE )?(?:PLAY|ACT(?:\s+\S+)?|SCENE(?:\s+\S+)?)|THE END|INTERMISSION)[.!]?$/i;

/** A Characters page's heading. */
export const CAST_HEADING =
  /^(?:THE\s+)?(?:CHARACTERS(?:\s+IN\s+THE\s+PLAY)?|CAST(?:\s+(?:OF\s+CHARACTERS|LIST))?|DRAMATIS\s+PERSONAE|PERSONS(?:\s+(?:OF|IN)\s+THE\s+PLAY)?|(?:THE\s+)?PEOPLE(?:\s+(?:OF|IN)\s+THE\s+PLAY)?)[:.]?$/i;

/** A labelled line of a play's opening pages, and the field it fills. */
const LABELS: Record<string, "time" | "place" | "setting"> = {
  time: "time",
  "the time": "time",
  when: "time",
  place: "place",
  "the place": "place",
  where: "place",
  setting: "setting",
  "the setting": "setting",
  scene: "setting",
  "time and place": "setting",
  "place and time": "setting",
};
const LABEL =
  /^(the\s+)?(time and place|place and time|time|place|setting|scene|when|where)\s*(?::|\.|—|–|\t|\s-\s)\s*(\S[\s\S]*)$/i;
const LABEL_ALONE = /^(the\s+)?(time and place|place and time|time|place|setting|scene)[:.]?$/i;

/** `TIME: The present.` as its field and value. */
export function labelled(
  text: string,
): { field: "time" | "place" | "setting"; value: string } | null {
  const m = LABEL.exec(text.trim());
  return m ? { field: LABELS[`${m[1] ?? ""}${m[2]}`.toLowerCase()], value: m[3].trim() } : null;
}
/** `SETTING` alone on its line, its value the next. */
export function labelAlone(text: string): "time" | "place" | "setting" | null {
  const m = LABEL_ALONE.exec(text.trim());
  return m ? LABELS[`${m[1] ?? ""}${m[2]}`.toLowerCase()] : null;
}

/** Words that stand alone in capitals in a play without being anyone's name. */
const NOT_NAMES = new Set([
  "BY",
  "AND",
  "THE",
  "TIME",
  "PLACE",
  "SETTING",
  "SCENE",
  "ACT",
  "NOTE",
  "NOTES",
  "TODO",
  "TO DO",
  "NB",
  "PS",
  "FYI",
  "IDEA",
  "IDEAS",
  "QUESTION",
  "ANSWER",
  "CUT",
  "FIX",
  "DRAFT",
  "AT RISE",
  "PAUSE",
  "BEAT",
  "SILENCE",
  "FADE IN",
  "FADE OUT",
  "TITLE",
  "PRODUCTION NOTES",
  "END",
]);

/** A cue's name without its extension, `(cont’d)` or `(O.S.)`, or a colon after it. */
export const cueName = (text: string) =>
  text
    .trim()
    .replace(/\s*\([^()]*\)$/, "")
    .replace(/\s*:$/, "")
    .trim();

/**
 * Whether a line could be a cue by its words: a short name in capitals, maybe
 * with an extension or a colon, that does not end like a sentence and is not
 * one of the lines a play sets in capitals for other reasons.
 */
export function cueLike(text: string): boolean {
  const t = text.trim();
  const name = cueName(t);
  return (
    t.length <= 55 &&
    name.length >= 2 &&
    /\p{Lu}/u.test(name) &&
    !/\p{Ll}/u.test(name) &&
    !/[.!?;,\n]$/.test(name) &&
    !NOT_NAMES.has(name.toUpperCase()) &&
    !ACT.test(t) &&
    !SCENE.test(t) &&
    !CLOSING.test(t) &&
    !CAST_HEADING.test(t) &&
    !labelled(t) &&
    !labelAlone(t)
  );
}

/** A name in capitals: MARA, MRS. HALE, THE VOICE ON THE RADIO, DR. O’NEILL. */
const CAPS_NAME = String.raw`[\p{Lu}][\p{Lu}\p{M}'’.\-]*(?:\s+[\p{Lu}][\p{Lu}\p{M}'’.\-]*){0,5}`;
/** A name in title case, as some Characters pages set it: Mara, Mrs. Hale. */
const TITLE_NAME = String.raw`[\p{Lu}][\p{L}\p{M}'’.\-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.\-]*){0,2}`;
const SEPARATOR = String.raw`\s*(?:,|:|;|\t|—|–|\s-\s)\s*`;
const ENTRY_CAPS = new RegExp(
  String.raw`^(${CAPS_NAME}(?:\s*\([^()]*\))?)${SEPARATOR}(\S[\s\S]*)$`,
  "u",
);
const ENTRY_TITLE = new RegExp(
  String.raw`^(${TITLE_NAME}(?:\s*\([^()]*\))?)(?:,|:|\t|\s[—–-]\s)\s*(\S[\s\S]*)$`,
  "u",
);
const BARE = new RegExp(String.raw`^${CAPS_NAME}(?:\s*\([^()]*\))?$`, "u");

/**
 * A Characters page's entry: a name, a separator and who they are. A name in
 * title case counts only where `titleCase` says the page sets its names so.
 */
export function castEntry(
  text: string,
  titleCase = false,
): { name: string; description?: string } | null {
  const t = text.trim();
  if (labelled(t) || labelAlone(t) || CAST_HEADING.test(t)) return null;
  const m = ENTRY_CAPS.exec(t) ?? (titleCase ? ENTRY_TITLE.exec(t) : null);
  if (m && /\p{L}{2}/u.test(m[1]) && !NOT_NAMES.has(cueName(m[1]).toUpperCase()))
    return { name: m[1].trim(), description: m[2].trim() };
  if (BARE.test(t) && t.length <= 40 && /\p{L}{2}/u.test(t) && !NOT_NAMES.has(cueName(t)))
    return { name: t };
  return null;
}

/**
 * A speech set with its speaker's name first, as a reading edition and a play
 * typed like prose set it: `SHERIFF. It’s just the same.`, `MARA: Stay.` or
 * the name, a tab and the speech. The name, its separator, and the speech.
 */
const INLINE = new RegExp(
  String.raw`^(${CAPS_NAME}(?:\s*\([^()]*\))?)(\s*:|\.(?=\s)|\s*\t)\s*(\S[\s\S]*)$`,
  "u",
);
export function inlineCue(
  text: string,
): { name: string; separator: string; speech: string } | null {
  const m = INLINE.exec(text);
  if (!m || !/\p{L}{2}/u.test(m[1])) return null;
  const name = m[1].trim();
  if (NOT_NAMES.has(cueName(name).toUpperCase()) || labelled(text) || !/\p{Ll}/u.test(m[3]))
    return null;
  return { name, separator: m[2].trim() || "\t", speech: m[3] };
}

/**
 * A title page's by-line: `by`, `by Delphine Aster`, `a new play by …`,
 * `Written by …`. The words before `by` are few and the line is not a
 * sentence, so `Stand by me.` is not one.
 */
export function byLine(text: string): { author: string; before: string } | null {
  const t = text.trim();
  const m = /^(.*?)\b(?:written\s+)?by\b\s*(.*)$/i.exec(t);
  if (!m || t.length > 90 || /[!?]$/.test(t)) return null;
  const before = m[1].trim();
  const author = m[2].trim();
  if (before.split(/\s+/).filter(Boolean).length > 6 || /[.!?,;:]$/.test(before)) return null;
  // A full stop ends a sentence, unless it ends an initial or Jr.
  if (/\.$/.test(t) && !/(?:^|\s)\S{1,3}\.$/.test(t)) return null;
  if (author && !/^\p{Lu}/u.test(author)) return null;
  return { author, before };
}
