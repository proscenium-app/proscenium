// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The designer's promises that do not need a screen: its working copy round-
 * trips through the format file and validation, it reports problems at the
 * field they belong to, the sampler exercises everything a format decides,
 * and the preview's "moved" flags and page descriptions follow the engine.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import {
  REQUIRED_FORMAT_ELEMENTS,
  TIMES_NEW_ROMAN,
  builtinFormats,
  formatFileText,
  validateFormatSpec,
} from "../../format";
import { paginateDoc, paginateFrontMatter } from "../../layout";
import {
  besideOff,
  besideOn,
  changedParts,
  changeWords,
  checkDraft,
  copyName,
  draftFromSpec,
  draftToRaw,
  ELEMENT_LABELS,
  listInWords,
  numberedName,
  type FormatDraft,
} from "./draft";
import {
  describeFrontPage,
  describeMoves,
  describePage,
  lineKey,
  movedLines,
  previewScale,
} from "./preview";
import { formatSampler } from "./sampler";

const [DG, STAGE] = builtinFormats();

describe("the designer's working copy", () => {
  it("round-trips: draft → format file → validate → the same draft, for every built-in", () => {
    for (const spec of builtinFormats()) {
      const draft = draftFromSpec(spec);
      const checked = checkDraft(draft);
      expect(checked.errors.size).toBe(0);
      const file = formatFileText(checked.spec!);
      const reread = validateFormatSpec(JSON.parse(file));
      if (!reread.ok) throw new Error(reread.errors.join("\n"));
      expect(draftFromSpec(reread.spec)).toEqual(draft);
    }
  });

  it("accepts a value as it is being typed only once it is a number", () => {
    const draft = draftFromSpec(DG);
    for (const [typed, ok] of [
      ["2.", true],
      ["2.75", true],
      [".5", true],
      ["", false],
      ["two", false],
      ["2.5in", false],
    ] as const) {
      draft.elements.character.indentFromMargin = typed;
      const { spec, errors } = checkDraft(draft);
      expect(!!spec).toBe(ok);
      if (!ok) expect(errors.get("elements.character.indentFromMargin")).toBe("Enter a number.");
    }
  });

  it("reports validate.ts's own rules at the field, in plain words", () => {
    const draft = draftFromSpec(DG);
    draft.page.margins.left = "-1";
    draft.pagination.minDialogueLinesAfterBreak = "1.5";
    draft.header.right = "{page} of {pages}";
    draft.name = " ";
    const { spec, errors } = checkDraft(draft);
    expect(spec).toBeNull();
    expect(errors.get("page.margins.left")).toBe("Enter 0 or more.");
    expect(errors.get("pagination.minDialogueLinesAfterBreak")).toBe("Enter a whole number.");
    expect(errors.get("header.content.right")).toContain("{pages}");
    expect(errors.get("name")).toBe("Give the format a name.");
  });

  it("says when margins leave no room", () => {
    const draft = draftFromSpec(DG);
    draft.page.margins.left = "4.5";
    draft.page.margins.right = "4";
    expect(checkDraft(draft).errors.get("page.margins")).toBe(
      "The left and right margins leave no room for text.",
    );
  });

  it("keeps an unsaved draft valid without an id, and a full-width element full", () => {
    const draft = draftFromSpec(DG);
    draft.id = "";
    expect(checkDraft(draft).spec?.id).toBe("");
    expect(
      (draftToRaw(draft).elements as Record<string, { maxWidth: unknown }>).dialogue.maxWidth,
    ).toBe("full");
  });

  it("names what changed", () => {
    const before = draftFromSpec(DG);
    const after = structuredClone(before);
    after.page.margins.left = "1.25";
    after.elements.character.indentFromMargin = "3";
    after.header.center = "{title}";
    expect(changedParts(before, before)).toEqual([]);
    expect(listInWords(changedParts(before, after))).toBe("the margins, the header and Character");
  });

  it("names every printed element the way the element bar does", () => {
    const bar = readFileSync(new URL("../../editor/ElementBar.tsx", import.meta.url), "utf8");
    for (const key of REQUIRED_FORMAT_ELEMENTS) {
      expect(bar).toContain(`{ type: "${key}", label: "${ELEMENT_LABELS[key]}"`);
    }
  });
});

describe("the format sampler", () => {
  const { doc, meta } = formatSampler();

  it("holds every printed element, a dual pair and a title page", () => {
    const types = new Set(doc.content.map((b) => b.type));
    for (const key of REQUIRED_FORMAT_ELEMENTS) expect(types.has(key)).toBe(true);
    expect(doc.content.some((b) => b.type === "character" && b.attrs?.dual === true)).toBe(true);
    expect(
      doc.content.some((b) => b.type === "character" && typeof b.attrs?.extension === "string"),
    ).toBe(true);
    expect(meta.title).toBe("Hay Fever");
    expect(meta.author).toBe("Noël Coward");
  });

  it("is two acts, each with two scenes", () => {
    const heads = doc.content
      .filter((b) => b.type === "act" || b.type === "scene")
      .map((b) => (b.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join(""));
    expect(heads).toEqual(["ACT ONE", "SCENE 1", "SCENE 2", "ACT TWO", "SCENE 1", "SCENE 2"]);
  });

  it("lays out over several pages under every built-in", () => {
    for (const spec of builtinFormats()) {
      expect(paginateDoc(doc, spec, meta).pages.length).toBeGreaterThan(2);
    }
  });

  // Coward's speeches are short, so where one crosses a page depends on the
  // format. Under the house format the poem Sorel reads carries over onto
  // page 2, which opens on her (CONT'D). If a change to dg-modern moves it,
  // end the opening passage a speech earlier or later until one carries over.
  it("carries a speech over a page under the house format, with its (CONT'D)", () => {
    const { pages } = paginateDoc(doc, DG, meta);
    expect(pages.some((p) => /^SOREL\b/.test(p.breakBefore?.contd ?? ""))).toBe(true);
  });
});

describe("the preview", () => {
  const { doc, meta } = formatSampler();

  it("flags only the lines a change moved", () => {
    const before = { layout: paginateDoc(doc, DG, meta), spec: DG };
    expect(movedLines(before, before).lines.size).toBe(0);
    expect(movedLines(null, before).lines.size).toBe(0);

    // Centre the transition: those lines move, the dialogue does not.
    const spec = structuredClone(DG);
    spec.elements.transition = { ...spec.elements.transition, align: "center" };
    const after = { layout: paginateDoc(doc, spec, meta), spec };
    const moves = movedLines(before, after);
    expect(moves.elements).toEqual(["transition"]);
    const dialogue = after.layout.pages[0].lines.find((l) => l.type === "dialogue")!;
    expect(moves.lines.has(lineKey(dialogue, 1))).toBe(false);
    expect(describeMoves(moves, after.layout.pages.length, before.layout.pages.length)).toMatch(
      /^Transition moved\./,
    );
  });

  it("counts a margin change as moving the page", () => {
    const before = { layout: paginateDoc(doc, DG, meta), spec: DG };
    const spec = structuredClone(DG);
    spec.page.margins.left = 1.25;
    spec.page.margins.right = 1.25;
    const after = { layout: paginateDoc(doc, spec, meta), spec };
    expect(movedLines(before, after).lines.size).toBeGreaterThan(20);
  });

  it("describes a page by where its elements sit", () => {
    const layout = paginateDoc(doc, DG, meta);
    const second = layout.pages[1];
    const text = describePage(second, layout.pages.length, DG);
    expect(text).toMatch(new RegExp(`^Page 2 of ${layout.pages.length}\\.`));
    expect(text).toContain("Header right: 2.");
    // dg-modern's cue sits 2.5" into a 1.5" margin: 4 inches from the edge.
    if (second.lines.some((l) => l.type === "character" && l.kind === "text")) {
      expect(text).toContain("Character at 4 inches from the left edge");
    }
    const stage = paginateDoc(doc, STAGE, meta);
    expect(describePage(stage.pages[0], stage.pages.length, STAGE)).toContain(
      "Character at 4 inches from the left edge",
    );
  });
});

describe("a change to a built-in names its copy (docs/app/formatting/formats-and-layout.md#FMT-213)", () => {
  const changed = (change: (d: FormatDraft) => void) => {
    const draft = draftFromSpec(DG);
    change(draft);
    return draft;
  };

  it("names the copy for the face chosen", () => {
    const to = changed((d) => {
      d.type.family = TIMES_NEW_ROMAN.family;
    });
    expect(changeWords(draftFromSpec(DG), to)).toEqual(["Times New Roman"]);
    expect(copyName(draftFromSpec(DG), to)).toBe("Dramatists Guild — Modern, Times New Roman");
  });

  it("names it for any other change, in the designer's words", () => {
    const from = draftFromSpec(DG);
    const cases: [(d: FormatDraft) => void, string][] = [
      [(d) => void (d.page.size = "a4"), "A4"],
      [(d) => void (d.type.size = "11"), "11 pt"],
      [(d) => void (d.type.lineHeight = "1.5"), "Line Height 1.5"],
      [(d) => void (d.page.margins.left = " 1.25 "), "Left Margin 1.25 in"],
      [(d) => void (d.footer.center = "{page}"), "Own Footer"],
      [
        (d) => void (d.header.suppressOnFirstPage = !d.header.suppressOnFirstPage),
        from.header.suppressOnFirstPage
          ? "Header Shown on First Page"
          : "Header Hidden on First Page",
      ],
      [(d) => void (d.elements.character.indentFromMargin = "3"), "Character Indent 3 in"],
      [(d) => void (d.elements.transition.align = "center"), "Transition Centered"],
      [(d) => void (d.elements.dialogue.fontStyle = "italic"), "Dialogue Italic"],
      [(d) => void (d.elements.scene.spacingBefore = "1"), "Scene Space Before 1 Line"],
      [
        (d) => void (d.pagination.repeatCharacterOnSplit = !d.pagination.repeatCharacterOnSplit),
        from.pagination.repeatCharacterOnSplit
          ? "Name Not Repeated After a Break"
          : "Name Repeated After a Break",
      ],
      [(d) => void (d.dualDialogue.gutterIn = "0.5"), "Dual Dialogue Gap 0.5 in"],
    ];
    for (const [change, words] of cases) {
      expect(copyName(from, changed(change))).toBe(`Dramatists Guild — Modern, ${words}`);
    }
    // Two changes at once: both, in the designer's order.
    const both = changed((d) => {
      d.elements.character.indentFromMargin = "3";
      d.page.size = "a4";
    });
    expect(copyName(from, both)).toBe("Dramatists Guild — Modern, A4, Character Indent 3 in");
  });

  it("takes the name the writer typed, when the change is the name", () => {
    const to = changed((d) => {
      d.name = "  Festival House  ";
    });
    expect(copyName(draftFromSpec(DG), to)).toBe("Festival House");
  });

  it("numbers a name that is taken, as Settings does", () => {
    const name = "Dramatists Guild — Modern, Times New Roman";
    const taken = new Set([name]);
    expect(numberedName("Free", (n) => taken.has(n))).toBe("Free");
    expect(numberedName(name, (n) => taken.has(n))).toBe(`${name} 2`);
    taken.add(`${name} 2`);
    expect(numberedName(name, (n) => taken.has(n))).toBe(`${name} 3`);
    expect(numberedName(name, () => true)).toBeNull();
  });
});

describe("what theatres ask for, set in the designer (docs/app/formatting/formats-and-layout.md#FMT-219)", () => {
  const { doc, meta, frontMatter } = formatSampler();
  // A US Letter page at 96 CSS px to the inch.
  const letter = { widthPx: 816, heightPx: 1056 };
  const specOf = (draft: FormatDraft) => {
    const checked = checkDraft(draft);
    if (!checked.spec) throw new Error([...checked.errors.values()].join("\n"));
    return checked.spec;
  };

  it("fits a whole page in the pane, and two side by side when two fit at nearly that size", () => {
    // The designer at 1100 × 760: one whole page, bottom margin and footer in view.
    const narrow = previewScale("page", { width: 708, height: 544 }, letter);
    expect(narrow.two).toBe(false);
    expect(letter.heightPx * narrow.scale).toBeLessThanOrEqual(544 - 56);
    // At 1470 × 900: two whole pages, each inside the pane.
    const wide = previewScale("page", { width: 1040, height: 684 }, letter);
    expect(wide.two).toBe(true);
    expect(letter.widthPx * wide.scale * 2 + 28 * 3).toBeLessThanOrEqual(1040);
    expect(letter.heightPx * wide.scale).toBeLessThanOrEqual(684 - 56);
    // Fit Width: one page as wide as the pane, never past print size.
    expect(previewScale("width", { width: 708, height: 544 }, letter)).toEqual({
      scale: 0.79,
      two: false,
    });
    expect(previewScale("width", { width: 4000, height: 3000 }, letter).scale).toBe(1);
    expect(previewScale("page", { width: 4000, height: 3000 }, letter).scale).toBe(1);
  });

  it("wraps a direction in parentheses and starts each scene on a new page (docs/app/formatting/formats-and-layout.md#FMT-220)", () => {
    const draft = draftFromSpec(DG);
    draft.elements.action.parenWrap = true;
    draft.elements.scene.startsNewPage = true;
    const spec = specOf(draft);
    const pages = paginateDoc(doc, spec, meta).pages;
    const action = pages.flatMap((p) => p.lines).filter((l) => l.type === "action" && l.text);
    expect(action[0].text.startsWith("(")).toBe(true);
    // Each scene opens a page of its own.
    for (const page of pages) {
      const scene = page.lines.findIndex((l) => l.type === "scene" && l.text);
      if (scene < 0) continue;
      const before = page.lines.slice(0, scene).filter((l) => l.text && l.type !== "act");
      expect(before).toEqual([]);
    }
    expect(changeWords(draftFromSpec(DG), draft)).toEqual([
      "Scene on a New Page",
      "Action in Parentheses",
    ]);
  });

  it("puts each name beside its speech, followed by a colon, and back above it (docs/app/formatting/formats-and-layout.md#FMT-217)", () => {
    for (const from of builtinFormats().filter((s) => !s.elements.character.besideNext)) {
      const draft = draftFromSpec(from);
      const before = besideOn(draft);
      const spec = specOf(draft);
      const layout = paginateDoc(doc, spec, meta);
      const lines = layout.pages.flatMap((p) => p.lines.map((l) => ({ ...l, page: p.pageNumber })));
      const cue = lines.find((l) => l.type === "character" && l.text);
      expect(cue?.text.endsWith(":")).toBe(true);
      const speech = lines.find(
        (l) => l.type === "dialogue" && l.page === cue!.page && l.row === cue!.row,
      );
      expect(speech).toBeDefined();
      expect(speech!.xIn).toBeGreaterThan(cue!.xIn);
      expect(changeWords(draftFromSpec(from), draft)).toEqual(["Names Beside Speeches"]);
      // Off again: exactly the format it was.
      besideOff(draft, before);
      expect(draft).toEqual(draftFromSpec(from));
    }
  });

  it("sets the names over their speeches for a format that came with them beside", () => {
    const uk = builtinFormats().find((s) => s.id === "stage-uk")!;
    const draft = draftFromSpec(uk);
    besideOff(draft, null);
    const spec = specOf(draft);
    expect(spec.elements.character.besideNext).toBe(false);
    expect(spec.elements.character.suffix ?? "").toBe("");
    const pages = paginateDoc(doc, spec, meta).pages;
    for (const page of pages) {
      const cueRows = new Set(page.lines.filter((l) => l.type === "character").map((l) => l.row));
      expect(page.lines.some((l) => l.type === "dialogue" && cueRows.has(l.row))).toBe(false);
    }
    expect(changeWords(draftFromSpec(uk), draft)).toEqual(["Names Above Speeches"]);
  });

  it("lays out the title page the format asks for, and names its copy for it (docs/app/formatting/formats-and-layout.md#FMT-218)", () => {
    const draft = draftFromSpec(DG);
    const own = paginateFrontMatter(frontMatter, specOf(draft));
    expect(own[0].kind).toBe("title");
    expect(describeFrontPage(own[0], specOf(draft))).toBe(
      "Title page. Title a third of the way down. Contact details left-aligned.",
    );

    draft.frontMatter.titleTopFraction = 0.5;
    draft.frontMatter.contactAlign = "center";
    draft.frontMatter.titleFontStyle = "italic";
    const half = paginateFrontMatter(frontMatter, specOf(draft));
    const titleRow = (pages: typeof own) => pages[0].lines.find((l) => l.text.trim())!.row;
    expect(titleRow(half)).toBeGreaterThan(titleRow(own));
    expect(describeFrontPage(half[0], specOf(draft))).toBe(
      "Title page. Title halfway down. Contact details centered.",
    );
    expect(changeWords(draftFromSpec(DG), draft)).toEqual([
      "Title Halfway Down",
      "Title Italic",
      "Contact Details Centered",
    ]);

    // Top of page 1: no sheet of its own, and page 1 opens with the title.
    draft.frontMatter.placement = "inline";
    const inline = specOf(draft);
    expect(paginateFrontMatter(frontMatter, inline)).toEqual([]);
    expect(paginateDoc(doc, inline, meta).pages[0].intro?.length).toBeGreaterThan(0);
    expect(changeWords(draftFromSpec(DG), draft)[0]).toBe("Title on Page 1");

    // What the designer sets survives the format file.
    const reread = validateFormatSpec(JSON.parse(formatFileText(inline)));
    if (!reread.ok) throw new Error(reread.errors.join("\n"));
    expect(draftFromSpec(reread.spec).frontMatter).toEqual(draft.frontMatter);
  });
});
