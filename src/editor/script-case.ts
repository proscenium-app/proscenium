// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Change Case in the script (src/ui/change-case.ts,
 * docs/app/writing/editor-ux.md#EDIT-221): what a line of a play is to it.
 *
 *  - What auto-caps keeps in capitals (a cue, an act, a scene, a transition)
 *    is left as it is: it would be put back at once. A cue the writer forced
 *    with `@` keeps its case anyway, so it is theirs to change, and with
 *    auto-caps off every line is.
 *  - A parenthetical begins in lower case, as a play writes it; a lyric
 *    begins each of its lines with a capital.
 *  - A character's name is written as the cast has it: a name in capitals is
 *    Mara, a cue forced in mixed case is written as it is (McTeague), and in
 *    a direction where the format puts names in capitals
 *    (docs/app/formatting/formats-and-layout.md#FMT-163), MARA. The cast is
 *    the script's cues and the names the editor knows beside them (the
 *    binder's and the pages'), as names-in-directions.ts has it, and a
 *    one-word name that is an ordinary word of the play's language is the
 *    word, as there.
 *  - The letters changed are the writer's now: none to give back
 *    (`capsFrom`, docs/app/writing/editor-ux.md#EDIT-220).
 */
import type { EditorState } from "@tiptap/pm/state";
import { ownText } from "../comments/own-text";
import { ChangeCase, type CaseScheme, titleCase } from "../ui/change-case";
import { autoCapsKey, keptInCapitals } from "./auto-caps";
import { cuePrefix } from "./cast";
import { castNamesKey } from "./names-in-directions";

const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;

/** The directions: where the format may put names in capitals. */
const DIRECTIONS = new Set(["action", "parenthetical"]);

/** Each cast name, by its words in capitals, as a line writes it. */
export function castForms(state: EditorState, capitals: boolean): Map<string, string> {
  const raw: string[] = [...(castNamesKey.getState(state)?.config.names ?? [])];
  state.doc.forEach((block) => {
    if (block.type.name === "character") raw.push(ownText(block));
  });
  const forms = new Map<string, string>();
  for (const name of raw) {
    const plain = cuePrefix(name).replace(/\s+/g, " ").trim();
    if (!plain || !LETTER.test(plain)) continue;
    const key = plain.toUpperCase();
    // A name the writer wrote in mixed case (a cue forced with `@`) is
    // written that way; one in capitals, a capital to each word.
    const mixed = LOWER.test(plain);
    if (forms.has(key) && !mixed) continue;
    forms.set(key, capitals ? key : mixed ? plain : titleCase(plain));
  }
  return forms;
}

export const SCRIPT_CASE: CaseScheme = {
  lines(state) {
    const autoCaps = autoCapsKey.getState(state)?.on ?? false;
    const config = castNamesKey.getState(state)?.config;
    const ordinary = config?.ordinary ?? null;
    let inDialogue: Map<string, string> | null = null;
    let inDirections: Map<string, string> | null = null;
    return (line) => {
      if (autoCaps && keptInCapitals(line)) return "capitals";
      const kind = line.type.name;
      const capitals = !!config?.on && DIRECTIONS.has(kind);
      const names = capitals
        ? (inDirections ??= castForms(state, true))
        : (inDialogue ??= castForms(state, false));
      return {
        start: kind !== "parenthetical",
        linesStart: kind === "lyric",
        names,
        ordinary: ordinary && ((word: string) => ordinary(word)),
      };
    };
  },
  dropMarks: ["capsFrom"],
  capitalsSaid: "Cues and headings stay in capitals",
};

/** Change Case as the script has it, on ⇧F3 and Script › Change Case. */
export const ScriptCase = ChangeCase.configure({ scheme: SCRIPT_CASE });
