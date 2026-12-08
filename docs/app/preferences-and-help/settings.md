# Settings

[Preferences and help](README.md) › Settings

Settings has one persisted model and a sectioned sheet. This contract covers preference behavior, keyboard access, wording and preserving existing choices.

[Sections and behavior](#SET-D102) · [Acceptance](#SET-D103) · [Wording](#SET-D108)

## Requirements

<a id="SET-D100"></a>

<a id="SET-1"></a>

**SET-1** Settings follows the shared design and accessibility contracts.

<a id="SET-D101"></a>

### Settings model and sections

<a id="SET-D102"></a>

#### Behavior

1. <a id="SET-2"></a> **SET-2** **One typed settings model.**
   - <a id="SET-3"></a> **SET-3** Rust side: `get_settings` returns every preference with its default;
     `update_settings` takes a partial patch, validates it and writes atomically.
     The existing `settings.json` keys are read unchanged, so no one loses a
     preference.
   - <a id="SET-4"></a> **SET-4** Frontend side: a typed `useSettings()` hook replaces the per-key calls.
   - <a id="SET-5"></a> **SET-5** Keep `lastVault` and its bookmark exactly as they are; docs/app/keeping-work/storage-and-file-format.md#STOR-D12 owns
     them.
2. <a id="SET-6"></a> **SET-6** **A sectioned Settings sheet.** A section list on the left: a vertical
   `tablist`, arrows between sections, one Tab stop. Each section is a file in
   `src/app/settings/`:
   - <a id="SET-7"></a> **SET-7** **General** — the Plays folder (where it is, which provider, Change…,
     Reveal in Finder), what opens at launch (the last play, or the Plays
     screen), and the Plays screen: Show Progress, and the list of statuses a
     play can have, added, renamed, deleted and reordered there. Each status
     menu on the Plays screen opens it with Edit Statuses…
     (docs/app/organizing/workspace-model.md#WORK-105).
   - <a id="SET-8"></a> **SET-8** **Appearance** — accent and interface text size (100–200%). Text size
     changes the shared interface tokens; page zoom stays independent.
     Appearance offers Follow Mac (default), Light and Dark.
   - <a id="SET-48"></a> **SET-48** **Appearance › Backdrop and Page** — the backdrop, six
     swatches drawn as small windows (Muslin, the default, Linen, Bronze, Graphite, Baize and
     Slate), and the page colour, Cream (default) or White
     ([docs/engineering/design-system.md#UI-D113](../../engineering/design-system.md#UI-D113)).
     The backdrop is the whole app's, by day and at night: the desk and its frame, and
     Settings and every sheet, Changes, the inspector, menus, popovers, toasts and a
     scroll bar that takes room, never Muslin's left under another.
     `backdrop` and `pageColor` in `settings.json`; absent, or a value this build does not
     know, reads as the default, and a patch with one is refused. The page colour is the
     screen's: an exported PDF has no paper colour of its own.
   - <a id="SET-49"></a> **SET-49** **Appearance › Scene navigation strip** (the maintainer,
     2026-12-06) — one choice, below the page colour: Off, Accent, Soft accent, Progress (the
     default), Quiet and Scene colors, each a swatch drawing the strip in small: its ground, five
     scenes, the third on screen. The swatches are a radio group, one Tab stop with arrows, Home
     and End inside it, as the accent's and the backdrop's are. The chosen one's name is under
     them, Progress marked Default, and a note says what it does. A style decides how the strip
     draws its scenes, the scene on screen included:
     - Accent: every scene in the accent.
     - Soft accent: every scene in the accent mixed toward the strip's ground.
     - Progress: the accent up to the writer's place, grey after it. The scenes before the one
       on screen are the accent, the one on screen the softer accent filled with the accent as
       far as the place in it, and the scenes after it grey.
     - Quiet: every scene grey.
     - Scene colors: each scene the writer gave a colour (its Scene color in the inspector) in
       that colour, every other scene an outline in grey.

     No two choices draw the strip alike, wherever the writer is in the play and whether its
     scenes have colours or none, so choosing one always changes the strip. Only Progress can meet
     another, at the ends of what it measures: at the play's last line it is Accent, and in a play
     of one scene, at its first line, Soft accent.

     Only Scene colors shows the colours the writer gave scenes: the other four draw a coloured
     scene as one with none, and their note says Scene colors shows them. Scene colors' swatch
     draws two of its five scenes in colours of their own. Every scene holds 3:1 on the strip, in
     both schemes and on every backdrop
     ([docs/engineering/design-system.md#UI-31](../../engineering/design-system.md#UI-31)). Off
     takes the strip away: it is `runningTimeStrip` false in `settings.json`, the switch that was
     in Writing until the strip had styles, so a writer who had turned the strip off finds it Off.
     A style is `sceneStripStyle` in `settings.json`, kept while the strip is off; absent, or a
     value this build does not know, reads as Progress, and a patch with one is refused. Choosing
     a style turns the strip on. Amended 2026-12-06 (the maintainer): Scene colors added, and the
     other four styles no longer show a scene's own colour. Before, there were four styles, and a
     scene the writer gave a colour kept it in every one, so in a play whose scenes all had
     colours the four drew one strip. Amended 2026-12-07 (the maintainer): every choice draws the
     strip as no other does. Before, the scene on screen was the accent in every style, so with
     the first scene on screen Progress drew as Quiet, at the last as Accent, and a play with no
     colours drew Scene colors as Quiet.
   - **SET-9 — Withdrawn 2026-10-19.** Writing listed scene statuses to edit, and
     scenes have none now (docs/app/organizing/workspace-model.md#WORK-85).
     Replaced by [SET-42](#SET-42). The original wording is kept in
     [withdrawn requirements](../../engineering/withdrawn-requirements.md#SET-9).
   - <a id="SET-42"></a> **SET-42** **Writing** — spell check on or off (the same setting the
     document menu toggles); dictionary words with Add Word and Forget. `sceneStatuses` is no
     longer a setting: a `settings.json` that has it is read without it, and a patch that names it
     is refused. Amended 2026-12-06 (the maintainer): the scene navigation strip (formerly Page
     map) moved to Appearance with a choice of styles ([SET-49](#SET-49)). Before, Writing had its
     switch, Show scene navigation strip.
   - <a id="SET-44"></a> **SET-44** **Writing › Script › Capitalize as you type** — auto-caps
     on or off ([docs/app/writing/editor-ux.md#EDIT-54](../writing/editor-ux.md#EDIT-54)): cues,
     act and scene headings and transitions, and character names in the directions where the
     format asks ([docs/app/writing/editor-ux.md#EDIT-202](../writing/editor-ux.md#EDIT-202)).
     `autoCaps` in `settings.json`; absent means on, as auto-caps always was.
   - <a id="SET-45"></a> **SET-45** **Appearance › Scene navigation strip › Show your place in the scene** — a
     thin upright line inside the scene the navigation strip has lit, standing at the share of
     that scene above the point the strip reads the script at (a third of the way down the
     visible script, the same point that picks the scene). The share is measured in drawn
     height from the scene's heading to the next scene's, so it agrees with the strip's
     widths, which are pages; it never leaves its segment. Directly below the strip's choice
     ([SET-49](#SET-49)), and dimmed while the choice is Off, its note saying so.
     `scenePlaceMarker` in `settings.json`; absent means on. The line is part of the strip's
     picture: the strip's label is unchanged, and the line takes no pointer. Amended 2026-12-06
     (the maintainer): it moved with the strip to Appearance. Before, it was in Writing › Script,
     below the strip's switch.
   - <a id="SET-47"></a> **SET-47** **Writing › Script › Show running time** — the play's
     running time, worked out from its words
     ([docs/app/organizing/workspace-model.md#WORK-111](../organizing/workspace-model.md#WORK-111)),
     in the status bar, the inspector's Scene tab and Export's summary
     ([docs/app/organizing/workspace-model.md#WORK-110](../organizing/workspace-model.md#WORK-110)).
     Off, none of them says it. First in Writing › Script. `runningTime` in `settings.json`;
     absent means on. Amended 2026-12-06: the scene navigation strip's switches it stood below
     moved to Appearance ([SET-49](#SET-49)).
   - <a id="SET-10"></a> **SET-10** **Formats** — an empty slot with a working "Open Formats Folder". Part B
     fills it.
   - <a id="SET-11"></a> **SET-11** **Keyboard Shortcuts** — the shared shortcut reference.
     On a PC every shortcut is shown and bound as a PC's (src/ui/keys.ts): Ctrl where
     a Mac has ⌘; Ctrl+Shift where a Mac's element and panel chords have ⌘⌥, since
     Ctrl+Alt is AltGr on many keyboards; Ctrl+H for Find and Replace; Ctrl+PageUp and
     Ctrl+PageDown for the previous and next scene; Ctrl+M for a comment and
     Ctrl+Shift+M for the comments; Ctrl+Shift with an arrow to move a binder item or a
     status, since Ctrl+Windows with an arrow is Windows' own; and Delete to move a binder
     item to the Recycle Bin.
   - <a id="SET-12"></a> **SET-12** **Help & Feedback** — short tutorial topics and a reviewed feedback/report action.
   - <a id="SET-13"></a> **SET-13** **Privacy** — the analytics switch and one concise explanation.
   - <a id="SET-14"></a> **SET-14** **Updates** — empty slot; T1 fills it.
   - **SET-31 — Withdrawn 2026-09-25.** Replaced by [SET-37](#SET-37),
     [SET-38](#SET-38) and [SET-39](#SET-39) when the maintainer made alpha his own track. The original
     wording is kept in [withdrawn requirements](../../engineering/withdrawn-requirements.md#SET-31).
   - <a id="SET-37"></a> **SET-37** **Updates › Update track** — Stable (the default) or Beta, each
     with one plain sentence saying what arrives on it. Alpha is offered only to a copy
     that holds alpha's key or is on alpha already. A note says, only while it is
     true, that moving to a slower track waits for that track to pass the version
     already installed, because Proscenium never installs an older one. The setting is
     `updateTrack` in `settings.json`. Stable brings tagged releases, Beta tagged
     pre-releases, and Alpha every change to the main line that passes its checks. A copy installed from a beta follows Beta: its first launch with no track chosen
     writes Beta down, so it stays on Beta after it updates to the release, and a track
     already chosen is never changed.
     On Windows, where no alpha is published, the menu is Stable and Beta whatever the
     copy holds, with no Have a key? button; a stored alpha follows beta there, and
     stays stored.
     On an iPad there is no track: the App Store updates the copy, or TestFlight a copy
     TestFlight installed, and Updates says which, with Release notes and no track,
     Check Now or Have a key?, as the Mac App Store's copy does.
   - <a id="SET-38"></a> **SET-38** **Have a key?** — a small button under the track, while the copy
     holds no key, opens a field and Add Key. A key of the wrong shape is refused in
     words beside the field. An accepted one closes the field, adds Alpha to the
     menu, says so through `src/ui/announce.ts`, and moves focus to the menu. The
     key is `updateTrackKey` in `settings.json`: written by that patch or by
     `scripts/track-key.mjs`, sent only with alpha's checks and downloads, and never
     read back to the page, which learns only `hasUpdateTrackKey`.
   - <a id="SET-39"></a> **SET-39** **Alpha without a key** says, in place of alpha's sentence, that
     alpha needs a key this copy doesn't have and so it isn't checking, beside a Use
     Stable button, which moves focus to the menu. Such a copy asks nothing: the
     update service answers alpha only to its key.
   - <a id="SET-40"></a> **SET-40** **An Intel Mac takes Stable alone.** Alpha and beta are built for
     Apple silicon only (docs/engineering/release-engineering.md#REL-124), so on an
     Intel Mac the track is the word Stable, not a menu, with the sentence "Each new
     release. Test versions are made for Macs with Apple silicon only." and no Have a
     key? button. The app follows stable there whatever `updateTrack` holds, leaves
     the stored value as it is, and refuses a patch to another track. The note that
     a slower track waits to pass the version already installed still shows while
     it is true. The rule is the Mac's alone: a PC's x64 is offered Beta as an Arm
     one is.
   - <a id="SET-46"></a> **SET-46** **Updates › Install updates automatically** — a switch
     under Check for updates automatically, on by default, whose note says a
     downloaded update installs when the writer quits, after their work is saved,
     and that Restart to Update installs it at once
     (docs/engineering/release-engineering.md#REL-133). `installUpdatesAutomatically`
     in `settings.json`; absent means on. Not shown where the store updates the copy.
   - <a id="SET-41"></a> **SET-41** **Writing › Comments › Your name** — the name the writer's comments
     and replies are signed with
     ([docs/app/writing/comments.md#COMM-52](../writing/comments.md#COMM-52)), with
     a note saying that it signs them and that it is written into the script with
     each one. Empty, which is how it starts, signs nothing. The field takes only
     what a signature can carry, up to 24 characters, and stores the name when it
     is left or ⏎ is pressed, saying so through `src/ui/announce.ts`. It is the
     same value the comment field's own name field reads and writes, so a name
     given in either shows in the other. The setting is `commentName` in
     `settings.json`; settings.rs holds it to one short line with no `:`, `[` or
     `]`, and the name is sent nowhere.
   - <a id="SET-15"></a> **SET-15** **About** — version and architecture; "Free software under the GNU AGPL"
     linking to the license; acknowledgements (Courier Prime OFL, the SCOWL
     dictionary, Tauri, React, ProseMirror and TipTap, pdf-lib). Copy Diagnostics and Report a Problem are slots for T4.
     - <a id="SET-32"></a> **SET-32** **The Program** (the maintainer, 2026-09-25). Below the acknowledgements, Proscenium's
       GitHub sponsors by level, as a theatre program prints its donors: Benefactors ($25 a month or
       more), Patrons ($10 or more), Friends of the House (below that). A level with no one in it is
       left out. Sponsors who chose to sponsor privately are counted in one line ("And 2 more who
       prefer to remain in the wings.") and never named. With no sponsors at all, public or private,
       About shows no Program: no heading, no line, no note. A note says what the list is and links
       to the site's support page through `go.proscenium.ink/support`. Amended 2026-12-05 (the
       maintainer): kept hidden until there is a donor. Before, an empty roll showed the heading
       and a line saying the house was dark and the first name had yet to be written.
       - <a id="SET-34"></a> **SET-34** **Baked in, never fetched.** A release fetches the roll once, before
         building (`scripts/patrons.mjs`), from the services Worker
         (docs/engineering/services-and-feedback.md#SERV-D105), and bakes it into the page. The app
         asks no one for it, so a new name arrives with the next update. Every build that is not a
         release, and a release that cannot reach the roll, carries the empty roll; the release
         says so and is not held back. Each system's build of a release asks for the roll itself
         and records the hash of what it baked in; a release's Windows files are published only
         when that hash is the Mac's, so one release names one roll on every system.
       - <a id="SET-35"></a> **SET-35** **Release notes.** An edition published while it has Benefactors ends its
         notes with "This edition was underwritten by …", naming them.
       - <a id="SET-36"></a> **SET-36** **Recognition only.** Sponsoring unlocks nothing in the app, and no
         feature is ever held back for sponsors; Proscenium is free and stays free.
3. <a id="SET-16"></a> **SET-16** **Deep links.** `openSettings(section)`, so the Welcome notice can open Privacy
   and the document menu can open Formats.
4. <a id="SET-17"></a> **SET-17** **Plain words.** Every setting is a sentence a playwright understands, and
   every switch says what happens when it is off. The Words in Settings contract below also requires on-state wording and names off only when off costs something its label does not show.
5. <a id="SET-43"></a> **SET-43** **A window of its own.** Settings stands in for a
   Settings window: centred in the app's window, rounded on every corner, and
   closed by a × in its heading at the corner where the system puts a window's
   close control: the top left on a Mac and an iPad, the top right on a PC
   (`closeAt`, [docs/engineering/cross-platform.md#PLAT-35](../../engineering/cross-platform.md#PLAT-35)).
   Esc and a click on the dimmed window around it close it too. It has no Done
   button: a change takes effect as it is made, so there is nothing to confirm.
   The × is the heading's first Tab stop on a Mac and its last on a PC, and
   Tab from it goes to the chosen section.

<a id="SET-D103"></a>

#### Acceptance

- <a id="SET-18"></a> **SET-18** Every existing preference survives the upgrade.
- <a id="SET-19"></a> **SET-19** Each section is keyboard-operable and passes smoke's audit in both schemes.
- <a id="SET-20"></a> **SET-20** The sections T1, T3b and T4 fill exist as named, documented slots.
- <a id="SET-21"></a> **SET-21** The document menu's spell-check toggle and Settings stay in step.

<a id="SET-D108"></a>

### Words in Settings

<a id="SET-22"></a>

**SET-22** Headings, labels, notes, placeholders, empty states, tooltips and messages in Settings and the format designer follow these rules:

- <a id="SET-23"></a> **SET-23** **Short, factual labels.** Sentence case for setting labels and notes, Title
  Case for a button or menu item that names an action (docs/engineering/design-system.md#UI-D104), and a
  concrete verb on every button: Add Word, Import Format…, Report a Problem….
- <a id="SET-24"></a> **SET-24** **A note only where the label is not enough.** It says what the setting does
  when it is on. Off is named only when it costs something the label does not
  show: turning reports off discards the unsent ones.
- <a id="SET-25"></a> **SET-25** **Scope when it changes the choice:** this play, new plays, every script on
  this Mac, or this Mac.
- <a id="SET-26"></a> **SET-26** **Nothing else in a note.** No marketing, theatre metaphors, praise,
  implementation talk, clever asides, filler, em dashes, or remarks about other
  apps. A note does not repeat its heading, and does not explain how to operate
  the control beside it.
- <a id="SET-27"></a> **SET-27** **Warnings name the real cost, unsoftened:** unsaved writing, a replaced
  file, what reports carry, and where a problem report goes and what it needs.
- <a id="SET-28"></a> **SET-28** **One action, one name.** A setting, its menu item, its shortcut description
  and its accessible name use the same words (Check spelling as you type;
  Check Spelling as You Type). An accessible name starts with its visible
  label.
- <a id="SET-29"></a> **SET-29** **Two dictionaries, never blurred.** The Proscenium dictionary serves
  scripts. Documents and character sheets use the macOS dictionary, which the
  spelling switch does not affect.
- <a id="SET-30"></a> **SET-30** **US spelling** (color, center), as macOS writes it.
- <a id="SET-33"></a> **SET-33** **One exception to SET-26: The Program** (the maintainer, 2026-09-25). Its level
  names and its private-sponsors line speak in the voice of a theatre program. Its note and link
  follow the rules above. Amended 2026-12-05: with no empty state any more ([SET-32](#SET-32)),
  there is no wry line for no one.

## Design

`src-tauri/src/settings.rs` owns the typed persisted model and atomic patch updates. The frontend settings store and `useSettings()` expose the same model to the document menu and sectioned sheet. Folder authority remains owned by storage.

Each section lives in `src/app/settings/`. The shared Sheet and tabs supply keyboard ownership, focus and appearance. Format editing is governed by the formats and layout contract; privacy and update preferences use their domain contracts.
