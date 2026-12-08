// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The native menu bar (docs/engineering/design-system.md#UI-D107).
//!
//! A Mac app without a menu bar is a web page in a window: ⌘, does nothing,
//! Help has no Keyboard Shortcuts, and the only way to find out what the app
//! can do is to hunt the toolbar. This declares the six menus the handoff names
//! and hands every one of its own items to the frontend as a single event.
//!
//! **Rust decides nothing here.** Every item forwards an id to the webview over
//! `menu://action`, and `src/app/menu-actions.ts` is the only place that says
//! what an id means — the same rule as the rest of this crate, where Rust
//! stores bytes and TypeScript assigns meaning. It also means the menu bar and
//! the window's own keymap cannot drift into two different answers.
//!
//! The predefined items (Undo, Cut, Minimize, the app menu's About/Quit) stay
//! predefined so the OS wires them itself — a hand-rolled Copy is a Copy that
//! does not work in a native text field.
//!
//! An iPad has no Tauri menu, so the same tables go to iPadOS's main menu
//! instead (`ipad_menus`, docs/engineering/cross-platform.md#PLAT-76): the
//! picker plugin builds it, and an item chosen there raises the same event.

#[cfg(all(desktop, not(windows)))]
use tauri::menu::{AboutMetadata, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, Submenu, SubmenuBuilder};
#[cfg(desktop)]
use tauri::Runtime;
use tauri::{AppHandle, Emitter};

/// The event a menu item raises. One channel, one payload: the item's id.
pub const EVENT_MENU_ACTION: &str = "menu://action";

/// `(id, label, accelerator)` — the accelerator is what macOS draws beside the
/// item, and the frontend binds the same chord at the window so both routes
/// work whether or not a menu takes it first.
type Item = (&'static str, &'static str, Option<&'static str>);

const FILE: &[Item] = &[
    ("new-play", "New Play…", Some("CmdOrCtrl+N")),
    ("import-draft", "Import a Draft…", Some("CmdOrCtrl+Shift+I")),
    // The id is the old name's; a writer reads "Plays folder" everywhere else,
    // and here too (docs/engineering/cross-platform.md#PLAT-76).
    ("open-vault", "Open Plays Folder…", Some("CmdOrCtrl+O")),
    ("all-plays", "All Plays", Some("CmdOrCtrl+Shift+O")),
    ("", "", None), // separator
    ("save", "Save", Some("CmdOrCtrl+S")),
    // docs/app/organizing/workspace-model.md#WORK-95. A PC's Ctrl+Shift+S is
    // Scene Heading's, so Save As has no entry in PC_KEYS.
    ("save-as", "Save As…", Some("CmdOrCtrl+Shift+S")),
    // docs/app/keeping-work/storage-and-file-format.md#STOR-203: the script as it is now, kept.
    ("save-draft", "Save Draft…", None),
    // docs/app/keeping-work/storage-and-file-format.md#STOR-208.
    ("rename-play", "Rename Play…", None),
    ("reveal", "Reveal in Finder", None),
    ("", "", None),
    // One export screen for every file the app writes, on the type last
    // exported; the three a writer makes most often open it on theirs
    // (docs/app/formatting/formats-and-layout.md#FMT-221).
    ("export", "Export…", None),
    ("export-pdf", "Export PDF…", Some("CmdOrCtrl+Shift+E")),
    // docs/app/formatting/formats-and-layout.md#FMT-224: the same screen, on a word processor's file.
    ("export-docx", "Export .docx…", None),
    // docs/app/keeping-work/storage-and-file-format.md#STOR-199: the whole play as one .zip.
    ("export-play", "Export Play…", None),
    // The export dialog with Anonymous copy already ticked, for a blind
    // submission: last of the exports, where a writer reading them finds it
    // (docs/app/formatting/formats-and-layout.md#FMT-208).
    ("export-anonymous", "Export Anonymous Copy…", None),
    ("", "", None),
    // The format editor, where a Mac app keeps Page Setup: just above Print,
    // and under the same name as the script-name menu's
    // (docs/app/formatting/formats-and-layout.md#FMT-206).
    ("edit-format", "Edit Script Format…", None),
    ("print", "Print…", Some("CmdOrCtrl+P")),
];

const SCRIPT: &[Item] = &[
    ("el-act", "Act", Some("CmdOrCtrl+Alt+1")),
    ("el-scene", "Scene", Some("CmdOrCtrl+Alt+2")),
    ("el-sceneHeading", "Scene Heading", Some("CmdOrCtrl+Alt+S")),
    ("el-action", "Action", Some("CmdOrCtrl+Alt+A")),
    ("el-character", "Character", Some("CmdOrCtrl+Alt+C")),
    ("el-parenthetical", "Parenthetical", Some("CmdOrCtrl+Alt+P")),
    ("el-dialogue", "Dialogue", Some("CmdOrCtrl+Alt+D")),
    ("el-transition", "Transition", Some("CmdOrCtrl+Alt+T")),
    ("el-lyric", "Lyric", Some("CmdOrCtrl+Alt+L")),
    ("", "", None),
    ("mark-strong", "Bold", Some("CmdOrCtrl+B")),
    ("mark-em", "Italic", Some("CmdOrCtrl+I")),
    ("mark-underline", "Underline", Some("CmdOrCtrl+U")),
    // docs/app/writing/editor-ux.md#EDIT-221: sentence case, lower case and
    // capitals in turn, on the selection or the caret's line. ⇧F3 is the key
    // word processors give it.
    ("change-case", "Change Case", Some("Shift+F3")),
    ("", "", None),
    ("line-break", "Line Break", Some("Shift+Enter")),
    ("page-break", "Page Break", Some("CmdOrCtrl+Enter")),
    ("", "", None),
    ("spelling-next", "Next Misspelling", Some("CmdOrCtrl+;")),
    ("", "", None),
    // The same words as the script-name menu in the page (src/app/Toolbar.tsx):
    // one sheet, one name. The menu bar said Edit Title Page…, then Edit
    // Opening Pages…, for the sheet the pages were written in before they
    // were written on the page itself.
    ("title-page", "Add Page…", None),
    // The same words as the script-name menu in the page (src/app/Toolbar.tsx).
    (
        "cast-names",
        "Capitalize Character Names in Directions…",
        None,
    ),
];

const VIEW: &[Item] = &[
    ("view-script", "Script", Some("CmdOrCtrl+1")),
    ("view-corkboard", "Board", Some("CmdOrCtrl+2")),
    ("view-outliner", "Outline", Some("CmdOrCtrl+3")),
    // `&&` is one `&`: a lone one marks a mnemonic, which the Mac's menu
    // strips and a PC's underlines (`ipad_item` reads it the same way).
    ("view-cast", "Cast", Some("CmdOrCtrl+4")),
    ("view-changes", "Changes", Some("CmdOrCtrl+5")),
    ("", "", None),
    ("toggle-binder", "Binder", Some("CmdOrCtrl+Alt+B")),
    ("toggle-inspector", "Inspector", Some("CmdOrCtrl+Alt+I")),
    ("toggle-comments", "Comments", Some("CmdOrCtrl+Shift+C")),
    ("", "", None),
    ("split-row", "Split Side by Side", None),
    ("split-col", "Split Top and Bottom", None),
    // The focused pane, when it is one of several. A pane has its own close
    // box too; this is the one a writer finds from the menu bar and the one
    // that needs no pointer.
    ("close-pane", "Close Pane", None),
    ("", "", None),
    ("zoom-in", "Zoom In", Some("CmdOrCtrl+Plus")),
    ("zoom-out", "Zoom Out", Some("CmdOrCtrl+-")),
    ("zoom-actual", "Actual Size", Some("CmdOrCtrl+0")),
    ("zoom-fit-width", "Fit Width", None),
    ("zoom-fit-page", "Fit Page", None),
    ("", "", None),
    ("focus", "Focus", Some("Ctrl+Cmd+F")),
];

/// Find… and Find and Replace…, in Edit as each platform places them: in a
/// Find submenu after Select All on a Mac and an iPad, and after Select All
/// itself on a PC. They carry the chords there; Play keeps them too, with
/// none, as it keeps Cast, whose chord is View's: the iPad's menu holds each
/// chord once.
const FIND: &[Item] = &[
    ("find", "Find…", Some("CmdOrCtrl+F")),
    ("find-replace", "Find and Replace…", Some("CmdOrCtrl+Alt+F")),
];

const PLAY: &[Item] = &[
    ("view-cast", "Cast", None),
    ("history", "Version History…", None),
    ("", "", None),
    ("find", "Find…", None),
    ("find-replace", "Find and Replace…", None),
    ("goto-scene", "Go to Scene…", Some("CmdOrCtrl+Shift+J")),
    ("scene-prev", "Previous Scene", Some("Cmd+Alt+Up")),
    ("scene-next", "Next Scene", Some("Cmd+Alt+Down")),
    ("", "", None),
    ("comment", "Comment", Some("CmdOrCtrl+Alt+M")),
];

/// Settings…, in the app's own menu on a Mac and an iPad, in File on a PC.
#[cfg_attr(windows, allow(dead_code))]
const SETTINGS: Item = ("settings", "Settings…", Some("CmdOrCtrl+,"));

const HELP: &[Item] = &[
    // docs.proscenium.ink in the writer's browser, by its go.proscenium.ink
    // address (docs/app/preferences-and-help/tutorials.md#TUT-D102). A Mac's
    // Help menu starts with the app's own help, and so does this one.
    ("guide", "Proscenium Guide", None),
    ("tutorials", "Tutorials", None),
    // The newest minor release's What's New, again
    // (docs/app/preferences-and-help/tutorials.md#TUT-15).
    ("whats-new", "What’s New in Proscenium", None),
    ("shortcuts", "Keyboard Shortcuts", Some("CmdOrCtrl+/")),
    ("", "", None),
    // docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D5: plain text a writer reads before pasting,
    // and a GitHub issue they edit before submitting. Nothing is sent from here.
    ("copy-diagnostics", "Copy Diagnostics", None),
    ("report-problem", "Send Feedback…", None),
];

/// The chord a PC's menu shows beside an item, as `src/ui/keys.ts` writes the
/// Mac's on a PC (`src/ui/keys.test.ts` holds the two together). Ctrl where a
/// Mac has ⌘, and no Ctrl+Alt, which is AltGr on many keyboards. Import a
/// Draft has none: Ctrl+Shift+I is the Inspector's there.
#[cfg_attr(not(windows), allow(dead_code))]
pub const PC_KEYS: &[(&str, &str)] = &[
    ("new-play", "Ctrl+N"),
    ("open-vault", "Ctrl+O"),
    ("all-plays", "Ctrl+Shift+O"),
    ("save", "Ctrl+S"),
    ("export-pdf", "Ctrl+Shift+E"),
    ("print", "Ctrl+P"),
    ("settings", "Ctrl+,"),
    ("el-act", "Ctrl+Shift+1"),
    ("el-scene", "Ctrl+Shift+2"),
    ("el-sceneHeading", "Ctrl+Shift+S"),
    ("el-action", "Ctrl+Shift+A"),
    ("el-character", "Ctrl+Shift+C"),
    ("el-parenthetical", "Ctrl+Shift+P"),
    ("el-dialogue", "Ctrl+Shift+D"),
    ("el-transition", "Ctrl+Shift+T"),
    ("el-lyric", "Ctrl+Shift+L"),
    ("mark-strong", "Ctrl+B"),
    ("mark-em", "Ctrl+I"),
    ("mark-underline", "Ctrl+U"),
    ("change-case", "Shift+F3"),
    ("line-break", "Shift+Enter"),
    ("page-break", "Ctrl+Enter"),
    ("spelling-next", "Ctrl+;"),
    ("view-script", "Ctrl+1"),
    ("view-corkboard", "Ctrl+2"),
    ("view-outliner", "Ctrl+3"),
    ("view-cast", "Ctrl+4"),
    ("view-changes", "Ctrl+5"),
    ("toggle-binder", "Ctrl+Shift+B"),
    ("toggle-inspector", "Ctrl+Shift+I"),
    ("toggle-comments", "Ctrl+Shift+M"),
    ("zoom-in", "Ctrl++"),
    ("zoom-out", "Ctrl+-"),
    ("zoom-actual", "Ctrl+0"),
    ("focus", "Ctrl+Shift+F"),
    ("find", "Ctrl+F"),
    ("find-replace", "Ctrl+H"),
    ("goto-scene", "Ctrl+Shift+J"),
    ("scene-prev", "Ctrl+PageUp"),
    ("scene-next", "Ctrl+PageDown"),
    ("comment", "Ctrl+M"),
    ("shortcuts", "Ctrl+/"),
];

/// The chord an iPad's menu takes for an item, where it is not the Mac's, as
/// `src/ui/keys.ts` writes it there (`IPAD_CHORDS`; `src/ui/keys.test.ts`
/// holds the two together): iPadOS keeps ⌘⌥D for its Dock, and nothing the
/// app asks for wins it back, so Dialogue is ⌘⇧D, which nothing of the Mac's
/// uses.
#[cfg_attr(not(any(target_os = "ios", test)), allow(dead_code))]
pub const IPAD_KEYS: &[(&str, &str)] = &[("el-dialogue", "CmdOrCtrl+Shift+D")];

/// Build one submenu from a table, turning `("", "", None)` into a separator.
#[cfg(desktop)]
fn build<R: Runtime>(app: &AppHandle<R>, title: &str, items: &[Item]) -> tauri::Result<Submenu<R>> {
    let mut b = SubmenuBuilder::new(app, title);
    for (id, label, accel) in items {
        if id.is_empty() {
            b = b.separator();
        } else {
            b = b.item(&item(app, id, label, *accel)?);
        }
    }
    b.build()
}

/// One item. On a Mac its chord is the menu's accelerator. On Windows the
/// chord is only drawn beside it: WebView2 holds the keyboard, so the page
/// binds every chord at the window (use-shell-commands.ts), and an
/// accelerator the window did see would be a second press of the same key.
#[cfg(desktop)]
fn item<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    label: &str,
    accel: Option<&str>,
) -> tauri::Result<MenuItem<R>> {
    #[cfg(windows)]
    {
        let _ = accel;
        let label = match PC_KEYS.iter().find(|(i, _)| *i == id) {
            Some((_, keys)) => format!("{}\t{keys}", pc_label(label)),
            None => pc_label(label),
        };
        MenuItem::with_id(app, id, label, true, None::<&str>)
    }
    #[cfg(not(windows))]
    MenuItem::with_id(app, id, label, true, accel)
}

/// A label in a PC's words, where the Mac's names its own things.
#[cfg(windows)]
fn pc_label(label: &str) -> String {
    label.replace("Finder", "File Explorer")
}

/// Windows' menu bar: the same items under the same names, with File ending
/// in Settings and Exit, About and updates under Help, and no Window menu,
/// whose items are the title bar's. Exit, like the close box, is a quit the
/// page is asked about first (quit.rs); the predefined Quit would end the
/// app without asking.
#[cfg(windows)]
pub fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let file = {
        let mut b = SubmenuBuilder::new(app, "&File");
        for (id, label, accel) in FILE {
            b = if id.is_empty() {
                b.separator()
            } else {
                b.item(&item(app, id, label, *accel)?)
            };
        }
        b.separator()
            .item(&item(app, "settings", "Settings…", None)?)
            .separator()
            .item(&MenuItem::with_id(app, QUIT, "E&xit", true, None::<&str>)?)
            .build()?
    };
    // Find… and Find and Replace… after Select All, where a PC's Edit menu
    // has them.
    let edit = {
        let mut b = SubmenuBuilder::new(app, "&Edit")
            .undo()
            .redo()
            .separator()
            .cut()
            .copy()
            .paste()
            .select_all()
            .separator();
        for (id, label, accel) in FIND {
            b = b.item(&item(app, id, label, *accel)?);
        }
        b.build()?
    };
    let help = {
        let mut b = SubmenuBuilder::new(app, "&Help");
        for (id, label, accel) in HELP {
            b = if id.is_empty() {
                b.separator()
            } else {
                b.item(&item(app, id, label, *accel)?)
            };
        }
        b = b.separator();
        // Only a copy that updates itself offers to: not the Microsoft
        // Store's, which runs from its package and which the Store updates.
        #[cfg(feature = "updater")]
        if crate::packaged::family().is_none() {
            b = b.item(&MenuItem::with_id(
                app,
                "check-updates",
                "Check for Updates…",
                true,
                None::<&str>,
            )?);
        }
        b.item(&MenuItem::with_id(
            app,
            "about",
            "About Proscenium",
            true,
            None::<&str>,
        )?)
        .build()?
    };
    Menu::with_items(
        app,
        &[
            &file,
            &edit,
            &build(app, "&Script", SCRIPT)?,
            &build(app, "&View", VIEW)?,
            &build(app, "&Play", PLAY)?,
            &help,
        ],
    )
}

/// Exit's id: the one item Rust answers itself, since a quit is the gate's.
#[cfg_attr(not(windows), allow(dead_code))]
pub const QUIT: &str = "quit";

#[cfg(all(desktop, not(windows)))]
pub fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let (id, label, accel) = SETTINGS;
    let settings = MenuItem::with_id(app, id, label, true, accel)?;
    let app_menu = SubmenuBuilder::new(app, "Proscenium").about(Some(AboutMetadata::default()));
    // Where a Mac app puts it, under About (docs/engineering/release-engineering.md#REL-D6). Only a
    // build that can update itself offers to.
    #[cfg(feature = "updater")]
    let app_menu = app_menu.item(&MenuItem::with_id(
        app,
        "check-updates",
        "Check for Updates…",
        true,
        None::<&str>,
    )?);
    let app_menu = app_menu
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    // Undo/Cut/Copy/Paste stay PREDEFINED: the OS wires them to whatever has
    // focus, including a native text field, which a hand-rolled item cannot.
    // Find is a submenu after Select All, where a Mac's Edit keeps it.
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&build(app, "Find", FIND)?)
        .build()?;

    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .close_window()
        .build()?;

    Menu::with_items(
        app,
        &[
            &app_menu,
            &build(app, "File", FILE)?,
            &edit,
            &build(app, "Script", SCRIPT)?,
            &build(app, "View", VIEW)?,
            &build(app, "Play", PLAY)?,
            &window,
            &build(app, "Help", HELP)?,
        ],
    )
}

/// Forward the item's id to the webview. Nothing is decided here, but for
/// Windows' Exit, which asks the quit gate as the close box does.
pub fn on_menu_event(app: &AppHandle, id: &str) {
    #[cfg(windows)]
    if id == QUIT {
        crate::quit::close_requested(app);
        return;
    }
    let _ = app.emit(EVENT_MENU_ACTION, id.to_string());
}

/// The menu bar as the app built it, for a test build's checks: each menu's
/// title and its items' ids and words, a submenu's in its place, and a
/// separator as `null`. The words are what the system draws: on a PC a
/// label carries its chord after a tab, read from the menu Windows draws,
/// since muda's `text()` gives the words before the tab alone. smoke's
/// checks read it in the real Mac and Windows apps (`__prosceniumMenuBar`,
/// scripts/selftest/fixture.mjs).
#[cfg(all(desktop, feature = "selftest"))]
#[tauri::command]
pub async fn selftest_menu_bar(app: AppHandle) -> Result<serde_json::Value, String> {
    use tauri::menu::MenuItemKind;
    /// An item's words as drawn: on a PC the next of the submenu's drawn
    /// strings whose words before the tab are these, chord and all.
    fn shown(text: String, drawn: &mut Vec<String>) -> String {
        match drawn
            .iter()
            .position(|d| d.split('\t').next() == Some(text.as_str()))
        {
            Some(at) => drawn.remove(at),
            None => text,
        }
    }
    fn items<R: Runtime>(
        kinds: Vec<MenuItemKind<R>>,
        drawn: &mut Vec<String>,
    ) -> tauri::Result<Vec<serde_json::Value>> {
        kinds
            .into_iter()
            .map(|kind| {
                Ok(match kind {
                    MenuItemKind::MenuItem(i) => {
                        serde_json::json!({ "id": &i.id().0, "text": shown(i.text()?, drawn) })
                    }
                    MenuItemKind::Submenu(s) => {
                        let mut inner = drawn_items(&s)?;
                        serde_json::json!({
                            "id": &s.id().0,
                            "text": shown(s.text()?, drawn),
                            "items": items(s.items()?, &mut inner)?,
                        })
                    }
                    MenuItemKind::Predefined(p) => {
                        let text = p.text()?;
                        if text.is_empty() {
                            serde_json::Value::Null
                        } else {
                            serde_json::json!({ "predefined": true, "text": shown(text, drawn) })
                        }
                    }
                    MenuItemKind::Check(c) => {
                        serde_json::json!({ "id": &c.id().0, "text": shown(c.text()?, drawn) })
                    }
                    MenuItemKind::Icon(i) => {
                        serde_json::json!({ "id": &i.id().0, "text": shown(i.text()?, drawn) })
                    }
                })
            })
            .collect()
    }
    /// The strings Windows draws for a submenu's items, in order. muda puts
    /// the same items, chords and all, in the submenu's popup menu as in its
    /// place in the menu bar.
    #[cfg(windows)]
    fn drawn_items<R: Runtime>(submenu: &Submenu<R>) -> tauri::Result<Vec<String>> {
        use tauri::menu::ContextMenu;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetMenuItemCount, GetMenuItemInfoW, HMENU, MENUITEMINFOW, MIIM_STRING,
        };
        let menu = submenu.hpopupmenu()? as HMENU;
        let count = u32::try_from(unsafe { GetMenuItemCount(menu) }).unwrap_or(0);
        Ok((0..count)
            .map(|at| {
                // SAFETY: `menu` is the live submenu's own popup menu, and the
                // buffer is as long as the first call said the string is.
                unsafe {
                    let mut info: MENUITEMINFOW = std::mem::zeroed();
                    info.cbSize = std::mem::size_of::<MENUITEMINFOW>() as u32;
                    info.fMask = MIIM_STRING;
                    if GetMenuItemInfoW(menu, at, 1, &mut info) == 0 {
                        return String::new();
                    }
                    let mut text = vec![0u16; info.cch as usize + 1];
                    info.cch += 1;
                    info.dwTypeData = text.as_mut_ptr();
                    if GetMenuItemInfoW(menu, at, 1, &mut info) == 0 {
                        return String::new();
                    }
                    String::from_utf16_lossy(&text[..info.cch as usize])
                }
            })
            .collect())
    }
    /// A Mac draws an item's chord apart from its words.
    #[cfg(not(windows))]
    fn drawn_items<R: Runtime>(_: &Submenu<R>) -> tauri::Result<Vec<String>> {
        Ok(Vec::new())
    }
    let menu = app.menu().ok_or("the app has no menu bar")?;
    let menus = items(menu.items().map_err(|e| e.to_string())?, &mut Vec::new())
        .map_err(|e| e.to_string())?;
    Ok(serde_json::Value::Array(menus))
}

// --- The iPad's main menu -----------------------------------------------------

/// What the Mac's menus hold that an iPad cannot do: it has no Finder to
/// reveal a play in. Check for Updates and the Window menu are not in the
/// tables: TestFlight and the App Store update an iPad, and iPadOS keeps its
/// windows' commands for itself.
#[cfg(any(target_os = "ios", test))]
const NOT_ON_AN_IPAD: &[&str] = &["reveal"];

/// What an iPad's View menu carries that a Mac's does not: ⌃⇥ and ⌃⇧⇥, which
/// move between the window's areas
/// (docs/app/preferences-and-help/accessibility.md#A11Y-7). A Mac's page and a
/// PC's take them themselves; on an iPad UIKit keeps Control-Tab, and the page
/// hears the Control key alone. So the menu takes them, its Tab key commands
/// put before the system's own behaviour (MainMenu.swift), and gives them back
/// as `next-area` and `previous-area`, which the page runs as its own ⌃⇥.
#[cfg(any(target_os = "ios", test))]
const IPAD_AREAS: &[Item] = &[
    ("", "", None),
    ("next-area", "Next Area", Some("Ctrl+Tab")),
    ("previous-area", "Previous Area", Some("Ctrl+Shift+Tab")),
];

/// The Mac's menus as iPadOS's main menu takes them
/// (docs/engineering/cross-platform.md#PLAT-76), in the Mac's order: the same
/// items, ids and chords. Each menu is either one the system already has
/// (`application`, `file`, `edit`, `view`, `window`, `help`), which the app's
/// items go into, or one of the app's own (Script, Play), which goes after the
/// one before it. Edit and Window carry nothing: as on a Mac, Undo, Cut, Copy,
/// Paste and Select All are the system's, wired to whatever has focus, and
/// the system's window commands stay its own. They are listed so the app's own
/// menus land where a Mac has them. Find (`find`) is a menu of the app's own
/// inside the system's Edit, after Select All, where iPadOS keeps its own Find
/// and a Mac's Edit has it (MainMenu.swift).
#[cfg(any(target_os = "ios", test))]
pub fn ipad_menus() -> Vec<tauri_plugin_vault_picker::MenuSpec> {
    let menu =
        |title: &str, system: Option<&str>, items: &[Item]| tauri_plugin_vault_picker::MenuSpec {
            title: title.into(),
            system: system.map(Into::into),
            items: items
                .iter()
                .filter(|(id, _, _)| !NOT_ON_AN_IPAD.contains(id))
                .map(|&(id, label, accel)| ipad_item(id, label, ipad_accel(id, accel)))
                .collect(),
        };
    let view: Vec<Item> = VIEW.iter().chain(IPAD_AREAS).copied().collect();
    vec![
        menu("Proscenium", Some("application"), &[SETTINGS]),
        menu("File", Some("file"), FILE),
        menu("Edit", Some("edit"), &[]),
        menu("Find", Some("find"), FIND),
        menu("Script", None, SCRIPT),
        menu("View", Some("view"), &view),
        menu("Play", None, PLAY),
        menu("Window", Some("window"), &[]),
        menu("Help", Some("help"), HELP),
    ]
}

/// An item's chord on an iPad: the Mac's, but where iPadOS keeps it for
/// itself (`IPAD_KEYS`), the one the page binds there instead.
#[cfg(any(target_os = "ios", test))]
fn ipad_accel(id: &str, mac: Option<&'static str>) -> Option<&'static str> {
    match IPAD_KEYS.iter().find(|(item, _)| *item == id) {
        Some((_, ipad)) => Some(ipad),
        None => mac,
    }
}

/// One item of the iPad's menu: an id of `""` is a separator, as in the tables.
#[cfg(any(target_os = "ios", test))]
fn ipad_item(
    id: &str,
    label: &str,
    accel: Option<&str>,
) -> tauri_plugin_vault_picker::MenuItemSpec {
    let (key, modifiers) = match accel.and_then(ipad_chord) {
        Some((key, modifiers)) => (Some(key), modifiers),
        None => (None, Vec::new()),
    };
    tauri_plugin_vault_picker::MenuItemSpec {
        id: id.into(),
        // A menu bar writes a lone `&` as `&&`; UIKit takes the words as they are.
        label: label.replace("&&", "&"),
        key,
        modifiers,
    }
}

/// An accelerator as UIKit's key commands take it: the key, a character or
/// `return`, `tab`, `up`, `down` or a function key `f1` to `f12`, and its
/// modifiers, `command`, `shift`, `alternate` and `control`. `None` for
/// anything else, which the tests refuse, so no chord is lost on the way to
/// the iPad.
#[cfg(any(target_os = "ios", test))]
fn ipad_chord(accel: &str) -> Option<(String, Vec<String>)> {
    let mut modifiers = Vec::new();
    let mut key = None;
    for part in accel.split('+') {
        let named = match part {
            "CmdOrCtrl" | "CommandOrControl" | "Cmd" | "Command" => Some("command"),
            "Shift" => Some("shift"),
            "Alt" | "Option" => Some("alternate"),
            "Ctrl" | "Control" => Some("control"),
            _ => None,
        };
        if let Some(modifier) = named {
            modifiers.push(modifier.to_string());
            continue;
        }
        if key.is_some() {
            return None;
        }
        key = Some(match part {
            "Plus" => "+".to_string(),
            "Enter" | "Return" => "return".to_string(),
            "Tab" => "tab".to_string(),
            "Up" => "up".to_string(),
            "Down" => "down".to_string(),
            // Change Case's ⇧F3 (MainMenu.swift has UIKit's names for them).
            f if f
                .strip_prefix('F')
                .and_then(|n| n.parse::<u8>().ok())
                .is_some_and(|n| (1..=12).contains(&n)) =>
            {
                f.to_lowercase()
            }
            one if one.chars().count() == 1 => one.to_lowercase(),
            _ => return None,
        });
    }
    Some((key?, modifiers))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One sheet, one name: the script-name menu in the page calls the sheet
    /// for the pages a script can have before and after it "Add Page…"
    /// (src/app/Toolbar.tsx, held by src/app/menu-names.test.ts), and the menu
    /// bar says the same.
    #[test]
    fn the_front_matter_items_have_one_name() {
        let label = |wanted: &str| {
            SCRIPT
                .iter()
                .find(|(id, _, _)| *id == wanted)
                .map(|(_, label, _)| *label)
                .expect("the Script menu has the item")
        };
        assert_eq!(label("title-page"), "Add Page…");
    }

    /// The format editor is in File, where a Mac app keeps Page Setup: the
    /// item just above Print… (docs/app/formatting/formats-and-layout.md#FMT-206).
    /// FILE is the Mac's, the PC's and the iPad's File menu alike.
    #[test]
    fn the_format_editor_is_in_file_above_print() {
        let ids: Vec<&str> = FILE.iter().map(|(id, _, _)| *id).collect();
        let print = ids
            .iter()
            .position(|id| *id == "print")
            .expect("File has Print…");
        assert_eq!(ids[print - 1], "edit-format");
        let (_, label, accel) = FILE[print - 1];
        assert_eq!((label, accel), ("Edit Script Format…", None));
    }

    /// The anonymous copy has an item of its own in File, the last of the
    /// exports, just after Export Play…, with no chord
    /// (docs/app/formatting/formats-and-layout.md#FMT-208). FILE is the
    /// Mac's, the PC's and the iPad's File menu alike.
    #[test]
    fn the_anonymous_copy_is_in_file_after_export_play() {
        let ids: Vec<&str> = FILE.iter().map(|(id, _, _)| *id).collect();
        let play = ids
            .iter()
            .position(|id| *id == "export-play")
            .expect("File has Export Play…");
        assert_eq!(ids[play + 1], "export-anonymous");
        let (_, label, accel) = FILE[play + 1];
        assert_eq!((label, accel), ("Export Anonymous Copy…", None));
        // The exports end there: a separator, then the format editor.
        assert_eq!(ids[play + 2], "");
    }

    /// File's exports: Export…, the one screen, then the three files a writer
    /// makes most often straight into it, and the anonymous copy; an .odt,
    /// an .rtf and a .fountain are chosen on the screen
    /// (docs/app/formatting/formats-and-layout.md#FMT-221). Export PDF…
    /// keeps ⌘⇧E. FILE is the Mac's, the PC's and the iPad's File menu alike.
    #[test]
    fn file_exports_open_one_screen() {
        let ids: Vec<&str> = FILE.iter().map(|(id, _, _)| *id).collect();
        let first = ids
            .iter()
            .position(|id| *id == "export")
            .expect("File has Export…");
        assert_eq!(
            &ids[first..first + 5],
            &[
                "export",
                "export-pdf",
                "export-docx",
                "export-play",
                "export-anonymous"
            ]
        );
        assert_eq!(FILE[first].1, "Export…");
        assert_eq!(FILE[first].2, None);
        assert_eq!(FILE[first + 1].2, Some("CmdOrCtrl+Shift+E"));
        assert!(!ids.contains(&"export-odt") && !ids.contains(&"export-fountain"));
    }

    /// The File menu's New Play… carries ⌘N, which the Plays screen's own
    /// New Play menu shows beside Blank Play: the page answers the item.
    #[test]
    fn new_play_is_command_n() {
        let (_, _, accel) = FILE
            .iter()
            .find(|(id, _, _)| *id == "new-play")
            .expect("the File menu has New Play…");
        assert_eq!(*accel, Some("CmdOrCtrl+N"));
    }

    /// File › Open Plays Folder…, under the id and the chord Open Vault… had:
    /// a writer reads "Plays folder" everywhere else
    /// (docs/engineering/cross-platform.md#PLAT-76). FILE is the Mac's, the
    /// PC's and the iPad's File menu alike, and the PC draws Ctrl+O beside it.
    #[test]
    fn the_plays_folder_opens_by_its_own_name_at_command_o() {
        let (_, label, accel) = FILE
            .iter()
            .find(|(id, _, _)| *id == "open-vault")
            .expect("the File menu opens a Plays folder");
        assert_eq!(
            (*label, *accel),
            ("Open Plays Folder…", Some("CmdOrCtrl+O"))
        );
        assert!(PC_KEYS.contains(&("open-vault", "Ctrl+O")));
        for (_, label, _) in FILE
            .iter()
            .chain(FIND)
            .chain(SCRIPT)
            .chain(VIEW)
            .chain(PLAY)
            .chain(HELP)
            .chain([&SETTINGS])
        {
            assert!(!label.to_lowercase().contains("vault"), "{label:?}");
        }
    }

    /// Find… and Find and Replace… are in Edit, at ⌘F and ⌘⌥F (Ctrl+F and
    /// Ctrl+H on a PC), and still in Play, with no chord there, as Play's
    /// Cast has none: View's Cast has ⌘4.
    #[test]
    fn find_is_in_edit_with_its_chords_and_still_in_play() {
        assert_eq!(
            FIND,
            [
                ("find", "Find…", Some("CmdOrCtrl+F")),
                ("find-replace", "Find and Replace…", Some("CmdOrCtrl+Alt+F")),
            ]
        );
        for (id, label, _) in FIND {
            let (_, in_play, accel) = PLAY
                .iter()
                .find(|(i, _, _)| i == id)
                .expect("Play keeps Find");
            assert_eq!((in_play, accel), (label, &None));
        }
        assert!(PC_KEYS.contains(&("find", "Ctrl+F")));
        assert!(PC_KEYS.contains(&("find-replace", "Ctrl+H")));
    }

    /// No chord is drawn twice in a Mac's menus, so each names one item.
    #[test]
    fn a_chord_names_one_item() {
        let mut chords: Vec<&str> = FILE
            .iter()
            .chain(FIND)
            .chain(SCRIPT)
            .chain(VIEW)
            .chain(PLAY)
            .chain(HELP)
            .chain([&SETTINGS])
            .filter_map(|(_, _, accel)| *accel)
            .collect();
        let all = chords.len();
        chords.sort();
        chords.dedup();
        assert_eq!(chords.len(), all, "a chord is drawn twice");
    }

    /// Help starts with the Guide, as a Mac's Help menu starts with the app's
    /// own help: docs.proscenium.ink, opened in the writer's browser
    /// (docs/app/preferences-and-help/tutorials.md#TUT-D102).
    #[test]
    fn help_starts_with_the_guide() {
        assert_eq!(HELP[0], ("guide", "Proscenium Guide", None));
    }

    /// What's New stands after Tutorials, and reaches the iPad's Help too
    /// (docs/app/preferences-and-help/tutorials.md#TUT-15).
    #[test]
    fn help_offers_whats_new_after_tutorials() {
        let at = HELP
            .iter()
            .position(|(id, _, _)| *id == "whats-new")
            .unwrap();
        assert_eq!(HELP[at - 1].0, "tutorials");
        assert_eq!(HELP[at].1, "What’s New in Proscenium");
        assert!(!NOT_ON_AN_IPAD.contains(&"whats-new"));
    }

    /// Every chord of the Mac's menus reaches the iPad's: an accelerator the
    /// iPad could not read would leave its item there with no chord.
    #[test]
    fn every_chord_reaches_the_ipad() {
        for (id, _, accel) in FILE
            .iter()
            .chain(FIND)
            .chain(SCRIPT)
            .chain(VIEW)
            .chain(PLAY)
            .chain(HELP)
            .chain([&SETTINGS])
        {
            if let Some(accel) = accel {
                assert!(
                    ipad_chord(accel).is_some(),
                    "{id}: {accel} has no iPad chord"
                );
            }
        }
    }

    #[test]
    fn chords_are_written_as_uikit_takes_them() {
        let chord = |a: &str| ipad_chord(a).expect(a);
        let words = |m: &[&str]| m.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(chord("CmdOrCtrl+N"), ("n".into(), words(&["command"])));
        assert_eq!(
            chord("CmdOrCtrl+Shift+I"),
            ("i".into(), words(&["command", "shift"]))
        );
        assert_eq!(
            chord("CmdOrCtrl+Alt+D"),
            ("d".into(), words(&["command", "alternate"]))
        );
        assert_eq!(
            chord("Ctrl+Cmd+F"),
            ("f".into(), words(&["control", "command"]))
        );
        assert_eq!(chord("Shift+Enter"), ("return".into(), words(&["shift"])));
        assert_eq!(
            chord("CmdOrCtrl+Enter"),
            ("return".into(), words(&["command"]))
        );
        assert_eq!(
            chord("Cmd+Alt+Up"),
            ("up".into(), words(&["command", "alternate"]))
        );
        assert_eq!(chord("CmdOrCtrl+Plus"), ("+".into(), words(&["command"])));
        assert_eq!(chord("CmdOrCtrl+-"), ("-".into(), words(&["command"])));
        assert_eq!(chord("CmdOrCtrl+;"), (";".into(), words(&["command"])));
        assert_eq!(chord("CmdOrCtrl+,"), (",".into(), words(&["command"])));
        assert_eq!(chord("Shift+F3"), ("f3".into(), words(&["shift"])));
        assert_eq!(chord("F12"), ("f12".into(), words(&[])));
        assert_eq!(ipad_chord("Shift+F13"), None);
        assert_eq!(ipad_chord("Shift+Fx"), None);
        assert_eq!(ipad_chord("CmdOrCtrl+Space+X"), None);
        assert_eq!(ipad_chord("CmdOrCtrl+Shift"), None);
    }

    /// A lone `&` is a mnemonic to a menu bar, stripped on a Mac and underlined
    /// on a PC, so an ampersand is written `&&`; the iPad, which takes words as
    /// they are, gets one back. Cast && Pages read "Cast  Pages" otherwise.
    #[test]
    fn an_ampersand_is_written_twice_and_read_once() {
        for (_, label, _) in FILE
            .iter()
            .chain(FIND)
            .chain(SCRIPT)
            .chain(VIEW)
            .chain(PLAY)
            .chain(HELP)
        {
            let lone = label.replace("&&", "");
            assert!(!lone.contains('&'), "a lone & in {label:?}");
        }
        let view = ipad_menus()
            .into_iter()
            .find(|m| m.title == "View")
            .unwrap();
        assert!(view.items.iter().any(|i| i.label == "Cast"));
    }

    /// The iPad's menu is the Mac's, item for item, but for Reveal in Finder,
    /// in the Mac's order, with Settings… in the app's own menu, and the View
    /// menu's ⌃⇥ and ⌃⇧⇥ after the Mac's own (`IPAD_AREAS`).
    #[test]
    fn the_ipad_carries_the_macs_menus() {
        let menus = ipad_menus();
        let titles: Vec<&str> = menus.iter().map(|m| m.title.as_str()).collect();
        assert_eq!(
            titles,
            [
                "Proscenium",
                "File",
                "Edit",
                "Find",
                "Script",
                "View",
                "Play",
                "Window",
                "Help"
            ]
        );
        let ids = |title: &str| -> Vec<String> {
            menus
                .iter()
                .find(|m| m.title == title)
                .unwrap()
                .items
                .iter()
                .map(|i| i.id.clone())
                .collect()
        };
        let mac = |items: &[Item]| -> Vec<String> {
            items
                .iter()
                .map(|(id, _, _)| id.to_string())
                .filter(|id| id != "reveal")
                .collect()
        };
        assert_eq!(ids("File"), mac(FILE));
        assert_eq!(ids("Find"), mac(FIND));
        assert_eq!(ids("Script"), mac(SCRIPT));
        let view: Vec<Item> = VIEW.iter().chain(IPAD_AREAS).copied().collect();
        assert_eq!(ids("View"), mac(&view));
        assert_eq!(ids("Play"), mac(PLAY));
        assert_eq!(ids("Help"), mac(HELP));
        assert_eq!(ids("Proscenium"), ["settings"]);
        assert!(ids("Edit").is_empty() && ids("Window").is_empty());
        assert!(menus
            .iter()
            .flat_map(|m| &m.items)
            .all(|i| i.id != "reveal"));
        let settings = &menus[0].items[0];
        assert_eq!(settings.key.as_deref(), Some(","));
        assert_eq!(settings.modifiers, ["command"]);
    }

    /// iPadOS keeps ⌘⌥D for its Dock, so the iPad's menu takes Dialogue at
    /// ⌘⇧D, as the page binds it there (`IPAD_KEYS`, src/ui/keys.ts), and
    /// every other item at the Mac's own chord.
    #[test]
    fn the_ipad_takes_dialogue_at_command_shift_d() {
        let menus = ipad_menus();
        let items: Vec<_> = menus.iter().flat_map(|m| &m.items).collect();
        let dialogue = items.iter().find(|i| i.id == "el-dialogue").unwrap();
        assert_eq!(dialogue.key.as_deref(), Some("d"));
        assert_eq!(dialogue.modifiers, ["command", "shift"]);
        let character = items.iter().find(|i| i.id == "el-character").unwrap();
        assert_eq!(character.modifiers, ["command", "alternate"]);
        let chords: Vec<_> = items
            .iter()
            .filter_map(|i| i.key.as_ref().map(|k| (k.clone(), i.modifiers.clone())))
            .collect();
        let mut unique = chords.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(
            unique.len(),
            chords.len(),
            "two of the iPad's items share a chord"
        );
        assert!(!chords
            .iter()
            .any(|(k, m)| k == "d" && *m == ["command", "alternate"]));
    }

    /// ⌃⇥ and ⌃⇧⇥ in the iPad's View menu, which UIKit keeps from the page,
    /// and in no menu of a Mac's, whose page takes them itself.
    #[test]
    fn the_ipad_menu_moves_between_the_areas() {
        let menus = ipad_menus();
        let view = menus.iter().find(|m| m.title == "View").unwrap();
        let next = view.items.iter().find(|i| i.id == "next-area").unwrap();
        assert_eq!(next.key.as_deref(), Some("tab"));
        assert_eq!(next.modifiers, ["control"]);
        let previous = view.items.iter().find(|i| i.id == "previous-area").unwrap();
        assert_eq!(previous.key.as_deref(), Some("tab"));
        assert_eq!(previous.modifiers, ["control", "shift"]);
        for table in [FILE, FIND, SCRIPT, VIEW, PLAY, HELP] {
            assert!(!table.iter().any(|(id, _, _)| id.ends_with("-area")));
        }
    }
}
