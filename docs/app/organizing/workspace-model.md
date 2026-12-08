# Workspace: binder, board, outline and cast

[Organizing a play](README.md) › Workspace

The workspace connects scripts, scenes and supporting materials. Its views share one model; each section below defines a feature and its boundaries.

[Binder](#WORK-D1) · [Corkboard](#WORK-D2) · [Outline](#WORK-D3) · [Materials](#WORK-D105) · [Cast](#WORK-D110)

## Requirements

<a id="WORK-D100"></a>

<a id="WORK-1"></a>

**WORK-1** How the binder-and-corkboard organization works, and — the part that matters — exactly how every reorder maps to the canonical files on disk. Schemas live in [`storage-and-file-format.md`](../keeping-work/storage-and-file-format.md); this doc is the *model and interactions*.

<a id="WORK-D101"></a>

### The hierarchy

```
Plays folder  (any folder — you choose it once)     nothing is written here
└── Play  (the thing you open)                      <Play>/<Play>.proscenium
    └── Binder item  (script | folder | document)   the play file → binder[]
        └── (for a script) Scenes / beats           scenes inside the .fountain
```

- <a id="WORK-2"></a> **WORK-2** A **Plays folder** holds plays as its immediate children. A directory is a play iff it directly contains a `.proscenium` file; everything else in the folder is ignored and never shown. The app writes **nothing** at the root.
- <a id="WORK-3"></a> **WORK-3** A **play** = one piece. It is portable as a unit (copy/zip/move) and readable without the app.
- <a id="WORK-4"></a> **WORK-4** A **binder item** is a script, a folder, or a document, arranged in an ordered tree. There is no title on it: the filename is the title (docs/app/keeping-work/storage-and-file-format.md#STOR-D4).
- <a id="WORK-5"></a> **WORK-5** **Scenes** live inside a script's `.fountain` file; the corkboard treats each as a card, and the card metadata lives in the play file under `scripts[<binder id>]`.

<a id="WORK-6"></a>

**WORK-6** **There is no sub-project layer.** "One play, two full drafts each with
their own research" is roadmap and explicitly unsupported; the answer today is
two plays (docs/app/keeping-work/storage-and-file-format.md#STOR-D17).

<a id="WORK-D102"></a>

### Three views over one model

<a id="WORK-7"></a>

**WORK-7** The editor aside, the workspace presents three coordinated views. All three read the same manifests and the same parsed scenes; they are lenses, not separate data.

<a id="WORK-88"></a>

**WORK-88** **The script keeps the writer's place while another view is in front.** Board, Outline, Cast & Pages or Changes from the top bar, and Script again, comes back with the page where it was left, scrolled to the same line. It came back at the title page: the pane put its remembered scroll back before the script's pages were in it, and with nothing under it the scroll stopped at the top. The script's pages go into the pane the moment its slot is made, ahead of the scroll (`setScriptSlot`, `src/app/use-workspace-panes.ts`). The smoke check "the top bar's Script comes back to the writer's place" goes through every view and back.

<a id="WORK-98"></a>

**WORK-98** **The script keeps the writer's place while the panes change around it.** A Split, a document opened in a new pane beside the script, a pane closed, the script's pane left out for lack of room and given back, and a document shown in the script's own pane and the script again each show the script at the same scroll, with the caret where it was. Each but the last opened it at the title page: the scroll belongs to the pane, and a pane drawn anew starts at the top. The script's scroll is read while the change is worked out, before the old panes leave the screen, and put back in whichever pane holds its pages once they are in it (`src/app/use-workspace-panes.ts`); the page is as wide in any pane, in page view and in draft, so the same scroll is the same place, and a zoom that then fits the page to its new pane keeps the place by its own rule (docs/app/writing/editor-ux.md#EDIT-198). When a closed pane's keyboard goes to the script ([WORK-78](#WORK-78)), it goes by the editor's own focus, which keeps the caret and scrolls nothing: the close box's click had taken the page's selection, and a plain focus then put the caret at the top of the script in one engine and scrolled the script to its caret in another. The smoke check "panes · the script keeps the writer's place while the panes change around it" makes each change in the Dramatists Guild format, deep in a long script with the caret's line out of view, in page view and in draft.

<a id="WORK-99"></a>

**WORK-99** **Each script of a play keeps the writer's place across a trip to another.** Another script of the play opened from the binder, by Save As or by a draft restored to it, and the first script opened again, show the first with the same line at the same height in the view and the caret where it was, wherever the caret stands in or out of the view; each script holds its own place, kept for as long as the app is open. A script never opened before since the app was, with no caret remembered from before, opens at its top. One editor shows every script of a play, so the scroll stayed with the pane while the document under it changed: the script opened again came back with its caret, kept per script (`src/app/caret-memory.ts`), centred in the view, and a writer reading a page past the caret lost it, while a script opened for the first time came up at whatever offset the last was left at. The place is taken as one script gives way to the other, by the first block in view and its height in it, not the pixels, and put back once the script is in the editor and again when its pages are laid out (`src/app/script-place.ts`, `openScript` in `src/app/useWorkspace.ts`); the editor's own focus, taken only when nothing else holds it, scrolls nothing. A script that changed while it was away, which a different length shows, comes back to its caret as before. The smoke check "scripts · each script of a play keeps the writer's place across a trip to another" makes a second script by Save As from a long one in the Dramatists Guild format and goes between the two, in page view and in draft.

<a id="WORK-D1"></a>

#### Binder (left rail) — the materials tree

<a id="WORK-8"></a>

**WORK-8** An ordered outline of everything in the play. Renders the play file's `binder[]` tree. Folders expand; scripts and documents are leaves.

<a id="WORK-9"></a>

**WORK-9** **The binder is the folder.** Every directory in the play is a binder folder,
every `.fountain` is a script, every `.md` a document, and anything else a
reference. There are no reserved folder names and nothing is ignored by name —
what the writer sees in Finder and what they see in the binder are the same
tree. `archive/`, `exports/` and `chats/` are ordinary folders. Selecting a script opens it in the editor; selecting a material opens it (Markdown materials open as an editable page — see *Editing a material* below; references like PDFs open read-only / externally).

<a id="WORK-10"></a>

**WORK-10** **Disk mapping of binder operations:**

| Action | Disk effect | Requirement |
|--------|-------------| --- |
| Reorder an item within its folder | Reorder the entries in the parent's `binder[]` array → rewrite the play file. No file moves. | <a id="WORK-11"></a>WORK-11 |
| Move an item into another folder | Move the entry in the `binder[]` tree **and** move the file on disk into that folder; update the entry's `path`. | <a id="WORK-12"></a>WORK-12 |
| Rename an item | Rename the file or directory, via `fileName(title)`, and update `path`. There is no `title` to update — renaming *is* the path change (see *One name* below). Identity (`id`) is unchanged, so card data and references survive. | <a id="WORK-13"></a>WORK-13 |
| New folder | Add an ordered `binder[]` entry and **write nothing**. The directory appears when the first file lands in it (create-on-demand, docs/app/keeping-work/storage-and-file-format.md#STOR-D3). | <a id="WORK-14"></a>WORK-14 |
| New script / document | Create the file and add an ordered `binder[]` entry, next to the selection rather than at the end. | <a id="WORK-15"></a>WORK-15 |
| Duplicate a file | Copy it to `<name> copy` beside the original. A script's copy starts with no card records: scene ids are unique to a script, so sharing them would give one scene two boards. Files only — a folder has no recursive copy behind it. | <a id="WORK-16"></a>WORK-16 |
| Delete | Moves the file to the OS trash, removes the `binder[]` entry, and drops that script's `scripts[]` entry. Never a silent unlink. A folder with no directory just loses its row. Where the system has no trash of its own, it goes to Proscenium’s Trash with its row, where it stood and its cards, which Put Back restores (docs/engineering/cross-platform.md#PLAT-73). | <a id="WORK-17"></a>WORK-17 |

<a id="WORK-18"></a>

**WORK-18** **Every drop gesture resolves through one pure function**, `binder.ts` `dropPlan`,
which turns (dragged, target, before/after/inside) into the single
`(parent, index)` a move needs. `atIndex` is a position in the array *after* the
dragged item has been spliced out, so a drop within one folder subtracts one when
moving downward. That arithmetic is the thing drag-and-drop gets wrong
invisibly — the row simply doesn't move, which reads as "drag is broken" — so it
lives in a tested function rather than in the component.

<a id="WORK-19"></a>

**WORK-19** **The rail draws what will happen.** An insertion line at the depth the item will
land at, a ring on the folder that will receive it, a shut folder that springs
open under a hovering drag, and the blank below the last row as a "move to the
top level" target. A tree without those is a tree where a drop that misses by
three pixels does nothing and says nothing.

> Native builds set `dragDropEnabled: false` in `tauri.conf.json`. Tauri's own
> OS-level drag handler otherwise sits in front of the webview and can swallow
> HTML5 drag events; nothing in the app wants an OS file drop, so the setting
> costs nothing and removes a whole class of "it works in the browser" bug.

<a id="WORK-100"></a>

**WORK-100** **A play's tags are buttons under the binder's Filter field.** When any page of the play carries a tag (its `tags:`, [WORK-50](#WORK-50)), the binder shows every tag its pages carry under Filter, each once whatever its case, in the order of the alphabet; a play whose pages carry none shows no tags and keeps no room for them. Pressing a tag shows only the pages that carry it and the folders they are in, open; pressing it again, its ×, or Esc among the tags shows every page. One tag is chosen at a time, filled in the accent: pressing another chooses it instead. Filter's words narrow the tagged pages further. A tag in a page's header is a button too, which opens the binder on that tag. The tags are one stop for Tab, and ← → ↑ ↓, Home and End move between them; a screen reader hears each as a toggle button and which is pressed, and is told, as the choice changes, how many pages the binder now shows or that it shows every page. A tag no page carries any more leaves the row, and the binder shows every page again. The tags are read from the pages, each once, and again when a page changes in the app or outside it (`src/workspace/play-tags.ts`). A writer who tagged pages could see the tags only on each page, and the one way to gather a tag's pages was `#` and the tag typed in Filter, which still works and which nothing pointed to. The smoke checks "binder · a play's tags show only their pages, from the binder and from a page" and "binder · a play whose pages carry no tag shows no tags" hold it.

<a id="WORK-D103"></a>

##### One name

<a id="WORK-20"></a>

**WORK-20** A material's **filename is its title**. Not a slug derived from one — the name
itself, spaces and capitals included (`characters/Sophie Barrow.md`).
`workspace/filename.ts` is the only transform and it removes only what a
filesystem cannot hold: `/ \ : * ? " < > |`, control characters, a leading dot,
a trailing dot or space, and the Windows device names. Where the result differs
from what was typed, **the binder adopts the real filename**, so the row and the
folder never disagree.

<a id="WORK-21"></a>

**WORK-21** The filename is the only title; paths use the writer's words rather than slugs (docs/app/keeping-work/storage-and-file-format.md#STOR-D4).

<a id="WORK-22"></a>

**WORK-22** All writes are atomic (docs/app/keeping-work/storage-and-file-format.md#STOR-D9). A file appearing on disk that isn't in the
binder is **filed automatically**, at the end of the folder it sits in, and
shown with a dot until the writer has looked at it. There is no "unfiled" state
for them to learn (docs/app/keeping-work/storage-and-file-format.md#STOR-D8).

<a id="WORK-D2"></a>

#### Corkboard — scenes and beats as index cards

<a id="WORK-23"></a>

**WORK-23** The corkboard is the heart of structural work. For a selected script it shows **one card per scene**, in document order, laid out as index cards that run across or down ([WORK-86](#WORK-86)).

**WORK-24 — Withdrawn 2026-10-19.** A card carried a status and a label beside its color. The writer could not say what either was for, the status's choices were set in Settings, and the color the card showed could be changed only in the inspector. Replaced by [WORK-85](#WORK-85). The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-24).

<a id="WORK-85"></a>

**WORK-85** **A card holds what a writer uses on one.** Each card shows the scene heading (or act/scene label) and its page range; the **summary** (the Fountain `=` line, editable on the card, written back to the script); its **notes** (`card.boardNote`, under Notes, open on a card that has one and folded on one that has none); and its **color**, chosen on the card from a menu that shows each color's swatch and its name: No Color, Setup, Turns, Interior, Subplot, Revise, Parked. A card moves by its drag handle or by its Move Earlier and Move Later buttons. The same color is chosen, under the same names, from the outline's row ([WORK-87](#WORK-87)), from the inspector's Scene tab, and from a scene's row in the rail, whose menu opens on a right-click, ⇧F10 or ⌃⏎; the rail's dot beside a scene is its color, and No Color draws an empty ring there and wherever a color is offered, never a filled dot. Heading and summary come from the script and are recomputed on every reconcile, never stored; the color and the notes come from the play file (`scripts[<binder id>].scenes[].card`, canonical there). This is the one-home-per-datum rule from docs/app/keeping-work/storage-and-file-format.md#STOR-D6 made visible. A scene has no status and no label anywhere in the app. A play file that holds `card.status` or `card.label` keeps them, written back as they are, so a copy of the app that still shows them loses nothing. Neither a card nor an outline row marks a scene something outside the app changed: the inspector's Scene tab says so, with a link to Changes.

<a id="WORK-92"></a>

**WORK-92** **The inspector's Scene tab counts the scene it shows.** Under the heading it gives the scene's pages and its speeches, one speech per cue in the scene, so a second line of the same speech or a parenthetical is not another. Each name under On Stage carries the speeches that character has in this scene, never across the play. A line at the foot says where its fields are kept: the summary in the script file, where it never prints, and the color and the notes in Proscenium.

<a id="WORK-93"></a>

**WORK-93** **A play with no scene line is one scene.** A script with words in it and neither a `##` scene title nor a scene heading is one scene, from its first line to its last ([WORK-41](#WORK-41)), and everything that asks which scene a line is in gives that answer: the caret is in it wherever it stands, its card on the board, the outline and the rail opens the script at its top, and its comments are its own ([docs/app/writing/comments.md#COMM-70](../writing/comments.md#COMM-70)). The inspector's Scene tab shows it as the whole play: Whole Play over the script's title, the script's pages and its speeches, the same summary, color and notes, every speaker under On Stage with the speeches they have in the play, and one line saying the play has no scene titles and that `## Scene`, typed where each scene begins, divides it. A summary written for it goes at the top of the script, never under its first line, where it could part a cue from its speech. An empty script is no scene, and neither is what stands above the first scene line of a divided one: there the tab says No Scene Here.

**WORK-103 — Withdrawn 2026-12-06.** A direction that named a length ("two minutes", "a second") counted as that length in place of the time it took to read, unless it read as story time. It took a turn of phrase for a length: "She waits a second. She goes through and closes it behind her." made a whole direction last a second, and a writer could not tell from the account what had been counted. Replaced by [WORK-111](#WORK-111). The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-103).

<a id="WORK-111"></a>

**WORK-111** **A play's running time is worked out from its words, never its pages.** A page is not a minute: the same speech takes more lines with the name above it than beside it, so the same script is 8 pages in one format and 6 in another. The estimate reads the script itself, on this computer, the same way every time, and changing the format changes the pages and never the time. It counts the words of every speech at 150 a minute; 0.3 s between one speech and the next; each stage direction for as long as it takes to read aloud at that pace, at least a second and at most fifteen; a beat, a pause and a long pause or silence, in a direction or a parenthetical, at 1, 2 and 4 s; sung lines at 100 words a minute; and 10 s for each change of scene, a scene line or a transition (a blackout) with something played after it, so a last blackout is none. A length a direction names ("The dance lasts two minutes.") is read as words like the rest of it: every direction is timed the same way, by how long it takes to read. Two speeches side by side are spoken at once, so only the longer counts. Cues, parentheticals other than a pause, notes, the boneyard, summaries and headings take no time, and nothing counts an intermission. The result is always a range, a brisk run to a measured one: speech at 165 to 135 words a minute, gaps 0.2 to 0.4 s, directions and pauses three quarters to five quarters of their time, changes 5 to 15 s. It is written "about 6–9 min", "about 3 min" when both ends round to one minute, "under a minute" when the measured end is under 45 s, and in hours and minutes, to five minutes, from half an hour ("about 1 hr 35 min – 1 hr 50 min"). A script with no words has no running time. Like the page map, it is derived and never stored.

**WORK-104 — Withdrawn 2026-12-06.** The Scene tab gave this scene's and the play's running time together above the scene's summary and notes, and the account of how they were worked out opened in place under them. It stood above what a writer fills in, the two figures were more than a writer looks for while writing, and the account, once opened, stayed open until it was closed again. Replaced by [WORK-110](#WORK-110). The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-104).

<a id="WORK-110"></a>

**WORK-110** **The running time is said where a writer checks length, and keeps out of the way of the writing.** In the inspector's Scene tab one row, Running Time, gives this scene's figure, or the play's for a play that is one scene ([WORK-93](#WORK-93)), heard by a screen reader in words, "about 6 to 9 minutes". It stands below Summary, Color and Notes, after On Stage. A scene with no words has no row, and with the caret above every scene the tab gives none. The play's figure is not in the Scene tab: the status bar gives it, "About 6–9 min", beside the save state, and a screen reader hears "Running time: about 6 to 9 minutes". Details, beside the scene's figure, which a screen reader hears as Running Time Details, and a press of the status bar's figure each open a sheet, Running Time, that accounts for the figure pressed. It gives that figure, the scene's or the play's; that it comes from the words and not the pages, so every format gives the same time; a row for each part it counted, with how many and how long (speech in words, the gaps between speeches, songs, stage directions, silences, pauses and beats as one row that names how many of each, scene changes; a part with none has no row); and a line giving the pace and saying to read the play aloud with a timer before sending it. Done, Esc or a click outside the sheet closes it, and the keyboard goes back to what opened it. Nothing of it is kept: a writer never closes what they did not ask for, and moving the caret never opens it. Export's summary gives the play's figure beside the whole script's pages, "The whole script — 8 pages, about 6–9 min", and not for a part's sides or a range of pages. Every other length stays in pages: the board, the outline, Go to Scene, the element bar and the page map, which once gave a minute for each page and stopped, since a page is not a minute. With Settings › Writing › Show Running Time off ([docs/app/preferences-and-help/settings.md#SET-47](../preferences-and-help/settings.md#SET-47)), none of these says it.

<a id="WORK-86"></a>

**WORK-86** **The board runs across or down.** Across, each act is a band, its name and length over a hairline, and its cards run left to right under it, wrapping. Down, each act is a column under its name and its cards run top to bottom, the acts side by side; when they do not all fit, the board scrolls sideways rather than narrowing them. A play with no acts is one band, or one column. Across and Down sit at the top of the board, Across unless the writer chose Down; the choice is a view kept on this computer, for every play. Either way, Tab and a screen reader follow the script's order, act by act. A card is never narrower than 260 pixels, and its summary has room for several lines before it scrolls.

<a id="WORK-25"></a>

**WORK-25** **Reordering a card reorders the underlying structure on disk** — the defining requirement:

1. <a id="WORK-26"></a> **WORK-26** The user drags scene card B before scene card A.
2. <a id="WORK-27"></a> **WORK-27** The app moves the **entire scene block** (heading + its body, up to the next scene heading) within the `.fountain` file and serializes — the script is canonical for order (docs/app/keeping-work/storage-and-file-format.md#STOR-D6).
3. <a id="WORK-28"></a> **WORK-28** The app rewrites the order of `scripts[<id>].scenes[]` in the play file to match, carrying each scene's `card.*` and `id` with it (identity follows the scene, not the position — anchors in docs/app/keeping-work/storage-and-file-format.md#STOR-D6 guarantee this even after the move).
4. <a id="WORK-29"></a> **WORK-29** Both writes are atomic; the corkboard re-renders from the new order.

<a id="WORK-30"></a>

**WORK-30** Card-level edits that *don't* touch the script (recolor, write a note) rewrite only the play file. Editing a card's synopsis writes the `=` line into the `.fountain` (it's Fountain-expressible, so the file owns it).

<a id="WORK-31"></a>

**WORK-31** **A card can come first.** "New Scene" on the board appends an empty scene to the `.fountain` and the card arrives through the ordinary reconcile — the board is still a lens on the script, but the lens can now create what it looks at. Without this a card existed only *because* a scene did, which made the board unusable for the thing a corkboard is for at the start of a play, and made the board↔script relationship genuinely hard to read. The new scene matches the boundary the script already uses: `##` where the script has `##` scenes, a forced `.heading` where it uses scene headings, and `##` in an empty script. Getting that wrong is not cosmetic — `extractScenes` prefers `scene` over `sceneHeading`, so a stray `##` in a heading-based script would make every existing card vanish from the board with the file untouched.

<a id="WORK-32"></a>

**WORK-32** **Card granularity / zoom.** Default card = a Scene. The corkboard can group cards by **Act** (a band per `#` section) and can drill to **beat** cards within a scene, where a beat is a `=` synopsis or a `###` sub-section. Beat-cards reorder beats the same way scene-cards reorder scenes.

<a id="WORK-D3"></a>

#### Outliner — the scratchpad and the structured table

<a id="WORK-33"></a>

**WORK-33** Two halves of one surface.

<a id="WORK-34"></a>

**WORK-34** **The scratchpad**, at the top: a freeform Markdown page for thinking about shape. The table below can only hold what the play *is* — you cannot type "what if the brother arrives in act two instead" into a color menu — so the loose thinking that precedes structure lives here, beside the structure it is about instead of in another app. One per play, autosaved, collapsible (with a one-line peek when collapsed). It is a real binder material of type `outline` at `notes/outline.md` (docs/app/keeping-work/storage-and-file-format.md#STOR-D5), created only when the writer actually types something, and the Outline surface is its only editor.

**WORK-35 — Withdrawn 2026-10-19.** The table's columns included a status and a label, which [WORK-85](#WORK-85) takes off every scene. Replaced by [WORK-87](#WORK-87). The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-35).

<a id="WORK-87"></a>

**WORK-87** **The table**, below it: the same scenes as rows in a scannable list — act · scene · pages · summary · notes · color — each with a button to move it up and one to move it down. Good for a bird's-eye pass: rewrite summaries, color a run of scenes, spot a sagging act. The summary and the notes are the same kind of text field. Editing a summary writes to the script; editing a note or a color writes to the play file. Reordering rows reorders scenes exactly as the corkboard does.

<a id="WORK-D104"></a>

### Act / Scene structure mapping

<a id="WORK-36"></a>

**WORK-36** Stage plays are organized by **Acts and Scenes**, not by `INT./EXT.` sluglines. The house mapping:

- <a id="WORK-37"></a> **WORK-37** **Act** ⇄ Fountain Section `#` (`# ACT ONE`).
- <a id="WORK-38"></a> **WORK-38** **Scene** ⇄ Fountain Section `##` (`## SCENE 1`).
- <a id="WORK-39"></a> **WORK-39** The app renders these centered (house style, [editor-ux](../writing/editor-ux.md)) **and** uses them as the navigable hierarchy for the binder/corkboard/outliner. A scene is the default **card** unit.
- <a id="WORK-40"></a> **WORK-40** The **Scene Heading element** (a forced Fountain scene heading, e.g. `.A kitchen. Night.`) is an *optional* setting line inside a scene, printed as a centered/italic locale line. It is not the structural unit.
- <a id="WORK-41"></a> **WORK-41** Fallbacks: a one-act with no `##` sections → cards fall back to Scene Heading elements; a fully undivided script → one card, with beats (`=` lines) as sub-rows.

<a id="WORK-89"></a>

**WORK-89** **The rail shows the acts.** Under the open script, each act is a row of its own, its name a step heavier than a scene's and its page range beside it, and the act's scenes are rows under it, so a play with an ACT ONE and an ACT TWO never shows two unexplained SCENE 1s side by side. An act folds and unfolds like a folder: its chevron, → and ← fold it without moving the script, and folded it is marked when it holds the scene the caret is in. A click or ⏎ on an act opens the script at it and unfolds it. Acts are grouped in runs, as the Board groups them, so the rail and the Board agree about which scenes an act holds; scenes before the first act, and every scene in a play with no acts, stay directly under the script. An act is the script's words, not a file: it cannot be dragged, renamed, trashed or given a color here.

<a id="WORK-42"></a>

**WORK-42** **Round-trip note.** Sections round-trip losslessly as Fountain text (open→edit→save is byte-stable for the structure). Other Fountain tools treat `#`/`##` as *navigation-only* and won't print "ACT ONE" the way our renderer does — they preserve it, they just don't render it centered. We accept this: round-trip fidelity is about the *file* staying valid and lossless, not about other apps reproducing our house pixels. (If cross-tool *printing* of act/scene labels ever becomes a requirement, the alternative is forced scene headings.)

<a id="WORK-D105"></a>

### Materials

<a id="WORK-43"></a>

**WORK-43** Everything that isn't the script. Each is a file in a conventional folder, listed in the binder.

<a id="WORK-44"></a>

**WORK-44** Each material type has a distinct behavior:

| Kind | File | Why it is a type | Requirement |
|------|------|------------------| --- |
| `character` | `Characters/<Name>.md` | The Cast surface reads it, the script's cues bind to it, and the app maintains an Appearances section inside it. | <a id="WORK-45"></a>WORK-45 |
| `document` | anywhere, usually `Notes/` | **The default.** A blank `.md` file — no front matter, no heading, nothing. Not a type so much as the absence of one. | <a id="WORK-46"></a>WORK-46 |
| `outline` | `Notes/Outline.md` | The singleton scratchpad the Outline surface owns. App-created; never offered in a menu. Carries `type: outline` so a resync can re-find it. | <a id="WORK-47"></a>WORK-47 |
| `reference` | `*.pdf`, images, anything not Markdown | Passes through untouched and opens read-only/externally. | <a id="WORK-48"></a>WORK-48 |

<a id="WORK-49"></a>

**WORK-49** `note`, `research` and `logline` still parse **in a file's own front matter** —
plenty of files on disk say them — and resolve to `document` through
`normalizeType`. They are gone from `BinderItemType` entirely: no play file
says them, because no play file predates the 1.0 schema. `Research/` and
`Loglines/` in an older play are simply folders, which is what a writer always
took them for; a new play's binder offers `Characters` and `Notes` only.

<a id="WORK-50"></a>

**WORK-50** A typed material carries light metadata (id, type, tags, timestamps) in
front-matter; its substance is the prose body. A document carries none. None of
them is ever required for the script to open.

<a id="WORK-D106"></a>

#### Editing a material

<a id="WORK-51"></a>

**WORK-51** A material opens as a **page**, not as source: the body is edited in a prose editor where a heading looks like a heading and `## ` becomes one as you type it (src/markdown/ProseEditor.tsx), with a formatting bar over it (src/markdown/FormatBar.tsx). A press on the bar, on a button or on one of its menus, leaves the caret where it was: on an iPad a press on a menu that took the caret put the keyboard away, and the menu never opened. A finger's tap leaves it too: on an iPad a finger landing on the bar put the page's caret at the document's start before the tap's click came, and the list's numbering, shown only while the caret is in a numbered list, went away with its menu as the menu opened. While a finger presses the bar, a caret the page moves is put back where the editor had it (src/markdown/bar-press.ts). A **Source** toggle (⌘E) shows the raw file. Front-matter is never in either — it is lifted into the header strip, where the title is an editable field that renames the file.

<a id="WORK-52"></a>

**WORK-52** **The page is the script's page.** Page and Source both draw the play's own sheet: the format's page size and margins, at the status bar's zoom, at least one page tall and growing with the text. At the same zoom a note is exactly as wide as the script, and a new, empty note is a whole blank page rather than a card. In a pane narrower than a page it does what the script's page does — keeps its size while the pane scrolls — and Fit Width is the fix for both. The fits solve for whichever pane holds the page on screen: the script's, or with no pane showing the script, the note in the focused pane. The level stays one level for both, and Fit Page keeps the whole page in view under the note's header and format bar (in Page) as it does under the script's element bar. The zoom scales the sheet's own lengths and its words' type and spacing (`--page-scale`, `src/app/styles/materials.css`), as it scales the script's page ([EDIT-196](../writing/editor-ux.md#EDIT-196)), never by CSS `zoom`, under which an iPad keeps an editable page's words at their unzoomed size; the Changes view draws a document's page the same way.

**WORK-53 — Withdrawn 2026-12-05.** The bar offered no underline, since Markdown has none. Replaced by [WORK-102](#WORK-102), which keeps underline as `<u>`. The original wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-53).

<a id="WORK-102"></a>

**WORK-102** **The bar offers only what round-trips.** A note's bar offers
**Underline** (⌘U) beside Bold and Italic, and its file keeps it as
`<u>…</u>`, the HTML every Markdown reader shows: `src/markdown/doc.ts` writes
it so and reads it back, and a `<u>` typed in the source reads as underline.
Strikethrough stays off: `~~strike~~` is not in the dialect doc.ts writes, so
it would apply, look applied, and vanish on the next save, and its extension
is switched off so that its key and its input rule cannot bring it back.
Alignment is a page's alone
([docs/app/formatting/formats-and-layout.md#FMT-215](../formatting/formats-and-layout.md#FMT-215)):
a note is Markdown, which has no way to say a line's alignment, so its bar
offers none and its ⌘E is Page and Source.

<a id="WORK-101"></a>

**WORK-101** **A note's bar writes what a writer reaches for in a notes app.**
Its headings are the Paragraph style menu's, and its lists the bar's
Bulleted and Numbered list, as before.

- **Checklists.** **Checklist** (⌘⇧9) stands after the numbered list. Each
  item has its box before its words; a click on the box ticks it and a second
  takes the tick away, and ⌘⏎ ticks or unticks the item at the caret (every
  item the selection touches, all as the first was not). `[ ] ` or `[x] `
  typed at the start of a bulleted item boxes it. The file says each as every
  Markdown reader writes it, `- [ ] ` and `- [x] `, and a list of bullets and
  boxes keeps its order. A screen reader hears each box as a checkbox named by
  its item's words. A numbered item never has a box, and a page before the
  script, which prints a box as words, keeps `[ ]` as words.
- **Links.** **Link…** in the bar and ⌘K open a sheet of the app's own, never
  the web view's prompt. With words chosen it asks only the address; with
  none, the words to show too; on a link it opens holding the address, all of
  it chosen, to change it or **Remove Link**. An address may come without its
  `https://` or, for an email address, its `mailto:`; anything but a web page
  or an email address is refused, and said why, since the reader drops any
  other link. However the sheet closes, the caret is back on the page.
- **Pasting.** A paste keeps its structure: a word processor's list, which it
  hands over as paragraphs each opening with its bullet or number, is a list
  again, nested and counted as it was, from its own style or, where the
  system took that away, from the paragraphs' margins; a web page's
  checklist comes in ticked as it was. A line's alignment and an empty
  paragraph, which the file cannot hold, are left out of a note; the words
  are all kept (`src/markdown/paste.ts`).
- **Source** is one quiet toggle at the end of the note's header, pressed
  while the Markdown shows, by a click or ⌘E, where two tabs had stood over
  the page.

Unit tests read and write each in `src/markdown/doc.test.ts`,
`src/markdown/checklist.test.ts`, `src/markdown/link.test.ts` and
`src/markdown/paste.test.ts`; smoke makes a checklist from the bar and ticks
it by key and click, adds, changes and removes a link, pastes a word
processor's list and a web page's checklist, and reads the file each time.

<a id="WORK-54"></a>

**WORK-54** Markdown stays the thing on disk. src/markdown/doc.ts bridges the two directions and carries the rule the whole feature rests on:

> **Meaning round-trips; formatting normalizes.**

<a id="WORK-55"></a>

**WORK-55** A file that comes back from the editor may be spelled differently (`*em*` → `_em_`, `+ item` → `- item`, a hard-wrapped paragraph joined into one line). It must never *mean* differently: `toDoc(toMarkdown(toDoc(src)))` equals `toDoc(src)`, asserted over the sample vault in doc.test.ts.

<a id="WORK-56"></a>

**WORK-56** Because serializing normalizes, **a material is written only when the writer actually edits it**. Opening one, reading it, and closing it must leave the bytes alone — reformatting a file nobody touched is a change with no author, and every write is a file event in a watched tree (docs/app/keeping-work/storage-and-file-format.md#STOR-D9). The comparison is against **the body as last saved**, not against the body as parsed back from the store: `reconstruct` normalizes trailing whitespace, so a round trip through the store is a newline different from the buffer that produced it, and comparing to it answers "has anything changed?" YES forever.

<a id="WORK-57"></a>

**WORK-57** Once there IS an edit, every exit writes it: the idle debounce, blur, the Source
toggle, closing the tab, hiding the window, quitting. A tab close frees the
buffer *synchronously*, before React unmounts the editor, so the surface
registers a flush with the store (`registerMaterialFlush`) and the store calls it
first — otherwise the pending debounce fires into a store that has already
forgotten the file.

<a id="WORK-58"></a>

**WORK-58** **A binder operation re-points every open material.** `runBinderOp` awaits every open material's flush, then follows each buffer to its new path.

<a id="WORK-D111"></a>

#### Lists in a document

These rules are for a document's lists (src/markdown/lists.ts). A script has no lists.

<a id="WORK-71"></a>

**WORK-71** **A list is left on purpose, and never broken by a key that meant something else.** Return makes the next item. Return on an empty item steps out one level, and out of the list from the top level: this is the one way out by key, and the one every word processor shares. Shift-Return makes a new line inside the same item. Backspace at the start of an item takes its marker away and keeps its words in the list, as a new line of the item above; a second Backspace joins the two lines. Items nested under it keep their depth. The first item of a nested list steps out one level instead, and the first item of the whole list becomes a paragraph above the list. Straight after a list was made by typing its marker, Backspace takes that change back.

<a id="WORK-72"></a>

**WORK-72** **Tab and Shift-Tab indent and outdent, and do nothing else.** Shift-Tab at the top level leaves the item where it is. On a page, a Tab the list cannot use is spent, so the keyboard does not leave for the next control; ⌃⇥ is the key that leaves the page (docs/app/preferences-and-help/accessibility.md#A11Y-7). In a sheet, which has no such key, that Tab moves on as Tab does elsewhere in the sheet.

<a id="WORK-73"></a>

**WORK-73** **Two lists of one kind with nothing between them are one list.** The file cannot say otherwise: a blank line between two items is still one list.

<a id="WORK-74"></a>

**WORK-74** **A numbered list goes on counting across what interrupts it.** When an item in the middle of a numbered list becomes a paragraph, the items below it keep their numbers, and they keep up as the list above grows or shrinks. In a numbered list the formatting bar shows **List numbering**, last on the bar: **Continue Numbering** takes up the count of the numbered list above, and **Start at 1** starts again. A number of the writer's own is typed: `7.` and a space start a list at 7.

<a id="WORK-75"></a>

**WORK-75** **The file holds numbers and lines, and nothing else.** Markdown has no way to say that a list continues another, so the number is the mark: a numbered list that starts at the number the one before it, among the same siblings, would give next is that list continuing. A line broken inside an item is written ending in a backslash, with the next line hanging under the item's text, and is read back as a line of the same item; two trailing spaces are read the same way. A wrapped line with neither still reflows into the line above. A second paragraph inside an item, which only a paste can make, is written as a line of the item.

<a id="WORK-76"></a>

**WORK-76** **The whole sheet is the page you type on.** A click on a margin, between two blocks or on the blank paper under the last line puts the caret in the text: beside a line, on that line at the nearer end; under the last line, at the end of the document. A document that ends in a list ends there, with no empty paragraph under it.

<a id="WORK-82"></a>

**WORK-82** **A list item's lines start together, at every zoom.** The first line of an item starts where the lines wrapped under it start, and its bullet or number hangs in the list's indent beside that first line. The page draws the markers itself (`.prose li::before` in src/app/styles/materials.css): a number from a counter of its own, which a list that starts past 1 sets where it is written out (src/markdown/lists.ts), and a bullet by depth, the three every browser draws. What the file holds does not change.

<a id="WORK-83"></a>

**WORK-83** **A document's caret is drawn by the page, the same on every line** (src/markdown/caret.ts). It is two pixels wide on screen at any zoom and centred on the boundary between two letters, so it stands in the gap and on neither. It is as tall as the type it stands in, on a paragraph's first line and on every line wrapped under it, in a heading and in a list. It is solid the moment the writer types or moves; left alone it blinks on a one-second cycle, half a second solid, then a fade out and in; it is steady where the system asks for less motion, and where the Mac is set to prefer a cursor that does not blink (macOS 15 and later; `src-tauri/src/caret.rs` asks the system at launch and whenever the window comes forward, and `src/app/settings/system-caret.ts` says the answer on the document). It is the colour of the text. There is none while a range is selected, while the page is not editable, and while the page does not have the keyboard. At the place where a line wraps, which is the end of one line and the start of the next, it is at the end of the line after a key that goes to the end of the line, after an arrow that came from the line above or below, and after a click on that line; otherwise at the start of the next. The selection, and every key that moves it, stay the engine's own.

<a id="WORK-D114"></a>

##### Why the page draws its own caret and markers

Both replace something the engine draws wrongly in ways a stylesheet cannot reach. Measured in the system WebKit of macOS 26.6, on a page at 15px type and 1.65 line spacing:

- **Markers.** On a zoomed page a marker's margins take the zoom twice, so the first line of an item is laid out left of the item by the marker's width times the zoom's excess: 5px for a number and 2px for a bullet at 125%, and more for a two-figure number, which hung out into the page margin. The caret on that line is painted where the words should have been, so at the start of an item it sat on the first letter. The engine's notes list the fault as fixed in the release after 26; a marker that is not in the line cannot move it in any release.
- **Height.** The caret's top is taken from the bottom of the line above. A block's first line has none, so there the caret is as tall as the font, 18px; on every wrapped line it is as tall as the line, 24.75px, reaching up into the space between lines.
- **Place.** The caret is two pixels wide, painted from the boundary rightward at the start of a line, which in a proportional face is the left edge of the next letter.

No CSS property sets the engine caret's width, height or offset; `caret-color` alone is honoured. The editors that want one caret everywhere draw it: the code editors measured draw a bar centred on the boundary, 1.2px to 2px wide, from the text's own geometry, with the engine's hidden. The numbers in WORK-83 are theirs and the system's: two pixels and the fade are the system caret's since macOS 14; the height of the type rather than the line is what the other engines draw and what the first line always showed; solid on every change is every editor's rule.

The one thing the engine knows that a page cannot ask it is which side of a wrap its caret is on, so WORK-83 says how that is worked out, from what the writer did. A mistake there would draw the caret at the other end of the same place in the document, never where typing does not go.

The system's setting for a caret that does not blink has no query a page can read, and the engine's own caret follows it by itself, so a caret the page draws has to be told. The system's note on the setting is addressed to apps that draw their own insertion point. Its function is public from macOS 15; the app runs from macOS 14, so the function is looked up when asked, and where it is absent the answer is no. What is held by test: the system has an answer on macOS 15 and later; the page blinks or holds as it is told, both ways; and in the app the page agrees with what the system answered. No test turns the setting on in the system itself, since a test does not change a Mac's settings.

<a id="WORK-D112"></a>

##### Why these rules

The editor's stock list keys broke a list in ways no writer asked for. Backspace at the start of an item lifted it out and left two lists with a paragraph between them. Lifting copies the list's attributes to both halves, so the lower half of a numbered list said 1 again. A hard break inside an item was written as a bare newline, which the parser read as the end of the list, so the list was in two the next time the document opened. Tab on an item with nothing above it was not handled, and the browser moved focus to the next control. The editor was only as tall as its words, so a click on the paper under a short document landed outside it and took the keyboard away.

Product comparison and the published research agree on little beyond convention. Every editor surveyed makes a new item on Return, leaves the list on Return in an empty item, breaks a line inside an item on Shift-Return and indents on Tab, so those stay. Backspace at the start of an item differs between products; the rule here is the word processor's, the only one that never breaks the list. No controlled study of list keys was found. What evidence there is concerns automatic formatting (the most common complaint in a survey of word-processor users, who asked for a plain way to undo it), modes (slips fall when a mode is visible, and a held key causes fewer than a latched state) and pointing (a click resolved to the nearest target is faster and less error-prone).

`settleLists` runs after every change, in the same undo step. It marks the lower half of a list the change cut, joins lists of one kind that touch, and recounts: a list that continues takes the number the list above has reached, and a list whose number is the next number continues. The lower half is found by mapping its new start back through the change: before, that position was inside a numbered list among the same siblings, whose upper half is still a list above it.

<a id="WORK-D107"></a>

#### One layout, declared once

<a id="WORK-59"></a>

**WORK-59** The homes above are **derived from `src/materials/schema.ts`, not restated**, by
`src/workspace/play-shape.ts` — the single declaration of a play's on-disk
shape. Every scaffolder consumes it:

```
<Play>/
  <Play>.proscenium     ← the one app file (binder, cards, settings)
  <Play>.fountain       ← the script
```

<a id="WORK-60"></a>

**WORK-60** **That is the whole of a new play: its script, its pages and the play file.** A play begun blank has two pages, its title page and its Characters & Setting page ([docs/app/formatting/formats-and-layout.md#FMT-183](../formatting/formats-and-layout.md#FMT-183)), each a file in a Front Matter folder. The binder still shows
`Character Notes` and `Notes`, so a writer can see where a character sheet is meant
to go before they have one — but neither directory exists until the first file
lands in it, because every write creates its parents. The app never scaffolds
an empty directory, never writes a `.gitkeep`, and never leaves a hidden
directory (storage I8). The folder of sheets is Character Notes, not
Characters: a new play's binder showed the Characters page, which prints, and
a Characters folder for sheets, which never do, and a writer who pressed the
folder looking for the page found it empty. A play made before keeps its
Characters folder, and Cast reads either
([docs/app/keeping-work/storage-and-file-format.md#STOR-213](../keeping-work/storage-and-file-format.md#STOR-213)).

<a id="WORK-61"></a>

**WORK-61** The binder folder and the directory still have to agree on a name, and that
pairing is still load-bearing: `newMaterial` writes a sheet into `Character Notes/` (or an older play's `Characters/`), the
reconciler finds the file there, and it has a folder whose `path` matches to
file it into. That is why `defaultDirFor` returns a capitalized name — since
1.0 the name in Finder and the name in the binder are the same string.

<a id="WORK-62"></a>

**WORK-62** There is one scaffolder, `scaffoldPlayAt`, parameterized by path prefix. No code reads the pre-1.0 layout. A directory without a `.proscenium` file is not a play (docs/app/keeping-work/storage-and-file-format.md#STOR-D14).

<a id="WORK-109"></a>

**WORK-109** **Blank Play asks one thing as the play is named: acts and scenes, or one continuous play.** The naming row at the foot of the Plays screen (New Play, Blank Play, File › New Play…, ⌘N) has the title's field and, beside it, two choices, **Acts and Scenes**, chosen as it opens, and **One Continuous Play**. A ten-minute play has no acts or scenes, and a play begun blank began with ACT ONE, SCENE 1 and a stage direction for its writer to take away first. In acts and scenes the script begins `# ACT ONE`, `## SCENE 1` and "A bare stage.", so the board has a card to land on. As one continuous play it is its title page alone and opens on one empty stage direction, a play of one scene nobody named ([WORK-93](#WORK-93)); a `##` typed where a scene begins divides it later. Either way the play's pages and folders are a blank play's ([WORK-60](#WORK-60)), and the script is written as the editor saves it, its scene title in capitals as auto-caps sets it, so the first save changes nothing the writer did not, and the first entry in Changes holds only what they typed (the file said `## Scene 1`, which the first save rewrote). A press on a choice keeps the keyboard in the title, so the writer chooses and goes on typing. On the keyboard the choices are reached as any control is (Tab, where the system has keyboard navigation reach every control), the arrows move between them, Return makes the play from either and Esc leaves without one; leaving the row for anywhere else makes the play, as leaving the field always did. A screen reader hears them as a group, "Shape of the new play". `src/app/VaultScreen.tsx` asks, `src/workspace/play-shape.ts` writes each beginning, and smoke makes a play each way, types in it and reads its file and Changes.

<a id="WORK-D108"></a>

### Opening, switching, and scope

- <a id="WORK-63"></a> **WORK-63** **Open** points the app at the **Plays folder** and lists the plays in it. The app writes nothing there.
- <a id="WORK-64"></a> **WORK-64** **Entering a play** reopens the vault at that play's own folder, so every path the rest of the app handles — binder entries, autosave, the watcher — is relative to the play and needs no prefix.
- <a id="WORK-65"></a> **WORK-65** **Where the plays live** is an app-level preference (outside the folder), stored as a security-scoped bookmark with the path as a hint, on every platform (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). No play content is ever stored outside its folder.
- <a id="WORK-90"></a> **WORK-90** **The way back to every play is on the window, not only in a menu.** In a play, the toolbar carries **All Plays** with a back chevron, after the binder's switch and before the play's title, where a window's back button sits; a folded toolbar (an iPad's below 1000 points, any window below 700) keeps the chevron alone, so the title keeps its room, and its name is still All Plays. It does what File › All Plays, the document menu's first row and ⌘⇧O do: it leaves the play for the Plays screen. A writer looking for the way out of a play did not find it in the menus alone.
- <a id="WORK-91"></a> **WORK-91** **A play is deleted from the Plays screen, asked twice, and told how to get it back.** Each play's row ends in a More Actions button (…), and a right-click on the row opens the same menu, whose destructive row is **Move to Trash…** (Move to the Recycle Bin… on a PC, Move to Proscenium’s Trash… on an iPad). Nowhere else offers it: the Plays screen is the one place no play is open. In a window narrower than 700 points (a third of an iPad's Split View) a row keeps its title, its status and More Actions whole, and Progress and Modified give way. It asks twice, each time with Cancel first and as ⏎'s answer. The first question names the play and says what goes and how to have it back: the play's whole folder, with its scripts, pages, files and cards; that a Plays folder another device syncs loses it there too; that its versions stay on this device and return with it; and, in the system's own words, where to put it back (on a Mac the Trash in the Dock, then Put Back or a drag back into the Plays folder; on a PC the Recycle Bin, then Restore; on an iPad Proscenium’s Trash at the foot of the Plays screen, then Put Back, within its 30 days). Its button is Continue…. The second asks once more, by the play's name, and its button is the destructive Move to Trash. The folder then goes as every delete does (docs/app/keeping-work/storage-and-file-format.md#STOR-5): to the system's trash, or on a system with none to Proscenium’s Trash, its note saying it was a play, so Put Back returns it whole to the Plays folder. The list is read again, and a toast says where it went. A play that could not be moved stays listed, and an error toast says why. Before this, a writer had to leave the app for Finder to delete a play, and nothing told them what that did to the copies on their other devices.
- <a id="WORK-94"></a> **WORK-94** **A play's other actions are on its row.** A row's More Actions, and a right-click on the row, offer **Rename…**, **Duplicate…**, **New Play Like This…** and **Export Play…** above Move to Trash…, each the same change as from inside the play wherever it is offered there (docs/app/keeping-work/storage-and-file-format.md#STOR-208 to docs/app/keeping-work/storage-and-file-format.md#STOR-199). Each that needs a name asks for it in one sheet (`src/app/PlayNameSheet.tsx`): the field opens holding a name to start from (the play's own for a rename, “<name> copy” for a copy, nothing for a new play), all of it chosen, so typing replaces it. A name a file cannot hold is shown as it will be; a name the Plays folder already has is said under the field, which keeps what was typed. New Play's menu offers **Add a Play from a .zip…** (docs/app/keeping-work/storage-and-file-format.md#STOR-200). A rename from the row leaves the Plays screen where it is and says the new name in a toast; a copy, a new play and a play from a .zip open.
- <a id="WORK-105"></a> **WORK-105** **A play's status is a menu on its row, in the app's casing, and its list is one press away.** Each row's Status cell is a pop-up as wide as the column, so the pop-ups' marks stand in one line down the list. It says the play's status, or **No Status** in the secondary ink. Forced colours (a high contrast theme) have no secondary ink: there No Status is in the system's text colour, as every status is, and its words say it. The shipped list is in the app's Title Case: Idea, Outlining, Drafting, Revising, Workshop, Submitted, Produced, Shelved. The menu offers No Status, then the list from Settings › General in its order, then a word the play carries that the list does not have, and after a separator **Edit Statuses…**, which opens Settings › General with its Play statuses in view and the keyboard in the first one (in New Status when the list is empty); closing Settings goes back to the row's pop-up. A play's word that differs from a listed status only in case is that status: it is shown and checked in the list's spelling, and its play file is not written until the writer picks another. Picking the checked status writes nothing. While a status or a logline is being written, a look at the Plays folder (the writer back at the window, a play arriving, the watcher hearing the last write) keeps it on its row, and a look that answers after a newer one changes nothing. A list a writer saved in Settings is theirs and keeps its spelling. **Search plays** matches a play's status as it matches its title and logline. Before this, the shipped words were lowercase under a Title Case No Status, each pop-up was as wide as its word, and nothing on the Plays screen said the list could be changed.
- <a id="WORK-106"></a> **WORK-106** **A logline reads as a line and is edited where it stands.** A logline too long for its row ends in an ellipsis, never part-way through a word. A pointer over it draws the field, and the keyboard in it draws the field and the focus ring, so a written logline shows it can be changed as plainly as an empty one's “Add a logline…” does. Forced colours lay the field on the page's own colour and drop the ring, so there a pointer over it draws its edge in the system's text colour, and the keyboard in it the system's highlight outline every control takes (docs/app/preferences-and-help/accessibility.md#A11Y-12). ⏎ or leaving the field keeps what was typed; Escape puts the logline back as it was. A press on it edits it; a press anywhere else on the row opens the play.
- <a id="WORK-107"></a> **WORK-107** **Modified says when, as briefly as is exact.** A play changed today says “Today” and the time, one changed yesterday “Yesterday” and the time, and one changed before that its month and day, with the year only when it was not this year. A pointer's rest on it gives the full date and time. Before this, every row carried the year and the minute.
- <a id="WORK-108"></a> **WORK-108** **An empty Plays folder offers three ways to begin.** With no plays, the Plays screen shows no table, whose headers stood over nothing. Where it would be, under **Three ways to begin**, it offers **Start a Blank Play** (the primary button, which names a new play in the table's last row, as New Play does), **Import a Draft…** (the import sheet, docs/app/importing/document-import.md) and **Open the Sample Play**, each with one line on what it does. They wait, as the sample play always has, until it is settled that this folder is where the plays go and nothing is still coming down from the cloud (docs/app/keeping-work/storage-and-file-format.md#STOR-D12, docs/engineering/cross-platform.md#PLAT-69).
- <a id="WORK-96"></a> **WORK-96** **A saved draft is drawn as kept, and read in a sheet.** In the binder a draft's row shows the script's page with a padlock, and a screen reader hears “saved draft” after its name. Chosen, it opens a sheet (`src/app/DraftSheet.tsx`) named for the draft, under a line saying what it is a draft of and when it was saved: the draft on its own page, read-only, and, a choice away, what that script has changed since. Its foot offers **Make a Working Copy**, **Restore to “<script>”…** (asked first, Cancel as ⏎'s answer, since it rewrites the script) and **Done** (docs/app/keeping-work/storage-and-file-format.md#STOR-205).
- <a id="WORK-95"></a> **WORK-95** **Save As asks what the copy is for.** File › **Save As…** (⌘⇧S on a Mac and an iPad; a PC's Ctrl+Shift+S is Scene Heading's, so there it has no chord) and the document menu open one sheet. It says first that the play is saved, and that earlier versions of the script are in Version History, then offers **A Draft to Keep** (Save Draft, docs/app/keeping-work/storage-and-file-format.md#STOR-203; the first choice and the one chosen as it opens, since a draft before a rewrite is what a playwright most often comes to Save As for), **A New Play** (Duplicate Play, docs/app/keeping-work/storage-and-file-format.md#STOR-197), **Another Script** (the binder's Duplicate, [WORK-16](#WORK-16), under the name given, beside the open script, which then opens) and **Another Kind of File** (a PDF, a .docx, an .odt, a Fountain file, or the whole play as one .zip, each opening the export screen on its type, docs/app/formatting/formats-and-layout.md#FMT-221). Each choice does what its own place in the app does, so the sheet is one more way to each and never the only one. **Version History…** in its foot opens the open script's Versions. It has no save panel: the play is already saved, and the Plays folder is the one place a play lives ([WORK-63](#WORK-63)).
- <a id="WORK-66"></a> **WORK-66** **Versions and Changes** live in the app's own data directory keyed by play id, never inside the Plays folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D10). Deleting all of it loses no writing.

<a id="WORK-D109"></a>

### What the workspace model deliberately does not do

- <a id="WORK-67"></a> **WORK-67** No global cross-play database or library index inside the app, and no file at the Plays folder root listing what is in it. The folder is the index. Searching across many plays at once is what the writer's own file search is for — the folders are plain text, so anything that reads files can do it (docs/app/keeping-work/storage-and-file-format.md#STOR-D16).
- <a id="WORK-68"></a> **WORK-68** No canonical ordering outside the manifests and the script files. Position is never implied by mtime or filename sort; it is always explicit in an ordered array.

<a id="WORK-D110"></a>

### Cast and workspace controls

<a id="WORK-69"></a>

**WORK-69** The Cast & Pages surface holds every page before the script and the cast
([docs/app/formatting/formats-and-layout.md#FMT-167](../formatting/formats-and-layout.md#FMT-167)); its printed
Characters page and its cast rows are one list, kept in step both ways
([docs/app/formatting/formats-and-layout.md#FMT-166](../formatting/formats-and-layout.md#FMT-166)). Cast rows have a writer-controlled order and no role ranking.
New character notes start blank; character prompts are optional. The
redundant Cast & Characters shortcut above binder files is removed. The
binder remains an unrestricted file tree. Tags are editable beside a
document name as well as through metadata controls.

<a id="WORK-84"></a>

**WORK-84** **A character's sheet is the one in the play's folder of sheets.** The Cast
opens, and the script's cues bind to, a character sheet filed in the play's
top-level `Character Notes` folder or, in a play made before
([WORK-60](#WORK-60)), its `Characters` folder, at any depth under either
([docs/app/keeping-work/storage-and-file-format.md#STOR-213](../keeping-work/storage-and-file-format.md#STOR-213)). A sheet anywhere else,
such as one put away in an archive with an earlier draft, is a file like any
other: it opens from the binder, the Cast offers Add Notes for that character
as if it were not there, Appearances never rewrites it, and the sheet's
inspector does not set the script's lines and scenes beside it. Add Notes
files the new sheet in that folder's row, whichever of the two the play has,
and in a new Character Notes row when it has neither, so the binder shows the
sheet where the Cast found it.

**WORK-70 — Withdrawn 2026-10-19.** Scene statuses and labels are gone from the
board, the outline, the inspector and Settings → Writing. Replaced by
[WORK-85](#WORK-85) for the card and [WORK-87](#WORK-87) for the outline. The
original wording is kept in
[withdrawn requirements](../../engineering/withdrawn-requirements.md#WORK-70).

<a id="WORK-D113"></a>

### Panes

- <a id="WORK-77"></a> **WORK-77** **A play is in one pane or in several.** Panes sit side by side or one above another, in any arrangement, and each holds one tab or more. Split divides the focused pane and opens the first surface not on screen in the new half. The script is open in one pane only; asking for it from another pane goes to the pane it is in. The arrangement is kept per play.
- <a id="WORK-78"></a> **WORK-78** **Every pane of several can be closed.** A pane that is one of several carries its tab strip whatever its tab count: each tab's close box, ⌫ on a tab, the tab to drag it by, and the "+". Closing a pane's last tab closes the pane, and View › Close Pane closes the focused pane with every tab in it. A play in one pane with one tab has no strip, and the last pane is never closed. The room a closed pane had goes to the panes beside it, and so does the keyboard when the closed pane had it.
- <a id="WORK-79"></a> **WORK-79** **A pane is never drawn smaller than 180 by 120 pixels, and a divider dragged across one closes it.** A divider stops at that size. Dragged on past half of it, the pane gives way while the pointer is still down: the pane on the other side is drawn over the room of both. It comes back if the pointer does, and closes when the pointer lets go. The close box and View › Close Pane do the same without a drag.
- <a id="WORK-80"></a> **WORK-80** **A window with no room for a pane hides it, and closes nothing.** When every pane at its least size does not fit, panes are left out until the rest do: the smallest first, the later of two equals, and never the focused one. A pane whose absence would make no room stays. Each comes back as it was when there is room, and both are spoken (docs/app/preferences-and-help/accessibility.md#A11Y-10). A hidden pane is not on screen for any other purpose: a script in one is not the page a fit solves for.
- <a id="WORK-81"></a> **WORK-81** **No pane is made that would not be drawn.** Split, Open in New Pane, moving the comment feed to a pane and a drop on a pane's edge each say there is no room, and change nothing, when the new pane would not fit beside the others at their least sizes.
- <a id="WORK-97"></a> **WORK-97** **The binder and the inspector are resized by their edge, a little.** The binder starts 246 pixels wide and is dragged between 200 and 400; the inspector starts at 292 and goes between 260 and 440. The edge beside the page is the handle: dragged, it stops at either limit; double-clicked, it goes back to where it started; focused, ← and → move it 8 pixels, with Shift 32, and Home and End take it to the limits. A screen reader hears it as a separator with its width and its range. Each rail's width is kept on the device, across plays and launches, apart from whether the rail is open. A rail that lies over the page as a drawer, in a window too narrow to put it beside the page, has no handle, and Focus hides both.

## Design

**Panes.** `src/app/panes.ts` is the tree: splits of tab groups, holding shares and never pixels, with every operation pure. What a window can show is asked of the tree with the measured box of the play's area. `paneNeed` adds the least sizes along a split and takes the largest across it; `panesWithoutRoom` returns the panes to leave out, and nothing stores the answer, so a larger box returns fewer. `src/app/PaneTree.tsx` draws it: each cell of a split holds its child's need as its least size, so the layout itself gives a small pane its floor out of its neighbours' room, and a divider converts the pointer's pixels to shares within the floors of the two panes beside it. A pane a drag has crossed keeps its box, out of the flow and out of sight, until the pointer comes up, so nothing in it is laid out for a size it will never be shown at.

`src/workspace/` joins the binder tree, script scene extraction and per-scene card metadata. File operations pass through the storage contract; views do not maintain a second ordering or canonical copy. The pane model presents Script, Board, Outline, Cast, Comments, Changes and documents over the same sessions.

Cast derives speakers from cues while storing authored descriptions in Fountain and character notes in Markdown. `src/materials/cast-sheets.ts` decides which sheets are the cast's, by path under the Characters folder, for the Cast, the Appearances pass and the sheet inspector alike. Printed Characters prose becomes independent when edited. `src/materials/schema.ts` declares typed material metadata and the new-play scaffold consumes that declaration. The session controllers preserve buffers and hash ancestry across pane changes, moves and closes.
