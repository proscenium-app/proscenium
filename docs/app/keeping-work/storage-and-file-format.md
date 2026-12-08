# Storage and file format

[Keeping your work](README.md) › Storage and file format

This is the complete on-disk contract. It defines the folder and file schemas, save guarantees, conflict handling and recovery. Read the governing section before changing anything that writes a play.

[Folder layout](#STOR-D2) · [Play schema](#STOR-D5) · [Safe writes](#STOR-D9) · [Recovery and versions](#STOR-D10) · [Sync](#STOR-D11) · [Autosave](#STOR-D13)

## Requirements

<a id="STOR-D100"></a>

> The folder **is** the product. This is the contract for everything on disk:
> what a play looks like in Finder, what the one app file holds, how the app
> writes without losing anything, and how a play survives living in a synced
> folder. The app, and anyone reading a play without the app, code against it.


<a id="STOR-D0"></a>

### Principles (in priority order)

1. <a id="STOR-1"></a> **STOR-1** **The folder is the play.** There is no database, hidden or otherwise. The
   app reads, writes, and watches plain files. Delete the app and every play
   is intact and readable.
2. <a id="STOR-2"></a> **STOR-2** **Everything is plain text.** Fountain for scripts, Markdown for documents,
   JSON for the one app file. Openable in TextEdit in twenty years.
3. <a id="STOR-3"></a> **STOR-3** **The folder is for the writer.** One app file per play, named for the play,
   with the app's icon. Everything else in the folder is theirs. The app
   never scaffolds an empty directory, never leaves a hidden directory, never
   writes a file the writer did not ask for. Anything disposable lives in the
   app's own data directory, outside the folder.
4. <a id="STOR-4"></a> **STOR-4** **One home per datum.** The script owns everything Fountain can express.
   The play file owns only what Fountain cannot: card metadata, binder order,
   settings. The filename is the title. Nothing canonical is stored twice.
5. <a id="STOR-5"></a> **STOR-5** **Durability over convenience.** Atomic writes. No silent loss of an
   unsaved edit. Both sides of a collision are kept. Nothing is ever deleted
   by the app except to the OS trash, or on a system that has none, to
   Proscenium’s Trash, which keeps it 30 days
   ([docs/engineering/cross-platform.md#PLAT-16](../../engineering/cross-platform.md#PLAT-16)).
6. <a id="STOR-6"></a> **STOR-6** **Sync is somebody else's folder sync.** The app talks to no service. The
   layout assumes nothing about what a provider does with dot-prefixed names,
   empty directories, or file contents it decides to evict, because every one
   of those assumptions has been wrong for some provider.
7. <a id="STOR-7"></a> **STOR-7** **Legible to a stranger.** A person with Finder, or a program with `cat`
   and docs/app/keeping-work/storage-and-file-format.md#STOR-D16, can reconstruct a whole play from the folder and the one app file.

<a id="STOR-D1"></a>

### Vocabulary

<a id="STOR-8"></a>

**STOR-8** Two columns, and the left one never reaches a writer. The right column is the
only vocabulary in the UI, the docs a writer sees, and error text.

| Internal (code, this doc) | Writer-facing | Requirement |
| --- | --- | --- |
| vault, vault root | **Plays folder** ("Where should your plays live?") | <a id="STOR-9"></a>STOR-9 |
| workspace, project | **Play** | <a id="STOR-10"></a>STOR-10 |
| script, `.fountain` | **Script** | <a id="STOR-11"></a>STOR-11 |
| binder | **Binder** | <a id="STOR-12"></a>STOR-12 |
| material (character, document, outline, reference) | **Document**, or the specific kind: **Character** | <a id="STOR-13"></a>STOR-13 |
| manifest, play file | never named; Finder shows it as kind **Proscenium Play** | <a id="STOR-14"></a>STOR-14 |
| history ring, snapshot | **Version History** (a version), opened with **Version History…**; it replaces STOR-15's **Versions** ([withdrawn](../../engineering/withdrawn-requirements.md#STOR-15)), which read like the play's draft label ([docs/app/formatting/formats-and-layout.md#FMT-185](../formatting/formats-and-layout.md#FMT-185)) | <a id="STOR-214"></a>STOR-214 |
| change ledger, external change | **Changes** (the play changed outside this window) | <a id="STOR-16"></a>STOR-16 |
| conflict, collision, conflict copy, sync artifact | **another version** of the script; never "conflict", never "sync" | <a id="STOR-17"></a>STOR-17 |
| sub-project, manuscript | gone | <a id="STOR-18"></a>STOR-18 |

<a id="STOR-19"></a>

**STOR-19** The old words are kept in identifiers so nothing has to be renamed in the
code. They are not kept anywhere a writer reads.

<a id="STOR-D2"></a>

### The Plays folder

<a id="STOR-20"></a>

**STOR-20** Any folder. Its children that are plays (docs/app/keeping-work/storage-and-file-format.md#STOR-D3) are shown; everything else in it
is ignored and never shown. The app writes **nothing** at the Plays folder
root: no index, no README, no marker, no cache. A freshly chosen Plays folder
is an empty folder, and it stays that way until the first play is created.

<a id="STOR-21"></a>

**STOR-21** **Discovery.** A directory is a play iff it directly contains a file with the
`.proscenium` extension (docs/app/keeping-work/storage-and-file-format.md#STOR-D5). That is the whole rule. No file at the root
lists the plays; the folder does. So the Plays screen lists a play that comes
or goes while it is up with nothing pressed, once a burst of its files has
settled: a sync client brings a play down a file at a time, often after the
app has opened. Coming back to the window looks at the folder again too.

<a id="STOR-22"></a>

**STOR-22** **Where it lives** is the writer's choice, made once (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). Two placements are
rejected, in words a writer can act on:

- <a id="STOR-23"></a> **STOR-23** A Plays folder nested inside another Plays folder that holds plays, or a play
  inside a play. A folder inside a Plays folder with no plays is not nested in
  anything: that is the way down from a Plays folder chosen one level too high.
- <a id="STOR-24"></a> **STOR-24** A folder that two sync providers both manage (a Dropbox folder inside
  iCloud's Documents, a Syncthing share inside iCloud Drive). Eviction by one
  presents as deletion to the other. The app says so and asks for a different
  folder rather than opening it.

<a id="STOR-25"></a>

**STOR-25** One placement is **questioned, never refused**: a folder that holds no plays
while one or more of its own folders do. It is most likely the folder above the
Plays folder. Discovery, run one folder down, finds those folders. It lists a
couple of hundred folders at most, passes over a folder it cannot list, and
holds up neither the screen nor the next open while it looks. The Plays screen
then says so in one sentence, "Your plays look like
they are in “Plays” inside this folder.", with **Use “Plays”** (one button per
folder, most plays first, up to three) and **Keep This Folder**. An empty folder
is a legitimate new Plays folder, so keeping it is an ordinary answer.

<a id="STOR-D3"></a>

### A play folder

```
The Weight of Water/                     ← the play; folder name = play name
├── The Weight of Water.fountain         ← the script (Fountain, canonical)
├── The Weight of Water.proscenium       ← the one app file (JSON, §5)
├── Characters/
│   ├── Sophie.md                        ← character sheet (Markdown + front matter)
│   └── Clay.md
├── Notes/
│   ├── Outline.md                       ← the Outline surface's scratchpad
│   └── Retreat.md                       ← a document (blank Markdown)
├── Scenes/
│   └── Parked childhood bedroom.fountain← a second script, wherever it was filed
└── Research/
    └── tide-tables.pdf                  ← a reference: passes through untouched
```



- <a id="STOR-27"></a> **STOR-27** **The binder is the folder.** Every directory in the play is a binder
  folder. Every `.fountain` anywhere in the play is a script. Every `.md` is a
  document (a character when its front matter says so). Anything else is a
  reference that opens outside the app. There are no reserved folder names
  and nothing in the folder is ignored by name. What the writer sees in Finder
  and what they see in the binder are the same tree.
- <a id="STOR-28"></a> **STOR-28** **Order and nesting intent come from the play file**; existence and content
  come from disk (docs/app/keeping-work/storage-and-file-format.md#STOR-D8).
- <a id="STOR-29"></a> **STOR-29** **Folders exist when something is in them.** A new play is four files: its
  script, its title page and its Characters & Setting page in a Front Matter folder
  ([STOR-195](#STOR-195)), and the play file. The
  binder still shows Character Notes ([STOR-213](#STOR-213)) and Notes as folders so the writer sees where
  things go, and the directory is created when the first file lands. An empty
  directory on disk is still a binder folder; the app just never makes one.
- <a id="STOR-30"></a> **STOR-30** **Nothing hidden.** No `.proscenium/`, no `.gitkeep`, no cache, no history.
  The only dot-prefixed thing the app ever creates in a play is the momentary
  temp file of an atomic write or journalled move (docs/app/keeping-work/storage-and-file-format.md#STOR-D9), normally lasting
  milliseconds and retained if interrupted recovery needs it.
- <a id="STOR-31"></a> **STOR-31** **A second script goes wherever the writer files it**, default beside the
  main script at the root. There is no `script/` folder and no sub-project
  layer. "One play, two full drafts each with their own research" is roadmap
  and explicitly unsupported (docs/app/keeping-work/storage-and-file-format.md#STOR-D17); the answer today is two play folders.
- <a id="STOR-32"></a> **STOR-32** **Exports go through a save dialog** like any Mac app, defaulting to the
  last location used. A PDF saved into the play folder becomes a reference in
  the binder, which is honest.

<a id="STOR-D4"></a>

### Naming (normative)

<a id="STOR-33"></a>

**STOR-33** Document opens and imports are limited to **16 MiB of UTF-8**. Native reads
check the opened file's length and also bound the read itself, so growth after
the length check cannot bypass the limit. Dropped/chosen files are checked
before `File.text()`. Refusal leaves the original untouched and reports the
limit; an unreadable oversized manifest remains protected under docs/app/keeping-work/storage-and-file-format.md#STOR-D5.
Markdown scans delimiter runs once per nesting level, with at most 32 levels
and a 50,000-unit structure budget (including delimiter tokens and table
cells). Beyond that budget its entire source stays visible as literal text.
FDX accepts at most 128 nested tags and 100,000 tag/text events; incomplete or
over-budget XML is refused as a whole before a play is created. XML never
resolves external entities.

- <a id="STOR-34"></a> **STOR-34** **The filename is the title.** For a script, a document, a folder, and the
  play folder itself. Not a slug: the name as typed, spaces and capitals
  included. The only transform, `workspace/filename.ts`, removes what a
  filesystem cannot hold: `/ \ : * ? " < > |`, control characters, a leading
  dot, a trailing dot or space, and the Windows device names. Where the
  result differs from what was typed, the binder adopts the real filename.
  Slugs are gone from the layout entirely.
- <a id="STOR-35"></a> **STOR-35** **The play file is named for the play folder** (`<folder name>.proscenium`).
  Renaming the play in the app renames the folder and the file together. If
  they are found to differ (a rename in Finder), the app renames the file to
  match on open and records it under Changes. Discovery is by extension, so a
  mismatch never hides a play.
- <a id="STOR-36"></a> **STOR-36** **Encoding:** UTF-8, filenames NFC-normalized (macOS-NFD vs Linux-NFC is a
  silent sync mismatch otherwise). New names use NFC. Comparisons of directory
  entries, manifest paths, watcher events, uniqueness, Changes baselines and
  native write locks use the same NFC + lowercase + NFC key. The key is never
  used for I/O: reconciliation retains each identity and adopts the actual
  spelling returned by the directory listing. Exact spelling takes precedence
  when an external tool supplied case-colliding files; ambiguous aliases do not
  pick a file arbitrarily.
- <a id="STOR-37"></a> **STOR-37** **Case:** assume a case-insensitive, case-preserving filesystem. Never
  create two paths differing only by case. A case-only rename goes through a
  temporary name.
- <a id="STOR-38"></a> **STOR-38** **Identity is the ULID.** The play, every binder item, and every scene has a
  stable 26-character ULID `id`. Cross-references are by id, never by
  filename, which is what lets a rename keep its card data attached. A typed
  Markdown file's valid embedded ULID follows an external relocation only
  after a complete walk establishes that its old path is absent and only one
  file claims that ID. A copy cannot take the still-present original's ID.
- <a id="STOR-39"></a> **STOR-39** **Relative paths only**, forward-slash, relative to the play folder. No
  absolute path is ever stored (portability, docs/app/keeping-work/storage-and-file-format.md#STOR-D15).
- <a id="STOR-191"></a> **STOR-191** **A play's file is never written in a shape its own reader refuses.** A
  change that would leave the play file unreadable, such as a binder path
  that is absolute or leaves the play, writes nothing, and the file on disk
  stays one every copy of the app opens. A listing names each entry by the
  folder it was asked for and the entry's name, never by stripping the Plays
  folder from an absolute path. On an iPad the system can name one folder in
  iCloud Drive two ways (`/var/mobile/…` and `/private/var/mobile/…`), and the
  strip then fails.

<a id="STOR-D5"></a>

### The play file — `<Play>.proscenium`

<a id="STOR-40"></a>

**STOR-40** One JSON file per play holds the workspace manifest, binder and per-script card index. It is registered as a
document type (`org.habiby.proscenium.play`, conforming to `public.json`) so
Finder shows it with the app's icon and kind "Proscenium Play", and
double-clicking it opens the play. The `.fountain` type is registered too, so
a script opened from Finder opens its play: the app exports
`org.habiby.proscenium.fountain` (conforming to `public.plain-text`) for the
extension, because macOS otherwise gives a `.fountain` file a dynamic type no
app can claim. `.fdx` is claimed by extension only, as an Alternate viewer, so
whichever app owns `.fdx` keeps it (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). Routing is docs/app/keeping-work/storage-and-file-format.md#STOR-D12's "Opening a file from
Finder".

```json
{
  "kind": "proscenium/play",
  "schemaVersion": 1,
  "id": "01KYFQCPT4C7J7D6VPZPJMSSJ5",
  "status": "drafting",
  "logline": "A daughter comes home to say why she left, and stays.",
  "created": "2026-07-26T17:26:01Z",
  "modified": "2026-09-05T20:11:03Z",
  "generator": { "app": "Proscenium", "version": "1.0.0" },
  "settings": {
    "format": "dg-modern",
    "sceneAnchors": "manifest",
    "autosave": { "debounceMs": 600, "maxWaitMs": 2000 }
  },
  "binder": [
    { "id": "01KYFQCPRAN26GEJ79GA4HQAVM", "type": "script", "path": "The Weight of Water.fountain" },
    {
      "id": "01KZWAQXMK01JPCPCHNMV49KZW",
      "type": "folder",
      "path": "Characters",
      "children": [
        { "id": "01KZ9X6P37ZBEC33GDEYDAV3DE", "type": "character", "path": "Characters/Sophie.md" }
      ]
    },
    {
      "id": "01KZWAQXMKNVQ76SJDH2VDNTPG",
      "type": "folder",
      "path": "Notes",
      "children": [
        { "id": "01M0B52KSK1QGWNNT7H2KCANQ0", "type": "outline", "path": "Notes/Outline.md" }
      ]
    }
  ],
  "scripts": {
    "01KYFQCPRAN26GEJ79GA4HQAVM": {
      "scenes": [
        {
          "id": "01J9ZS1AAAAAAAAAAAAAAAAAA1",
          "anchor": { "ordinal": 0, "headingHash": "6eafa9b29d1b9810", "embeddedId": null },
          "card": { "color": "oxide", "status": "draft", "label": "setup", "boardNote": "land the arrival harder" }
        }
      ],
      "orphans": [],
      "castHidden": ["VOICE"]
    }
  }
}
```

| Field | Meaning | Requirement |
| --- | --- | --- |
| `kind` | Always `"proscenium/play"`. | <a id="STOR-41"></a>STOR-41 |
| `schemaVersion` | Integer. Forward-only (docs/app/keeping-work/storage-and-file-format.md#STOR-D14). | <a id="STOR-42"></a>STOR-42 |
| `id` | The play's ULID. | <a id="STOR-43"></a>STOR-43 |
| `status` | Optional free-form workflow label shown on the Plays screen (`Drafting`, `Revising`…), matched to the list in Settings whatever its case (docs/app/organizing/workspace-model.md#WORK-105). Absent shows as No Status. | <a id="STOR-44"></a>STOR-44 |
| `logline` | Optional one line, shown on the Plays screen, editable there. | <a id="STOR-45"></a>STOR-45 |
| `drafts` | Optional. The play's saved drafts, keyed by each draft's binder id: `of` (the binder id of the script it was saved from), `savedAt` (ISO-8601 UTC) and `sha256` (of its bytes as saved) ([STOR-203](#STOR-203)). Present, the play file's `schemaVersion` is 2 ([STOR-204](#STOR-204)). | <a id="STOR-207"></a>STOR-207 |
| `renamedFrom` | Optional. The name the play's script still carries after the play was renamed: the top-level script named so takes the play's name when the play next opens, and this goes ([STOR-208](#STOR-208)). An app that does not know it keeps it. | <a id="STOR-202"></a>STOR-202 |
| `created`, `modified` | ISO-8601 UTC. `modified` moves only when this file's canonical content changes, so a synced play file is quiet while the writer types. | <a id="STOR-46"></a>STOR-46 |
| `generator` | App and version that last wrote the file. Provenance only. | <a id="STOR-47"></a>STOR-47 |
| `settings.format` | A script-format **id** from `formats/` (`dg-modern` is the default written into new plays). Never format values. Unknown id resolves to the default with a notice. | <a id="STOR-48"></a>STOR-48 |
| `settings.language` | Optional BCP 47 writing and export language. Absent means `en-US`. Play Language… saves the canonical code through the guarded play-file writer, and every export reads it ([FMT-226](../formatting/formats-and-layout.md#FMT-226)). Script spelling selects American (`en-US`, or bare `en`) or British (`en-GB`) English; other languages have no bundled dictionary. Independent of `settings.format`. | <a id="STOR-49"></a>STOR-49 |
| `settings.sceneAnchors` | `manifest` (default) or `embedded`: how a card is bound to its scene (docs/app/keeping-work/storage-and-file-format.md#STOR-D6). | <a id="STOR-50"></a>STOR-50 |
| `settings.autosave` | Debounce and max-wait in ms (docs/app/keeping-work/storage-and-file-format.md#STOR-D13). | <a id="STOR-51"></a>STOR-51 |
| `binder[]` | The ordered tree. Folders carry `children[]`; leaves carry `path`. `type` ∈ `script · folder · character · document · outline · reference`. **No `title` field**: the title is the filename. **No `index` field**: card data is in `scripts`. | <a id="STOR-52"></a>STOR-52 |
| `scripts{}` | Keyed by the script's binder id. Each holds `scenes[]` (in script order), `orphans[]`, and optional `castHidden[]`, `castKept[]` ([STOR-194](#STOR-194)), `frontMatter` ([STOR-195](#STOR-195)) and `versionPrint` ([STOR-196](#STOR-196)). Only what Fountain cannot express. | <a id="STOR-53"></a>STOR-53 |

<a id="STOR-54"></a>

**STOR-54** **There is no title in the file.** The play's name is the folder's name; the
script's is its filename. The `Title:` key on the Fountain title page is the
*printed* title and may differ (a subtitle, capitals), which is a real
distinction, not a duplicate.

<a id="STOR-55"></a>

**STOR-55** **What is deliberately not here.** No `_act`, `_heading`, `_synopsis`,
`sourceHash`, or per-script `modified`. All of those are derivable from the
script and belong in the app's cache (docs/app/keeping-work/storage-and-file-format.md#STOR-D10). The play file changes only when
the writer changes something the file owns: a card, an order, a setting, a
scene coming into or leaving existence. Under folder sync, a file that rewrites
on every keystroke is a file that conflicts.

<a id="STOR-56"></a>

**STOR-56** **Serialization (normative).** UTF-8, keys in the order shown above, 2-space
indent, LF, single trailing newline. Deterministic bytes for deterministic
sync. Readers validate the known fields and nested shapes and **preserve
unknown keys on rewrite**. Anything another program adds survives the app.

<a id="STOR-57"></a>

**STOR-57** Reads distinguish a valid play, a newer unsupported schema, malformed bytes,
an absent file, and an unreadable file. Neither malformed nor unreadable data
can become a write baseline. Discovery still shows a play with damaged
metadata. Its raw original opens in a read-only, focusable sheet with Show in
Finder and Try Again; no repair is guessed and no bytes are replaced. A newer
schema remains protected on every commit, including a rebase read.

<a id="STOR-58"></a>

**STOR-58** **Several play files in one folder** (a sync duplicate such as `Reason for
Leaving 2.proscenium`): the one named for the folder is the play; the others
are listed under Changes as other versions of the play file, never silently
merged or removed.

<a id="STOR-D6"></a>

### Scripts

<a id="STOR-59"></a>

**STOR-59** **Fountain, one file per script**, scenes inside. The script is canonical for
everything Fountain can express: text, scene order, `#`/`##` act and scene
sections, `=` synopses, `[[ ]]` notes, the title page. Reordering a card on
the corkboard moves the scene block inside the `.fountain`.

<a id="STOR-60"></a>

**STOR-60** House mapping: Act ⇄ `#` section, Scene ⇄ `##` section; a forced scene
heading (`.A kitchen. Night.`) is an optional setting line inside a scene.
Sections round-trip losslessly as Fountain; other tools keep them and simply
do not print them centered.

<a id="STOR-61"></a>

**STOR-61** **Card metadata** (`scripts[id].scenes[].card`): `color` (a palette token),
`status` (a writer-defined label, up to 40 characters, empty for no status), `label` (one chip),
`boardNote` (free text). These four are canonical in the play file because
Fountain has nowhere to put them. `castHidden[]` is the other: ALL-CAPS cue
names the writer has deliberately removed from the cast tools list. The printed page initially follows that list, but a custom Characters page is independent. The Cast
surface adds every speaker automatically, so without this record a removal
would come back on the next save.

<a id="STOR-D110"></a>

<a id="STOR-195"></a>

**STOR-195** **A script's pages before the script are files in a folder the play file names.** `scripts[id].frontMatter = { "folder": "<binder id>" }` names the binder folder whose Markdown children, in binder order, are that script's pages before the script ([docs/app/formatting/formats-and-layout.md#FMT-169](../formatting/formats-and-layout.md#FMT-169)). `scripts[id].backMatter = { "folder": "<binder id>" }` names, the same way, the folder of its pages after the script ([docs/app/formatting/formats-and-layout.md#FMT-174](../formatting/formats-and-layout.md#FMT-174)): absent, nothing follows the script; it is made, named Back Matter and placed just below the script, with the first such page, each file created and never written over, the folder and its claim in one write of the play file. A reader refuses a claim that is not an object naming a folder's id, and an app that does not know `backMatter` keeps it and shows the folder as any folder. A play begun blank is made with its Front Matter folder already claimed and holding two files, `Title Page.md`, the title page from its fields, and `Characters & Setting.md`, the Characters & Setting template's page, its heading over the cast as a field and then a SETTING heading ([docs/app/formatting/formats-and-layout.md#FMT-183](../formatting/formats-and-layout.md#FMT-183)), each written before the play file as the script is, the script in acts and scenes or as one continuous play ([docs/app/organizing/workspace-model.md#WORK-109](../organizing/workspace-model.md#WORK-109)); a play begun from a script the writer already had is made with no folder, its pages as that script's title page says them. The folder's name is the writer's (STOR-27 reserves none): it may be renamed or moved, and a page is any `.md` file directly in it. A page file is the prose editor's Markdown, with a YAML header only when it says something (`layout: title` or `layout: third`, `export: false`), field tokens for the play's details, and on a title page a `<!-- proscenium:foot -->` line before what sits at the foot. A paragraph of a page with no words that is centered or at the right is written as a comment of its own, `<!-- proscenium:line=center -->` or `<!-- proscenium:line=right -->`, and read back as that empty line ([docs/app/formatting/formats-and-layout.md#FMT-177](../formatting/formats-and-layout.md#FMT-177)); a reader takes the comment so in any document, and only a page's writer writes it. Where a writer put a block of a page is kept the same way ([docs/app/formatting/formats-and-layout.md#FMT-182](../formatting/formats-and-layout.md#FMT-182)): `<!-- proscenium:place rows=3 cell=24 beside -->` on the line above a paragraph or a heading, any of the three (the blank rows above it, the cell its lines start at, that it stands beside the block before it); `<!-- proscenium:line -->` for a blank row with words under it; and `<!-- proscenium:head -->`, a line of its own above the foot's, under what is set from the top of the sheet. A text box of a page is its paragraphs between `<!-- proscenium:box … -->`, which holds its place, `width=` in cells and `border`, and `<!-- proscenium:box-end -->` ([docs/app/formatting/formats-and-layout.md#FMT-216](../formatting/formats-and-layout.md#FMT-216)). A reader keeps any `<!-- proscenium:… -->` line whose name it does not know, alone on its line, as it was written and where it stood, and never prints it, so a page written by a later copy of the app loses nothing in an older one; a box's opening line keeps a setting the reader does not know the same way. Any page may have a foot. A field token may carry settings after its name, each a word, an equals sign and a word (`{contents acts=plain}`, [docs/app/formatting/formats-and-layout.md#FMT-184](../formatting/formats-and-layout.md#FMT-184)); a reader keeps one it does not know as it is written. `{cast}` is everyone who speaks in the script, worked out for whoever lays the pages out and never written to the script's title page. Absent, the pages are the title page's keys, as before; the first edit of one writes them all as files in a new folder just above the script, creates each file and never writes over one, names the folder and its claim in one write of the play file, and only then writes the script without the keys `Title Page Text`, `Characters Page Text`, `Opening Notes`, `Opening Notes First`, `Production Notes Text`, `Characters`, `Setting`, `Time` and `Place`, the script kept in Version History first. A folder named and gone means no pages. Keys a script with a folder still holds (written by an older copy of the app) are kept in Version History and taken out at the next save of a page.

<a id="STOR-196"></a>

**STOR-196** **Where a play's version prints is the writer's decision, kept in the play file.** The version itself is a detail of the script's Fountain title page, `Version:` ([docs/app/formatting/formats-and-layout.md#FMT-185](../formatting/formats-and-layout.md#FMT-185)). Where else it prints is `scripts[id].versionPrint`: `{ "in": "none" }` for the title page only, or `{ "in": "header" }` / `{ "in": "footer" }` with `"side"` one of `"left"`, `"center"` and `"right"`, and nothing else in it. Never the `.fountain`: a print setting written into the title page would be read by every other Fountain reader as one of the play's details. Absent, the version prints in the header on the first side the play's format leaves empty, so a play written before the key existed, or by an app that does not know it, prints as it always did until it has a version. A reader refuses any other shape, as it refuses a malformed `castKept[]`; an app that does not know the key keeps it.

<a id="STOR-194"></a>

**STOR-194** **Names the writer kept in their own case.** The document menu's Capitalize Character Names in Directions… ([docs/app/writing/editor-ux.md#EDIT-208](../writing/editor-ux.md#EDIT-208)) lists every name in the directions in lower case, and an occurrence the writer unticks is not offered again, after a reopen as before it ([docs/app/writing/editor-ux.md#EDIT-209](../writing/editor-ux.md#EDIT-209)). That is play-file state, like `castHidden[]`, because it is the writer's decision and Fountain has nowhere to put it:

- **Where.** `scripts[id].castKept[]`, after `castHidden[]`. Never the `.fountain`: a mark of case in the script would be read by every other Fountain reader as text. An empty list is no key.
- **What an entry names.** One occurrence: `{ "name": "JUNE", "line": "0a1b2c3d", "nth": 0 }`. `name` is the name in capitals. `line` is the key of the direction it stands in: its words in capitals with white space as one space, hashed (FNV-1a, 32 bits, eight hex digits), so the key is the same after the occurrence or another name on the line is capitalized, which is all the command changes, and none of the line's words are written. `nth` is which appearance of the name on that line it is, counting whole words in any case. A scene's anchor is not used: a direction moved between scenes keeps its decline. A reader refuses an entry of any other shape.
- **Who reads and writes it.** The command alone (`keptAfter`, `src/editor/names-in-directions.ts`). It skips an occurrence an entry names; when it applies it adds its unticked occurrences and drops every entry that no longer names a line holding the name that many times, so the list never outgrows the script; and when that is the list the file already holds it writes nothing. The typing rule needs none: after a reopen no word is changed by a key typed after it ([docs/app/writing/editor-ux.md#EDIT-204](../writing/editor-ux.md#EDIT-204)).
- **What it costs.** A play-file write when the command applies, which is a change the writer made ([STOR-46](#STOR-46)), and nothing while they type.

<a id="STOR-62"></a>

**STOR-62** **Scene identity.** Each scene record carries an `anchor` so its card survives
edits, external edits, and reorders:

- <a id="STOR-63"></a> **STOR-63** `embeddedId`: present only when `settings.sceneAnchors == "embedded"`; the
  app writes `[[id:<ULID>]]` after the heading. Strongest, visible in the
  source, off by default.
- <a id="STOR-64"></a> **STOR-64** `headingHash`: hash of the normalized, act-qualified heading path
  (`ACT TWO ▸ SCENE 1`). Survives reorders; breaks on a retitle.
- <a id="STOR-65"></a> **STOR-65** `ordinal`: index at last write. Positional fallback.

<a id="STOR-66"></a>

**STOR-66** **Reconciliation on open and on every external change:** parse the script;
bind each scene to a record by embedded id, then heading hash (nearest ordinal
breaks ties), then ordinal; new scenes get a fresh ULID and default card;
records with no scene move to `orphans[]` and are **retained, never deleted**
(I7). The writer can reattach or discard an orphan. Then rewrite `scripts[id]`
only if something canonical changed.

<a id="STOR-D101"></a>

#### Freely written opening pages

<a id="STOR-67"></a>

**STOR-67** The Fountain title page may carry `Title Page Text`, `Characters Page Text`,
`Opening Notes`, and `Opening Notes First`. The three text values are JSON
strings containing the prose editor's Markdown; JSON escaping preserves blank
lines, literal quotes and line breaks without terminating the Fountain title
page. The ordering value is `true` or `false`. Missing text fields retain the
legacy generated page; a present empty string explicitly omits that page.
`Characters:` remains the cast tools' ordered names and descriptions.
`Setting:`, `Time:` and `Place:` remain readable and are converted to prose
only when the opening notes are first written, in Cast & Pages or on their page. Unknown and malformed extension values stay
in the unknown-key bag. Other Fountain applications may not render these
application-specific opening-page fields.

<a id="STOR-193"></a>

**STOR-193** The title page may also carry `Production Notes Text`, the
production notes page's Markdown as one JSON string, escaped as the text
values above ([docs/app/formatting/formats-and-layout.md#FMT-160](../formatting/formats-and-layout.md#FMT-160),
[docs/engineering/fountain-model.md#EDIT-199](../../engineering/fountain-model.md#EDIT-199)).
No page is generated behind it: a missing key and a text with no word to
print both print none, and the app writes the key only for notes that
print. A malformed value stays in the unknown-key bag. A version of the app
from before the key keeps it there and writes it back unchanged.

<a id="STOR-68"></a>

**STOR-68** Prose alignment uses an inert `<!-- proscenium:align=center -->` or
`<!-- proscenium:align=right -->` comment before a paragraph or heading.
The page editor and PDF share the same interpretation. An unmatched comment
remains literal. Existing managed appearance markers stay in the file but are
hidden in the prose editor; new character notes start blank.

<a id="STOR-D7"></a>

### Documents

<a id="STOR-69"></a>

**STOR-69** Everything in the play that is not a script.

| Kind | File | Why it is a kind | Requirement |
| --- | --- | --- | --- |
| **document** | any `.md`, usually in `Notes/` | The default. A blank file: no front matter, no heading. The writer's first keystroke is the first byte. | <a id="STOR-70"></a>STOR-70 |
| **character** | `Character Notes/<Name>.md`, or `Characters/<Name>.md` in a play made before ([STOR-213](#STOR-213)) | Front matter `type: character`; the Cast surface reads it, the script's cues bind to it, and the app maintains a fenced Appearances section inside it. | <a id="STOR-71"></a>STOR-71 |
| **outline** | `Notes/Outline.md` | The Outline surface's scratchpad; at most one per play, created on the first keystroke, `type: outline` in front matter. | <a id="STOR-72"></a>STOR-72 |
| **reference** | anything not `.md` or `.fountain` | Listed, opened outside the app, never rewritten. | <a id="STOR-73"></a>STOR-73 |

<a id="STOR-213"></a>

**STOR-213** **A character's sheet is filed in the play's Character Notes or Characters folder.** The sheets the Cast reads and the script's cues bind to are the `type: character` files at any depth under a folder at the top of the play named `Character Notes` or `Characters`, matched as the disk matches names (in any case). A new play's binder shows `Character Notes` ([docs/app/organizing/workspace-model.md#WORK-60](../organizing/workspace-model.md#WORK-60)); a play made before keeps its `Characters`, and nothing renames either. A sheet the app makes (Cast's Add Notes, or a character from the binder's New at the top level) is written in whichever of the two the binder lists first at its top level, under the name that folder has on disk, and the row goes in that folder; in a play with neither it is written in `Character Notes/` and the row is made. A Markdown file with no front matter in either folder is read as a character sheet. A copy of the app from before this reads only `Characters`: there a new play's sheets open from the binder as documents, their front matter kept as written, and bind again in this copy.

<a id="STOR-74"></a>

**STOR-74** Typed documents carry `id`, `type`, `created` in YAML front matter plus the
fields their schema declares (`src/materials/schema.ts` is the one source for
the template, the editor, and this table). The front-matter `id` is how a file
moved in Finder keeps its binder identity. Documents carry no front matter at
all.

<a id="STOR-75"></a>

**STOR-75** A document is written only when the writer edits it. Opening and closing one
leaves its bytes alone: serializing normalizes Markdown, and a reformat nobody
asked for is a file event in a watched, synced tree.

<a id="STOR-D8"></a>

### Reconciliation: disk vs the play file

<a id="STOR-76"></a>

**STOR-76** Disk is truth for **existence and content**. The play file is truth for
**order, nesting intent, and card metadata**. On every open and on every
change the watcher reports:

- <a id="STOR-77"></a> **STOR-77** **A file on disk with no binder entry** is filed automatically: appended to
  the end of the folder it sits in, with a fresh id (or the id from its front
  matter, if it has one). No "unfiled" state for the writer to learn.
- <a id="STOR-78"></a> **STOR-78** **A folder entry whose directory does not exist** is an empty folder, not a
  missing one. The directory is created when its first file is written.
- <a id="STOR-79"></a> **STOR-79** **A script entry whose file is gone** stays in the binder, shown as not in
  the folder any more, with *Remove* and *Restore from Version History*. It carries
  card metadata and a version ring, and a script vanishing is exactly when the
  app should say something.
- <a id="STOR-80"></a> **STOR-80** **A document or reference entry whose file is gone** is removed from the
  binder and the removal is listed under Changes, so the writer can see it
  happened.
- <a id="STOR-81"></a> **STOR-81** An iCloud stub (`.<name>.icloud`) or a File Provider dataless file is the
  file, not an absence (docs/app/keeping-work/storage-and-file-format.md#STOR-D11).
  **Gone means gone a moment later too.** A walk that finds a row's file gone
  looks again a quarter of a second later, and only what is gone then is
  missing (STOR-79) or removed (STOR-80): a save that replaces a file can leave
  its name free for an instant (on Windows, STOR-178), as can a sync client
  renaming a download into place. The window's return once walked the folder
  in that instant and drew the script missing until the next walk.

<a id="STOR-82"></a>

**STOR-82** The app never deletes a file to fix a mismatch, and never deletes a script
entry on its own.

<a id="STOR-D9"></a>

### Writing safely

<a id="STOR-D102"></a>

#### Atomic writes (I3)

<a id="STOR-83"></a>

**STOR-83** Every write is temp + `fsync` + atomic installation. The temp file is a **hidden
sibling in the target's own directory**, `.<name>.<random>.tmp`, so it is on
the same volume as its target. A new file uses an exclusive rename; an existing
file uses an atomic exchange that retains the displaced inode until its bytes
have been checked. Cooperating app processes hold a per-file OS lock. The
parent directory is synced before success is reported.

<a id="STOR-84"></a>

**STOR-84** A durable intent in app data precedes installation. If the displaced bytes
differ from the accepted baseline, an immutable, hash-checked copy is kept in
app data before rollback is attempted. An interrupted exchange is recovered
before the play opens. A failed preservation or rollback keeps the intent and
remaining files, blocks ordinary writes, and asks the writer to reopen. The
saves of every file in a play keep their intents side by side, and each save
reads them for its own file's while the others come and go: an intent is
written whole under a temporary name before it takes its own, and one that
is gone by the time it is read belongs to a save that finished, including one
that Windows still holds at its name while it is removed and that refuses to
be read until it is gone. Neither stops the save reading it. Such a
failure can leave the hidden sibling until recovery completes; it is never
discarded merely because it is old. The watcher and reconciler ignore the
temporary-file pattern. **Copies kept during a save** in Changes lets the
writer read and copy preserved bytes without changing a canonical file.

<a id="STOR-178"></a>

**STOR-178** **On Windows the same floor holds, in Windows' own terms.** The
temporary sibling is made exclusively and marked hidden until just before it is
installed, since a rename keeps a file's attributes. An install is `MoveFileExW`
with write-through: NTFS journals the rename and has it on disk when the call
returns, which is what a folder's sync promises elsewhere. Windows has no sync
for a folder, so none is made, and a journal record's own name is as durable as
NTFS's journal makes it. The exchange is `ReplaceFileW`, which keeps the
displaced file at a side name (`.<name>.<token>x.tmp`, still a temporary
sibling), then a write-through move of the displaced file to the temporary
name. It is two renames where a Mac's is one, so for a moment the file's name is
free; nothing is lost in that moment, since the displaced file is held at its
side name, and recovery puts a file left there back where the journal looks
before it reads anything. The per-file lock is `LockFileEx`. A sharing
violation from an indexer, an antivirus scanner or a sync client is waited out
for up to two seconds and the step tried again; a file still held after that is
a failed save, which the next save tries again. A read waits out the same hold
for the same time, the read a save makes first among them: a program that
opens a file and shares it with no one refuses every reader too, as the app's
own exchange does for its moment. A file marked Read-only is
refused at once, before it is touched: waiting does not clear it, and a replace
of it renames it aside and back before Windows refuses it, in which moment a
listing found the script gone. A path is kept, compared and
shown in its plain form at any length, and Windows is given the `\\?\` form
where a call does not make it itself (the folder watch;
`src-tauri/src/long_path.rs`): the app does not declare itself long-path aware
and a writer's Windows does not allow it by default, so a play whose folder or
files pass Windows' old limit of 260 characters, as a long title a few folders
deep does, opens, saves and is watched as any other. So does a Plays folder on
a network share or a mapped drive, which Windows names by its share
(`\\server\share\…`): the open folder's root is kept in that plain form too,
as its grant is, and every play below it is found below the grant.

<a id="STOR-189"></a>

**STOR-189** **On an iPad, in iCloud Drive, the floor holds inside a file
coordinator's access.** A folder the writer picked in iCloud Drive is read and
written through a file coordinator, as Apple asks of a folder picked through
the document picker, so that iCloud's own process never meets a file half
listed, half read or half replaced
([docs/engineering/cross-platform.md#PLAT-68](../../engineering/cross-platform.md#PLAT-68)).
A listing and a read each run inside a reading access; a guarded write's hash
check and its atomic installation run inside one writing access
`.forReplacing`, held while the vault writes its hidden sibling and renames it
over the file, so nothing writes the file between the check and the replace.
The installation is the same exclusive rename or exchange, with the same
intent in app data: the coordinator says when it may run, never how. A
coordinator that hands back a different place for the file than the one asked
for (one that moved) gets nothing written: the write's lock, its intent and its
self-write token all name the place asked for. A folder on the iPad itself, or
the app's own Documents, is not in iCloud Drive and is written as on a Mac.

<a id="STOR-85"></a>

**STOR-85** On Android's Storage Access Framework, where same-directory rename is not
guaranteed, the backend writes a temp document, verifies length and hash, then
replaces via `DocumentsContract`; the contract is identical.

<a id="STOR-D103"></a>

#### Self-write suppression

<a id="STOR-86"></a>

**STOR-86** The vault records a `(path, hash, generation, time)` token before installation
makes bytes visible. A committed generation retires older tokens; failed
writes revoke theirs. Reading, hashing and classifying a watcher observation
share the token lock, so an old own-write token cannot hide a later external
rollback. The watcher retries failures, rescans after errors and directory
changes, and periodically checks the complete tree. An uncertain scan keeps
the previous map. The status bar exposes recovery as **Checking file changes…**;
returning to the app also revalidates open files on desktop. A re-read the app
makes itself that finds the bytes it already knows says nothing, even while a
save of its own is under way: back in the window after a refused save, the
re-read and the save's retry start together, and the old bytes, held for the
write and decided after it, once read as a change from outside, so the app
reloaded its own words. The Changes ledger records only the bytes the change
it heard of left: bytes newer than those are another change's, or a save of
the app's, whose baseline the save writes itself. A folder just
opened is not in recovery while its watch starts: for its first two seconds
nothing is shown or said, and a start that takes longer is shown and said as
any recovery is (src/app/watcher-words.ts).

<a id="STOR-D104"></a>

#### External change (the safety-critical path)

```
on change(file, newHash):
  if newHash == lastWrittenHash[file]: return           # our own write
  if file not open: invalidate cache; return
  if buffer clean: snapshot ours as version "pre-reload"; reload      # I1 holds
  else: banner "changed outside this window" [Keep this · Use the other · See both]
        buffer untouched, autosave for this file paused until chosen  # I1, I6
```

<a id="STOR-87"></a>

**STOR-87** The banner is ambient, never modal (I6). *See both* is a diff. Every choice is
preceded by a **pinned** version of the side being replaced, so it is
reversible from Version History.

<a id="STOR-D105"></a>

#### Collision on write (I2)

```
write(file, bytes):
  if on-disk hash != expected:
      if file is the play file: return STALE(current)    # caller rebases once, retries
      else: pin version(bytes, reason "collision"); return COLLISION   # banner as above
  install_with_exchange_and_displaced_content_check(file, bytes)
  expected = hash(bytes)                               # only after durable success
```

<a id="STOR-88"></a>

**STOR-88** **The app never writes a conflict file into the play folder.** Both versions
are still kept: theirs stays on disk, ours becomes a pinned version. The play file is the one file with several
legitimate writers (the reconciler, card edits, sync), so it rebases rather
than collides: re-read, rebuild the change on the new base, retry once; a
second mismatch is reported, never looped.

<a id="STOR-188"></a>

**STOR-188** **A write's answer never undoes a newer version of the play file.**
The answer to a write of the play file comes after its bytes are durable, and
in that moment another writer can replace the file; the watcher can report
their version, and the app show it, before the answer arrives. The app takes
up the version it wrote only while it still holds the version that write
replaced. Holding any other, it reads the play file again and shows what is
there. A read of the play file that an answer overtakes is read again too.
Before this, the binder went back to the app's own older order, the disk
kept the other writer's, and no later event said so.

<a id="STOR-89"></a>

**STOR-89** An expected nonempty hash against a missing file is a collision, never
permission to recreate it. A stub or dataless file is unavailable, never an
empty baseline. Each operation also checks the opened root's device and inode;
a different folder later occupying the same path does not inherit authority.

<a id="STOR-D106"></a>

#### Moving files and their metadata

<a id="STOR-90"></a>

**STOR-90** A binder move or rename holds an OS lock for the play root and writes a durable
intent in app data before moving bytes. It records the item ID, old and new
paths, source identity and the metadata operation to replay. Destinations are
exclusive. Case-only renames journal the intermediate hidden name too. The
metadata operation is rebased by item ID against the latest valid play file;
unrelated edits and newly discovered descendants are retained. Trash undo
reinserts only its removed subtree and records into the current tree.

<a id="STOR-91"></a>

**STOR-91** Opening the play completes pending moves before reconciliation. While an
intent is unresolved, only its declared metadata file may be written. The
intent is removed only after metadata and directories are synced. A rollback
refuses an occupied original path and does not clear the intent until metadata
has been checked again. If completion is uncertain, editing remains blocked
with an explanation rather than writing to a guessed path.

<a id="STOR-D107"></a>

#### Several writers inside the app

<a id="STOR-92"></a>

**STOR-92** A file can have more than one writer in the app itself: the script has
autosave, board moves, restores and Keep this; a sheet has every pane showing
it, the inspector's fields and the appearances sync; the outline note has its
scratchpad. The same floor holds between them as against the outside world:

- <a id="STOR-93"></a> **STOR-93** **One at a time.** Each file's writes go through one line, and each expects
  the hash the write before it left.
- <a id="STOR-94"></a> **STOR-94** **Written on a version.** A buffer says which version of the file its words
  were written on — a sheet's, and the outline note's. A save whose version has
  since been replaced meets the banner rather than writing over words the
  writer never saw. A save the disk refused never became a version: words
  written on it count as written on what it was built on. An app-side
  write (the appearances sync) never replaces a buffer that holds unsaved
  words, and skips a sheet while it does.
- <a id="STOR-95"></a> **STOR-95** **Nothing unsaved goes with its buffer.** An editor that goes away — its
  tab switched, its pane split — hands what it holds, unsaved or still on its
  way, to the next editor of that file, each set of words to one editor.
  Leaving a play, closing a sheet's last tab, and trashing an open sheet or
  script land what they can and keep the rest as pinned `collision` versions.
  A script switch that cannot keep its words does not happen, and neither does
  a quit, unless the writer says to (docs/app/keeping-work/storage-and-file-format.md#STOR-D13).
- <a id="STOR-96"></a> **STOR-96** **Belongs to where it was asked.** A write, a card commit or a binder op
  that finishes after the writer has moved to another script or play acts on
  the one it was made for, or not at all. Opening a play, choosing a Plays
  folder and every binder op share one line, so leaving a play waits for a
  rename in progress instead of running it against the Plays folder.

<a id="STOR-D108"></a>

#### When the disk refuses a write

<a id="STOR-97"></a>

**STOR-97** A write can be refused outright: the file or its folder is locked in Finder,
the disk is full or read-only, the folder has gone, the writer may not change
it, or the drive stopped answering. Nothing is written (I3), and the buffer keeps
the words (I1); every authored buffer's recovery copy (docs/app/keeping-work/storage-and-file-format.md#STOR-D10) holds them within seconds.


- <a id="STOR-98"></a> **STOR-98** **One plain sentence for each cause**, in docs/app/keeping-work/storage-and-file-format.md#STOR-D1's vocabulary, never the OS's
  words: what happened ("“Hamlet” is locked in Finder.", "The disk is
  full."), that the words are still here — and that a copy is
  kept, except on a full disk, which is usually app data's disk too — and what
  would let the save go through. `src/storage/save-failure.ts` holds the
  mapping. The OS's words stay out of sight; diagnostics keep a code for each
  cause (`E-SAVE-LOCKED`, `E-SAVE-DISK-FULL`, …; docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D5).
- <a id="STOR-99"></a> **STOR-99** **Said once.** Autosave tries again at every pause in the typing, and when
  the window comes back into focus, since the writer was most likely in Finder
  doing what the sentence asked. A retry refused for the same reason says
  nothing new; the status line says "Not saved" until a save lands, and the
  save that lands is said too. A different reason is said again.
- <a id="STOR-100"></a> **STOR-100** **A change the writer asked for** (a card moved, a version restored, Keep
  this) that a refused write stopped says the same cause, and that nothing
  changed.
- <a id="STOR-101"></a> **STOR-101** **Words leaving the window.** Closing a refused sheet, or leaving the play,
  keeps its words as a pinned version and says so, with the cause. Its recovery
  copy also protects words while the window remains open.
  Quitting keeps them the same way, and says so when the play next opens (docs/app/keeping-work/storage-and-file-format.md#STOR-D13).
- <a id="STOR-102"></a> **STOR-102** **What only the vault can see.** macOS reports a Finder lock as EPERM, which
  is also what a privacy or sandbox refusal looks like, and a play on a
  disconnected drive as EACCES. The vault checks the lock flag and whether its
  own folder still exists, and names what it saw in front of the OS's words:
  `locked:`, `folder-locked:`, `folder-gone:`.
- <a id="STOR-103"></a> **STOR-103** **A write never makes the folder it belongs in.** A write into a play whose
  folder has gone, moved in Finder or on a drive that was disconnected, is
  refused.

<a id="STOR-D109"></a>

#### Invariants

- <a id="STOR-104"></a> **STOR-104** **I1** No silent loss of an unsaved edit.
- <a id="STOR-105"></a> **STOR-105** **I2** Both sides of a collision are kept: one on disk, one as a pinned
  version.
- <a id="STOR-106"></a> **STOR-106** **I3** Atomic writes only.
- <a id="STOR-107"></a> **STOR-107** **I4** Never break on bad input: an unparseable script or a malformed play
  file opens as raw text with a notice; the play still opens.
- <a id="STOR-108"></a> **STOR-108** **I5** No canonical datum in two places.
- <a id="STOR-109"></a> **STOR-109** **I6** Quiet, non-blocking surfacing.
- <a id="STOR-110"></a> **STOR-110** **I7** Orphaned card records are retained.
- <a id="STOR-111"></a> **STOR-111** **I8** The app writes nothing into a play folder that the writer did
  not create, except the play file and the momentary temp file.

<a id="STOR-D10"></a>

### App data: Versions, Changes, recovery, cache

<a id="STOR-176"></a>

**STOR-176** Tutorial practice is retained writing under app data, outside the Plays folder, in one practice play per course ([TUT-10](../preferences-and-help/tutorials.md#TUT-10)). Native code derives its root; callers supply only a validated session ID. The first lesson of a course, and every Start Over, reserve an exclusive directory at `tutorials/sessions/<sessionId>/Practice Play/` with a new play identity; every other lesson, Continue, a demonstration, a skip and a fix continue the course's play, which progress names ([STOR-170](#STOR-170)). The guide's own edits go only to that practice play, add or convert, and never remove the writer's words. Symlinks and path escapes are refused. Ordinary editor, manifest, note, recovery and Versions writers operate within that grant. Start Over and Reset preserve every earlier practice play. Deleting app data deletes practice; it is not a backup. It replaces [STOR-169](../../engineering/withdrawn-requirements.md#STOR-169), which gave every attempt its own play.

<a id="STOR-170"></a>

**STOR-170** Progress is separate from writing: `tutorials/progress.json`, version 1, with invitation disposition, lesson/step IDs, outcomes and retained-attempt identities, never script text or keystrokes. Writes hold the OS lock `progress.lock`, compare the accepted content hash, then write atomically. Unknown or corrupt progress disables ordinary progress writes and suppresses unsolicited invitations. Explicit Reset Progress preserves the previous bytes in `progress-preserved-<hash>.json`, clears lesson checkmarks, keeps every practice attempt and leaves the invitation dismissed. A progress failure never claims writing was saved.

<a id="STOR-171"></a>

**STOR-171** Keep as a Play settles every practice buffer before copying. It reserves a unique directory exclusively in the selected Plays folder, copies all files with create-only guarded writes, preserves binary references, verifies their bytes and writes the renamed `.proscenium` discovery signal last with a fresh play ID. It leaves the original practice intact on success or failure and retains incomplete copies after a failure. Opening the verified copy is a separate explicit choice.

<a id="STOR-172"></a>

**STOR-172** Tutorial transitions use the normal workspace settlement queue and preserve the selected Plays folder, bookmark, last real play and real-work layout. Progress never forces a paused guide open at launch. The catalogue discovers saved sessions independently of progress. An inactive attempt may move to recoverable Trash; an open attempt must be stopped first.

<a id="STOR-173"></a>

**STOR-173** Existing practice under `tutorials/practice/` remains readable and discoverable without moving or rewriting its files. Existing version-1 progress, including lesson outcomes and folder identities, remains resumable. Legacy copy sources are resolved only below that native app-owned practice root; no caller supplies an arbitrary source root.

<a id="STOR-113"></a>

**STOR-113** Everything disposable or local lives under the app's own data directory,
keyed by play id, never inside the Plays folder:

```
<app data>/
├── settings.json                      ← Plays folder bookmark + hint, accent, dictionary…
├── transactions/<root-device-inode>/  ← durable save/move intents, OS locks, saved copies
├── tutorials/                         ← retained practice, not disposable cache
│   ├── progress.json                  ← versioned invitation, steps, outcomes and attempts
│   ├── progress.lock                  ← stable native OS lock
│   ├── progress-preserved-<hash>.json  ← prior progress kept on reset
│   ├── sessions/<sessionId>/Practice Play/ ← one ordinary play per course
│   ├── practice/                      ← earlier practice, retained in place
│   └── trash/                         ← iOS/Android only: practice deleted (Proscenium’s Trash)
├── trash/                             ← iOS/Android only: what was deleted with the Plays folder open
├── formats-trash/                     ← iOS/Android only: the writer's formats deleted
└── plays/<playId>/
    ├── versions/<scriptId>/<ts>-<reason>.fountain    ← the version ring
    ├── changes/                       ← baselines and before-texts for the Changes surface
    ├── recovery/<itemId>/<owner>.snapshot ← independently owned crash copies
    ├── recovery-owners/<itemId>/<owner>.lock ← OS ownership locks
    ├── kept-at-quit.json              ← what the last quit put in Version History, said at next open (§13)
    ├── cache/                         ← derived scene labels, counts, hashes
    └── trash/                         ← iOS/Android only: what was deleted in the play
```

Each `trash/` above, and `formats-trash/`, is a ring of Proscenium’s Trash,
the recoverable delete on a system with no trash of its own
([docs/engineering/cross-platform.md#PLAT-16](../../engineering/cross-platform.md#PLAT-16)):
each thing deleted kept whole as `<local time>-<name>`, and a `manifest.json`,
written atomically, saying where each came from and what the page said of it,
so Put Back returns it there, never over anything
([docs/engineering/cross-platform.md#PLAT-73](../../engineering/cross-platform.md#PLAT-73)).
What a ring has kept 30 days is removed for good
([docs/engineering/cross-platform.md#PLAT-74](../../engineering/cross-platform.md#PLAT-74)).

<a id="STOR-175"></a>

**STOR-175** On a sandboxed Mac app data resolves inside the app's container.
Deleting this directory keeps personal plays outside it, but deletes retained
tutorial practice, local history and any unsaved words whose only surviving
copy is recovery data. App data containing practice must not be treated as a
disposable cache.

<a id="STOR-115"></a>

**STOR-115** **Versions.** Snapshots of a script's, a sheet's or outline notes' state:
first save of a session (with the text that save was made over, just before
it, so a session's changes have a start — and likewise the first save after a
change arrived from outside), then at most one `save` per 5
minutes, and one more once saves have gone quiet for 2 minutes, so each
sitting ends on what was written; plus always-on `pre-reload`, `pre-keep`,
`pre-restore`, and `collision`. Opening keeps none. Identical content dedups, except that a pinned
reason never dedups into an unpinned entry. Ring of 300 per
script, oldest pruned, **except pinned reasons** (`collision`, `pre-keep`,
`pre-reload` taken at a banner, `recovery`), which are never pruned. Unsaved
words that cannot reach the file when the writer leaves a script (behind a
banner, or refused by the disk) are kept as a `collision` version; if even that
fails, a switch to another script does not happen. Restore goes through
the same guarded write as any edit, after a `pre-restore` version, so restores
are reversible. Content comes from the session, not the disk, because before
an external reload only the session still holds "ours".

<a id="STOR-116"></a>

**STOR-116** **Recovery.** Every unsaved script, sheet and outline buffer is copied every
five seconds, including live, gated and parked variants and an outline whose
first file could not be created. A first save refusal also requests an immediate
copy. Copies use atomic writes and directory sync in app data. In the ordinary
case autosave gets there first; recovery protects words while a banner, refused
write or missing folder prevents that save.

<a id="STOR-117"></a>

**STOR-117** Each independently owned buffer writes `recovery/<itemId>/<owner>.snapshot`
under a stable OS ownership lock. One process cannot overwrite, read for
recovery, or remove a live owner's copy. Detaching releases ownership without
deleting words. On reopen the app claims abandoned owners independently; legacy
`recovery/<itemId>.snapshot` files are also read. Preserving a copy while typing
continues allocates a new owner for subsequent text. Replacement sheet/outline
copies must all succeed before obsolete copies can be retired.

<a id="STOR-118"></a>

**STOR-118** On opening a script, each abandoned copy matching the file can be removed;
every other copy is pinned as a `recovery` version before its original is
removed. A failed pin leaves the original intact. Eligible copies are offered
newest first ("Proscenium closed before these changes were saved": Review or
Discard). Applying one requires the writer's choice and the guarded restore
path. The decision is a pure function of snapshot time, file time and content
(`src/storage/recovery-policy.ts`). Abandoned sheet and outline copies remain
readable and selectable under **Recovered document copies** in Changes,
including a first outline without a binder entry; reading one never writes to
the play. These originals are retained.

<a id="STOR-119"></a>

**STOR-119** **Changes.** One timeline of the play, newest first: the writer's own
sittings, read from Version History, and what changed in the play outside this window
since the writer last saw it, with the previous text kept so each change can be
put back. A sitting is a run of versions, of any document, with no gap over 30
minutes and no change from outside between them; one after such a change
starts from the text that change left, so it is never counted as the
writer's. A change's entry is stamped when it was heard, and the copy kept
because it arrived counts as just before it, so their order never depends on
which was written first. A sitting made of nothing but such copies, each kept
for a change the list shows, is not listed: it says again what those changes
say, and the change's own entry carries its way back ([STOR-184](#STOR-184)).
An entry chosen shows what changed in each document, as a whole or one version
against the one before, with a restore through that document's guarded write
(a document not open is opened first). ↑ and ↓, or Newer and Older, move from
one entry to the next and choose it. Where a change was made filters it:
**All**, **On This Mac** (On This PC, On This iPad), since each device keeps
its own versions, and **Somewhere Else**, the words a change from outside's
row says it in. One document filters it too. **Version History…** opens it on the writer's own versions of the
document in front. Changes from outside are also the surface a writer meets
when the iPad, iCloud, or Dropbox did something while the app was closed. Its store (baseline per file, before-text per
entry, an append-only ledger) lives here, not in the play. Store instances and
queues are play-scoped. An entry is a difference from the baseline, the last
text this device showed the writer or wrote itself; every write the app lands
moves it, at the guarded write rather than at each caller. A watcher event,
the watcher's start-up scan and a return to the app are only reasons to look:
the same bytes record nothing, and a file with no baseline gets one instead of
an entry, so the next change to it has a diff and a way back. Revert verifies
the reviewed after-hash, pins the exact current content under the item's ID,
then writes against that hash; newer or unsaved words require a fresh choice.

<a id="STOR-177"></a>

**STOR-177** **A change is read on the page.** Every comparison Changes opens (a
sitting, one version against the one before, a change from outside, another
version left by a sync) has two looks, chosen once for all of them and
remembered on this Mac: **On the Page**, which Changes opens in, and **Line by
Line**. On the Page is a redline: the text as it now stands, the words that
were cut struck through and the words that were added underlined where they
stand, a rule in the margin beside every block a change touched, and the
unchanged stretches left out, with a few blocks kept around each change. A
script is drawn as the script, its elements in the play's format by the
editor's own rules, for reading only: two speeches spoken together stand side
by side, a speech is never shown without its cue, and a left-out stretch names
the act and scene of what follows it when their headings are not on show. The
texts are compared block against block (an element of a script, a line of any
other document), then word against word inside a block that was rewritten: one
at least half of whose words, counted over both versions, are the same words,
or one block that replaced one of its kind. A block rewritten past that is
struck whole, its replacement after it. A script's opening pages are not
elements of it: when they differ the page says so, and Line by Line shows
them. A document (a note, a character sheet, an outline) is drawn the same
way on its own page: the sheet it is written on, the play's page width and
margins, its headings, lists and emphasis as written and never its Markdown,
compared element against element (a heading, a paragraph, a list item, a
quote), a nested list item never shown without the item it hangs from. The
details kept above a sheet's text are not on its page: when they differ the
page says so, and Line by Line shows them. Any other text is drawn as its
lines, with the same marks. Line by Line is the stored text as added and
removed lines, title page and markup included. The redline is made when a comparison opens and is never written
anywhere: its marks are no part of a play's schema, and neither look changes a
file, a version or the ledger. Cut and added words are deletions and insertions
to a screen reader, and a line through or a line under to the eye, so a change
is never told by colour alone. The space either side of a run of cut or added
words is drawn as space, neither struck nor underlined.

<a id="STOR-183"></a>

**STOR-183** **Looking is seeing.** What Changes counts on its tab is what the
writer has not seen: each burst of changes from outside ([STOR-184](#STOR-184)),
however many saves made it, and each copy kept during a save or before a crash
that has not been in front of them. Every one of them is seen once Changes is in
front, and the count goes at once; nothing has to be kept or dismissed one by
one. Seeing removes nothing: the list keeps every entry, and the ones that were
new when the writer looked are marked New, and counted beside the filters,
while Changes stays in front. A change from outside is already in the play when
it is heard, so seeing it is all that keeping it asks, and putting it back stays
a choice of its own. Drawing a change on the script ([STOR-185](#STOR-185))
sees it too. A change's entry records being seen in the ledger; a kept copy's,
in this Mac's browser storage, where a loss counts it once more and does
nothing else. The marks on the board's cards and the outline's rows show where
changes the writer has not seen landed, and go when they are seen. It replaces
the Keep each entry used to ask for, which left forty-four on the tab of a
writer who had read every one.

<a id="STOR-184"></a>

**STOR-184** **A burst is one change.** Changes from outside to one file, one
after another, with nothing of the writer's between them and no gap over 30
minutes, are one entry, as a sitting is: something that edits a script in
several writes, or a sync that lands a morning's work in pieces, is read as
what it did, once. The entry says what changed in words added and cut, where
in the play (each act named once, with its scenes), and how many saves made
it; chosen, it shows the whole burst from before its first change to what its
last left, or one save against the one before. Each change keeps what it left
beside what was there before it, so an older one is shown as itself and never
as all that came to the file since; an entry recorded before this falls back
to what the next change found, then to the file as it stands. A change heard
while the one before it to the same file is still being recorded began from
what that one left, and is compared with that, not with a baseline the record
has not moved yet: compared with the older text, it carried the change before
it, and the two read as apart. Revert puts back
the text from before the burst's first change, only while the file still reads
as its last left it; once the file has moved on, the copy of the writer's text
kept as the first change arrived is put back as a version is
([STOR-115](#STOR-115)), what the document says now kept first. A change put
back ends a burst. A burst of less than five minutes is said as the time of
its last save.

<a id="STOR-185"></a>

**STOR-185** **Changes in text draws the newest burst on the script.** While
the open script has a burst from outside the writer has not seen, the toolbar
offers Changes in text. On, it draws that burst, and only that one, on the
script being written: the same redline as Changes' page ([STOR-177](#STOR-177)),
cut words struck through where they stood, added ones underlined, a cut
element drawn in its own column and struck through, a rule in the margin
beside every element the burst touched, each drawn once. Previous and Next,
with how many there are, go from one changed element to the next, and turning
it on goes to the first. It is a layer over the page, never the document:
nothing drawn can be typed into or saved, and turning it off leaves the script
as it was. The writer's own typing since the burst carries the marks along and
is never marked as the burst's: an element the writer has rewritten since keeps
the rule in its margin and no word marks. A script read again from its file
while it is on is drawn again. Turning it on sees the burst
([STOR-183](#STOR-183)); off, with nothing unseen left, the toolbar stops
offering it, and Show in Script on the burst's entry in Changes draws it again.
It replaces a layer that laid every change the writer had not kept over the
script at once, the same cut line drawn once for each, in the file's own
markup.

<a id="STOR-186"></a>

**STOR-186** **The timeline is a list beside a page.** Wide enough, Changes is
two columns that scroll on their own: the list of entries, newest first under
their day, each saying who (You wrote, Kept by Proscenium, Changed somewhere
else), when, which document, where in it and how many words; and beside it the
entry chosen, drawn on the page ([STOR-177](#STOR-177)) with its way back and
how many changes it holds, which Previous and Next step through. It opens on
the newest entry the writer had not seen, else the newest of all, so a change
is on the page without a click. Narrower than a list and a page side by side,
an entry chosen opens under its line instead. A sitting with nothing kept from
before it has nothing to compare with, and says so: a script is never shown
underlined from its first word to its last as though all of it were new.

<a id="STOR-120"></a>

**STOR-120** **Versions and Changes are local to one device by design.** Two devices each
keep their own timeline. Syncing them would interleave rings and resurrect
deleted snapshots. A sync provider controls whether any directory inside its tree is synced; the contract cannot depend on that choice.

<a id="STOR-121"></a>

**STOR-121** **Cache.** Derived, disposable, and recomputed when missing. `cache/pages.json`
holds the play's first script's page count for the Plays screen's Progress
in pages: the engine's count in the play's format, with the script's path,
its modified time and a fingerprint of the format it was counted in. A count
whose key no longer matches is counted again; it is never written into the play
file.

<a id="STOR-122"></a>

**STOR-122** **Keyed by play id**, so a play copied whole to a second Plays folder on the
same Mac shares one timeline. Acceptable; noted.

<a id="STOR-D11"></a>

### Sync providers: recognize, never fight

<a id="STOR-123"></a>

**STOR-123** The app never syncs. It reads and writes a folder that something else syncs,
and it has to stay correct while that happens.

<a id="STOR-124"></a>

**STOR-124** **iCloud Drive evicts contents.** A file can become a hidden stub
`.<name>.icloud` with the bytes in the cloud. Inside the vault layer, and
nowhere above it: a stub is listed under the name it stands for (the real file
wins if both exist), and an unavailable read asks the platform to download and
reads again. When it still is not there, the error says the file is in iCloud
and has not finished downloading, deliberately not "missing". A macOS dataless
flag also marks a file unavailable until materialized; empty placeholder bytes
never become an accepted version. The same handling covers File Provider
online-only files from Dropbox, OneDrive, and Google Drive.

<a id="STOR-209"></a>

**STOR-209** **Plays sent to the cloud are counted as they come back.** A Mac's
iCloud Drive sends files nobody has opened for a while to iCloud to save space,
and OneDrive on a PC keeps files online only; either brings a file back when it
is read, and the app brings back what the open folder holds itself
([PLAT-83](../../engineering/cross-platform.md#PLAT-83)). A play whose play file
is away is listed by its folder's name without being read: read, it would hold
the Plays screen while it came down. While any play's file is still coming,
the Plays screen says so, by the service's name: *Downloading 3 plays from
iCloud Drive… 1 of 3 done.*, or names the one play coming. The count is of
plays, never of files or bytes: a play is a few small files, and a percentage
would leap from nothing to all. After half a minute with nothing new it says
it is still downloading, and that a computer offline brings them down once it
is back online. A screen reader hears each sentence, and that the plays have
downloaded once they have.

<a id="STOR-210"></a>

**STOR-210** **An open waiting on its file says so, and is never an error.**
Opening a play or a script whose file is still in the cloud waits while it
comes down. Past half a second, a card stands in place of what is opening: its
name, *Downloading “The Lighthouse” from iCloud Drive…* while the passes name
its file (*Opening “The Lighthouse”…* otherwise), a bar that moves, and Cancel.
After ten seconds it says that a computer offline opens it once it is back
online. A read the vault gave up on
([PLAT-84](../../engineering/cross-platform.md#PLAT-84)) leaves the card saying
the file is still in the cloud, and the open reads again until it is down, and
opens it, for as long as the writer waits. Nothing on the card is red, and
nothing is reported as an error: nothing is wrong with the play. Cancel leaves
the writer where they were: a play's open goes back to the Plays screen at
once, the read still out and taken up by nothing; a script's leaves the play
open. A script's card covers the panes alone, so the binder and the toolbar
stay, and covers them only while no script is open under it: beside a script
the writer has open it covers nothing, but stands at the foot of the panes,
and the writer keeps writing in that script until the one asked for is down,
every word typed meanwhile kept. A launch that reopens a play waiting on its file shows the card on the
launch screen.

<a id="STOR-211"></a>

**STOR-211** **What is still in the cloud is marked.** A play on the Plays
screen, and a script or page in the binder, with a file still coming down
carries a small cloud beside its name, which says *Downloading from iCloud
Drive* (or OneDrive) to a screen reader and in its tooltip, and goes once the
file is here. An iPad's passes name no files, so an iPad marks nothing: its
plays are listed as they arrive ([STOR-192](#STOR-192)).

<a id="STOR-212"></a>

**STOR-212** **Where the writer can keep their plays on the computer, the app
says how.** Under the Plays folder in Settings › General, and on a card that
has waited ten seconds or given up: on a Mac whose Plays folder is in iCloud
Drive (macOS 15 or later), *To keep every play on this Mac, choose Keep
Downloaded for your Plays folder in Finder.*; on a PC whose Plays folder is in
OneDrive, its File Explorer's *Always keep on this device*. The app never does
it itself: no Mac app may keep a folder downloaded, and what a PC's disk holds
is the writer's choice. Anywhere else nothing is said.

<a id="STOR-125"></a>

**STOR-125** **Provider conflict copies.** Where a provider's naming is documented and
stable, the file is recognized as *another version of X*, never listed as a
script, and surfaced under Changes with compare, keep this one, and move to
trash:

- <a id="STOR-126"></a> **STOR-126** Syncthing: `<name>.sync-conflict-YYYYMMDD-HHMMSS-<7 chars>.<ext>`, plus its
  `.stfolder`, `.stversions`, `.stignore`, `~syncthing~*.tmp` bookkeeping.
- <a id="STOR-127"></a> **STOR-127** Dropbox: `<name> (<who>'s conflicted copy <date>).<ext>` (English form; a
  localized form is an ordinary file).

<a id="STOR-128"></a>

**STOR-128** iCloud (`<name> 2`), OneDrive (`<name>-<Device>`), and Google Drive
(`<name> (1)`) produce copies indistinguishable from files a writer made. They
appear as ordinary scripts or documents in the binder, which is honest, and
the writer handles them as they would in Finder.

<a id="STOR-129"></a>

**STOR-129** **Never two providers on one tree** (docs/app/keeping-work/storage-and-file-format.md#STOR-D2).

<a id="STOR-130"></a>

**STOR-130** **Provider detection and the one sentence.** The Plays screen and Settings
say where the plays live, in one sentence: "Your plays live in iCloud Drive
and appear on your other devices." / "…in Dropbox…" / "…in a folder on this
Mac only. They will not appear on other devices." The last sentence is the one
that must exist; the rest is a should. Detection order on macOS: the platform
API for an iCloud item; the provider segment of `~/Library/CloudStorage/<Provider>-<account>/`
for File Provider clients; Dropbox's own `~/.dropbox/info.json` for its
classic client; a `.stfolder` marker at or above the folder for Syncthing;
otherwise local.

<a id="STOR-181"></a>

**STOR-181** **On Windows** the providers recognized are OneDrive's (the folders
Windows names in `OneDrive`, `OneDriveConsumer` and `OneDriveCommercial`),
iCloud for Windows' (`iCloudDrive` in the writer's home), Dropbox's (its
`info.json` under the writer's app data) and Google Drive's (`My Drive` on its
own drive, found by the drive's name). The sentence names the PC: "…in a
folder on this PC only." Syncthing's marker is read as on a Mac.

<a id="STOR-D12"></a>

### First run and where plays live

<a id="STOR-131"></a>

**STOR-131** **Default: the app's own iCloud Drive container**, shown in Finder as
iCloud Drive › Proscenium. It needs no folder picker, syncs to the writer's
other Macs with no setup there either, and is a real folder the writer can
open, copy, or move things out of. When iCloud Drive is unavailable (not
signed in, or disabled), the container is not offered.

<a id="STOR-132"></a>

**STOR-132** **One question**, on a welcome screen, answered with one click:

> **Where should your plays live?**
> ○ iCloud Drive *(recommended: your plays appear on your other Macs too)*
> ○ A folder I choose…

<a id="STOR-133"></a>

**STOR-133** "A folder I choose…" opens the system folder panel with Documents
preselected and a New Folder button; the suggested name is *Plays*. It is
the door for Dropbox, OneDrive, Google Drive, Syncthing, and "just this Mac".
The choice is revisited in Settings, which shows the one sentence from docs/app/keeping-work/storage-and-file-format.md#STOR-D11 and
a *Change…* button. Changing does not move anything; it points the app at a
different folder.

<a id="STOR-134"></a>

**STOR-134** **What a writer sees before doing anything:** an empty Plays screen with New
Play, and the sentence saying where plays live. In Finder, an empty folder.

<a id="STOR-182"></a>

**STOR-182** **On Windows there is no iCloud container.** The Welcome screen's
question offers Documents › Plays first (*recommended: a Plays folder in your
Documents, kept by OneDrive when it keeps your Documents*), then "A folder I
choose…", which opens Windows' folder picker. Documents › Plays is made when
chosen, and granted as a folder the app owns, so it needs no picker
(docs/app/keeping-work/storage-and-file-format.md#STOR-137). Where Documents
is in OneDrive, the sentence says the plays are in OneDrive
(docs/app/keeping-work/storage-and-file-format.md#STOR-181).

<a id="STOR-174"></a>

**STOR-174** Tutorials remain optional and reachable before a Plays folder is chosen. The compact, nonmodal first-use invitation appears only on the Plays screen after boot, authoritative settings, folder discovery, recovery questions and privacy notices are ready. It is remembered only after painting in the visible foreground window. Skip creates no practice, and choosing another task or leaving ends the invitation. Reset does not re-enable it.

<a id="STOR-135"></a>

**STOR-135** **The sample play waits.** An empty Plays screen offers "Open the Sample Play",
on the screen or in New Play's menu, only once it has looked one folder down and
found no plays there (docs/app/keeping-work/storage-and-file-format.md#STOR-D2), or once the writer has kept the folder. While it
looks, it offers no sample play; when the plays look to be in a folder inside,
it asks. A blank play or a draft stays available: a play the writer names is their answer.
The sample play is an excerpt of Noël Coward's *Hay Fever* (1925), the play the
tutorials write from too ([TUT-11](../preferences-and-help/tutorials.md#TUT-11)).
Keeping the folder lasts while the app runs; the next launch asks again, until
a play is made there.

<a id="STOR-192"></a>

**STOR-192** **A Plays folder still coming down is not an empty one.** On an
iPad, iCloud Drive leaves what is in a folder in the cloud until something asks
for it, so the app asks itself, from the moment a Plays folder in iCloud Drive
opens and for as long as it is open
([PLAT-69](../../engineering/cross-platform.md#PLAT-69)). While any of it is
still coming down, the Plays screen says *Downloading your plays from iCloud
Drive…*, or *Downloading more plays from iCloud Drive…* once some are listed,
never that there are no plays, and lists each play as it arrives. After half a
minute with nothing new it says it is still downloading, and once everything is
down a screen reader hears that the plays have downloaded. No sample play is
offered meanwhile, nor before the folder's first answer has come: until then a
folder that lists empty may be one still in iCloud (STOR-135). A writer never
has to download the Plays folder by hand in Files.

<a id="STOR-136"></a>

**STOR-136** **Sandbox consequences (App Store).** Entitlements: app sandbox,
user-selected read/write, app-scope bookmarks, and the iCloud container. A
sandboxed app reaches only its container and what the writer picks through
the panel, so:

<a id="STOR-137"></a>

**STOR-137** Rust also enforces folder authority in every build, so a compromised or buggy page cannot make any directory it names the Plays folder. Native
selection, a restored bookmark, an app-owned directory, or an actual OS open
mints a session-only opaque handle. `vault_open` and `set_last_vault` accept
that handle, never a bare path. The page retains paths as labels; Rust checks
descendants of a granted folder and refuses escapes and symlinks. A saved path
outside app-owned storage without a working bookmark requires selection again.

- <a id="STOR-138"></a> **STOR-138** The chosen folder is persisted as a **security-scoped bookmark** with the
  path as a hint, on every platform. This is the iOS design already in
  `settings.rs` (`lastVaultBookmark`), made universal. A bookmark can renew at
  resolve time; the renewal is persisted immediately.
- <a id="STOR-179"></a> **STOR-179** **On Windows**, which has no sandbox and no
  bookmark, the grant is what Rust recorded when the writer chose the folder in
  the native picker: its path, and the identity NTFS gives the folder (its
  volume and file id). Rust alone writes it, and only at a native pick; the page
  never names a folder into it. A reopen opens the path only while the folder
  there is still the one chosen: a folder moved, replaced or made again at that
  path is not, and the writer is asked again.
- <a id="STOR-139"></a> **STOR-139** A failed bookmark renewal or settings write is reported as durable-access
  failure (`E-FOLDER-ACCESS`); a usable folder stays open. The app retains that
  failure until it can save access and offers **Try Again** and **Choose
  Folder…**. Retry can mint only for a folder already granted this session; an
  unresolved saved path requires the native panel. A stale grant is kept when
  renewal fails, but is never described as successfully refreshed.
- <a id="STOR-140"></a> **STOR-140** The container needs no bookmark.
- <a id="STOR-141"></a> **STOR-141** A folder inside the Plays folder that becomes the Plays folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D2's answer
  to a folder chosen one level too high) receives a descendant handle, because the panel's
  grant for the folder around it reaches it. That grant lasts only while the app
  runs, so the folder takes a bookmark of its own when it is remembered. Where
  no bookmark can be made there (iOS makes them only in its picker), it keeps
  the grant of the folder around it, and the next launch opens it inside the
  folder that grant reopens. Where it cannot be listed, the panel opens on it,
  as for a play opened from Finder.
- <a id="STOR-142"></a> **STOR-142** The app's data directory (docs/app/keeping-work/storage-and-file-format.md#STOR-D10) resolves inside the container.
- <a id="STOR-143"></a> **STOR-143** Nothing can create a default folder under Documents without the panel,
  which is why the container is the zero-click default and not
  `~/Documents/Plays`.
- <a id="STOR-187"></a> **STOR-187** An export writes only the file the Save panel named. The panel
  grants that file, not the folder around it, so the temporary copy is staged
  in the folder macOS makes for replacing that one item, on the same volume,
  and installed with one rename (`vault::write_granted`). Nothing else appears
  beside the export, even for a moment. Every Mac build writes exports this
  way, and the native self-test runs the store build's under the App Sandbox,
  with the Save panel's grant of that one file, and fails on anything else in
  the folder (docs/engineering/release-engineering.md#REL-56).

<a id="STOR-144"></a>

**STOR-144** **Opening a file from Finder** (double-click, Open With, or the Dock icon;
`src/workspace/open-route.ts` classifies, `src/app/useFinderOpens.ts` routes):

- <a id="STOR-180"></a> **STOR-180** **On Windows**, File Explorer starts the app with
  the file it opens as an argument, and those files are queued as a Mac's
  launch open is. A file opened while a copy runs starts a second process,
  which hands its paths to the copy already running and ends; that copy comes
  forward and routes them as here. The direct download's installer makes
  Proscenium the default only for `.proscenium`, the one type it owns, and adds
  it to Open With for every other type it reads (`.fountain`, `.fdx`, `.docx`,
  `.odt`, `.rtf`, `.txt`, `.md`, `.pages`), taking no default from the app a
  writer chose for them, as a Mac's bundle is only an alternate for those.
- <a id="STOR-145"></a> **STOR-145** **A `.proscenium` file, or a `.fountain` inside a play**, opens that play,
  with that script in front. A play is the nearest folder above the file that
  holds a play file.
- <a id="STOR-146"></a> **STOR-146** **A play whose folder is not in the Plays folder** asks first: "This play is
  in a folder that isn't your Plays folder" — **Use Its Folder as the Plays
  Folder**, or **Cancel**. Nothing is moved. An OS open grants its containing
  play, not the parent Plays folder or sibling plays. Unless that parent
  already has a native grant, the folder panel opens on it, so the grant is
  one click, and the bookmark is taken there as for any chosen folder.
- <a id="STOR-147"></a> **STOR-147** **A `.fountain` outside any play** offers to make a play from it: a new play
  folder in the Plays folder, the script copied in, the original left where it
  was.
- <a id="STOR-148"></a> **STOR-148** **A loose document or script**, including FDX (`.fdx`), Word
  (`.docx`), OpenDocument, RTF and text, opens the review specified in
  `document-import.md`. Only **Create New Play** writes anything. The exact
  source bytes are kept in `Originals/` through a bounded binary create-only
  command using the same guarded atomic writer. Script and source are written
  before the `.proscenium` discovery signal; a source-copy failure cannot publish
  a partial play. A kept source already inside a play opens that play rather
  than converting again. Apps whose project files are not read directly use the
  editable export routes described by the import UI.
- <a id="STOR-149"></a> **STOR-149** A file that needs a Plays folder when none is chosen yet waits for the
  writer to choose one, then goes.

<a id="STOR-D13"></a>

### Autosave

<a id="STOR-150"></a>

**STOR-150** Any mutation marks the buffer dirty and arms a debounce (600 ms idle, 2000 ms
max wait, per play in `settings.autosave`). Blur, hide (the page hidden, and
its `pagehide`), tab close, and quit flush immediately, the script as the
documents do; ⌘S flushes as reassurance. Only the changed file is
written: dialogue rewrites the script, a recolor rewrites the play file, a
note rewrites the note. Between flushes a recovery snapshot lands in app data
every five seconds while there are words the disk does not have (docs/app/keeping-work/storage-and-file-format.md#STOR-D10), so a
crash costs seconds at most — including while a banner is holding autosave.

<a id="STOR-201"></a>

**STOR-201** **A Save the writer asks for is answered.** File › Save and ⌘S land
what autosave would have landed a moment later ([STOR-150](#STOR-150)), and the
status bar says what is now true: "Saved · 3:42 PM · Proscenium saves as you
write", said once through the announcer, until the next word typed or a save
that does not land. The keyboard stays where the writer was typing, so the next
word lands in the script, as it does after every menu-bar item
(docs/app/preferences-and-help/accessibility.md#A11Y-21). Nothing else is
different: Save is never needed, and the app never asks for one. A writer who
skipped the lesson that says so (docs/app/preferences-and-help/tutorials.md#TUT-1)
is told where they look.

<a id="STOR-151"></a>

**STOR-151** **Quit waits for the words** (`src-tauri/src/quit.rs`, `src/app/quit.ts`).
Every way out of the app — ⌘Q, the Dock's Quit, an Apple Event, logging out,
the window's close button — asks the page first, and AppKit holds the quit
(`applicationShouldTerminate:`) until it answers. The page lands what it can, as leaving the play does, and
keeps the rest where the next launch finds it: a script's words in its
recovery snapshot, which the script offers back when it opens (or a pinned
version, when the snapshot cannot be written); a document's and the outline
notes' as pinned `collision` versions, named in `kept-at-quit.json`, which the
play says once its script has opened ("What was typed in “Mara” before
Proscenium quit is kept in Version History…", with the cause), and then removes.
Nothing is torn down, so a quit that does not happen leaves the play as it was.

- <a id="STOR-152"></a> **STOR-152** **Words that can be kept nowhere hold the quit** — refused by the disk, and
  by app data too, as a full disk refuses both. An alert says what quitting
  would lose and why, in save-failure.ts's words; Don't Quit is the default,
  for ⏎ and Escape alike, and Quit Anyway is the writer's to choose.
- <a id="STOR-153"></a> **STOR-153** **A settle that runs past ten seconds** (a drive that stopped answering)
  holds the quit the same way, saying Proscenium is still saving, and quits by
  itself once everything is saved or kept, unless the writer said Don't Quit.
- <a id="STOR-154"></a> **STOR-154** **A page that never acknowledges the question** gets two seconds with a
  clean unsaved-work beacon. With unsaved words, after ten seconds a native
  alert says "Proscenium couldn't confirm your latest words were saved."
  Don't Quit is the default; Quit Anyway is the writer's choice. The quit
  stays held until they answer. A page that heard and has not answered in
  thirty seconds is never cut short: the quit is called off instead.

<a id="STOR-190"></a>

**STOR-190** **Leaving the iPad's app is a quit that may come back.** iOS
suspends an app the writer leaves, and may end it later without a word to it,
so nothing waits for a quit there. The moment the app leaves the front (iOS's
`applicationWillResignActive`, which also comes for a glance at Control Center,
where settling early loses nothing), the page settles as it does for a quit:
what can land lands, and the rest goes where the next launch finds it, a
script's words in its recovery snapshot. The app holds time from iOS
(`beginBackgroundTask`) until the page says it has settled, and gives it back
then, or when iOS's time runs out, so iOS never ends it for holding on
(`src-tauri/src/ipad.rs`, `app://leaving` and `leaving_settled`). The page is
told first, before the time is asked for, and the time is asked for and
given back on the leave's own thread, never on the main queue, which may not
turn again as the app leaves: asked there, the page was told only once the
app came back, and the words typed in autosave's wait before leaving were not
on disk while it was away. Unlike a
quit, nothing leaves a note for the play's next open, since the app may come
back as it was; if iOS ends it while it is away, the next launch finds the
snapshot and offers it back, as after any quit. On return the foreground
rescan runs ([docs/engineering/cross-platform.md#PLAT-33](../../engineering/cross-platform.md#PLAT-33)).

<a id="STOR-D14"></a>

### Schema versioning

<a id="STOR-155"></a>

**STOR-155** `schemaVersion` is forward-only. A play file newer than the app understands
opens read-only with a notice and is never rewritten. A directory without a
`.proscenium` file is not a play, whatever else it contains; there is no
detection of, or migration from, any earlier layout in the app.

<a id="STOR-D18"></a>

### A whole play: rename, copy, hand on

Each of these runs with the Plays folder open, never a play: a play's own vault
is rooted inside the folder they change. The open play is left first with
every word of it on disk, as Keep as a Play leaves practice
([STOR-171](#STOR-171)), and nothing changes while a word is not; the change is
made; then what came of it opens, or the play as it was when the change did not
happen. A new play is written as every new play is: its folder reserved so no
two copies can share it, each file created and never written over, and the play
file last, because the play file is what makes a folder a play
([STOR-159](#STOR-159)). One that stops part of the way leaves a folder that is
not a play, and the original as it was. `src/workspace/play-ops.ts` holds each
one, and `playChange` in `src/app/useWorkspace.ts` leaves, changes and comes
back.

<a id="STOR-208"></a>

**STOR-208** **Rename Play** (File › Rename Play…, the document menu, and a
Plays screen row's More Actions) renames the play's folder and its play file
together ([STOR-35](#STOR-35)), through the vault's rename, which takes a change
of case alone through a name of its own. A name the Plays folder already has, as
the disk compares names ([STOR-D4](#STOR-D4)), is refused, and nothing moves.
When the play's title page shows the play's name (emphasis, spacing and case
aside), the sheet asks, ticked, whether it shows the new one, and only the
`Title:` line of the script's title page changes. The top-level script named
for the play takes the new name the next time the play opens, by the binder's
own rename (docs/app/organizing/workspace-model.md#WORK-13), which keeps its
cards and comments with it; until then the play file's `renamedFrom` says the
name it still has ([STOR-202](#STOR-202)), the oldest through any number of
renames, and a rename back to that name drops it. Renamed from inside, the play
opens again at once, so that is straight away. What the window remembers of the
play, its panes and its open binder folders, goes with it.

<a id="STOR-197"></a>

**STOR-197** **Duplicate Play** (a row's More Actions, and Save As's A New
Play, docs/app/organizing/workspace-model.md#WORK-95) copies every file of the
play, byte for byte and each read back, into a new folder with the name the
writer gives, which must be free. Hidden files, a sync service's own files and
the app's momentary temp files stay behind, and so does a second play file
beside the play's ([STOR-58](#STOR-58)). The play file is the original's with a
new id, so the copy shares no Versions, Changes or recovery with it, and today
as `created` and `modified`. The script named for the play takes the copy's
name. The copy opens; the original is not changed.

<a id="STOR-198"></a>

**STOR-198** **New Play Like This** (a row's More Actions) makes a new play with
a play's setup and none of its writing: its settings (format, language, scene
anchors, autosave); its binder's folders, empty, with new ids; and the pages
before and after its script, copied as they are, which the new script claims
under their new ids ([STOR-195](#STOR-195)). Its one script is named for the new
play and stands where the old one stood. It opens with the old script's title
page, every key as written but the title, which is the new name, and the draft
date, which goes, and then a new play's first scene. Its status is the first in
Settings › General's list, as a blank play's is. A page whose file is gone is
left out, not a reason to stop.

<a id="STOR-199"></a>

**STOR-199** **Export Play…** (File, the document menu and Save As's Another
Kind of File, each through the export screen,
docs/app/formatting/formats-and-layout.md#FMT-221; and a row's More Actions)
writes the whole play as one `.zip` through the save panel, as every export goes ([STOR-187](#STOR-187)): every file of the
play, byte for byte, under one folder named for the play, so that unzipped it is
the play folder as it was, ready for any Plays folder. Exported from inside the
play, every word goes to disk first, and the export is refused while one has
not. A play larger than 256 MB, the most an export carries, is refused, and a
file that cannot be read stops it by name before the panel asks anything. On an
iPad the share sheet takes it, as every export there.

<a id="STOR-200"></a>

**STOR-200** **Add a Play from a .zip…** (the Plays screen's New Play menu) adds
the play a `.zip` holds: a play's folder at its top, or a play's files at its
top. A Mac's `__MACOSX` folder and hidden files are left out. A path that
climbs out of the .zip, or starts at a root, refuses all of it, and so does one
that unpacks to more than 256 MB. Its files go in as they are, into a new folder
named for the play, with a number after the name when it is taken; nothing in
the Plays folder is written over, and the play file goes last, named for its
folder. The play keeps its id unless a play in the Plays folder has it, when it
takes a new one, so two plays never share Versions. It opens. A .zip with no
play in it says so, and adds nothing.

<a id="STOR-D19"></a>

### Saved drafts

<a id="STOR-203"></a>

**STOR-203** **Save Draft…** (File, the document menu, and Save As's A Draft to
Keep, docs/app/organizing/workspace-model.md#WORK-95) keeps the open script as
it stands on disk, every word landed first, under a name the writer gives (the
script's name and the day, to start from). The draft is a new `.fountain` in
the play's `Drafts` folder, made at the top of the binder with the first, a
number after the name when it is taken; the file is created and never written
over, before the record. It is filed as a reference, so no editor of this app
or an earlier one writes it, and the play file's `drafts` says what it is
([STOR-207](#STOR-207)): a draft of which script, when, and the hash of its
bytes. A draft is not refused for holding the same words as another: two named
milestones are two. A toast says it is kept, with Open. Nothing is saved while
the script has words not yet on disk; it says so.

<a id="STOR-204"></a>

**STOR-204** **A play with drafts is schema 2.** A play file is written as
`schemaVersion` 1, as every copy of the app reads it, until its first draft,
which moves it to 2 and never back ([STOR-155](#STOR-155)). A copy of the app
that knows only 1 opens a play with drafts read-only, with its notice, and
writes nothing in it: it would otherwise show a draft as a page it can write.
This app reads and writes both.

<a id="STOR-205"></a>

**STOR-205** **A draft is read, never written.** Chosen in the binder, a draft
opens in a sheet of its own (docs/app/organizing/workspace-model.md#WORK-96):
the script as it was kept, on its own page in the play's format, and what has
changed in the script it came from since, drawn as Changes draws a change
([STOR-177](#STOR-177)). From there the script it came from can take the
draft's words back, asked first: what the script holds is kept in Version History
first (`pre-restore`), and the words go through the same guarded write as a
version's restore, so the restore is undone from Version History. Or a new script
holds the draft's words to work in, beside the one it came from, and opens. A
draft whose bytes are no longer what was saved says it changed outside
Proscenium; nothing repairs or forgets it. Renaming, moving or trashing a draft
is the binder's, as for any file; its record stays, so Put Back makes it a draft
again.

<a id="STOR-206"></a>

**STOR-206** **A `.fountain` filed as a reference is never written.** Whatever
put it there, the binder opens it as a draft is opened, read-only, and its copy
(the binder's Duplicate) is a script, so the Markdown editor never takes a
script's file for a page of its own.

<a id="STOR-D15"></a>

### Portability and backup

<a id="STOR-156"></a>

**STOR-156** Because every reference is relative and by id, and nothing canonical lives
outside the folder: copy, zip, move, or sync a play and it opens identically
elsewhere; point another program at it and the script is valid Fountain, the
documents are Markdown, and the play file is JSON.

<a id="STOR-157"></a>

**STOR-157** The app does not back up. It guarantees atomic writes, both-sides-kept
collisions, autosave, and a local version ring. Durable backup is the
environment's: the sync provider's own version history, Time Machine, or a git
repository the writer initializes themselves (the folder is git-friendly:
plain text, deterministic serialization, no binaries). The app never runs
git.

<a id="STOR-D16"></a>

### Reading a play without the app

<a id="STOR-158"></a>

**STOR-158** For a person or a program with nothing but the folder:

1. <a id="STOR-159"></a> **STOR-159** A directory is a play iff it contains a `*.proscenium` file. Read it: it
   is JSON with the schema in docs/app/keeping-work/storage-and-file-format.md#STOR-D5.
2. <a id="STOR-160"></a> **STOR-160** `binder[]` is the ordered tree. Each leaf's `path` is relative to the play
   folder. Titles are filenames without extension.
3. <a id="STOR-161"></a> **STOR-161** A `.fountain` is a script. Structure is native Fountain: `#` acts, `##`
   scenes, `=` synopses, `[[ ]]` notes. Its card metadata is
   `scripts[<binder id>]`; scene records bind to scenes in file order by the
   anchors in docs/app/keeping-work/storage-and-file-format.md#STOR-D6.
4. <a id="STOR-162"></a> **STOR-162** A `.md` is a document. If it starts with YAML front matter carrying
   `type: character`, it is a character sheet with the sections in
   `src/materials/schema.ts`. Otherwise it is prose.
5. <a id="STOR-163"></a> **STOR-163** Anything not in the binder yet is still part of the play; the app will file
   it on next open. To add a document, write a file. To change a card, edit
   the play file and preserve every key you do not understand.
6. <a id="STOR-164"></a> **STOR-164** Never write a file whose name matches docs/app/keeping-work/storage-and-file-format.md#STOR-D9's temp pattern or docs/app/keeping-work/storage-and-file-format.md#STOR-D11's conflict
   patterns.



<a id="STOR-D17"></a>

### Unsupported scope

- <a id="STOR-166"></a> **STOR-166** Multiple full-length drafts inside one play, each with its own documents.
  Use two plays.
- <a id="STOR-167"></a> **STOR-167** Syncing Versions or Changes between devices.
- <a id="STOR-168"></a> **STOR-168** Any layout other than this one.

## Design

The native vault in `src-tauri/src/vault/` owns byte reads, guarded atomic writes, durable intents and root identity. The watcher classifies changes against the vault's generation tokens. TypeScript in `src/storage/` owns buffer ancestry, autosave, recovery choices and plain failure messages.

`src/workspace/play-file.ts` reads and serializes the play schema. Reconciliation joins the disk tree to binder identities and the parsed script to scene records. The app-data store holds Versions, Changes and recovery under the play id. A comparison's redline is derived, not stored: `src/review/redline.ts` compares blocks and then words, `src/editor/redline-doc.ts` turns a script's result into a read-only editor document, and `src/review/Comparison.tsx` draws any other text ([STOR-177](#STOR-177)). Native folder authority is separate from a path displayed in the page.

The algorithms, schema, failure branches and limits above are normative. Storage tests exercise the native write boundary and the TypeScript session/reconciliation policies; browser and native smoke exercise the writer's recovery and conflict choices.
