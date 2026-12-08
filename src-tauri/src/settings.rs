// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! App-global preferences, kept OUTSIDE any vault (architecture: app prefs never
//! leak into canonical workspace files), as `settings.json` in the per-app
//! config dir.
//!
//! **One typed model** (docs/app/preferences-and-help/settings.md#SET-D100, Part A). Every
//! preference used to be its own pair of commands — `get_accent`/`set_accent`,
//! `get_running_time_strip`/… — and each pair read the file into a struct and
//! wrote the struct back. That did not scale to the three threads adding
//! settings, and it had two faults this shape exists to remove:
//!
//! - **A key this build did not know was deleted by the next write.** The struct
//!   round-trip dropped anything a newer build, or another thread, had stored.
//!   The file is read as a JSON object now, and only the keys a patch names are
//!   touched: `lastVault`, its bookmark, and every key nobody here has heard of
//!   go back out as they came in.
//! - **Writes were a bare `fs::write`, and every command raced every other.** A
//!   torn file loses the bookmark that re-grants the Plays folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D12),
//!   and a launch-time `remember_vault` interleaved with a preference write
//!   could put back a stale one. Writes go through the store's atomic write now
//!   (temp, fsync, rename), and one lock serializes every read-modify-write.
//!
//! `get_settings` answers every preference with its default filled in;
//! `update_settings` takes a partial patch, validates ALL of it before touching
//! the file, and answers with the settings as stored. `lastVault` and its
//! bookmark are not in the model — docs/app/keeping-work/storage-and-file-format.md#STOR-D12 owns them, through
//! `remember_vault` and `vault_reopen_last` — and a patch that names them, or
//! anything else the model does not know, is refused.
//!
//! Reading stays forgiving: a missing file, one that is not JSON, or a value of
//! the wrong type degrades to the default for that preference — never an error
//! that blocks opening.
//!
//! **Adding a preference** (T1's update switch, T4's analytics switch, T3b's
//! default format): a field on [`Settings`] and its line in [`from_object`], an
//! `Option` field on [`SettingsPatch`] (plus a rule in [`validate`] if a bare
//! type check is not enough), and the same three things in
//! `src/storage/settings-model.ts`. Rust-side readers call [`current`].

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// The accent ids, in the order Settings shows them. `src/ui/use-accent.ts`
/// names and colours them; `settings-model.test.ts` reads THIS line, so the two
/// lists cannot drift apart without a failing test.
pub const ACCENTS: [&str; 5] = ["gilt", "velvet", "inkblue", "iris", "system"];

/// Gilt is the default (docs/engineering/design-system.md#UI-D102).
const DEFAULT_ACCENT: &str = "gilt";

/// The backdrops, in the order Settings shows them, Muslin the default
/// (docs/engineering/design-system.md#UI-D113). `settings-model.test.ts` reads
/// this line, and window_color.rs holds its desks to it.
pub const BACKDROPS: [&str; 6] = ["muslin", "linen", "bronze", "graphite", "baize", "slate"];

/// The page colours, Cream the default (docs/engineering/design-system.md#UI-D113).
/// `settings-model.test.ts` reads this line.
pub const PAGE_COLORS: [&str; 2] = ["cream", "white"];

/// How the scene navigation strip colours its scenes
/// (docs/app/preferences-and-help/settings.md#SET-49), in the order Settings
/// shows them after Off, which is `runningTimeStrip` false. Only `colors`
/// shows the colours the writer gave scenes.
/// `settings-model.test.ts` reads this line.
pub const SCENE_STRIP_STYLES: [&str; 5] = ["accent", "softer", "progress", "quiet", "colors"];

/// Progress: the accent up to the scene on screen, grey after it.
const DEFAULT_SCENE_STRIP_STYLE: &str = "progress";

/// The statuses a play can carry on the Plays screen, in order (docs/app/preferences-and-help/settings.md#SET-7),
/// in the app's Title Case (docs/app/organizing/workspace-model.md#WORK-105).
/// `settings-model.test.ts` reads this line, so the two lists cannot drift.
pub const DEFAULT_PLAY_STATUSES: [&str; 8] = [
    "Idea",
    "Outlining",
    "Drafting",
    "Revising",
    "Workshop",
    "Submitted",
    "Produced",
    "Shelved",
];
/// Longer than any workflow word; past it, a status is a sentence.
const MAX_STATUS_CHARS: usize = 40;
/// More than a popup of statuses can be read down.
const MAX_STATUSES: usize = 24;
const PLAY_STATUSES: &str = "playStatuses";

/// Longer than any word a dictionary holds; a "word" past it is a paste
/// accident, not something to teach the checker.
const MAX_WORD_CHARS: usize = 100;

/// A signature is a name, not a sentence; the comment grammar reads no longer
/// one (`MAX_COMMENT_NAME_CHARS` in settings-model.ts).
const MAX_COMMENT_NAME_CHARS: usize = 24;

const LAST_VAULT: &str = "lastVault";
const LAST_VAULT_BOOKMARK: &str = "lastVaultBookmark";
const LEARNED_WORDS: &str = "learnedWords";
const DEFAULT_FORMAT: &str = "defaultFormat";
const LAST_PLAY: &str = "lastPlay";
/// Alpha's key (docs/app/preferences-and-help/settings.md#SET-38): what the alpha track asks
/// for, sent with alpha's checks and downloads and nothing else (updates.rs).
/// Written by a patch or by scripts/track-key.mjs, and never read back to the
/// page, which is told only whether there is one.
const UPDATE_TRACK_KEY: &str = "updateTrackKey";

/// What the app shows when it opens (Settings › General).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OpenAtLaunch {
    /// The Plays screen.
    Plays,
    /// Where the writer left off: the play open when the app closed, if it is
    /// still in the Plays folder, or the Plays screen if that was what was
    /// open. The Plays screen was the default, so nobody's app changed on
    /// upgrade, until a writer wanted back the page that was open when the app
    /// closed.
    #[default]
    LastPlay,
}

/// Which updates this copy takes (Settings › Updates,
/// docs/app/preferences-and-help/settings.md#SET-37). Every track is newer than the
/// one below it, and a copy never installs an older version, so a slower track
/// waits until it passes the version already installed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UpdateTrack {
    /// Releases.
    #[default]
    Stable,
    /// Releases, and each release's betas before it.
    Beta,
    /// Every change that passed its tests, as it lands.
    Alpha,
}

/// Whether this copy is the Intel build. An Intel Mac takes stable releases
/// alone: alpha and beta are built for Apple silicon only
/// (docs/app/preferences-and-help/settings.md#SET-40). The rule is the Mac's:
/// an x86_64 PC is offered Beta as an Arm one is.
pub(crate) const INTEL: bool = cfg!(all(target_os = "macos", target_arch = "x86_64"));

/// The tracks this build is published on, slowest first: an Intel Mac's is
/// Stable, Windows' Stable and Beta, since no Windows alpha is published
/// (docs/app/preferences-and-help/settings.md#SET-37).
pub(crate) const TRACKS: &[UpdateTrack] = if INTEL {
    &[UpdateTrack::Stable]
} else if cfg!(windows) {
    &[UpdateTrack::Stable, UpdateTrack::Beta]
} else {
    &[UpdateTrack::Stable, UpdateTrack::Beta, UpdateTrack::Alpha]
};

/// The track a copy follows: the one stored, or the fastest this build is
/// published on when the stored one is faster (an Intel Mac follows stable
/// whatever is stored). The stored value is left as it is.
pub(crate) fn effective_track(stored: UpdateTrack, tracks: &[UpdateTrack]) -> UpdateTrack {
    if tracks.contains(&stored) {
        stored
    } else {
        tracks.last().copied().unwrap_or_default()
    }
}

/// Every preference, with its default filled in. What `get_settings` answers.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// The accent colour, one of [`ACCENTS`] — the only theme choice the app
    /// offers; light and dark follow the system.
    pub accent: String,
    /// The desk and the frame around it, one of [`BACKDROPS`]; the native
    /// window's first colour follows it (window_color.rs).
    pub backdrop: String,
    /// The page on screen, one of [`PAGE_COLORS`]; a PDF paints no paper.
    pub page_color: String,
    pub appearance: String,
    pub format_order: Vec<String>,
    pub interface_text_size: u16,
    /// Whether the page map, once the running-time strip, shows under the
    /// script (docs/app/preferences-and-help/settings.md#SET-42).
    /// Absent means shown: it has been on since it shipped, and an absent
    /// preference must never read as a preference for off.
    pub running_time_strip: bool,
    /// How that strip colours a scene with no colour of its own, one of
    /// [`SCENE_STRIP_STYLES`] (docs/app/preferences-and-help/settings.md#SET-49).
    pub scene_strip_style: String,
    /// The place marker inside the lit scene of that strip
    /// (docs/app/preferences-and-help/settings.md#SET-45). Absent means on.
    pub scene_place_marker: bool,
    /// Whether the play's running time, worked out from its words, is said in
    /// the status bar, the Scene tab and Export
    /// (docs/app/preferences-and-help/settings.md#SET-47). Absent means on.
    pub running_time: bool,
    /// Whether the spell checker underlines anything. The document menu's
    /// Check Spelling and Settings › Writing are two views of this one value.
    pub spellcheck: bool,
    /// Whether the editor puts letters in capitals as they are typed: cues,
    /// headings and transitions, and character names in the directions where
    /// the format asks (docs/app/writing/editor-ux.md#EDIT-54). Absent means on,
    /// as it has always been.
    pub auto_caps: bool,
    /// Words the writer taught the spell checker, sorted, one spelling each. An
    /// app preference rather than play content: a name learned in one play is
    /// spelled the same in the next.
    pub learned_words: Vec<String>,
    /// The Plays screen's statuses, in order (docs/app/preferences-and-help/settings.md#SET-7). A new play starts as
    /// the first. Renaming or deleting one changes this list only: a play keeps
    /// the word its play file holds (docs/app/keeping-work/storage-and-file-format.md#STOR-D5, a free-form label).
    pub play_statuses: Vec<String>,
    /// Whether the Plays screen shows Progress, a page count per play — and
    /// counts it at all. On unless switched off.
    pub show_progress: bool,
    pub open_at_launch: OpenAtLaunch,
    /// The id of the play last open — state the app keeps so `LastPlay` has
    /// somewhere to go, not a choice the writer makes.
    pub last_play: Option<String>,
    /// Whether Proscenium looks for a newer version by itself, at launch and
    /// once a day (docs/engineering/release-engineering.md#REL-D6, updates.rs). On unless switched off;
    /// Check Now and the menu's Check for Updates… ask either way.
    pub check_for_updates: bool,
    /// Whether a downloaded update installs as Proscenium quits, so the next
    /// launch is the new version (docs/engineering/release-engineering.md#REL-133).
    /// On unless switched off; Restart to Update installs either way.
    pub install_updates_automatically: bool,
    /// Where updates come from (Settings › Updates): stable unless chosen.
    pub update_track: UpdateTrack,
    /// Whether this copy holds alpha's key, which is all the page learns of it
    /// (docs/app/preferences-and-help/settings.md#SET-37).
    pub has_update_track_key: bool,
    /// The format a new play starts in (Settings › Formats), or null for the
    /// app's default. An id only: whether that format still exists is the
    /// registry's question, and an unknown id falls back to the default.
    pub default_format: Option<String>,
    /// "Share anonymous usage and crash reports" (Settings › Privacy,
    /// docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D3). On unless switched off; off, nothing is
    /// sent and anything waiting to go is dropped (telemetry/mod.rs).
    pub share_analytics: bool,
    /// The Welcome screen has said, once, that reports are sent — state the app
    /// keeps, not a choice the writer makes.
    pub privacy_notice_seen: bool,
    /// The minor version (`1.2`) whose What's New this copy has shown, or the
    /// one it began at: state the app keeps, not a choice. `None` until the
    /// first launch that has What's New writes it
    /// (docs/app/preferences-and-help/tutorials.md#TUT-13).
    pub whats_new_seen: Option<String>,
    /// The name the writer's comments and replies are signed with
    /// (docs/app/writing/comments.md#COMM-52), or empty to sign nothing. It is written
    /// into a script only where the writer makes a comment, and goes nowhere else.
    pub comment_name: String,
}

/// A partial update: every field is optional, and a field that is absent (or
/// null) is left as it is. Unknown fields are refused rather than ignored, so a
/// misspelt key fails loudly instead of silently saving nothing — and
/// `lastVault` cannot be written from here at all.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettingsPatch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backdrop: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub appearance: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format_order: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interface_text_size: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running_time_strip: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene_strip_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene_place_marker: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running_time: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spellcheck: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_caps: Option<bool>,
    /// The whole list: edited in one place, rarely, and in order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub play_statuses: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_progress: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open_at_launch: Option<OpenAtLaunch>,
    /// A play's id, or `null` to clear it: the writer went back to the Plays screen.
    #[serde(default, skip_serializing, deserialize_with = "set_or_clear")]
    pub last_play: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub check_for_updates: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install_updates_automatically: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update_track: Option<UpdateTrack>,
    /// Alpha's key, as the writer entered it. Write-only: the model answers
    /// `hasUpdateTrackKey`, never the key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update_track_key: Option<String>,
    /// A format id, or `null` to go back to the app's default. The one field
    /// where null means something, so it is read apart from the rest.
    #[serde(default, skip_serializing, deserialize_with = "set_or_clear")]
    pub default_format: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share_analytics: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub privacy_notice_seen: Option<bool>,
    /// A minor version, `1.2`: What's New for it has been shown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub whats_new_seen: Option<String>,
    /// A name, or the empty string to stop signing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment_name: Option<String>,
    /// A change to the dictionary, never the whole list. Replacing the list
    /// would let a window holding an older copy wipe the word another just
    /// learned; adding and removing single words cannot.
    #[serde(default, skip_serializing)]
    pub learned_words: Option<WordsPatch>,
}

/// A present field as `Some`, so an explicit `null` (`Some(None)`) can mean
/// "clear" while an absent one (`None`) still means "leave it".
fn set_or_clear<'de, D: serde::Deserializer<'de>>(
    de: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(de).map(Some)
}

/// A minor version, `1.2`: two numbers of at most four digits, as
/// `isMinorVersion` in settings-model.ts says.
fn valid_minor(v: &str) -> bool {
    let number = |p: &str| !p.is_empty() && p.len() <= 4 && p.bytes().all(|b| b.is_ascii_digit());
    matches!(v.split_once('.'), Some((major, minor)) if number(major) && number(minor))
}

/// A format id, by validation's own rule (src/format/validate.ts).
fn valid_format_id(id: &str) -> bool {
    id.len() <= 64
        && id.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// A key as scripts/track-key.mjs makes it: 32 random bytes, base64url,
/// unpadded. The Worker holds the same shape (services/edge/src/updates.ts).
pub(crate) fn valid_track_key(key: &str) -> bool {
    key.len() == 43
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Words to teach and to forget. Removals apply after additions, so a word in
/// both is forgotten.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WordsPatch {
    #[serde(default)]
    pub add: Vec<String>,
    #[serde(default)]
    pub remove: Vec<String>,
}

/// Version, architecture and channel, for Settings › About and Updates.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// The whole version this copy answers to (version.rs).
    version: String,
    /// The architecture of the code actually running: `aarch64` or `x86_64`.
    /// A universal binary runs one slice or the other, and this names which.
    arch: &'static str,
    /// `developer-id`, `app-store`, `download`, `microsoft-store` or `local`:
    /// what updates this copy, if anything.
    channel: &'static str,
    /// The tracks this build is published on, slowest first ([`TRACKS`]).
    tracks: &'static [UpdateTrack],
    /// TestFlight installed this copy, the iPad's alpha: TestFlight updates it,
    /// where the App Store updates the iPad's other copies.
    testflight: bool,
    /// The version that ran before this launch, or `None` on a first launch:
    /// what tells What's New an update from a first install
    /// (docs/app/preferences-and-help/tutorials.md#TUT-13).
    previous_version: Option<String>,
}

/// One writer at a time, for the whole process. Reads need no lock — a write
/// replaces the file by rename, so a reader sees the old file or the new one.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("settings.json"))
}

/// A play as the Plays screen knows it: the ULID in its play file, or the
/// folder's name when the file has none (`vault-plays.ts`). Only ever compared
/// with the plays found in the folder — never joined into a path — so the rule
/// is only that it is a real, printable name.
/// One status as the model accepts it: trimmed already, not empty, short, no
/// control characters (`isStatus` in settings-model.ts).
fn valid_status(status: &str) -> bool {
    !status.is_empty()
        && status == status.trim()
        && status.chars().count() <= MAX_STATUS_CHARS
        && !status.chars().any(char::is_control)
}

/// A stored list, read softly: what is usable survives, in order, once each.
fn read_statuses(items: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for status in items
        .iter()
        .filter_map(Value::as_str)
        .filter(|s| valid_status(s))
    {
        if !out
            .iter()
            .any(|kept| kept.to_lowercase() == status.to_lowercase())
        {
            out.push(status.to_string());
        }
    }
    out.truncate(MAX_STATUSES);
    out
}

/// A name the file will hold (`isCommentName` in settings-model.ts): empty for
/// none, or one short line with nothing that would end the signature (`:`) or
/// the note it is written into (`[`, `]`). Which characters a name is made of
/// is the comment grammar's question, asked before a name gets here.
fn valid_comment_name(name: &str) -> bool {
    name == name.trim()
        && name.chars().count() <= MAX_COMMENT_NAME_CHARS
        && !name
            .chars()
            .any(|c| c.is_control() || matches!(c, ':' | '[' | ']'))
}

fn valid_play_ref(id: &str) -> bool {
    !id.trim().is_empty() && id.chars().count() <= 512 && !id.chars().any(char::is_control)
}

/// The file as a JSON object; empty when it is missing or unreadable.
fn read_object(path: &Path) -> Map<String, Value> {
    read_object_or_unreadable(path).0
}

/// The file as a JSON object, and whether it was there but could not be read:
/// missing is a first run; unreadable or malformed is a writer whose choices
/// exist and cannot be seen.
fn read_object_or_unreadable(path: &Path) -> (Map<String, Value>, bool) {
    match fs::read(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => (Map::new(), false),
        Err(_) => (Map::new(), true),
        Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
            Ok(Value::Object(map)) => (map, false),
            _ => (Map::new(), true),
        },
    }
}

/// The preferences in `obj`, each one falling back to its default on its own —
/// a mangled accent does not cost the writer their dictionary.
pub(crate) fn from_object(obj: &Map<String, Value>) -> Settings {
    let accent = obj
        .get("accent")
        .and_then(Value::as_str)
        .filter(|a| ACCENTS.contains(a))
        .unwrap_or(DEFAULT_ACCENT)
        .to_string();
    let flag = |key: &str| obj.get(key).and_then(Value::as_bool);
    let one_of = |key: &str, ids: &[&str]| {
        obj.get(key)
            .and_then(Value::as_str)
            .filter(|v| ids.contains(v))
            .unwrap_or(ids[0])
            .to_string()
    };
    Settings {
        accent,
        backdrop: one_of("backdrop", &BACKDROPS),
        page_color: one_of("pageColor", &PAGE_COLORS),
        appearance: obj
            .get("appearance")
            .and_then(Value::as_str)
            .filter(|s| ["system", "light", "dark"].contains(s))
            .unwrap_or("system")
            .to_string(),
        format_order: obj
            .get("formatOrder")
            .and_then(Value::as_array)
            .map(|items| {
                let mut ids = Vec::new();
                for id in items
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|id| valid_format_id(id))
                {
                    if !ids.iter().any(|s| s == id) && ids.len() < 256 {
                        ids.push(id.to_string());
                    }
                }
                ids
            })
            .unwrap_or_default(),
        interface_text_size: obj
            .get("interfaceTextSize")
            .and_then(Value::as_u64)
            .filter(|n| (100..=200).contains(n))
            .unwrap_or(100) as u16,
        running_time_strip: flag("runningTimeStrip").unwrap_or(true),
        scene_strip_style: obj
            .get("sceneStripStyle")
            .and_then(Value::as_str)
            .filter(|s| SCENE_STRIP_STYLES.contains(s))
            .unwrap_or(DEFAULT_SCENE_STRIP_STYLE)
            .to_string(),
        scene_place_marker: flag("scenePlaceMarker").unwrap_or(true),
        running_time: flag("runningTime").unwrap_or(true),
        spellcheck: flag("spellcheck").unwrap_or(true),
        auto_caps: flag("autoCaps").unwrap_or(true),
        learned_words: obj
            .get(LEARNED_WORDS)
            .and_then(Value::as_array)
            .map(|words| {
                words
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        play_statuses: obj
            .get(PLAY_STATUSES)
            .and_then(Value::as_array)
            .map(|items| read_statuses(items))
            .unwrap_or_else(|| {
                DEFAULT_PLAY_STATUSES
                    .iter()
                    .map(|s| s.to_string())
                    .collect()
            }),
        show_progress: flag("showProgress").unwrap_or(true),
        open_at_launch: obj
            .get("openAtLaunch")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default(),
        last_play: obj
            .get(LAST_PLAY)
            .and_then(Value::as_str)
            .filter(|id| valid_play_ref(id))
            .map(str::to_string),
        check_for_updates: flag("checkForUpdates").unwrap_or(true),
        install_updates_automatically: flag("installUpdatesAutomatically").unwrap_or(true),
        update_track: effective_track(
            obj.get("updateTrack")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default(),
            TRACKS,
        ),
        has_update_track_key: obj
            .get(UPDATE_TRACK_KEY)
            .and_then(Value::as_str)
            .is_some_and(valid_track_key),
        default_format: obj
            .get(DEFAULT_FORMAT)
            .and_then(Value::as_str)
            .filter(|id| valid_format_id(id))
            .map(str::to_string),
        share_analytics: flag("shareAnalytics").unwrap_or(true),
        privacy_notice_seen: flag("privacyNoticeSeen").unwrap_or(false),
        whats_new_seen: obj
            .get("whatsNewSeen")
            .and_then(Value::as_str)
            .filter(|v| valid_minor(v))
            .map(str::to_string),
        comment_name: obj
            .get("commentName")
            .and_then(Value::as_str)
            .filter(|name| valid_comment_name(name))
            .unwrap_or_default()
            .to_string(),
    }
}

/// Every value in the patch, checked before any of it is applied: a patch is
/// all or nothing, so one bad value cannot leave half a change on disk. Types
/// are already checked — serde refused a patch whose `spellcheck` is a string.
fn validate(patch: &SettingsPatch) -> Result<(), String> {
    if patch
        .appearance
        .as_ref()
        .is_some_and(|s| !["system", "light", "dark"].contains(&s.as_str()))
    {
        return Err("Unknown appearance".into());
    }
    if let Some(ids) = &patch.format_order {
        if ids.len() > 256
            || ids
                .iter()
                .enumerate()
                .any(|(i, id)| !valid_format_id(id) || ids[..i].contains(id))
        {
            return Err("Invalid format order".into());
        }
    }
    if patch
        .interface_text_size
        .is_some_and(|n| !(100..=200).contains(&n))
    {
        return Err("interfaceTextSize must be a whole percentage from 100 to 200".into());
    }
    if let Some(accent) = &patch.accent {
        if !ACCENTS.contains(&accent.as_str()) {
            return Err(format!("\"{accent}\" is not an accent"));
        }
    }
    if let Some(backdrop) = &patch.backdrop {
        if !BACKDROPS.contains(&backdrop.as_str()) {
            return Err(format!("\"{backdrop}\" is not a backdrop"));
        }
    }
    if let Some(color) = &patch.page_color {
        if !PAGE_COLORS.contains(&color.as_str()) {
            return Err(format!("\"{color}\" is not a page colour"));
        }
    }
    if let Some(style) = &patch.scene_strip_style {
        if !SCENE_STRIP_STYLES.contains(&style.as_str()) {
            return Err(format!("\"{style}\" is not a scene strip style"));
        }
    }
    if let Some(list) = &patch.play_statuses {
        if list.len() > MAX_STATUSES {
            return Err(format!("at most {MAX_STATUSES} statuses"));
        }
        for (i, status) in list.iter().enumerate() {
            if !valid_status(status) {
                return Err(format!("\"{status}\" is not a status"));
            }
            if list[..i]
                .iter()
                .any(|earlier| earlier.to_lowercase() == status.to_lowercase())
            {
                return Err(format!("\"{status}\" is in the list twice"));
            }
        }
    }
    if let Some(Some(id)) = &patch.last_play {
        if !valid_play_ref(id) {
            return Err(format!("\"{id}\" is not a play"));
        }
    }
    if patch
        .update_track_key
        .as_deref()
        .is_some_and(|key| !valid_track_key(key))
    {
        return Err("That is not a key".into());
    }
    if patch
        .whats_new_seen
        .as_deref()
        .is_some_and(|v| !valid_minor(v))
    {
        return Err("whatsNewSeen is not a minor version".into());
    }
    if patch
        .comment_name
        .as_deref()
        .is_some_and(|name| !valid_comment_name(name))
    {
        return Err("That is not a name comments can be signed with".into());
    }
    if patch
        .update_track
        .is_some_and(|t| effective_track(t, TRACKS) != t)
    {
        return Err(if INTEL {
            "An Intel Mac takes stable releases only".into()
        } else {
            "This build is not published on that track".into()
        });
    }
    if let Some(Some(id)) = &patch.default_format {
        if !valid_format_id(id) {
            return Err(format!("\"{id}\" is not a format id"));
        }
    }
    if let Some(words) = &patch.learned_words {
        for word in words.add.iter().chain(&words.remove) {
            let trimmed = word.trim();
            if trimmed.is_empty() || trimmed.chars().count() > MAX_WORD_CHARS {
                return Err(format!("\"{word}\" is not a word the dictionary can hold"));
            }
        }
    }
    Ok(())
}

/// Case-insensitive, as the checker's own comparison is: "Vronsky" and
/// "vronsky" are one entry, and the first spelling taught is the one kept.
fn same_word(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// Apply a validated patch to the file's object, leaving every key it does not
/// name exactly as it was.
fn apply(obj: &mut Map<String, Value>, mut patch: SettingsPatch) -> Result<(), String> {
    let words = patch.learned_words.take();
    for (key, value) in [
        (DEFAULT_FORMAT, patch.default_format.take()),
        (LAST_PLAY, patch.last_play.take()),
    ] {
        match value {
            Some(Some(value)) => {
                obj.insert(key.to_string(), Value::String(value));
            }
            Some(None) => {
                obj.remove(key);
            }
            None => {}
        }
    }
    // The value fields serialize under the model's own camelCase names, so no
    // key is spelled twice; `skip_serializing_if` leaves out what was not sent.
    if let Value::Object(values) =
        serde_json::to_value(&patch).map_err(crate::telemetry::report::refused)?
    {
        obj.extend(values);
    }
    if let Some(words) = words {
        let mut list = from_object(obj).learned_words;
        for word in &words.add {
            let word = word.trim();
            if !list.iter().any(|w| same_word(w, word)) {
                list.push(word.to_string());
            }
        }
        for word in &words.remove {
            list.retain(|w| !same_word(w, word.trim()));
        }
        list.sort_by_key(|w| w.to_lowercase());
        if list.is_empty() {
            obj.remove(LEARNED_WORDS);
        } else {
            obj.insert(LEARNED_WORDS.to_string(), Value::from(list));
        }
    }
    Ok(())
}

/// Read, change and write the file as one step, under the process-wide lock.
///
/// A file that exists but cannot be read is NOT written over: an I/O error that
/// passes would otherwise cost the writer their bookmark to a hiccup. A file
/// that reads but is not a JSON object — a hand edit gone wrong — is set aside
/// as `settings.json.unreadable` before a fresh one is written, so its bytes
/// are still there for whoever needs them.
fn modify_at<T>(
    path: &Path,
    change: impl FnOnce(&mut Map<String, Value>) -> Result<T, String>,
) -> Result<T, String> {
    let _guard = WRITE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let (mut obj, unreadable) = match fs::read(path) {
        Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
            Ok(Value::Object(map)) => (map, false),
            _ => (Map::new(), true),
        },
        Err(e) if e.kind() == ErrorKind::NotFound => (Map::new(), false),
        Err(e) => return Err(format!("settings.json could not be read: {e}")),
    };
    let out = change(&mut obj)?;
    if unreadable {
        let aside = path.with_extension("json.unreadable");
        fs::rename(path, &aside).map_err(crate::telemetry::report::refused)?;
    }
    let bytes = serde_json::to_vec_pretty(&Value::Object(obj))
        .map_err(crate::telemetry::report::refused)?;
    crate::store::write_atomic(path, &bytes).map_err(crate::telemetry::report::refused)?;
    Ok(out)
}

fn update_at(path: &Path, patch: SettingsPatch) -> Result<Settings, String> {
    validate(&patch)?;
    modify_at(path, |obj| {
        apply(obj, patch)?;
        Ok(from_object(obj))
    })
}

fn remember_vault_at(path: &Path, vault: String, bookmark: Option<String>) -> Result<(), String> {
    modify_at(path, |obj| {
        let stored_path = obj
            .get(LAST_VAULT)
            .and_then(Value::as_str)
            .map(str::to_string);
        let stored_bookmark = obj
            .get(LAST_VAULT_BOOKMARK)
            .and_then(Value::as_str)
            .map(str::to_string);
        match bookmark_to_keep(
            stored_path.as_deref(),
            stored_bookmark,
            &vault,
            bookmark,
            grant_reaches,
        ) {
            Some(keep) => {
                obj.insert(LAST_VAULT_BOOKMARK.to_string(), Value::String(keep));
            }
            None => {
                obj.remove(LAST_VAULT_BOOKMARK);
            }
        }
        obj.insert(LAST_VAULT.to_string(), Value::String(vault));
        Ok(())
    })
}

/// A copy installed from a beta follows Beta
/// (docs/app/preferences-and-help/settings.md#SET-37): at a launch of a beta
/// build whose settings name no track, Beta is written into them, so the copy
/// stays on Beta once it updates to the release. A track already chosen is
/// never changed, a file that cannot be read is left as it is, and a release,
/// an alpha or a local build writes nothing.
pub fn follow_installed_beta(app: &AppHandle, whole: &str) {
    if let Some(path) = settings_path(app) {
        let _ = follow_installed_beta_at(&path, whole, TRACKS);
    }
}

fn follow_installed_beta_at(
    path: &Path,
    whole: &str,
    tracks: &[UpdateTrack],
) -> Result<bool, String> {
    if !whole.contains("-beta.") || !tracks.contains(&UpdateTrack::Beta) {
        return Ok(false);
    }
    let (obj, unreadable) = read_object_or_unreadable(path);
    if unreadable || obj.contains_key("updateTrack") {
        return Ok(false);
    }
    modify_at(path, |obj| {
        // Read again under the lock: a choice made meanwhile stands.
        if obj.contains_key("updateTrack") {
            return Ok(false);
        }
        obj.insert("updateTrack".into(), Value::String("beta".into()));
        Ok(true)
    })
}

/// The settings as stored, for Rust-side readers (the updater's switch, the
/// analytics switch). The command form is `get_settings`.
pub fn current(app: &AppHandle) -> Settings {
    let (obj, unreadable) = settings_path(app)
        .map(|p| read_object_or_unreadable(&p))
        .unwrap_or_default();
    let mut settings = from_object(&obj);
    // Consent that cannot be read is not consent: a writer who switched
    // reports off, and whose settings file then broke, would otherwise launch
    // with them on again.
    if unreadable {
        settings.share_analytics = false;
    }
    settings
}

/// Alpha's key, for alpha's checks and downloads only (updates.rs); `None`
/// when this copy holds none.
#[cfg(all(desktop, feature = "updater"))]
pub fn update_track_key(app: &AppHandle) -> Option<String> {
    let obj = read_object(&settings_path(app)?);
    obj.get(UPDATE_TRACK_KEY)
        .and_then(Value::as_str)
        .filter(|k| valid_track_key(k))
        .map(str::to_string)
}

/// Every preference, with its default where the writer has not chosen.
#[tauri::command]
pub async fn get_settings(app: AppHandle) -> Settings {
    current(&app)
}

/// Apply a partial patch: validated, written atomically, and answered with the
/// settings as they now stand. Nothing is written when any part is invalid.
#[tauri::command]
pub async fn update_settings(app: AppHandle, patch: SettingsPatch) -> Result<Settings, String> {
    let path = settings_path(&app).ok_or("the app has no settings directory")?;
    // Off acts before the file is written, so a disk that refuses the write
    // cannot leave reports on for the rest of this launch. On
    // waits for the file: a switch that could not be kept is not thrown.
    if patch.share_analytics == Some(false) {
        crate::telemetry::switched_off(&app);
    }
    #[cfg(all(desktop, feature = "updater"))]
    let track_before = patch.update_track.map(|_| current(&app).update_track);
    #[cfg(all(desktop, feature = "updater"))]
    let key_changed = patch
        .update_track_key
        .as_ref()
        .is_some_and(|key| update_track_key(&app).as_ref() != Some(key));
    #[cfg(windows)]
    let appearance_changed = patch.appearance.is_some();
    let settings = update_at(&path, patch)?;
    // Windows draws the title bar: it takes the scheme the page now has.
    #[cfg(windows)]
    if appearance_changed {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_theme(crate::window_color::theme(&settings.appearance));
        }
    }
    // The reports switch acts the moment it moves (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D3).
    crate::telemetry::settings_changed(&app, &settings);
    // And a change of track asks the new one at once, as does a new key on
    // alpha, which a failed check may have been waiting for.
    #[cfg(all(desktop, feature = "updater"))]
    if track_before.is_some_and(|before| before != settings.update_track)
        || (key_changed && settings.update_track == UpdateTrack::Alpha)
    {
        crate::updates::track_changed(&app);
    }
    Ok(settings)
}

/// The absolute path of the last vault opened, if any (null on first run or any
/// read error).
#[tauri::command]
pub async fn get_last_vault(app: AppHandle) -> Option<String> {
    last_vault_path(&app)
}

/// The stored path, for Rust-side callers (the command form is `get_last_vault`).
pub fn last_vault_path(app: &AppHandle) -> Option<String> {
    let obj = read_object(&settings_path(app)?);
    obj.get(LAST_VAULT)
        .and_then(Value::as_str)
        .map(str::to_string)
}

/// The stored bookmark for the last vault, if one was needed.
pub fn last_vault_bookmark(app: &AppHandle) -> Option<String> {
    let obj = read_object(&settings_path(app)?);
    obj.get(LAST_VAULT_BOOKMARK)
        .and_then(Value::as_str)
        .map(str::to_string)
}

/// Remember the last vault opened. A failed durable grant is returned and
/// retained for the folder-access UI; the open folder remains usable.
///
/// A folder inside the Plays folder remembered now is the Plays screen's answer
/// to a Plays folder chosen one level too high (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). The panel granted
/// the folder around it, and under the App Sandbox that grant reaches this one
/// only while the app runs. So it gets a bookmark of its own here, which follows
/// it if it moves. Where none can be made (iOS mints its bookmarks in the picker,
/// not here), the grant for the folder around it is kept instead, and
/// `vault_reopen_last` opens this folder inside the one that grant reopens. The
/// page calls this only once the folder has listed.
#[tauri::command]
pub async fn set_last_vault(
    app: AppHandle,
    authority: tauri::State<'_, crate::authority::Authority>,
    handle: String,
) -> Result<(), String> {
    let path = authority.resolve(&handle)?.to_string_lossy().into_owned();
    #[cfg(not(target_os = "macos"))]
    let bookmark = bookmark_below(
        last_vault_path(&app).as_deref(),
        &path,
        crate::scope::bookmark,
    );
    #[cfg(target_os = "macos")]
    let bookmark = crate::scope::bookmark(&path);
    #[cfg(target_os = "macos")]
    let problem = bookmark.is_none().then(|| "Proscenium could not make a bookmark for this folder. Choose it again to retain access.".into());
    #[cfg(not(target_os = "macos"))]
    let problem = None;
    crate::folder_access::retain(&app, path, bookmark, problem)
}

/// A fresh bookmark for `new_path` when it is a folder inside the stored one,
/// minted while the stored folder's grant still reaches it. None otherwise, and
/// `remember_vault` keeps or drops the stored bookmark by its own rule.
#[cfg(any(not(target_os = "macos"), test))]
fn bookmark_below(
    stored_path: Option<&str>,
    new_path: &str,
    mint: impl Fn(&str) -> Option<String>,
) -> Option<String> {
    if stored_path.is_some_and(|stored| folder_inside(new_path, stored)) {
        mint(new_path)
    } else {
        None
    }
}

/// `child` is a folder strictly inside `parent`, however either is spelled.
fn folder_inside(child: &str, parent: &str) -> bool {
    matches!(
        (dunce::canonicalize(child), dunce::canonicalize(parent)),
        (Ok(c), Ok(p)) if c != p && c.starts_with(&p)
    )
}

/// The stored folder's grant still opens `new_path`: the same folder, or a
/// folder inside it (see `reopen_path`).
fn grant_reaches(stored: &str, new_path: &str) -> bool {
    same_folder(stored, new_path) || folder_inside(new_path, stored)
}

/// The folder to reopen once the stored bookmark has resolved to `bookmarked`:
/// the remembered Plays folder when it sits inside that folder, kept on the
/// grant of the folder around it (`set_last_vault`), or else the folder the
/// bookmark names.
pub fn reopen_path(bookmarked: String, stored: Option<String>) -> String {
    match stored {
        Some(path) if folder_inside(&path, &bookmarked) => path,
        _ => bookmarked,
    }
}

/// Remember the last vault along with the bookmark that re-grants access to it
/// (docs/app/keeping-work/storage-and-file-format.md#STOR-D12).
///
/// On every platform, not just iOS: under App Sandbox a path is not permission
/// on macOS either, so a folder the writer picked is unreadable next launch
/// without the bookmark. The bookmark is the durable identity and the path is
/// only a hint; a folder inside our own container needs no bookmark at all.
///
/// A `None` bookmark **preserves** whatever is stored rather than clearing it:
/// several callers know the path and not the grant, and none of them should
/// wipe a perfectly good one — but only for the SAME folder, or a folder inside
/// it. A bookmark for the folder the writer just left is not a good one:
/// `vault_reopen_last` resolves the bookmark before the path, so keeping it
/// reopened the old Plays folder on the next launch after the writer chose
/// iCloud Drive, or a play's folder opened from Finder. A folder inside the
/// bookmarked one is different: the grant reaches it, and `reopen_path` opens
/// it there.
pub fn remember_vault(
    app: &AppHandle,
    path: String,
    bookmark: Option<String>,
) -> Result<(), String> {
    let file = settings_path(app).ok_or("The settings folder could not be located")?;
    remember_vault_at(&file, path, bookmark).map_err(crate::telemetry::report::refused)
}

/// Which bookmark to store beside `new_path`: a fresh one when given, the stored
/// one when it is the same folder, and none for a different folder.
fn bookmark_to_keep(
    stored_path: Option<&str>,
    stored_bookmark: Option<String>,
    new_path: &str,
    new_bookmark: Option<String>,
    same: impl Fn(&str, &str) -> bool,
) -> Option<String> {
    new_bookmark
        .or_else(|| stored_bookmark.filter(|_| stored_path.is_some_and(|p| same(p, new_path))))
}

/// The same folder on disk, however it is spelled: the vault root arrives
/// canonicalized, which need not match the picker's spelling of it character
/// for character. Dropping a grant over a spelling would lose the folder on
/// the next sandboxed launch — "my plays disappeared".
fn same_folder(a: &str, b: &str) -> bool {
    a == b
        || matches!(
            (dunce::canonicalize(a), dunce::canonicalize(b)),
            (Ok(x), Ok(y)) if x == y
        )
}

/// Settings › General › Reveal in Finder. The folder shown is the stored
/// `lastVault` — the Plays folder, since entering a play never changes it — so
/// the webview names no path and this cannot be pointed anywhere else.
#[cfg(desktop)]
#[tauri::command]
pub async fn reveal_plays_folder(app: AppHandle) -> Result<(), String> {
    let path = last_vault_path(&app).ok_or("no Plays folder has been chosen")?;
    if !Path::new(&path).is_dir() {
        return Err("the Plays folder is not where it was".to_string());
    }
    #[cfg(feature = "selftest")]
    if crate::selftest::record_reveal(("open", Path::new(&path))) {
        return Ok(());
    }
    os_open(&path)
}

/// Settings › Formats › Open Formats Folder: `<app config>/formats`, where
/// `formats.rs` reads user formats from. Created first, so the button never
/// opens onto nothing on a Mac that has no formats of its own yet.
#[cfg(desktop)]
#[tauri::command]
pub async fn open_formats_folder(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(crate::telemetry::report::refused)?
        .join("formats");
    fs::create_dir_all(&dir).map_err(crate::telemetry::report::refused)?;
    os_open(&dir.to_string_lossy())
}

/// The license the About section names, in the writer's own browser. A fixed
/// address: the webview hands over nothing to open.
#[tauri::command]
pub async fn open_license(app: AppHandle) -> Result<(), String> {
    open_page(app, crate::telemetry::allowlist::LICENSE.to_string()).await
}

#[cfg(desktop)]
fn os_open(target: &str) -> Result<(), String> {
    crate::shell::open(target)
}

/// One of the app's own pages, in the writer's browser: on a desktop the
/// system's default, on an iPad Safari. Only the fixed addresses in
/// telemetry/allowlist.rs reach here; the page names none.
async fn open_page(app: AppHandle, address: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let _ = app;
        // A test keeps the page it was asked to open instead of opening a
        // browser on the test machine, as it keeps a reveal.
        #[cfg(feature = "selftest")]
        if crate::selftest::record_reveal(("page", Path::new(&address))) {
            return Ok(());
        }
        os_open(&address)
    }
    #[cfg(target_os = "ios")]
    {
        use tauri_plugin_vault_picker::VaultPickerExt;
        tauri::async_runtime::spawn_blocking(move || app.vault_picker().open_url(address))
            .await
            .map_err(crate::telemetry::report::refused)?
            .map_err(crate::telemetry::report::refused)
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, address);
        Err("this platform cannot open a browser from here".to_string())
    }
}

/// Release notes in the writer's browser: one version's, or every release's.
/// The address is fixed; the page supplies at most a version, and only a
/// version with notes is accepted: a release's `X.Y.Z`, or a beta's
/// `X.Y.Z-beta.N`, which is what a copy on the beta track is offered. Where
/// each lands is decided where the link is answered
/// (docs/engineering/services-and-feedback.md#SERV-281): a release's own page,
/// and for a beta, which has no such page, the Guide's.
///
/// In every build, the stores' copies and the iPad's too: Settings › Updates
/// offers the link in each, and until it lived here, beside the updater, the
/// Mac App Store's copy answered its click with nothing.
#[tauri::command]
pub async fn open_release_notes(app: AppHandle, version: Option<String>) -> Result<(), String> {
    use crate::telemetry::allowlist::RELEASES;
    let url = match version {
        Some(v) if is_version(&v) => format!("{RELEASES}/v{v}"),
        Some(v) => return Err(format!("\"{v}\" is not a version")),
        None => RELEASES.to_string(),
    };
    open_page(app, url).await
}

/// `X.Y.Z`, or `X.Y.Z-beta.N`: digits, at most six to a number, and nothing
/// before, between or after them. An alpha's version is not one: an alpha has
/// no notes to open.
fn is_version(v: &str) -> bool {
    let number = |p: &str| !p.is_empty() && p.len() <= 6 && p.bytes().all(|b| b.is_ascii_digit());
    let (release, beta) = match v.split_once("-beta.") {
        Some((release, n)) => (release, Some(n)),
        None => (v, None),
    };
    let parts: Vec<&str> = release.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| number(p)) && beta.map_or(true, number)
}

/// Mobile has no Finder to open anything in; the frontend hides these through
/// `capabilities().canReveal`, so only a stale UI reaches them.
#[cfg(mobile)]
#[tauri::command]
pub async fn reveal_plays_folder(_app: AppHandle) -> Result<(), String> {
    Err("this platform has no file manager".to_string())
}

#[cfg(mobile)]
#[tauri::command]
pub async fn open_formats_folder(_app: AppHandle) -> Result<(), String> {
    Err("this platform has no file manager".to_string())
}

/// What a sponsorship pays for, in the writer's browser (Settings › About ›
/// The Program). A fixed address: the webview hands over nothing to open.
#[tauri::command]
pub async fn open_support(app: AppHandle) -> Result<(), String> {
    open_page(app, crate::telemetry::allowlist::SUPPORT.to_string()).await
}

/// The Guide, docs.proscenium.ink, in the writer's browser (Help › Proscenium
/// Guide, and Help & Tutorials,
/// docs/app/preferences-and-help/tutorials.md#TUT-D102). A fixed address: the
/// webview hands over nothing to open.
#[tauri::command]
pub async fn open_guide(app: AppHandle) -> Result<(), String> {
    open_page(app, crate::telemetry::allowlist::GUIDE.to_string()).await
}

/// The complete public field-and-reason table, in the writer's browser.
#[tauri::command]
pub async fn open_privacy(app: AppHandle) -> Result<(), String> {
    open_page(app, crate::telemetry::allowlist::PRIVACY.to_string()).await
}

/// Version and architecture for Settings › About.
#[tauri::command]
pub async fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: crate::version::whole(&app),
        arch: std::env::consts::ARCH,
        channel: crate::telemetry::channel(),
        tracks: TRACKS,
        #[cfg(target_os = "ios")]
        testflight: crate::ipad::facts().testflight,
        #[cfg(not(target_os = "ios"))]
        testflight: false,
        previous_version: crate::telemetry::ran_before(),
    }
}

/// The unsaved-work beacon for the installer: a tiny state file
/// the install script reads before touching the bundle, so an update never
/// lands while the writer has un-flushed words. Writes are atomic and an
/// update waits for an acknowledged write; unreadable means unsafe.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BufferState {
    dirty: bool,
    pid: u32,
    updated_at: String,
}

fn buffer_state_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("buffer-state.json"))
}

pub fn write_buffer_state(app: &AppHandle, dirty: bool) -> Result<(), String> {
    let file = buffer_state_file(app).ok_or("The save state could not be located")?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(crate::telemetry::report::refused)?;
    }
    let state = BufferState {
        dirty,
        pid: std::process::id(),
        updated_at: chrono::Utc::now().to_rfc3339(),
    };
    let json = serde_json::to_vec_pretty(&state).map_err(crate::telemetry::report::refused)?;
    crate::vault::write_atomic(&file, &json).map_err(crate::telemetry::report::refused)
}

/// Frontend hook: the workspace reports whether unsaved edits exist.
#[tauri::command]
pub async fn set_buffer_state(app: AppHandle, dirty: bool) -> Result<(), String> {
    write_buffer_state(&app, dirty)
}

/// What the beacon last said: some words are not on disk. The quit gate
/// (quit.rs) waits longer for a page that has some.
#[cfg(desktop)]
pub fn words_at_risk(app: &AppHandle) -> bool {
    buffer_state_file(app)
        .and_then(|file| fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|beacon| beacon.get("dirty").and_then(Value::as_bool))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests;
