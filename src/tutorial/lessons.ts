// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The course (docs/app/preferences-and-help/tutorials.md#TUT-D5, docs/app/preferences-and-help/tutorials.md#TUT-10): eight lessons that write ONE practice
 * play, in this order. Each lesson begins where the one before it left that
 * play, so the list is a sequence and not a menu of separate exercises. A
 * lesson opened out of order is still whole: the controller supplies what
 * the earlier lessons would have left there, in the same play, and never by
 * removing anything the writer wrote.
 *
 * Nothing here says what to show or when a step is done. That is coach.ts,
 * which reads the actual state of the play and the window.
 */
export type Task =
  | "speaker"
  | "line"
  | "speaker-two"
  | "reply"
  | "saved"
  | "emphasis"
  | "line-break"
  | "page-break"
  | "format"
  | "board"
  | "scene"
  | "summary"
  | "move-scene"
  | "outline"
  | "cast"
  | "characters-page"
  | "add-character"
  | "opening-notes"
  | "document"
  | "note"
  | "tags"
  | "rename"
  | "export"
  | "export-range"
  | "export-opening"
  | "export-preview"
  | "theatre-format"
  | "format-editor"
  | "format-copy"
  | "title-author"
  | "anonymous"
  | "anonymous-check"
  | "export-type"
  | "export-name";
/** Where a step happens: a view of the play, a document, the Export screen or the format editor. */
export type Area = "script" | "corkboard" | "outliner" | "cast" | "document" | "export" | "format";
/**
 * The lessons' stable ids, in course order. Usage counts name a lesson and a
 * step only by these and by `Task` (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-95),
 * so a test holds both lists to the service's (services/edge/events.json).
 */
export const LESSON_IDS = [
  "first-exchange",
  "format",
  "scene-cards",
  "characters",
  "files",
  "export",
  "submission-format",
  "send-out",
] as const;
export type LessonId = (typeof LESSON_IDS)[number];

export interface Step {
  id: Task;
  title: string;
  /** More Help: the longer explanation, shown in the card only when asked for. */
  help: string;
  area: Area;
  /** An observe step: its result is there to be seen, so the writer moves on with Next or Finish. */
  look?: boolean;
  /** How long a result must hold, unchanged, before the guide moves on (ms). */
  settle?: number;
  /** The result may still be growing (a speech being typed): wait for a pause in the typing. */
  idle?: boolean;
  /** Later steps build on this result, so Skip performs it rather than leaving a hole. */
  carries?: boolean;
}
export interface Lesson {
  id: LessonId;
  revision: number;
  title: string;
  outcome: string;
  minutes: number;
  steps: Step[];
  /** A lesson that works on a speech needs one; opened first, it gets the bundled exchange. */
  needsExchange?: boolean;
  /** A lesson that sends a copy out without the writer's name needs a name on the title page. */
  needsAuthor?: boolean;
}

/** The format most theatres in the United States ask a submission to be in. */
export const SUBMISSION_FORMAT = "dg-modern";

/**
 * The practice play every lesson writes, as it is before the first lesson. Its
 * title page says where the suggested lines come from.
 */
export const COURSE_SEED =
  "Title: Practice Play\nSource: Lines from Hay Fever, by Noël Coward\n\n## SCENE 1\n\n";
/**
 * Bundled teaching text: what the first lesson suggests, and what a later
 * lesson supplies when opened first. The exchange is the opening of Noël
 * Coward's Hay Fever (1925, public domain in the United States), in his words
 * and his order: Sorel's speech is split at its two sentences, so the Line
 * Break step continues it with the second. The rest is the play's own: Judith,
 * its lead; its setting as he wrote it; the barometer Sorel says her mother
 * tapped that morning.
 */
export const EXAMPLE = {
  first: "SOREL",
  line: "I wish she hadn't sent me the beastly book.",
  second: "SIMON",
  reply: "The binding's very dashing.",
  more: "I must say something nice about it.",
  summary: "The guests arrive for the weekend.",
  /** Show Me's line on the printed Characters page. */
  castNote: "The Blisses, and the guests they asked for the weekend.",
  character: "JUDITH",
  notes: "The hall of the Blisses' house at Cookham, in June.",
  note: "Keep the barometer where Judith can tap it.",
  tag: "rehearsal",
  name: "Rehearsal Notes",
  /** The left margin, in inches, a theatre asking for one-inch margins all round means. */
  margin: "1",
  /**
   * The practice play's byline when the writer types none: David Bliss, the
   * novelist of Hay Fever, so the play's own people sign it.
   */
  author: "David Bliss",
} as const;

const step = (
  id: Task,
  title: string,
  area: Area,
  help: string,
  extra: Partial<Step> = {},
): Step => ({ id, title, area, help, ...extra });

export const LESSONS: Lesson[] = [
  {
    id: "first-exchange",
    revision: 2,
    minutes: 3,
    title: "Write Your First Exchange",
    outcome: "Name two speakers and give each a line. The page formats as you write.",
    steps: [
      step(
        "speaker",
        "Name the speaker",
        "script",
        "A name typed in capitals becomes a character cue when you press Return, and the next line is ready for their words. You can also choose Character from the line-type menu above the page first. Any name works.",
        { carries: true },
      ),
      step(
        "line",
        "Give them a line",
        "script",
        "Type what they say. The words wrap at the edge of the page by themselves; Return finishes the speech and starts the next line.",
        { carries: true },
      ),
      step(
        "speaker-two",
        "Choose the next speaker",
        "script",
        "The line-type menu above the page shows what the current line is. Choose Character there, or press Tab on the empty line for the same list.",
        { carries: true },
      ),
      step(
        "reply",
        "Write the reply",
        "script",
        "Any words count. You don't need to press Return at the end.",
        { idle: true, settle: 1600 },
      ),
      step(
        "saved",
        "See that it's saved",
        "script",
        "Proscenium saves as you write. This says Saved once your words have reached the file. If a save needs attention, its warning stays until it is resolved.",
        { look: true },
      ),
    ],
  },
  {
    id: "format",
    revision: 2,
    minutes: 3,
    needsExchange: true,
    title: "Format the Script",
    outcome:
      "Emphasize words, keep a speech going on a new line, start a new page and try another format.",
    steps: [
      step(
        "emphasis",
        "Emphasize a phrase",
        "script",
        "Drag across the words, or hold Shift and use the arrow keys. Bold, Italic and Underline are also ⌘B, ⌘I and ⌘U. A character's name is styled by the format, not by hand.",
      ),
      step(
        "line-break",
        "Stay in the same speech",
        "script",
        "Line Break moves down a line inside the same speech. Return would start a new part of the script instead. Shift–Return is the shortcut.",
      ),
      step(
        "page-break",
        "Start a new page",
        "script",
        "A page break makes what follows start on a fresh page. It goes after the line the cursor is in. ⌘Return is the shortcut.",
      ),
      step(
        "format",
        "Choose a format",
        "script",
        "A format decides how the page is laid out and printed. Changing it keeps every word. All Formats in the same menu has the rest.",
      ),
    ],
  },
  {
    id: "scene-cards",
    revision: 2,
    minutes: 3,
    title: "Arrange Scenes on the Board",
    outcome:
      "Add a scene, describe it and change the order, then see the same scenes as an outline.",
    steps: [
      step(
        "board",
        "Open the Board",
        "corkboard",
        "Each card on the Board is one scene of the script, in the script's order.",
      ),
      step(
        "scene",
        "Add a scene",
        "corkboard",
        "New Scene adds a scene heading to the end of the script and a card for it here.",
        { carries: true },
      ),
      step(
        "summary",
        "Describe a scene",
        "corkboard",
        "A summary says what happens. It is for you and is not printed. Notes on the card hold anything else you want to remember about it.",
      ),
      step(
        "move-scene",
        "Change the order",
        "corkboard",
        "Moving a card moves that scene's words in the script too. The arrows work from the keyboard; the card can also be dragged.",
      ),
      step(
        "outline",
        "Compare the Outline",
        "outliner",
        "The Outline lists the same scenes in the same order, with room for summaries and notes.",
      ),
    ],
  },
  {
    id: "characters",
    revision: 4,
    minutes: 3,
    needsExchange: true,
    title: "Pages Before the Script",
    outcome:
      "Put someone on the Characters page from Cast, add another where the page prints, and add a page of your own.",
    steps: [
      step(
        "cast",
        "Open Cast",
        "cast",
        "Cast is the company: who speaks, where, and which page of the play names them.",
      ),
      step(
        "characters-page",
        "Put someone on the Characters page",
        "cast",
        "Add to Characters Page writes a name on the page that lists the cast, and makes that page if the play has none. Leave Off stops Cast from asking about someone again.",
      ),
      step(
        "add-character",
        "Add a character on the page",
        "script",
        "In page view the play's front matter stands above Act One. Click the Characters page and type: what you write there is what prints, and Cast reads it.",
      ),
      step(
        "opening-notes",
        "Add a page",
        "script",
        "Add Page… starts a page before the script or after it: a setting, a note on the text, a dedication. It lands where such a page usually goes, and from then on it is yours.",
      ),
    ],
  },
  {
    id: "files",
    revision: 2,
    minutes: 3,
    title: "Organize Files and Tags",
    outcome: "Add a document to the play, write in it, tag it and name it.",
    steps: [
      step(
        "document",
        "Create a document",
        "document",
        "The list on the left is the Binder: the script, notes and folders. A new document opens beside the script, ready for words.",
        { carries: true },
      ),
      step(
        "note",
        "Write a note",
        "document",
        "A document is prose, separate from the script. It saves as you type and has its own headings and emphasis.",
      ),
      step(
        "tags",
        "Add a tag",
        "document",
        "Tags are your own labels. Remove one with the × that appears while you edit tags.",
      ),
      step(
        "rename",
        "Name the document",
        "document",
        "The name above the page is the file's name. Renaming keeps its words and tags. The Binder's row menu can rename it too.",
      ),
    ],
  },
  {
    id: "export",
    revision: 2,
    minutes: 3,
    needsExchange: true,
    title: "Prepare a PDF or Print",
    outcome:
      "Choose pages and opening sheets, then look at the real preview. Saving or printing is up to you.",
    steps: [
      step(
        "export",
        "Open the preview",
        "export",
        "Opening the preview makes no file and prints nothing.",
      ),
      step(
        "export-range",
        "Choose the pages",
        "export",
        "Page numbers count script pages, not the opening sheets. A range such as 1–2 works too.",
      ),
      step(
        "export-opening",
        "Choose opening sheets",
        "export",
        "The title page and the Characters page are chosen apart from the script pages. The preview follows.",
      ),
      step(
        "export-preview",
        "Review the result",
        "export",
        "Export PDF… opens the Mac's Save window and Print… its Print window; Cancel in either comes back here. Neither happens unless you choose it.",
        { look: true },
      ),
    ],
  },
  {
    id: "submission-format",
    revision: 1,
    minutes: 3,
    title: "Set the Format a Theatre Asks For",
    outcome:
      "Put the play in the format a theatre asks for, change what its guidelines name, and put your name on the title page.",
    steps: [
      step(
        "theatre-format",
        "Choose a submission format",
        "script",
        "Dramatists Guild — Modern is the layout most theatres in the United States ask for, in Courier; Dramatists Guild — Modern (Times New Roman) is the same layout for a theatre that names Times New Roman. Samuel French / Concord is a publisher's manuscript, and UK / International is for theatres in Britain. Changing the format keeps every word.",
      ),
      step(
        "format-editor",
        "Open the format editor",
        "format",
        "The format editor shows every setting of the play's format, with its pages beside them. File has Edit Script Format… too.",
      ),
      step(
        "format-copy",
        "Change what the theatre names",
        "format",
        "Dramatists Guild — Modern leaves 1½ inches on the left, for binding; a theatre's guidelines may name a face, a size or other margins instead. A built-in format never changes, so a change to one makes your own copy, named for the change, and this play uses it. The copy stays in Settings › Formats for any play; Undo on the message takes it back.",
      ),
      step(
        "title-author",
        "Put your name on the title page",
        "script",
        "The title page prints the title, your name and how to reach you. Click a field on it and type; what you leave there is the play's own. Done closes the page.",
      ),
    ],
  },
  {
    id: "send-out",
    revision: 1,
    minutes: 3,
    needsExchange: true,
    needsAuthor: true,
    title: "Send a Play Out",
    outcome:
      "Make an anonymous copy for a blind submission, check what it leaves out, and choose PDF or .docx. Saving it is up to you.",
    steps: [
      step(
        "anonymous",
        "Make an anonymous copy",
        "export",
        "Many festivals and contests read a play without its writer's name. An anonymous copy is a choice made as you export: the play keeps your name, and the next copy carries it again.",
      ),
      step(
        "anonymous-check",
        "Check what it leaves out",
        "export",
        "The copy leaves your name and contact details off the title page, out of headers and footers, and out of the file's properties. Words you typed into the play can still name you, so this line says where they are.",
        { look: true },
      ),
      step(
        "export-type",
        "Choose PDF or .docx",
        "export",
        "A PDF prints exactly as the preview shows. A .docx opens in a word processor, which sets its own page breaks. Send what the theatre's guidelines ask for.",
        { look: true },
      ),
      step(
        "export-name",
        "Name the file",
        "export",
        "The Save window suggests the play's name, with what the copy is in brackets. A theatre that names the file it wants gets that name. Cancel comes back here, and nothing is saved unless you choose it.",
        { look: true },
      ),
    ],
  },
];

export const lessonById = (id: string | undefined) => LESSONS.find((l) => l.id === id) ?? null;
/** The lesson after this one in the course, if any. */
export const nextLesson = (id: string) =>
  LESSONS[LESSONS.findIndex((l) => l.id === id) + 1] ?? null;
