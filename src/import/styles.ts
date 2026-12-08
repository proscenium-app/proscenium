// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A source paragraph style's name as a script element
 * (docs/app/importing/document-import.md#IMPT-60). The names a script's
 * elements are given are read exactly; a template's own wording of them
 * ("Character Name", "Stage Directions - Indented", "Parenthetical (wryly)",
 * "Act Title") is read from the words in it, and that reading is marked for
 * review (docs/app/importing/document-import.md#IMPT-106).
 */
import type { BlockType } from "../fountain/model";

const ALIASES: Record<string, BlockType> = {
  action: "action",
  stagedirection: "action",
  stagedirections: "action",
  general: "action",
  shot: "action",
  character: "character",
  charactername: "character",
  charactercue: "character",
  speaker: "character",
  dialogue: "dialogue",
  dialog: "dialogue",
  speech: "dialogue",
  parenthetical: "parenthetical",
  act: "act",
  actheading: "act",
  scene: "scene",
  scenetitle: "scene",
  sceneheading: "sceneHeading",
  transition: "transition",
  lyric: "lyric",
  lyrics: "lyric",
  centered: "centered",
  // The names an exported .docx or .odt gives these, as the element bar
  // does (docs/app/formatting/formats-and-layout.md#FMT-146).
  centeredtext: "centered",
  synopsis: "synopsis",
  scenesummary: "synopsis",
  omittedtext: "boneyard",
  horizontalline: "horizontalRule",
};

/** The element a style's exact name gives. */
export function styleKind(style: string): BlockType | undefined {
  const key = style.toLowerCase().replace(/[\s_-]+/g, "");
  return Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : undefined;
}

/** The words in a template's style names, in the order they are tried. */
const LOOSE: [RegExp, BlockType][] = [
  [/\bparenth/, "parenthetical"],
  [/\bstage\s*directions?\b|\bdirections?\b|\baction\b/, "action"],
  [/\bcharacter\b|\bspeaker\b|\bcue\b/, "character"],
  [/\bdialog(?:ue)?\b|\bspeech\b/, "dialogue"],
  [/\bscene\s*heading\b|\bslug\s*line\b/, "sceneHeading"],
  [/\bscene\b/, "scene"],
  [/\bact\b/, "act"],
  [/\blyrics?\b|\bsong\b/, "lyric"],
  [/\btransition\b/, "transition"],
];

/**
 * The element a style gives and whether it was read from the words of its
 * name rather than the name itself. A Characters page's style ("Cast List",
 * "Character List") is no element: front.ts reads it as that page.
 */
export function styleReading(style: string): { kind: BlockType; loose: boolean } | undefined {
  const exact = styleKind(style);
  if (exact) return { kind: exact, loose: false };
  const words = style.toLowerCase().replace(/[_-]+/g, " ");
  if (/\b(?:cast|list|page|dramatis)\b/.test(words)) return undefined;
  for (const [pattern, kind] of LOOSE) if (pattern.test(words)) return { kind, loose: true };
  return undefined;
}
