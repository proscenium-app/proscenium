# Document import

[Bringing work in](README.md) › Document import

Import converts a source into a new play after review. The requirements below cover supported sources, recognition, fidelity and failure handling.

[Supported sources](#IMPT-D3) · [Choose](#IMPT-D5) · [Review](#IMPT-D6) · [Preserve content](#IMPT-D7) · [Create or cancel](#IMPT-D8)

## Requirements

<a id="IMPT-D100"></a>

**IMPT-1 — Withdrawn 2026-09-25.** Replaced by [IMPT-93](#IMPT-93): an import can now add to the open play as well as make a new one. The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#IMPT-1).

<a id="IMPT-93"></a>

**IMPT-93** Import reads local source files, presents a correctable interpretation, and only on confirmation creates something new: a play, from the Plays screen, or a script or binder document in the open play ([IMPT-95](#IMPT-95)).

<a id="IMPT-D1"></a>

### The experience

<a id="IMPT-2"></a>

**IMPT-2** **Bring an existing draft into Proscenium, see how it was understood, correct
its structure, and start writing without risking the original.**

<a id="IMPT-3"></a>

**IMPT-3** The writer is at their usual desk, often in an evening session. They have a
draft from another app and want to know whether their words arrived intact.
Use the current light or dark preference, paper-and-ink surfaces, the user's
accent, familiar controls and script typography. No new visual theme.

<a id="IMPT-4"></a>

**IMPT-4** The main anxiety is missing or misclassified writing, not which converter to
choose. Lead with the draft, show the reading, explain limitations where they
matter. A writer should never have to understand XML, ZIP containers or
Fountain syntax to fix an import.

<a id="IMPT-D101"></a>

#### Non-negotiable promises

- <a id="IMPT-5"></a> **IMPT-5** The chosen source is read only. Its bytes are copied into the new play.
- **IMPT-6 — Withdrawn 2026-09-25.** Replaced by [IMPT-94](#IMPT-94), which names the commands that add to a play ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-6)).
- <a id="IMPT-94"></a> **IMPT-94** Nothing is written until **Create New Play**, or **Add Script** or **Add Document** in a play.
- **IMPT-7 — Withdrawn 2026-09-25.** Replaced by [IMPT-101](#IMPT-101): an import may now add to the open play ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-7)).
- <a id="IMPT-101"></a> **IMPT-101** An import creates something new: a separate play, or a new script or
  document in the open play. It never appends to or replaces an existing script
  or document, and never overwrites a file.
- <a id="IMPT-8"></a> **IMPT-8** Reading is deterministic, local and cancellable. No accounts or AI.
- <a id="IMPT-9"></a> **IMPT-9** Recognized source elements, inferred elements and manual choices are
  distinguishable. Unrecognized elements retain their text.
- <a id="IMPT-10"></a> **IMPT-10** Conversion fidelity is explained before committing. Formatting that the
  source app alone understands remains available in the source copy.
- <a id="IMPT-11"></a> **IMPT-11** A filename extension is not proof that its content can be read.

<a id="IMPT-D2"></a>

### Source export guidance

<a id="IMPT-12"></a>

**IMPT-12** Final Draft's documented import flow treats external word-processor formatting
as information that may need correction. Its supported PDF import is explicitly
for text-based files. Borrow the script-element vocabulary; improve the moment
before committing by showing a correctable reading.
[Final Draft import guidance](https://kb.finaldraft.com/hc/en-us/articles/15575344441620-Importing-a-script-from-another-program-such-as-Word),
[PDF support](https://kb.finaldraft.com/hc/en-us/articles/15573804499604-Can-Final-Draft-import-a-PDF).

<a id="IMPT-13"></a>

**IMPT-13** WriterDuet lets writers choose documents and their order when exporting. It
exports FDX, Fountain, Word and RTF, as well as its own WDZ project. Recommend
FDX or Fountain here because those name script elements. A WDZ project is not
equivalent to a single script and must not be treated as an arbitrary ZIP of
text. [WriterDuet export documentation](https://www.writerduet.com/article/261-export-a-document).

<a id="IMPT-14"></a>

**IMPT-14** Scrivener distinguishes compiling the manuscript from exporting individual
Binder documents. Preserve that distinction in the instructions: Compile for
one assembled draft; Export Files for an individual document. Its manuscript
order is meaningful. Do not promise to migrate the entire Binder through a
compiled export. [Scrivener Compile basics](https://www.literatureandlatte.com/blog/compiling-your-scrivener-project-the-basics).

**IMPT-15 — Withdrawn 2026-09-24.** Replaced by [IMPT-91](#IMPT-91): a `.pages`
document now imports directly, so Pages' Word export is the route for the
documents the reader refuses rather than the way in. The original wording is
kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#IMPT-15).

<a id="IMPT-D3"></a>

### Support matrix

<a id="IMPT-16"></a>

**IMPT-16** “Direct” means the selected file can reach a review without another app.
“Export first” is a supported migration route, not native format support.

| Source | Route in this implementation | Fidelity / boundary | Requirement |
| --- | --- | --- | --- |
| Word `.docx` | Direct | Paragraph order, named styles, basic bold/italic/underline, tabs, line breaks, body text and available text boxes. Where each paragraph sits, [IMPT-108](#IMPT-108). | <a id="IMPT-17"></a>IMPT-17 |
| Google Docs | Download Microsoft Word, then import | `.gdoc` is a pointer, not document content. No Google sign-in. The download reads as Word does, [IMPT-111](#IMPT-111). | <a id="IMPT-18"></a>IMPT-18 |
| Pages `.pages`, single file or package | Direct | Paragraph order, named styles, bold/italic/underline, tabs, line breaks, table text, text boxes, visible captions and footnotes. Page layout, headers and footers, images, comments and list numbering stay in the original. Password-protected, tracked-change and Pages ’09 documents: File → Export To → Word. | [IMPT-87](#IMPT-87), [IMPT-88](#IMPT-88) |
| OpenDocument `.odt` | Direct | Paragraphs, style inheritance and supported inline emphasis. Tables are read cell by cell, in row order. Where each paragraph sits, table cells, comments and tracked changes, [IMPT-112](#IMPT-112). | <a id="IMPT-20"></a>IMPT-20 |
| Rich Text `.rtf` | Direct | Text, basic styles and emphasis, Unicode escapes and supported Windows code pages. Tables are read cell by cell, in row order, as from Word; a section break ends its paragraph. Alignment, indents and page breaks, [IMPT-108](#IMPT-108); dual dialogue, comments and tracked changes, [IMPT-113](#IMPT-113). | <a id="IMPT-21"></a>IMPT-21 |
| Text `.txt` | Direct | UTF-8 or BOM-marked UTF-16. Line types are inferred and reviewable; a form feed is a page break ([IMPT-108](#IMPT-108)). | <a id="IMPT-22"></a>IMPT-22 |
| Markdown `.md` | Direct | Text and compatible inline emphasis. This is a script import, not a rich document or website migration. | <a id="IMPT-23"></a>IMPT-23 |
| Fountain `.fountain`, `.spmd` | Direct | Existing parser; unchanged imports retain source text without reserialization. | <a id="IMPT-24"></a>IMPT-24 |
| Final Draft `.fdx` | Direct | Named script elements, basic emphasis, lyrics, dual-dialogue cue flag. Unknown types remain stage directions and are flagged. | <a id="IMPT-25"></a>IMPT-25 |
| WriterDuet / WriterSolo | Export FDX or Fountain; Word/RTF also accepted | Select the wanted documents in export order. Native `.wdz` / `.wdx` projects are not parsed. | <a id="IMPT-26"></a>IMPT-26 |
| Scrivener | Compile FDX/Fountain/Word/RTF, or Export Files | Imports the exported draft. Native `.scriv` / `.scrivx` Binder migration is not implemented. | <a id="IMPT-27"></a>IMPT-27 |
| Legacy Word `.doc` | Save As `.docx` | No platform-dependent Word automation. | <a id="IMPT-28"></a>IMPT-28 |
| PDF, scans, ZIP archives | Specific guidance | No PDF text extraction, OCR or general archive import in this release. | <a id="IMPT-29"></a>IMPT-29 |

**IMPT-19 — Withdrawn 2026-09-24.** It made Pages an export-first route and
said native `.pages` packages are not parsed. Replaced by [IMPT-87](#IMPT-87) and
[IMPT-88](#IMPT-88); the original row is kept in
[withdrawn requirements](../../engineering/withdrawn-requirements.md#IMPT-19).

<a id="IMPT-30"></a>

**IMPT-30** Password-protected, malformed, empty and oversized inputs fail before creation.
The picker includes guided formats so writers can select what they have and
receive useful instructions, instead of wondering why their file is greyed out.

<a id="IMPT-D12"></a>

### Pages documents

<a id="IMPT-87"></a>

**IMPT-87** A `.pages` document saved by Pages 5 or later (2013 onward) imports
directly, with no Pages installation, automation or network. Both of its forms
are accepted, chosen, dropped or opened from Finder: the single file Pages saves
by default, and the package folder. A package reaches the reader zipped whole
with its folder at the root. The web view hands a chosen or dropped package over
that way as `Name.pages.zip`, Finder's Compress makes the same file, and a
package opened from Finder is zipped the same way before reading. A
`Name.pages.zip` is read as that document, and the play is named `Name`.

<a id="IMPT-88"></a>

**IMPT-88** What carries across from a Pages document, and where it lands:

- The body text in order, split into paragraphs at paragraph, section, page and
  column breaks, with its line breaks and tabs.
- Each paragraph's named style, which is the reading's source style. A one-off
  change made in the document reads as the named style it varies, and a
  paragraph the document gives no style keeps the one before it. Named script
  styles become their elements ([IMPT-60](#IMPT-60)); any other style, Body
  among them, is read from the text and marked for review ([IMPT-61](#IMPT-61),
  [IMPT-62](#IMPT-62)).
- Bold, italic and underline, from the character style over the paragraph
  style, each followed through the styles it is based on.
- Tables anchored in the text, cell by cell in row order, for text and styled-text
  cells. A number, date, duration or formula result is counted in a notice and
  left in the original, not guessed at.
- Text boxes anchored in the text, after their paragraph. Text boxes and tables
  placed on the page follow the body under “Text boxes from the original
  document”. Linked text boxes are read once. An object's visible title and
  caption go with it.
- Footnotes, after that, under “Footnotes from the original document”.

Page layout, fonts, sizes and colours, list bullets and numbering, headers and
footers, images, charts, comments, a table of contents (Pages builds it from the
headings, which are imported), page templates (designs a page can be added from,
not pages), hidden captions and image descriptions stay in the original. The
review's notices name what the document holds of these.

<a id="IMPT-89"></a>

**IMPT-89** A package opened from Finder is read within the one-document bound:
16 MiB for the whole package, at most 4,096 files and 16 folder levels, and no
link inside it is followed. The play keeps it as `Originals/Name.pages.zip`,
which opens back into the package. A single-file document is kept as it is
([IMPT-71](#IMPT-71)).

<a id="IMPT-90"></a>

**IMPT-90** These Pages documents are refused before creation, each with a
plain reason and File › Export To › Word as the next step ([IMPT-30](#IMPT-30),
[IMPT-46](#IMPT-46)): a password-protected document, recognized by the password
verifier a package carries or by a part no ZIP method can read; a document with
tracked changes, whose current text cannot be told from deleted text until they
are resolved; one saved by Pages ’09 or earlier; an archive holding no Pages
document, or more than one; and a damaged one. Reading is bounded before it
allocates: 64 MiB decompressed across the document, the ZIP bounds of
[IMPT-80](#IMPT-80) for the file and for a package's inner `Index.zip`, and
250,000 objects.

<a id="IMPT-91"></a>

**IMPT-91** Choosing a file names Pages among the direct formats, and the Pages
guide says to choose the `.pages` document itself. The guide names Pages' Word
export, File › Export To › Word, as the route for a document the reader refuses,
and each refusal in [IMPT-90](#IMPT-90) repeats it.
[Apple's Pages export guide](https://support.apple.com/en-gb/guide/pages/tance1161f26/mac).

<a id="IMPT-92"></a>

**IMPT-92** Pages acceptance coverage: a real Pages document with a permissive
licence, committed as a fixture, read for its text, table and placed text box;
the package forms of [IMPT-87](#IMPT-87), including one opened from Finder;
named styles, their variations, styles carried forward and emphasis; breaks and
anchored objects; a table in the current cell layout; every refusal of
[IMPT-90](#IMPT-90); the package bound and link handling of [IMPT-89](#IMPT-89);
and smoke through the picker for both forms and through Finder for a package.
A wider fidelity claim waits for real documents compared with Pages' own reading
of them ([IMPT-86](#IMPT-86)).

<a id="IMPT-D4"></a>

### Entry points and destination

<a id="IMPT-31"></a>

**IMPT-31** One review flow owns all entry points:

1. <a id="IMPT-32"></a> **IMPT-32** **Import a Draft…** is visible beside New Play on the Plays screen and in
   the New Play menu.
2. <a id="IMPT-33"></a> **IMPT-33** **File → Import a Draft…**, with ⌘⇧I, works from a play or the Plays screen.
3. <a id="IMPT-34"></a> **IMPT-34** Dropping files on the Plays screen opens review, never immediate creation.
4. <a id="IMPT-35"></a> **IMPT-35** Opening a supported loose document with Proscenium opens the same review.

<a id="IMPT-36"></a>

**IMPT-36** A file already inside a play opens that play through the existing Finder
router. In particular, opening a kept original never creates another play.
An existing Fountain script still opens in its own play.

**IMPT-37 — Withdrawn 2026-09-25.** Replaced by [IMPT-96](#IMPT-96), which adds the open play as a destination ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-37)).

<a id="IMPT-96"></a>

**IMPT-96** The destination is displayed in review. From the Plays screen, and for a file
opened from Finder, it is the current Plays folder. Choosing that folder remains
the existing onboarding/Settings action, import does not quietly switch it, and a
Finder request waits until a Plays folder exists. Imported inside a play, the
destination is that play.

<a id="IMPT-38"></a>

**IMPT-38** The review uses a wide, temporary document sheet, like Export. One sheet serves imports from both Plays and an open play without implying a persistent import draft. The sheet keeps the current
writing mounted, owns focus during this transaction and can be cancelled.

<a id="IMPT-D13"></a>

### Importing into an open play

<a id="IMPT-95"></a>

**IMPT-95** Import follows where the writer is. On the Plays screen, and for a file opened
from Finder, it makes a new play. Inside a play, **File → Import a Draft…** (⌘⇧I),
**Import…** in the binder's New menu, and files dropped on the binder add to
that play instead: the draft becomes a new script or a binder document there,
reviewed first in the same sheet. Import… goes where New would: into the folder
chosen or right-clicked, or beside the file chosen, in its folder. A drop goes
into the folder it lands on, or the folder of the file it lands on; one on the
binder's open space goes to the play itself. The review names the folder.

<a id="IMPT-98"></a>

**IMPT-98** Adding to a play writes in the scaffold's order ([IMPT-71](#IMPT-71)): the source
under the play's `Originals/` first, then the new script or document at the end
of the folder it was imported into, and the binder last. With no folder named, a
script goes at the play's root and a document in its Notes folder. Every file is created,
never written over; a name already taken gets the next free one (`Tide 2.md`).
Notes and Originals are added to the binder if the play has none yet. A failure
before the binder write leaves at most files the binder does not list yet, which
the next reconcile files where they lie; the review stays open and says what
happened. After success the new script or document opens on its page, and the
announcement says the original is in Originals.

<a id="IMPT-100"></a>

**IMPT-100** A binder document is written as Markdown by the prose editor's own serializer
([WORK-51](../organizing/workspace-model.md#WORK-51)). Headings come from the
source's styles: Title is a first-level heading, Heading or Heading 1 the second,
and so on down; a script's own act and scene headings, and the sections the
readers append (text boxes, footnotes, comments), are headings too. Every other
paragraph is a paragraph. Bold and italic carry. Markdown has no underline, so
underlined words keep their text and lose the line, and the review says so when
the draft has any. Line breaks stay; a tab becomes a space. In a document's
review the summary counts headings, and the element filter, reading choice and
element corrections of the script review ([IMPT-51](#IMPT-51),
[IMPT-53](#IMPT-53), [IMPT-57](#IMPT-57)) give way to how each paragraph will
read, Heading or Paragraph. A new play and a new script keep the script review.

<a id="IMPT-103"></a>

**IMPT-103** Acceptance coverage for importing into a play: the binder operation's order,
Notes and Originals made when missing, unique names beside existing files, a
refused play-file write leaving no row that names nothing, and a zipped Pages
package keeping both extensions; the document conversion's headings, emphasis,
escaping and read-back; the Add as default for a styled script, a Fountain file,
notes and an unstyled two-hander; importing into a named folder; and smoke through
the binder's New menu, the menu command, a folder's own menu (by keyboard) and a
file dropped on a folder, adding a script and documents to an open play.

<a id="IMPT-D5"></a>

### Screen one: choose a draft

**IMPT-39 — Withdrawn 2026-09-25.** Replaced by [IMPT-102](#IMPT-102), which gives the subtitle for an import into a play ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-39)).

<a id="IMPT-102"></a>

**IMPT-102** Heading: **Import a Draft**. Subtitle: **Review your draft before creating a
play.**, or in a play, **Review your draft before adding it to** the play's name.

**IMPT-40 — Withdrawn 2026-12-05.** Replaced by [IMPT-114](#IMPT-114): the opening screen read as cluttered, a dashed box and four notes around one action ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-40)).

**IMPT-41 — Withdrawn 2026-12-05.** Replaced by [IMPT-115](#IMPT-115), the source guide as one line and its steps ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-41)).

<a id="IMPT-114"></a>

**IMPT-114** The opening screen has one action. A field surface, where a draft
is dropped, says **Drop drafts here, or** and holds **Choose Files…**, the one
primary button, with one line under it naming the direct formats in everyday
language and saying that each file becomes its own play; several are reviewed
in sequence. Nothing else stands in it: no dashed outline, no second note
about several drafts. The sheet's foot says in one line that a draft is read on
the device and the original stays as it is.

<a id="IMPT-115"></a>

**IMPT-115** Under the drop area, **From another app** and a Source App popup
stand on one line, and that app's recommended export and steps follow in the
secondary voice, for that app alone. Pages is initially shown. Choosing an app
changes the help, never how a file is parsed. The writer never has to select an
app before selecting a readable file. The opening sheet is 720px wide, stands
centred in the window and fits it without scrolling; the paragraph review
expands to 1060px, both constrained by the window. Body copy uses the shared
13px UI scale.

<a id="IMPT-42"></a>

**IMPT-42** States:

| State | What the writer sees / can do | Requirement |
| --- | --- | --- |
| Ready | Choose files, drop files, read source-app instructions, Cancel. | <a id="IMPT-43"></a>IMPT-43 |
| Reading | Filename, explanation of current work, Cancel. No invented percent. | <a id="IMPT-44"></a>IMPT-44 |
| Export required | Filename and app-specific export instructions; Choose Files remains available. | <a id="IMPT-45"></a>IMPT-45 |
| Unreadable | Plain-language reason and a next action. No stack trace or partial script. | <a id="IMPT-46"></a>IMPT-46 |
| Too many files | Ask for at most 20. Never silently discard extra selections. | <a id="IMPT-47"></a>IMPT-47 |

<a id="IMPT-D6"></a>

### Screen two: review the reading

<a id="IMPT-48"></a>

**IMPT-48** Hierarchy from top to bottom:

1. <a id="IMPT-49"></a> **IMPT-49** **Review Your Draft**, with source filename and detected format.
2. **IMPT-50 — Withdrawn 2026-09-25.** Replaced by [IMPT-97](#IMPT-97) ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-50)).
   <a id="IMPT-97"></a> **IMPT-97** An editable name: **New play name**, or in a play **New script name** or
   **Document name**. Beside it, the Plays folder; in a play, the play's name and
   **Add as** (**New Script** or **Binder Document**). **Choose Different Files…**.
   Add as starts at New Script when the source names script elements (a Fountain
   or `.fdx` file, or a paragraph styled Character, Dialogue or Scene Heading), or
   when cues read from the text appear at least three times and dialogue makes up
   a quarter of the paragraphs; otherwise at Binder Document. The writer can
   change it before adding.
3. <a id="IMPT-51"></a> **IMPT-51** A compact sentence-like summary: paragraphs, scene headings, distinct
   character cues, inferred/unrecognized count. These are interpretation counts,
   not proof that every part of the source was imported.
4. <a id="IMPT-52"></a> **IMPT-52** **What carries across**, expandable, with conversion notices. Keep it in the
   reading path, before the preview and commit button.
5. <a id="IMPT-53"></a> **IMPT-53** Find text; **Inferred or Unrecognized Only**; an unstyled-text reading choice.
6. <a id="IMPT-54"></a> **IMPT-54** Paragraph preview beside the correction inspector.
7. **IMPT-55 — Withdrawn 2026-09-25.** Replaced by [IMPT-99](#IMPT-99) ([withdrawn wording](../../engineering/withdrawn-requirements.md#IMPT-55)).
   <a id="IMPT-99"></a> **IMPT-99** Fixed footer: the create/copy consequence, Cancel, optional Skip This File,
   and **Create New Play**, or in a play **Add Script** or **Add Document**.

<a id="IMPT-D102"></a>

#### Paragraph preview

<a id="IMPT-56"></a>

**IMPT-56** Show source text, supported emphasis, paragraph number and resulting element.
This is a reading preview, deliberately labelled as such. It does not pretend
to reproduce Word's pages or introduce a second pagination engine. The actual
script uses the existing format and paginator after import.

<a id="IMPT-57"></a>

**IMPT-57** Selecting a paragraph shows its current element, source style, and the reason
for the classification. The inspector's Element popup changes that paragraph.
**Use for This Source Style** applies its chosen element to matching paragraphs;
the affected count is visible. Individual corrections take priority. **Reset All
Corrections** restores the initial reading without rereading the source.

<a id="IMPT-58"></a>

**IMPT-58** Unrecognized and inferred lines carry both a question marker and accessible
words. Colour alone never encodes uncertainty. No fake confidence percentages.
Review is available, not a checklist that forces approval of every line.

<a id="IMPT-59"></a>

**IMPT-59** Long drafts have a searchable, paged preview of 50 paragraphs per view. Every
paragraph is reachable. Filtering never changes the imported content. Changing
reading mode or fixing a cue recomputes the interpretation of following lines.

<a id="IMPT-D103"></a>

#### Recognition policy

- <a id="IMPT-60"></a> **IMPT-60** Explicit source semantics win, followed by named paragraph styles.
- <a id="IMPT-61"></a> **IMPT-61** Unstyled text can recognize act/scene headings, conventional scene slugs,
  short uppercase cues, parentheticals and dialogue following a cue.
- <a id="IMPT-104"></a> **IMPT-104** A horizontal line comes in as one
  ([docs/app/writing/editor-ux.md#EDIT-213](../writing/editor-ux.md#EDIT-213)):
  a paragraph in a style named Horizontal Line, which is what an exported
  `.docx`, `.odt` or `.rtf` gives one and which has no words, and, in unstyled text,
  a paragraph of three or more hyphens and nothing else. The second is a guess
  like any other and is marked for review; under **Keep as Stage Directions**
  the hyphens stay a direction's words.
- <a id="IMPT-62"></a> **IMPT-62** Every heuristic result is marked for review. Prose stage directions can
  resemble dialogue; the app never claims certainty about them.
- <a id="IMPT-63"></a> **IMPT-63** **Keep as Stage Directions** disables guesses for unstyled paragraphs.
- <a id="IMPT-64"></a> **IMPT-64** Unknown FDX elements keep their text as stage directions rather than being
  guessed from capitals.
- <a id="IMPT-65"></a> **IMPT-65** An orphan Dialogue or Parenthetical blocks creation with its paragraph
  number and a correction instruction. The preview must not promise a speech
  that Fountain would reopen as action.
- <a id="IMPT-66"></a> **IMPT-66** Import does not edit a writer's wording. General editing happens after
  creation in the normal editor.

<a id="IMPT-D104"></a>

#### A play typed in a word processor

Most playwrights set a play in a word processor, each in their own way: a
template's styles, or tabs, spaces and indents to push a cue across the page,
Shift-Return between a cue and its speech, a title page and a Characters page
before the first scene. These requirements read that work as the writer meant
it, and every one of them is a reading the review shows and the writer can
correct.

- <a id="IMPT-106"></a> **IMPT-106** A paragraph style named in a template's own
  words for a script element (*Dialog*, *Character Name*, *Stage Directions -
  Indented*, *Parenthetical (wryly)*, *Act Title*) is read as that element,
  through the style's parents as Word inherits it, and marked for review with
  the reason **Read from the style name:** and the style's name. A style named
  for a list or a page (*Cast List*, *Title Page*) is never a script element.
- <a id="IMPT-107"></a> **IMPT-107** A draft's opening pages are the play's
  title page, not its first lines. Under **Recognize Script Elements**, the
  unstyled paragraphs before the first scene that make a title page (the
  title, then a by-line, the lines after it and the writer's contact, or
  everything before the first page break), a Characters page (its heading and
  each name with who they are) and labelled time, place and setting lines fill
  the title page's fields: title, subtitle, authors, source, draft, contact,
  characters, time, place, setting, and the Characters page's other lines as
  production notes. A paragraph styled *Title*, *Subtitle*, *Title Page*,
  *Author*, *Contact* or *Cast List* goes there without a guess. Each line
  shows the page it was read for (**Title**, **Title Page Text**, **Characters
  Page**, **Production Notes**), the Element popup offers those beside the
  script's elements, and choosing a script element puts a line back into the
  script, or the reverse. The new play is named for the title; where a title
  page sets it in capitals and the file's name is the same words, the name
  keeps the file's case and the title page keeps the capitals.
- <a id="IMPT-108"></a> **IMPT-108** Where a source places its paragraphs, the
  reading knows it: alignment, the first line's indent (left and hanging
  indents, tab stops, a tab's default stops, and tabs and spaces typed before
  the words), and a page that begins at a page break, a section break or Page
  Break Before. Word and RTF say so; in plain text a form feed is a page break
  and leading tabs and spaces are the indent. Text under *All Caps* is read in
  capitals, as the page shows it. Under Recognize Script Elements only, and
  only in paragraphs no style names: a soft line with nothing on it parts two
  paragraphs; a cue, an act or scene heading or a Characters heading on the
  first line of a paragraph, then Shift-Return and the speech, is that line
  and the rest, and a cue's next line in parentheses its own line; and a
  speaker's name run into the speech (`SHERIFF. It’s just the same.`, `MAEVE:`
  and a tab) is a cue and a speech, where the draft sets speeches that way for
  two speakers at least, each twice or more, and sets no cues on lines of
  their own. Every word stays; only the whitespace and the stop, colon or tab
  after a name run in are layout. **Keep as Stage Directions** and a binder
  document read the source's paragraphs as they are. Where the two readings
  number the paragraphs differently, each keeps its own line corrections.
- <a id="IMPT-109"></a> **IMPT-109** A speech goes on until a paragraph is set
  apart from it: centred, 0.4 inch or more off the column the draft sets its
  speeches in, or italic where its speeches are not. That paragraph, and a
  paragraph in parentheses after a speech that does not go on, is a stage
  direction. The column is the most common indent of the lines after cues,
  where two of them agree. The end of a play, an act or a scene (`END OF
  PLAY`) is centred where the draft centres it, and also where the draft
  centres no line at all.
- <a id="IMPT-110"></a> **IMPT-110** Two cues side by side in one row of a
  table are spoken at once: the second is dual dialogue.
- <a id="IMPT-112"></a> **IMPT-112** An OpenDocument text is read as a Word
  document is. Its paragraphs are placed as [IMPT-108](#IMPT-108) says, from
  the styles' alignment, left and first-line indents, tab stops (counted from
  the indent, or from the margin where the document says so, as one opened
  from Word does), the default tab distance, and a page break before or a page
  style that starts a page. A style is known by the name its writer gave it,
  an automatic style by its parent's, and read as [IMPT-106](#IMPT-106) reads a
  style. Text set in capitals by the style is read in capitals. A table's
  cells are read in row order, with [IMPT-110](#IMPT-110)'s dual dialogue.
  Comments go after the script under “Comments from the original document”,
  without their author or date; tracked deletions stay out, with a notice.
- <a id="IMPT-113"></a> **IMPT-113** RTF tables are read as Word's are: each
  paragraph knows its table, row and column, so two cues side by side in a row
  are dual dialogue ([IMPT-110](#IMPT-110)). Text a tracked change deleted is
  left out, with a notice; text under All Caps is read in capitals; comments go
  after the script under “Comments from the original document”, without their
  author or date; and an empty paragraph's page break starts the next page.

<a id="IMPT-D7"></a>

### Preservation and fidelity

<a id="IMPT-67"></a>

**IMPT-67** Word tables are flattened by row and cell. Text boxes are included without
duplicating their nested paragraphs. Images, source page geometry and running
headers/footers remain in the original. Inserted tracked text is included and
deleted tracked text omitted, with a notice. Footnotes, endnotes and comments
are appended under named headings; source anchors remain in the original.

<a id="IMPT-68"></a>

**IMPT-68** FDX title-page text is retained: the first nonempty paragraph supplies the
title, and additional title-page text is placed in Contact with a notice to
review it. This avoids inventing author/contact semantics from visual position.
Production revision colours, locked pages and proprietary app metadata are not
converted. Basic emphasis is supported, not the full source app style system.

<a id="IMPT-69"></a>

**IMPT-69** RTF and ODT are editable text routes, not facsimile conversion. Complex notes,
tables and revision metadata require review. Scrivener exports cannot carry a
whole Binder's research, snapshots, labels, corkboard cards and compile settings.
Those remain in the Scrivener project.

<a id="IMPT-D8"></a>

### Commit, cancellation and failures

<a id="IMPT-70"></a>

**IMPT-70** Creating a play follows the existing workspace transition queue and guarded
writers. An open play must settle its unsaved buffers before the vault scope
changes. If that fails, import stays in review.

<a id="IMPT-71"></a>

**IMPT-71** The scaffold creates the Fountain script and `Originals/<source filename>`,
then writes the `.proscenium` file last. That last file is the discovery signal.
The source name is sanitized with the existing cross-platform naming rules;
its extension is retained. A colliding play name receives the existing unique
name suffix. Every file is create-only, including the binary source.

<a id="IMPT-72"></a>

**IMPT-72** If creation fails, the original selection and corrections remain in memory.
The app says an incomplete folder may remain. Do not delete that folder
automatically: another process could have added writing. If opening a completed
play fails, report that separately rather than encouraging another import.

<a id="IMPT-73"></a>

**IMPT-73** While creation is in progress the commit latch prevents double submission and
the controls that could replace the source are disabled. Cancel is available
while reading/reviewing; it terminates the parser and writes nothing. Closing
the application does not persist an unfinished review.

<a id="IMPT-74"></a>

**IMPT-74** After success, open the new play and announce where the original is kept.
For multiple selections, advance to the next review with the completed count;
Skip affects only the current file. Earlier successful imports remain when the
writer chooses Done. This is a sequence of independent imports, not an
all-or-nothing batch transaction.

<a id="IMPT-D9"></a>

### Accessibility and responsive behavior

<a id="IMPT-75"></a>

**IMPT-75** Reuse `Sheet`, `Button`, `PopupButton`, `Checkbox`, the layer stack and live
announcer. Tab stays in the sheet; Escape closes the topmost popup before it
can cancel import. There is deliberately no implicit Enter-to-create action:
Return in the name field must not create a play before the writer reviews it.

<a id="IMPT-76"></a>

**IMPT-76** Use visible labels that appear in accessible names. The filename and reading
completion are announced. A keyboard can choose every paragraph, change its
element, map a style, search, change pages and create/cancel without dragging.
The sheet footer stays available while the body scrolls. At narrow widths the
inspector stacks below the preview. Existing theme, enlarged-text and
reduced-motion preferences apply. Shared sheets keep a 52px window title bar
above their content, clear of the native traffic lights. The modal's title bar
and sheet heading both pass mouse events to Tauri's drag handler; pressing
either never dismisses the import. Interactive heading controls remain controls.

<a id="IMPT-D10"></a>

### Engineering boundaries

- <a id="IMPT-77"></a> **IMPT-77** Adapters produce `ImportDocument`: ordered paragraphs, inline marks, source
  styles, optional explicit element types, front matter and notices.
- <a id="IMPT-78"></a> **IMPT-78** Classification and corrections are pure TypeScript. The existing Fountain
  serializer owns output syntax; the existing layout engine owns pagination.
- <a id="IMPT-79"></a> **IMPT-79** Adapters run in a cancellable module worker with a 30-second watchdog.
- <a id="IMPT-80"></a> **IMPT-80** The document bound is 16 MiB for selected files and individual archive members,
  64 MiB for total declared ZIP expansion, 4,096 entries, 20,000 paragraphs,
  100 XML/RTF nesting levels and 250,000 XML nodes.
- <a id="IMPT-81"></a> **IMPT-81** XML DTDs/entities are refused. No scripts, document macros, network resources
  or external relationships execute. The review renders text through React.
- <a id="IMPT-82"></a> **IMPT-82** `fflate` supplies archive decoding; `@xmldom/xmldom` supplies a DOM in the
  worker and test runtime. No converter service or shell automation.
- <a id="IMPT-83"></a> **IMPT-83** Native source reads require an existing OS-open grant and use bounded reads.
  Binary creation decodes a bounded payload into the existing atomic guarded
  writer, with an impossible expected hash to refuse replacement.
- <a id="IMPT-84"></a> **IMPT-84** No changes to real writer data or the installed application are part of
  verification. Use fixtures, browser mock storage and native temporary vaults.

<a id="IMPT-D11"></a>

### Acceptance

<a id="IMPT-85"></a>

**IMPT-85** Required acceptance coverage: styled Word, real macOS-produced Word output,
RTF Unicode and group scopes, ODT styles, FDX emphasis/lyrics/dual cues, unchanged
Fountain, correction precedence, malformed and oversized inputs, source-byte
round trips, source-copy failure ordering, native no-clobber writes and Finder
routing. Full unit/native suites and the layout/design/type gates remain required.

<a id="IMPT-105"></a>

**IMPT-105** Fidelity is measured against what the writer meant. A suite of
synthetic drafts, each set the way playwrights set plays in a word processor,
carries what its writer meant by every paragraph: its element, a cue's name,
a parenthetical, the title-page or Characters-page field it belongs in, or
that it must not reach the play (a deleted line, a running header). The
created play is read back through the parser and held against each, and
every draft reads with no miss: a Dramatists Guild layout built with styles,
the same typed by hand with tabs, spaces and indents, a traditional
manuscript with centred cues and directions in parentheses, a ten-minute
comedy with a title page, a Characters page and END OF PLAY, a messy draft
(soft returns, manual page breaks, a running header, tracked changes,
comments, a side-by-side table), a reading edition with each speaker's name
run into the speech, a template's own style names, another writer's
geometry with an agent's block, the British layout, and one play as macOS's
own word processor writes it to Word, RTF and plain text. The words are
original or public domain. The suite proves those layouts, not every real
template: [IMPT-86](#IMPT-86) still holds.

<a id="IMPT-111"></a>

**IMPT-111** The same drafts are held as other apps save them, each file made
by the app itself and read with no miss: Google Docs' Microsoft Word download
of each draft, and LibreOffice's OpenDocument, RTF and Word. Google Docs keeps
only its built-in styles' names, so a line a template's style named is read
from where the line sits: the template's END OF PLAY, set in a scene heading's
style, comes back centred, as its writer typed it. A non-breaking hyphen is a
hyphen, whether the source marks it or types the character. A Pages export to
Word is not yet measured: Pages, driven without a person, waits on its first
window.

<a id="IMPT-86"></a>

**IMPT-86** Before advertising unrestricted Word-template fidelity, collect actual
playwright documents across Word, Google Docs, Pages and Scrivener; compare the
first, middle and last scenes, every character and every non-body note against
the source. Synthetic fixtures and one platform-produced document do not prove
coverage of every real-world template. Native VoiceOver/WKWebView and platform
open-event checks are release QA, distinct from browser smoke tests: the native
self-test in the real WKWebView, whose accessibility tree it holds
(docs/app/preferences-and-help/accessibility.md#A11Y-16), never a person's pass.

## Design

The import pipeline in `src/import/` reads bounded source bytes into an intermediate paragraph model. Recognized styles, deterministic inference and writer corrections remain distinct. The review sheet owns cancellation and focus while preserving the open writing session.

A Pages document is an object graph ([IMPT-D12](#IMPT-D12)). `iwa.ts` decodes its archives: each `Index/*.iwa` is a run of raw Snappy chunks, and the decompressed stream is a sequence of objects, each a header naming its identifier and message types, then its protocol-buffer messages. That decoder is the import's own, about two hundred bounded lines, rather than a dependency: the wire format is small and stable, and a general protocol-buffer library would bring schemas Apple does not publish. `pages.ts` walks what it can account for, from the document object to its body text storage, the storage's run tables (paragraph styles, character styles, anchored objects, footnotes), the styles' names and parents, and the tables' tiles and value lists. Anything else stays in the original.

A play typed in a word processor is read in two steps ([IMPT-D104](#IMPT-D104)). The readers record where each paragraph sits as its `Layout`: alignment, the first line's indent in inches, whether a page begins with it, and the table cell it is in. `shape.ts` then makes the lines a script reads out of the paragraphs no style names and keeps them beside the paragraphs as `recognized`; a binder document and Keep as Stage Directions read the paragraphs themselves, so a guess about where one line ends never reaches them. `front.ts` finds the opening pages and turns their lines into the title page's fields, `styles.ts` reads a style's name, and `cues.ts` holds the patterns of cues, headings and labelled lines that all of them share. `fidelity.ts` is the measure of [IMPT-105](#IMPT-105); `scripts/word-samples.mjs` builds its drafts with nothing but a ZIP writer, so smoke drives the review with the same files the unit tests read. The files other apps made of those drafts ([IMPT-111](#IMPT-111)) are kept as they came, in `src/import/fixtures/google-docs/` and `src/import/fixtures/libreoffice/`, so a reader change is held against what the apps write, not against what this repository thinks they write.

Commit creates script and original source bytes through create-only guarded writes before publishing the play file. Finder, picker and drop routes share the pipeline. Parsing tests cover malformed and oversized input; native tests cover source preservation and no-clobber writes; smoke drives the correction and commit flow.
