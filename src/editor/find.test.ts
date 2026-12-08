// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Find over a real document: the part find-core.test.ts cannot reach, which is
 * whether the ProseMirror index marks a comment's text as a comment at the
 * positions a replace would actually edit. Headless — the schema and an
 * EditorState, no DOM.
 */
import { describe, expect, it } from "bun:test";
import { Editor, getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { fromEditorDoc, toEditorDoc } from "./bridge";
import { DEFAULT_FIND_OPTIONS, findMatches, partitionForReplace } from "./find-core";
import { Find, findKey, searchBlocks, speakersInDoc } from "./find";
import { playExtensions } from "./schema";
import { parse, serialize, type Doc } from "../fountain";

const schema = getSchema(playExtensions);

function stateOf(fountain: string): EditorState {
  const doc = schema.nodeFromJSON(toEditorDoc(parse(fountain).doc));
  return EditorState.create({ schema, doc });
}

/** Replace All, as the command does it: back to front, replaceable matches only. */
function replaceAll(state: EditorState, query: string, text: string): string {
  const matches = findMatches(searchBlocks(state.doc), query, DEFAULT_FIND_OPTIONS);
  const { replaceable } = partitionForReplace(matches);
  const tr = state.tr;
  for (let i = replaceable.length - 1; i >= 0; i--) {
    tr.insertText(text, replaceable[i].from, replaceable[i].to);
  }
  const next = state.apply(tr);
  return serialize({ frontMatter: {}, doc: fromEditorDoc(next.doc.toJSON() as Doc) });
}

const SCRIPT = [
  "INT. KITCHEN - NIGHT",
  "",
  "A tap drips into the water. [[Sam: is the water too on the nose?]]",
  "",
  "MARA",
  "The water again. [[todo: water, or rain?]]",
  "",
].join("\n");

describe("find: comments in a real document", () => {
  it("indexes a comment's text as a comment, at its real positions", () => {
    const state = stateOf(SCRIPT);
    const matches = findMatches(searchBlocks(state.doc), "water", DEFAULT_FIND_OPTIONS);
    expect(matches.map((m) => m.inNote)).toEqual([false, true, false, true]);
    for (const m of matches) {
      expect(state.doc.textBetween(m.from, m.to).toLowerCase()).toBe("water");
    }
  });

  it("Replace All rewrites the script and leaves every comment as it was", () => {
    const out = replaceAll(stateOf(SCRIPT), "water", "rain");
    expect(out).toContain("A tap drips into the rain. [[Sam: is the water too on the nose?]]");
    expect(out).toContain("The rain again. [[todo: water, or rain?]]");
  });

  it("never touches a scene anchor, which is a note too", () => {
    const anchored = "INT. KITCHEN - NIGHT [[id:01J9ZS1AAAAAAAAAAAAAAAAAA1]]\n\nThe id card.\n";
    const state = stateOf(anchored);
    const { replaceable, noteMatches } = partitionForReplace(
      findMatches(searchBlocks(state.doc), "id", DEFAULT_FIND_OPTIONS),
    );
    expect(noteMatches).toHaveLength(1);
    expect(replaceable).toHaveLength(1);
    expect(replaceAll(state, "id", "ID")).toContain("[[id:01J9ZS1AAAAAAAAAAAAAAAAAA1]]");
  });
});

/** Who speaks is the cue's own text (docs/app/writing/comments.md#COMM-67). */
describe("find: a cue with a comment on it", () => {
  const NOTED = [
    "@MARA[[Robin: rename Mara?]]",
    "The water again.",
    "",
    "@JONAH (O.S.)[[Sam: louder]]",
    "Is it water?",
    "",
  ].join("\n");

  it("names the speaker without the comment's words", () => {
    const state = stateOf(NOTED);
    expect(speakersInDoc(state.doc)).toEqual(["JONAH", "MARA"]);
    expect(searchBlocks(state.doc).map((b) => [b.type, b.speaker])).toEqual([
      ["character", "MARA"],
      ["dialogue", "MARA"],
      ["character", "JONAH"],
      ["dialogue", "JONAH"],
    ]);
  });

  it("finds her speeches under her name, and the comment as a comment", () => {
    const state = stateOf(NOTED);
    const hers = findMatches(searchBlocks(state.doc), "water", {
      ...DEFAULT_FIND_OPTIONS,
      scope: { kind: "speaker", name: "MARA" },
    });
    expect(hers.map((m) => [m.blockType, m.speaker])).toEqual([["dialogue", "MARA"]]);
    const named = findMatches(searchBlocks(state.doc), "mara", DEFAULT_FIND_OPTIONS);
    expect(named.map((m) => [m.blockType, m.inNote])).toEqual([
      ["character", false],
      ["character", true],
    ]);
    // Neither is replaced: one is a rename, the other a comment.
    expect(replaceAll(state, "mara", "EDDA")).toBe(NOTED);
  });
});

/** Search as you type starts where the writer was (docs/app/writing/editor-ux.md#EDIT-227). */
describe("find: a query typed lands from where the search started", () => {
  const LINES = [
    "INT. KITCHEN - NIGHT",
    "",
    "Water on the floor.",
    "",
    "MARA",
    "Wait. The water again.",
    "",
    "She waters the plant.",
    "",
  ].join("\n");

  /** The find plugin over a page, made as the editor makes it, with no view. */
  function withFind(fountain: string): EditorState {
    const doc = stateOf(fountain).doc;
    const editor = new Editor({
      element: null,
      extensions: [...playExtensions, Find],
      content: doc.toJSON(),
    });
    const plugin = editor.extensionManager.plugins.find((p) => p.spec.key === findKey);
    editor.destroy();
    if (!plugin) throw new Error("find made no plugin");
    return EditorState.create({ doc, plugins: [plugin] });
  }
  const send = (s: EditorState, meta: unknown) => s.apply(s.tr.setMeta(findKey, meta));
  const at = (s: EditorState, pos: number) =>
    s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos)));
  const current = (s: EditorState) => {
    const st = findKey.getState(s);
    const m = st?.matches[st.index];
    return m ? m.from : null;
  };
  const posOf = (s: EditorState, text: string) => {
    let found = -1;
    s.doc.descendants((n, pos) => {
      if (found < 0 && n.isText && n.text?.includes(text)) found = pos + n.text.indexOf(text);
    });
    return found;
  };

  it("each key refines the match in place, even once the bar has selected it", () => {
    let s = withFind(LINES);
    s = at(s, posOf(s, "Wait."));
    s = send(s, { kind: "open", replace: false });
    const water = posOf(s, "water again");
    for (const q of ["w", "wa", "wat", "wate", "water"]) {
      s = send(s, { kind: "query", query: q });
      const from = current(s);
      // "w", "wa" match "Wait." where the caret was; from "wat" on, the
      // speech's "water", never the floor's Water above it.
      expect(from).toBe(q.length <= 2 ? posOf(s, "Wait.") : water);
      // The bar shows the match by selecting it, as revealFind does.
      s = s.apply(
        s.tr
          .setMeta(findKey, { kind: "index", index: findKey.getState(s)?.index })
          .setSelection(TextSelection.create(s.doc, from ?? 0, (from ?? 0) + q.length)),
      );
    }
    expect(current(s)).toBe(water);
  });

  it("a step moves where the next query starts, and so does a click in the script", () => {
    let s = withFind(LINES);
    s = send(s, { kind: "open", replace: false });
    s = send(s, { kind: "query", query: "water" });
    expect(current(s)).toBe(posOf(s, "Water on"));
    s = send(s, { kind: "index", index: 1 });
    s = send(s, { kind: "query", query: "wate" });
    expect(current(s)).toBe(posOf(s, "water again"));
    s = at(s, posOf(s, "She waters"));
    s = send(s, { kind: "query", query: "water" });
    expect(current(s)).toBe(posOf(s, "waters the"));
  });
});
