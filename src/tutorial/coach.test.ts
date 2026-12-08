// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The guide's judgement, step by step (docs/app/preferences-and-help/tutorials.md#TUT-9): where it points,
 * what it says, when a result counts as done, and which wrong turns it names.
 * Every step of every lesson is here in each state the writer can reach.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "../fountain";
import {
  coach,
  cuePairs,
  ghostRest,
  measure,
  nameLike,
  readScript,
  spoken,
  type Baseline,
  type Cue,
  type Facts,
  type ScriptFacts,
  type UiFacts,
} from "./coach";
import { LESSONS, type Task } from "./lessons";

type Line = [type: string, text?: string, marks?: number];
const S = (
  lines: Line[],
  caret: number | null = lines.length - 1,
  extra: Partial<ScriptFacts> = {},
): ScriptFacts => ({
  blocks: lines.map(([type, text = "", marks = 0]) => ({ type, text, marks })),
  caret,
  selected: null,
  storedMarks: false,
  ...extra,
});
const F = (over: Partial<Omit<Facts, "ui">> & { ui?: Partial<UiFacts> } = {}): Facts => ({
  script: S([["scene", "SCENE 1"], ["action"]]),
  view: "script",
  paginated: true,
  saved: true,
  unsaved: false,
  format: "stage-us-modern",
  formatName: "Proscenium House",
  formatBuiltIn: true,
  cards: [{ id: "a", heading: "SCENE 1", synopsis: "" }],
  front: { charactersPage: "", characters: [], pages: 0, author: "" },
  documents: [],
  material: null,
  export: {
    open: false,
    range: false,
    rangeError: false,
    opening: false,
    preview: false,
    anonymous: false,
    naming: [],
    fileType: "pdf",
    fileName: "",
  },
  ...over,
  ui: {
    menu: [],
    elementMenu: false,
    sheet: null,
    focus: null,
    focusText: "",
    fields: {},
    ...over.ui,
  },
});
/** The cue for `task` in `now`, measured against `before` (by default, the same play before anything happened). */
const cue = (task: Task, now: Facts, before: Facts | Baseline = F()): Cue =>
  coach(
    task,
    now,
    "blocks" in before && typeof before.blocks === "number"
      ? (before as Baseline)
      : measure(before as Facts),
  );
const says = (c: Cue) => spoken(c.say);

const opening = S([["scene", "SCENE 1"], ["action"]]);
const named = S([["scene", "SCENE 1"], ["character", "SOREL"], ["dialogue"]]);
const spokenOnce = S([
  ["scene", "SCENE 1"],
  ["character", "SOREL"],
  ["dialogue", "I wish she hadn't sent me the beastly book."],
  ["action"],
]);
const second = S([
  ["scene", "SCENE 1"],
  ["character", "SOREL"],
  ["dialogue", "I wish she hadn't sent me the beastly book."],
  ["character", "SIMON"],
  ["dialogue"],
]);
const exchange = S(
  [
    ["scene", "SCENE 1"],
    ["character", "SOREL"],
    ["dialogue", "I wish she hadn't sent me the beastly book."],
    ["character", "SIMON"],
    ["dialogue", "The binding's very dashing."],
  ],
  2,
);

describe("reading the play", () => {
  test("a parsed script becomes blocks with their marks and line breaks", () => {
    const s = readScript(
      parse(
        "## SCENE 1\n\nSOREL\nI wish she hadn't sent me the **beastly** book.\n\nSIMON\nWell,\nhello.\n",
      ).doc,
      2,
    );
    expect(s.blocks.map((b) => b.type)).toEqual([
      "scene",
      "character",
      "dialogue",
      "character",
      "dialogue",
    ]);
    expect(s.blocks[2].marks).toBe(1);
    expect(s.blocks[4].text).toBe("Well,\nhello.");
    expect(s.caret).toBe(2);
    expect(cuePairs(s.blocks)).toEqual([1, 3]);
  });
  test("a baseline counts each result the lessons look for", () => {
    expect(measure(F({ script: exchange })).finished).toBe(1);
    const b = measure(
      F({
        script: S([
          ...exchange.blocks.map((x) => [x.type, x.text, x.marks] as Line),
          ["pageBreak"],
        ]),
      }),
    );
    expect([b.cues, b.spoken, b.finished, b.pageBreaks]).toEqual([2, 2, 2, 1]);
  });
  test("a name is a word or three, without sentence punctuation", () => {
    for (const n of ["sorel", "Sorel", "SOREL", "Old Man", "JEAN-PAUL", "Dr. Who"])
      expect(nameLike(n)).toBe(true);
    for (const n of ["The door opens.", "a b c d", "Why?", "", "  "])
      expect(nameLike(n)).toBe(false);
  });
  test("the suggestion shows only what is left to type, and disappears for the writer's own words", () => {
    expect(ghostRest("SOREL", "")).toBe("SOREL");
    expect(ghostRest("SOREL", "so")).toBe("REL");
    expect(ghostRest("SOREL", "JUNIPER")).toBe("");
    expect(ghostRest("I wish she hadn't sent me the beastly book.", "I wish")).toBe(
      " she hadn't sent me the beastly book.",
    );
  });
});

describe("Write Your First Exchange", () => {
  test("Name the speaker: shows where and what to type, then the key", () => {
    const c = cue("speaker", F({ script: opening }));
    expect(c.tone).toBe("do");
    expect(c.target).toEqual({ kind: "line", index: 1 });
    expect(c.ghost).toEqual({ index: 1, text: "SOREL", key: "Return" });
    expect(says(c)).toBe("Type SOREL, then press Return.");
    const typing = cue(
      "speaker",
      F({
        script: S([
          ["scene", "SCENE 1"],
          ["action", "SO"],
        ]),
      }),
    );
    expect(says(typing)).toBe("Now press Return.");
    expect(typing.ghost).toEqual({ index: 1, text: "REL", key: "Return" });
  });
  test("Name the speaker: any name in capitals, confirmed by Return, is done", () => {
    for (const name of ["SOREL", "JUNIPER", "OLD MAN"]) {
      const c = cue(
        "speaker",
        F({ script: S([["scene", "SCENE 1"], ["character", name], ["dialogue"]]) }),
        F({ script: opening }),
      );
      expect(c.tone).toBe("done");
      expect(says(c)).toContain(name);
    }
  });
  test("Name the speaker: a lowercase name is caught while typing, with a fix", () => {
    const c = cue(
      "speaker",
      F({
        script: S([
          ["scene", "SCENE 1"],
          ["action", "Sorel"],
        ]),
      }),
    );
    expect(c.tone).toBe("fix");
    expect(says(c)).toContain("SOREL");
    expect(c.fix?.id).toBe("character");
  });
  test("Name the speaker: a lowercase name confirmed with Return is named where it happened", () => {
    const c = cue(
      "speaker",
      F({ script: S([["scene", "SCENE 1"], ["action", "sorel"], ["action"]]) }),
      F({ script: opening }),
    );
    expect(c.tone).toBe("fix");
    expect(c.target).toEqual({ kind: "line", index: 1 });
    expect(c.fix).toEqual({ id: "cue", label: "Make It a Name", index: 1 });
    expect(says(c)).toContain("became a stage direction");
  });
  test("Name the speaker: menus opened on the way are followed to the right row", () => {
    expect(cue("speaker", F({ script: opening, ui: { elementMenu: true } })).target).toEqual({
      kind: "element",
      key: "c",
    });
    expect(
      cue(
        "speaker",
        F({ script: opening, ui: { menu: ["line-type:action", "line-type:character"] } }),
      ).target,
    ).toEqual({ kind: "menu", id: "line-type:character" });
  });
  test("Name the speaker: a cursor elsewhere is led back to the empty line", () => {
    const c = cue("speaker", F({ script: S([["scene", "SCENE 1"], ["action"]], 0) }));
    expect(c.target).toEqual({ kind: "line", index: 1 });
    expect(says(c)).toContain("Click this empty line");
  });
  test("Name the speaker: a line of another type is named and can be changed", () => {
    const c = cue(
      "speaker",
      F({
        script: S([
          ["scene", "SCENE 1"],
          ["parenthetical", "(quietly)"],
        ]),
      }),
    );
    expect(c.tone).toBe("fix");
    expect(says(c)).toContain("Parenthetical");
    expect(c.target).toEqual({ kind: "ui", id: "line-type" });
  });
  test("Name the speaker: a replay in the same play waits for a NEW cue", () => {
    const before = F({
      script: S([...exchange.blocks.map((x) => [x.type, x.text] as Line), ["action"]]),
    });
    expect(cue("speaker", before, before).tone).toBe("do");
    const after = F({
      script: S([
        ...exchange.blocks.map((x) => [x.type, x.text] as Line),
        ["character", "JUDITH"],
        ["dialogue"],
      ]),
    });
    expect(cue("speaker", after, before).tone).toBe("done");
  });

  test("Give them a line: the speech line with its suggestion, then Return", () => {
    const c = cue("line", F({ script: named }), F({ script: named }));
    expect(c.target).toEqual({ kind: "line", index: 2 });
    expect(c.ghost).toEqual({
      index: 2,
      text: "I wish she hadn't sent me the beastly book.",
      key: "Return",
    });
    expect(says(c)).toBe("Type what SOREL says, then press Return.");
    const typed = cue(
      "line",
      F({
        script: S([
          ["scene", "SCENE 1"],
          ["character", "SOREL"],
          ["dialogue", "Hello"],
        ]),
      }),
      F({ script: named }),
    );
    expect(says(typed)).toBe("Press Return when the line is finished.");
    expect(typed.ghost?.text).toBe("");
  });
  test("Give them a line: done after Return, whatever the words", () => {
    expect(cue("line", F({ script: spokenOnce }), F({ script: named })).tone).toBe("done");
    expect(
      cue(
        "line",
        F({
          script: S([
            ["scene", "SCENE 1"],
            ["character", "SOREL"],
            ["dialogue", "Morning, all."],
            ["character"],
          ]),
        }),
        F({ script: named }),
      ).tone,
    ).toBe("done");
  });
  test("Give them a line: a speech whose type was changed gets a fix", () => {
    const c = cue(
      "line",
      F({
        script: S([
          ["scene", "SCENE 1"],
          ["character", "SOREL"],
          ["action", "I wish she hadn't sent me the beastly book."],
        ]),
      }),
      F({ script: named }),
    );
    expect(c.tone).toBe("fix");
    expect(c.fix).toEqual({ id: "dialogue", label: "Make It Dialogue", index: 2 });
  });
  test("Give them a line: Return on the empty speech opens a menu, and the guide says how out", () => {
    const c = cue("line", F({ script: named, ui: { elementMenu: true } }), F({ script: named }));
    expect(c.tone).toBe("fix");
    expect(says(c)).toContain("Escape");
  });
  test("Give them a line: a cursor elsewhere is shown the speech line", () => {
    const c = cue(
      "line",
      F({
        script: S(
          named.blocks.map((x) => [x.type, x.text] as Line),
          0,
        ),
      }),
      F({ script: named }),
    );
    expect(c.target).toEqual({ kind: "line", index: 2 });
    expect(says(c)).toContain("Click the line under SOREL");
  });

  test("Choose the next speaker: the line-type menu first, lighting the line it will change", () => {
    const c = cue("speaker-two", F({ script: spokenOnce }), F({ script: spokenOnce }));
    expect(c.target).toEqual({ kind: "ui", id: "line-type" });
    expect(c.line).toBe(3);
    expect(says(c)).toContain("Tab");
    expect(
      cue(
        "speaker-two",
        F({ script: spokenOnce, ui: { menu: ["line-type:character"] } }),
        F({ script: spokenOnce }),
      ).target,
    ).toEqual({ kind: "menu", id: "line-type:character" });
  });
  test("Choose the next speaker: then the name, then Return", () => {
    const empty = S([
      ...spokenOnce.blocks.slice(0, 3).map((x) => [x.type, x.text] as Line),
      ["character"],
    ]);
    expect(cue("speaker-two", F({ script: empty }), F({ script: spokenOnce })).ghost).toEqual({
      index: 3,
      text: "SIMON",
      key: "Return",
    });
    const typed = S([
      ...spokenOnce.blocks.slice(0, 3).map((x) => [x.type, x.text] as Line),
      ["character", "IV"],
    ]);
    expect(says(cue("speaker-two", F({ script: typed }), F({ script: spokenOnce })))).toBe(
      "Now press Return.",
    );
    expect(cue("speaker-two", F({ script: second }), F({ script: spokenOnce })).tone).toBe("done");
  });
  test("Choose the next speaker: the wrong choice in the menu is named", () => {
    const wrongType = S([
      ...spokenOnce.blocks.slice(0, 3).map((x) => [x.type, x.text] as Line),
      ["parenthetical"],
    ]);
    const c = cue("speaker-two", F({ script: wrongType }), F({ script: spokenOnce }));
    expect(c.tone).toBe("fix");
    expect(says(c)).toContain("This line is Parenthetical");
    expect(c.fix?.id).toBe("character");
  });

  test("Write the reply: its line, a suggestion without a key, done on any words", () => {
    const c = cue("reply", F({ script: second }), F({ script: second }));
    expect(c.target).toEqual({ kind: "line", index: 4 });
    expect(c.ghost).toEqual({
      index: 4,
      text: "The binding's very dashing.",
      key: undefined,
    });
    expect(says(c)).toContain("SIMON's reply");
    expect(
      cue(
        "reply",
        F({
          script: S([
            ...second.blocks.slice(0, 4).map((x) => [x.type, x.text] as Line),
            ["dialogue", "Hi."],
          ]),
        }),
        F({ script: second }),
      ).tone,
    ).toBe("done");
  });

  test("See that it's saved: waits for a real save and names a failed one", () => {
    expect(cue("saved", F({ saved: false })).tone).toBe("do");
    expect(cue("saved", F({ saved: true })).tone).toBe("done");
    const failed = cue("saved", F({ saved: false, unsaved: true }));
    expect(failed.tone).toBe("fix");
    expect(failed.target).toEqual({ kind: "ui", id: "save-status" });
  });
});

describe("Format the Script", () => {
  const play = F({ script: exchange });
  test("Emphasize a phrase: select, then Bold", () => {
    expect(cue("emphasis", play, play).target).toEqual({ kind: "line", index: 2 });
    const selected = F({ script: { ...exchange, selected: "dialogue" } });
    expect(cue("emphasis", selected, play).target).toEqual({ kind: "ui", id: "bold" });
    expect(cue("emphasis", F({ script: { ...exchange, selected: "character" } }), play).tone).toBe(
      "fix",
    );
    expect(cue("emphasis", F({ script: { ...exchange, storedMarks: true } }), play).tone).toBe(
      "fix",
    );
    const bold = S(
      exchange.blocks.map((x, i) => [x.type, x.text, i === 2 ? 1 : 0] as Line),
      2,
    );
    expect(cue("emphasis", F({ script: bold }), play).tone).toBe("done");
  });
  test("Stay in the same speech: Line Break, not Return", () => {
    expect(cue("line-break", play, play).target).toEqual({ kind: "ui", id: "line-break" });
    expect(cue("line-break", F({ script: { ...exchange, caret: 0 } }), play).target).toEqual({
      kind: "line",
      index: 2,
    });
    const split = F({
      script: S([...exchange.blocks.map((x) => [x.type, x.text] as Line), ["action"]]),
    });
    const c = cue("line-break", split, play);
    expect(c.tone).toBe("fix");
    expect(c.fix?.id).toBe("undo");
    const broken = S(
      exchange.blocks.map(
        (x, i) =>
          [
            x.type,
            i === 2
              ? "I wish she hadn't sent me the beastly book.\nI must say something nice about it."
              : x.text,
          ] as Line,
      ),
      2,
    );
    expect(cue("line-break", F({ script: broken }), play).tone).toBe("done");
  });
  test("Start a new page", () => {
    expect(cue("page-break", play, play).target).toEqual({ kind: "ui", id: "page-break" });
    expect(
      cue(
        "page-break",
        F({
          script: S([
            ...exchange.blocks.map((x) => [x.type, x.text] as Line),
            ["pageBreak"],
            ["action"],
          ]),
        }),
        play,
      ).tone,
    ).toBe("done");
  });
  test("Choose a format: the menu, a different row, done", () => {
    expect(cue("format", play, play).target).toEqual({ kind: "ui", id: "document-menu" });
    expect(
      cue("format", F({ ui: { menu: ["format:stage-us-modern", "format:dg-modern"] } }), play)
        .target,
    ).toEqual({ kind: "menu", id: "format:other" });
    expect(cue("format", F({ format: "dg-modern" }), play).tone).toBe("done");
  });
});

describe("Arrange Scenes on the Board", () => {
  const two = [
    { id: "a", heading: "SCENE 1", synopsis: "" },
    { id: "b", heading: "SCENE 2", synopsis: "" },
  ];
  const board = F({ view: "corkboard", cards: two });
  test("Open the Board", () => {
    expect(cue("board", F()).target).toEqual({ kind: "view", view: "corkboard" });
    expect(cue("board", board).tone).toBe("done");
  });
  test("Add a scene: led back to the Board, then New Scene, then done", () => {
    expect(cue("scene", F({ cards: two }), board).back).toBe(true);
    expect(cue("scene", board, board).target).toEqual({ kind: "ui", id: "new-scene" });
    expect(
      cue(
        "scene",
        F({ view: "corkboard", cards: [...two, { id: "c", heading: "SCENE 3", synopsis: "" }] }),
        board,
      ).tone,
    ).toBe("done");
  });
  test("Describe a scene: the newest card's summary, then click away", () => {
    expect(cue("summary", board, board).target).toEqual({
      kind: "ui",
      id: "scene-summary",
      card: 1,
    });
    expect(
      says(
        cue(
          "summary",
          F({
            view: "corkboard",
            cards: two,
            ui: { focus: "scene-summary", focusText: "They meet." },
          }),
          board,
        ),
      ),
    ).toContain("Click outside");
    expect(
      cue(
        "summary",
        F({ view: "corkboard", cards: [two[0], { ...two[1], synopsis: "They meet." }] }),
        board,
      ).tone,
    ).toBe("done");
  });
  test("Change the order: the last card's Move Earlier, and any change of order counts", () => {
    expect(cue("move-scene", board, board).target).toEqual({
      kind: "ui",
      id: "scene-move",
      card: 1,
    });
    expect(cue("move-scene", F({ view: "corkboard", cards: [two[1], two[0]] }), board).tone).toBe(
      "done",
    );
    expect(
      cue(
        "move-scene",
        F({ view: "corkboard", cards: [two[0]] }),
        F({ view: "corkboard", cards: [two[0]] }),
      ).target,
    ).toEqual({ kind: "ui", id: "new-scene" });
  });
  test("Compare the Outline", () => {
    expect(cue("outline", board).target).toEqual({ kind: "view", view: "outliner" });
    expect(cue("outline", F({ view: "outliner" })).tone).toBe("done");
  });
});

describe("Pages Before the Script", () => {
  const cast = F({
    view: "cast",
    front: { charactersPage: "", characters: [], pages: 1, author: "" },
  });
  const listed = F({
    view: "script",
    front: {
      charactersPage: "## CHARACTERS\n\n**SOREL**\n",
      characters: ["SOREL"],
      pages: 2,
      author: "",
    },
  });
  test("Open Cast", () => {
    expect(cue("cast", F()).target).toEqual({ kind: "view", view: "cast" });
    expect(cue("cast", cast).tone).toBe("done");
  });
  test("Put someone on the Characters page: from Cast, until the page names them", () => {
    expect(cue("characters-page", cast, cast).target).toEqual({ kind: "ui", id: "add-to-page" });
    expect(cue("characters-page", F({ front: cast.front }), cast).back).toBe(true);
    expect(cue("characters-page", listed, cast).tone).toBe("done");
  });
  test("Add a character on the page: in the script's page view, until a name is listed", () => {
    const away = cue("add-character", F({ view: "cast", front: listed.front }), listed);
    expect(away.target).toEqual({ kind: "view", view: "script" });
    expect(away.back).toBeUndefined();
    expect(cue("add-character", listed, listed).target).toEqual({
      kind: "ui",
      id: "characters-page",
    });
    const typing = F({ ...listed, ui: { focus: "characters-page" } });
    expect(says(cue("add-character", typing, listed))).toContain("JUDITH");
    const done = cue(
      "add-character",
      F({ front: { ...listed.front, characters: ["SOREL", "JUDITH"] } }),
      listed,
    );
    expect(done.tone).toBe("done");
    expect(says(done)).toContain("JUDITH");
  });
  test("Add a page: from the play's menu, done when the page is there", () => {
    expect(cue("opening-notes", listed, listed).target).toEqual({
      kind: "ui",
      id: "document-menu",
    });
    expect(
      cue("opening-notes", F({ ui: { menu: ["add-front-page", "cast-names"] } }), listed).target,
    ).toEqual({ kind: "menu", id: "add-front-page" });
    expect(cue("opening-notes", F({ front: { ...listed.front, pages: 3 } }), listed).tone).toBe(
      "done",
    );
  });
});

describe("Organize Files and Tags", () => {
  const doc = { id: "d", name: "Untitled", text: "", tags: [] as string[] };
  const open = F({ view: null, documents: ["d"], material: doc });
  test("Create a document", () => {
    expect(cue("document", F(), F()).target).toEqual({ kind: "ui", id: "binder-new" });
    expect(cue("document", F({ ui: { menu: ["new:document", "new:character"] } })).target).toEqual({
      kind: "menu",
      id: "new:document",
    });
    expect(cue("document", F({ documents: ["d"] }), F()).tone).toBe("done");
  });
  test("Write a note", () => {
    expect(cue("note", open, open).target).toEqual({ kind: "ui", id: "material-page" });
    const away = cue("note", F({ documents: ["d"] }), open);
    expect(away.back).toBe(true);
    expect(away.target).toEqual({ kind: "ui", id: "material-page" });
    expect(
      cue("note", F({ view: null, documents: ["d"], material: { ...doc, text: "Rain." } }), open)
        .tone,
    ).toBe("done");
  });
  test("Add a tag", () => {
    expect(cue("tags", open, open).target).toEqual({ kind: "ui", id: "material-tags" });
    expect(
      cue("tags", F({ view: null, material: doc, ui: { fields: { "tag-field": "" } } }), open)
        .target,
    ).toEqual({ kind: "ui", id: "tag-field" });
    expect(
      cue("tags", F({ view: null, material: doc, ui: { fields: { "tag-field": "rain" } } }), open)
        .target,
    ).toEqual({ kind: "ui", id: "add-tag" });
    expect(cue("tags", F({ view: null, material: { ...doc, tags: ["rain"] } }), open).tone).toBe(
      "done",
    );
  });
  test("Name the document: another Untitled does not count", () => {
    expect(cue("rename", open, open).target).toEqual({ kind: "ui", id: "material-name" });
    expect(
      cue("rename", F({ view: null, material: { ...doc, name: "Untitled 2" } }), open).tone,
    ).toBe("do");
    expect(
      cue("rename", F({ view: null, material: { ...doc, name: "Rehearsal Notes" } }), open).tone,
    ).toBe("done");
  });
});

describe("Prepare a PDF or Print", () => {
  const sheet = F({
    export: { ...F().export, open: true, preview: true },
  });
  test("Open the preview", () => {
    expect(cue("export", F()).target).toEqual({ kind: "ui", id: "document-menu" });
    expect(cue("export", F({ ui: { menu: ["export-pdf"] } })).target).toEqual({
      kind: "menu",
      id: "export-pdf",
    });
    expect(cue("export", sheet).tone).toBe("done");
  });
  test("Choose the pages, with a wrong page named", () => {
    expect(cue("export-range", F()).back).toBe(true);
    expect(cue("export-range", sheet).target).toEqual({ kind: "ui", id: "export-range" });
    expect(cue("export-range", F({ export: { ...sheet.export, rangeError: true } })).tone).toBe(
      "fix",
    );
    expect(cue("export-range", F({ export: { ...sheet.export, range: true } })).tone).toBe("done");
  });
  test("Choose opening sheets", () => {
    expect(cue("export-opening", sheet).target).toEqual({ kind: "ui", id: "export-opening" });
    expect(cue("export-opening", F({ export: { ...sheet.export, opening: true } })).tone).toBe(
      "done",
    );
  });
  test("Review the result: a look, finished at the preview", () => {
    const c = cue("export-preview", sheet);
    expect(c.tone).toBe("done");
    expect(c.target).toEqual({ kind: "ui", id: "export-preview" });
    expect(cue("export-preview", F({ export: { ...sheet.export, preview: false } })).tone).toBe(
      "do",
    );
  });
});

describe("Set the Format a Theatre Asks For", () => {
  const house = F({ format: "stage-us-modern", formatName: "Proscenium House" });
  test("Choose a submission format: Dramatists Guild — Modern, from the play's menu", () => {
    expect(cue("theatre-format", house).target).toEqual({ kind: "ui", id: "document-menu" });
    expect(
      cue("theatre-format", F({ ui: { menu: ["format:dg-modern", "edit-format"] } })).target,
    ).toEqual({ kind: "menu", id: "format:dg-modern" });
    const dg = F({ format: "dg-modern", formatName: "Dramatists Guild — Modern" });
    expect(cue("theatre-format", dg, house).tone).toBe("done");
    expect(says(cue("theatre-format", dg, house))).toContain("most theatres");
    // In Times New Roman, the same layout counts; so does another built-in chosen.
    expect(cue("theatre-format", F({ format: "dg-modern-times" }), house).tone).toBe("done");
    expect(cue("theatre-format", F({ format: "samuel-french" }), house).tone).toBe("done");
    // Both are named: the Times New Roman layout is a built-in of its own,
    // and already in it, the step is done.
    expect(says(cue("theatre-format", house))).toContain("(Times New Roman)");
    const times = F({ format: "dg-modern-times" });
    expect(cue("theatre-format", times, times).tone).toBe("done");
    // A format of the writer's own is not one a theatre names.
    expect(cue("theatre-format", F({ format: "mine", formatBuiltIn: false }), house).tone).toBe(
      "do",
    );
  });
  test("Open the format editor", () => {
    expect(says(cue("format-editor", house))).toContain("Edit Script Format…");
    expect(cue("format-editor", F({ ui: { menu: ["edit-format"] } })).target).toEqual({
      kind: "menu",
      id: "edit-format",
    });
    expect(cue("format-editor", F({ ui: { sheet: "format" } })).tone).toBe("done");
  });
  test("Change what the theatre names: the margin typed, then Duplicate, then the copy in use", () => {
    const dg = F({ format: "dg-modern", formatName: "Dramatists Guild — Modern" });
    const editor = F({ ...dg, ui: { sheet: "format" } });
    const c = cue("format-copy", editor, dg);
    expect(c.target).toEqual({ kind: "ui", id: "format-margin-left" });
    expect(says(c)).toContain("Left margin");
    expect(
      says(
        cue("format-copy", F({ ...dg, ui: { sheet: "format", focus: "format-margin-left" } }), dg),
      ),
    ).toContain("Type 1");
    expect(cue("format-copy", F({ ...dg, ui: { sheet: "duplicate" } }), dg).target).toEqual({
      kind: "ui",
      id: "format-duplicate",
    });
    const copy = F({
      format: "dramatists-guild-modern-left-margin-1-in",
      formatName: "Dramatists Guild — Modern, Left Margin 1 in",
      formatBuiltIn: false,
      ui: { sheet: "format" },
    });
    const made = cue("format-copy", copy, dg);
    expect(made.tone).toBe("done");
    expect(says(made)).toContain("Dramatists Guild — Modern, Left Margin 1 in");
    // The editor closed before the copy was made leads back to it.
    expect(cue("format-copy", dg, dg).back).toBe(true);
    // The play's own format open in the editor: a change there is saved, not copied.
    const own = F({ format: "mine", formatBuiltIn: false, ui: { sheet: "format" } });
    expect(cue("format-copy", own, own).target).toEqual({ kind: "ui", id: "format-close" });
  });
  test("Put your name on the title page, in page view", () => {
    expect(cue("title-author", F()).target).toEqual({ kind: "ui", id: "title-page" });
    expect(cue("title-author", F({ view: "cast" })).target).toEqual({
      kind: "view",
      view: "script",
    });
    // The editor the last step left open is closed first, the card inside it.
    const closing = cue("title-author", F({ ui: { sheet: "format" } }));
    expect(closing.target).toEqual({ kind: "ui", id: "format-close" });
    expect(closing.sheet).toBe(true);
    // Page view off, a setting of the writer's own: the menu turns it on.
    expect(cue("title-author", F({ paginated: false })).target).toEqual({
      kind: "ui",
      id: "document-menu",
    });
    expect(
      cue("title-author", F({ paginated: false, ui: { menu: ["page-view", "edit-format"] } }))
        .target,
    ).toEqual({ kind: "menu", id: "page-view" });
    const writing = cue("title-author", F({ ui: { focus: "field-author", focusText: "" } }));
    expect(says(writing)).toContain("David Bliss");
    expect(
      cue("title-author", F({ ui: { focus: "field-author", focusText: "Ada" } })).target,
    ).toEqual({ kind: "ui", id: "page-done" });
    expect(cue("title-author", F({ ui: { focus: "title-page" } })).target).toEqual({
      kind: "ui",
      id: "field-author",
    });
    const named = F({ front: { ...F().front, author: "Ada Lovelace" } });
    expect(cue("title-author", named).tone).toBe("done");
    expect(says(cue("title-author", named))).toContain("Ada Lovelace");
  });
});

describe("Send a Play Out", () => {
  const exporting = (over: Partial<Facts["export"]> = {}) =>
    F({ export: { ...F().export, open: true, preview: true, ...over } });
  test("Make an anonymous copy: the menu's item, or the box in Export", () => {
    expect(says(cue("anonymous", F()))).toContain("Export Anonymous Copy…");
    expect(cue("anonymous", F({ ui: { menu: ["export-anonymous"] } })).target).toEqual({
      kind: "menu",
      id: "export-anonymous",
    });
    expect(cue("anonymous", exporting()).target).toEqual({ kind: "ui", id: "export-anonymous" });
    expect(cue("anonymous", exporting({ anonymous: true })).tone).toBe("done");
  });
  test("Check what it leaves out: a look, naming any sheet that still names the writer", () => {
    expect(cue("anonymous-check", F()).back).toBe(true);
    expect(cue("anonymous-check", exporting()).tone).toBe("do");
    const clean = cue("anonymous-check", exporting({ anonymous: true }));
    expect(clean.tone).toBe("done");
    expect(says(clean)).toContain("No name");
    const named = cue(
      "anonymous-check",
      exporting({ anonymous: true, naming: ["Title Page", "Page 3"] }),
    );
    // Said, not refused: words the writer typed there may be meant (docs/app/formatting/formats-and-layout.md#FMT-144).
    expect(named.tone).toBe("done");
    expect(says(named)).toContain("the title page and page 3");
  });
  test("PDF or .docx: a look at File type, which says what a .docx means", () => {
    const pdf = cue("export-type", exporting({ anonymous: true }));
    expect(pdf.tone).toBe("done");
    expect(pdf.target).toEqual({ kind: "ui", id: "export-type" });
    expect(says(pdf)).toContain(".docx");
    expect(says(cue("export-type", exporting({ anonymous: true, fileType: "docx" })))).toContain(
      "sets its own page breaks",
    );
    // File type is in sight, six tabs across the top: no menu to open first.
    const fountain = cue("export-type", exporting({ anonymous: true, fileType: "fountain" }));
    expect(says(fountain)).toContain(".fountain");
    expect(says(fountain)).not.toContain("page breaks");
  });
  test("Name the file: the name the Save window will suggest, finished without saving", () => {
    const c = cue(
      "export-name",
      exporting({ anonymous: true, fileName: "Practice Play (anonymous).pdf" }),
    );
    expect(c.tone).toBe("done");
    expect(c.target).toEqual({ kind: "ui", id: "export-go" });
    expect(says(c)).toContain("Practice Play (anonymous).pdf");
    expect(says(c)).toContain("nothing is saved");
    expect(cue("export-name", F()).back).toBe(true);
  });
});

test("every step of every lesson has something to say, and a done state it can reach", () => {
  const seen = new Set<string>();
  for (const l of LESSONS)
    for (const s of l.steps) {
      expect(seen.has(s.id)).toBe(false);
      seen.add(s.id);
      expect(s.help.length).toBeGreaterThan(30);
      const c = cue(s.id, F({ script: exchange }), F({ script: exchange }));
      expect(says(c).length).toBeGreaterThan(4);
      expect(["do", "fix", "done"]).toContain(c.tone);
    }
  expect(seen.size).toBe(34);
});
test("no cue grades the writer's words: other names and speeches count the same", () => {
  const theirs = S([["scene", "SCENE 1"], ["character", "Z"], ["dialogue", "…"], ["action"]]);
  expect(
    cue(
      "line",
      F({ script: theirs }),
      F({ script: S([["scene", "SCENE 1"], ["character", "Z"], ["dialogue"]]) }),
    ).tone,
  ).toBe("done");
});
