// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Every error the app meets, reported as a crash is
//! (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8): the errors it
//! shows, the ones it only logs, and a native failure the page never showed.
//!
//! A report says what a session needs to find the fault and nothing of the
//! writer: the error's code, where it was raised (the page's stack as numbers,
//! the native stack as function names), its kind, the system's own error
//! number for a failure of the disk, the command and the step it failed at,
//! what the app was showing and whether a play or a practice was open, which
//! kind of sync service keeps the Plays folder, and a short trail of the app's
//! own recent actions. Every one of those is a value from
//! `services/edge/error-vocabulary.json`, the one list the app, the Worker and
//! the privacy table share, or a number: no text the writer wrote, no name of
//! a play or a file, no path and no message.
//!
//! Three things feed it:
//!
//! - [`at`] marks a filesystem step's failure where it happens, with the stack
//!   there, on this thread; [`failed`] (lib.rs `estr`, and every command's
//!   words for an error) takes that mark, or the stack where the error became
//!   words, into a short ring of native failures.
//! - The page reports an error it showed or logged (`telemetry_error`), naming
//!   the command whose refusal it was when it knows; the native failure of
//!   that command, if there is one, is the report's cause.
//! - A native failure the page did not show within [`UNSHOWN_AFTER`] is
//!   reported by itself, unless it is a file that was not there or already
//!   was, which the app asks about routinely.
//!
//! One report per place a day, and at most the vocabulary's `perDay` a day in
//! all, so a loop cannot spend Sentry's plan or the Worker's limit.
use super::crash::{
    chunk_allowed, naming, number, os_allowed, portable, symbol_allowed, table_frame, Frame,
    Naming, PageFrame, MAX_FRAMES,
};
use super::events::{build_version, ErrorCode};
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::VecDeque;
use std::hash::{Hash, Hasher};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// The closed lists every field is held to, shared with the Worker
/// (services/edge/src/crashes.ts) and the privacy table.
const VOCABULARY: &str = include_str!("../../../services/edge/error-vocabulary.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Vocabulary {
    pub hows: Vec<String>,
    pub page_kinds: Vec<String>,
    pub native_kinds: Vec<String>,
    pub commands: Vec<String>,
    pub steps: Vec<String>,
    pub surfaces: Vec<String>,
    pub plays: Vec<String>,
    pub providers: Vec<String>,
    pub crumbs: Vec<String>,
    pub app_moments: Vec<String>,
    pub limits: Limits,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Limits {
    pub frames: usize,
    pub trail: usize,
    pub before: u32,
    pub times: u32,
    #[serde(rename = "perDay")]
    pub per_day: usize,
}

/// A version of the alpha track, `X.Y.Z-alpha.N`, which the service never admits.
pub fn is_alpha(version: &str) -> bool {
    version.contains("-alpha.")
}

/// The closed lists, read once from the file the Worker and the page read too.
pub fn words() -> &'static Vocabulary {
    static WORDS: OnceLock<Vocabulary> = OnceLock::new();
    WORDS.get_or_init(|| serde_json::from_str(VOCABULARY).expect("error-vocabulary.json"))
}

fn listed(list: &[String], word: &str) -> bool {
    list.iter().any(|w| w == word)
}

/// Kept on this copy, newest last.
pub const KEPT: usize = 20;
const MAX_FILE: u64 = 64 * 1024;
/// A native failure the page has not shown by now is reported by itself.
pub const UNSHOWN_AFTER: Duration = Duration::from_secs(20);
/// How long a native failure waits to be named by the page's report of it.
const LINK_WINDOW: Duration = Duration::from_secs(30);
/// A mark older than this, or of another error, is not the failure being turned into words.
const MARK_WINDOW: Duration = Duration::from_secs(2);
/// Native failures held for a report at once.
const FAILURES: usize = 16;
/// The kinds a failure nobody showed is not reported by itself for
/// (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-108): the ones the app
/// meets routinely and asks about on purpose, and the computer's own answers,
/// a permission, a read-only or full disk, a network or drive that did not
/// answer, which are the writer's computer working as it should. One the page
/// showed is reported when the page says it was a fault.
const NOT_BY_ITSELF: &[&str] = &[
    // Asked about on purpose.
    "NotFound",
    "AlreadyExists",
    // The computer's own answers.
    "PermissionDenied",
    "ReadOnlyFilesystem",
    "StorageFull",
    "QuotaExceeded",
    "NetworkDown",
    "NetworkUnreachable",
    "HostUnreachable",
    "NotConnected",
    "TimedOut",
    "StaleNetworkFileHandle",
];

/// Whether this build records reports at all: a distribution build with
/// reports compiled in, or a test build standing in for one (mod.rs). Off,
/// marking and capturing cost nothing.
static RECORDING: AtomicBool = AtomicBool::new(false);

pub fn set_recording(on: bool) {
    RECORDING.store(on, Ordering::Relaxed);
}

fn recording() -> bool {
    RECORDING.load(Ordering::Relaxed)
}

// --- native failures --------------------------------------------------------------------

/// A failure marked where it happened ([`at`]).
struct Mark {
    step: &'static str,
    at: Instant,
    kind: io::ErrorKind,
    raw: Option<i32>,
    trace: backtrace::Backtrace,
}

thread_local! {
    static MARK: RefCell<Option<Mark>> = const { RefCell::new(None) };
}

/// `result`, unchanged. A failure is marked with the step it failed at and
/// the stack there, so the report of it says where in the step's own code it
/// failed rather than only which command it reached the page from. `step` is
/// one of the vocabulary's `steps`.
pub fn at<T>(step: &'static str, result: io::Result<T>) -> io::Result<T> {
    if let Err(e) = &result {
        if recording() {
            debug_assert!(
                listed(&words().steps, step),
                "{step} is not in the vocabulary"
            );
            let now = Instant::now();
            MARK.with(|m| {
                let mut m = m.borrow_mut();
                // A step inside another marks first: the innermost says more.
                let inner = m.as_ref().is_some_and(|mark| {
                    mark.kind == e.kind()
                        && mark.raw == e.raw_os_error()
                        && now.duration_since(mark.at) < MARK_WINDOW
                });
                if !inner {
                    *m = Some(Mark {
                        step,
                        at: now,
                        kind: e.kind(),
                        raw: e.raw_os_error(),
                        trace: backtrace::Backtrace::new_unresolved(),
                    });
                }
            });
        }
    }
    result
}

/// What reported a native failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Source {
    /// It became the words of a command's refusal ([`failed`]).
    Refused,
    /// The app wrote it to its log and went on ([`logged`]).
    #[cfg_attr(target_os = "ios", allow(dead_code))]
    Logged,
}

struct Failure {
    at: Instant,
    kind: &'static str,
    os_error: Option<i32>,
    step: Option<&'static str>,
    trace: backtrace::Backtrace,
    source: Source,
    taken: bool,
}

static NATIVE: Mutex<VecDeque<Failure>> = Mutex::new(VecDeque::new());

/// The vocabulary's name for an I/O error's kind: Rust's own, or `Other`.
pub fn io_kind_name(kind: io::ErrorKind) -> &'static str {
    let name = format!("{kind:?}");
    words()
        .native_kinds
        .iter()
        .find(|k| **k == name && k.as_str() != "RustError")
        .map(String::as_str)
        .unwrap_or("Other")
}

fn note(io: Option<&io::Error>, source: Source) {
    if !recording() {
        return;
    }
    let now = Instant::now();
    let mark = MARK.with(|m| m.borrow_mut().take()).filter(|mark| {
        io.is_some_and(|e| e.kind() == mark.kind && e.raw_os_error() == mark.raw)
            && now.duration_since(mark.at) < MARK_WINDOW
    });
    let kind = io.map_or("RustError", |e| io_kind_name(e.kind()));
    crumb("refused", kind);
    let failure = match mark {
        Some(mark) => Failure {
            at: mark.at,
            kind,
            os_error: mark.raw,
            step: Some(mark.step),
            trace: mark.trace,
            source,
            taken: false,
        },
        None => Failure {
            at: now,
            kind,
            os_error: io.and_then(io::Error::raw_os_error),
            step: None,
            trace: backtrace::Backtrace::new_unresolved(),
            source,
            taken: false,
        },
    };
    let mut ring = NATIVE.lock().unwrap_or_else(|p| p.into_inner());
    while ring.len() >= FAILURES {
        ring.pop_front();
    }
    ring.push_back(failure);
}

/// A native error became the words of a command's refusal: held for the
/// page's report of it, or reported by itself if the page never shows it.
pub fn failed(io: Option<&io::Error>) {
    note(io, Source::Refused);
}

/// A native error the app wrote to its log and went on from: reported by itself.
/// The places that log one are the desktop's.
#[cfg_attr(target_os = "ios", allow(dead_code))]
pub fn logged(io: Option<&io::Error>) {
    note(io, Source::Logged);
}

/// Its words for the page, as they always were, and the failure noted: what
/// a command's `map_err` turns an error into.
pub fn refused<E: std::fmt::Display + 'static>(e: E) -> String {
    failed((&e as &dyn std::any::Any).downcast_ref::<io::Error>());
    e.to_string()
}

/// A stack's frames as a report may carry them: compiled function names that
/// pass the crash rules, from a build that names its functions truly
/// (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109), and line and
/// column numbers when the build has them. The capture's own frames are left
/// out, so the innermost is the app's.
fn frames_of(trace: &backtrace::Backtrace) -> Vec<Frame> {
    let naming = naming();
    let mut trace = trace.clone();
    let mut frames = Vec::new();
    // Nothing before the first frame of the app's own.
    let keep = |frames: &mut Vec<Frame>, frame: Frame| {
        if frames.is_empty()
            && frame.function.as_deref().map_or(true, |f| {
                f.starts_with("backtrace::")
                    || f.starts_with("<backtrace::")
                    || (f.contains("telemetry::report::") && !f.contains("::tests::"))
            })
        {
            return;
        }
        if frames.len() < MAX_FRAMES {
            frames.push(frame);
        }
    };
    if let Naming::Table(table) = naming {
        for frame in trace.frames() {
            if let Some(frame) = table_frame(table, frame.ip(), frame.module_base_address()) {
                keep(&mut frames, frame);
            }
        }
        return frames;
    }
    trace.resolve();
    for frame in trace.frames() {
        for symbol in frame.symbols() {
            let function = symbol
                .name()
                .filter(|_| matches!(naming, Naming::Resolver))
                .map(|name| portable(&name.to_string()))
                .filter(|s| symbol_allowed(s));
            let lineno = symbol.lineno().map(u64::from).filter(|n| number(*n));
            let colno = symbol.colno().map(u64::from).filter(|n| number(*n));
            if function.is_none() && lineno.is_none() {
                continue;
            }
            keep(
                &mut frames,
                Frame {
                    function,
                    lineno,
                    colno,
                    chunk: None,
                },
            );
        }
    }
    frames
}

/// Whether a native stack ran through a command's own body.
fn ran_through(frames: &[Frame], command: &str) -> bool {
    let needle = format!("::{command}::");
    frames
        .iter()
        .any(|f| f.function.as_deref().is_some_and(|s| s.contains(&needle)))
}

// --- the app's state and its trail ------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Crumb {
    pub category: String,
    pub message: String,
    /// Seconds before the report.
    pub before: u32,
    /// The same action this many times running.
    pub times: u32,
}

struct CrumbAt {
    category: &'static str,
    message: String,
    at: Instant,
    times: u32,
}

static TRAIL: Mutex<VecDeque<CrumbAt>> = Mutex::new(VecDeque::new());

/// Whether a crumb's message is one its category may carry.
fn crumb_allowed(category: &str, message: &str) -> bool {
    let words = words();
    if !listed(&words.crumbs, category) {
        return false;
    }
    match category {
        "command" => listed(&words.commands, message),
        "refused" => listed(&words.native_kinds, message),
        "surface" => listed(&words.surfaces, message),
        "play" => listed(&words.plays, message),
        "shown" => ErrorCode::parse(message).is_some(),
        "app" => listed(&words.app_moments, message),
        _ => false,
    }
}

/// One step of the app's own, on the trail: a command called, a refusal, a
/// surface or a play shown, an error shown. Anything off the vocabulary is
/// left off, and the same step running again is counted, not repeated.
pub fn crumb(category: &'static str, message: &str) {
    if !recording() || !crumb_allowed(category, message) {
        return;
    }
    let mut trail = TRAIL.lock().unwrap_or_else(|p| p.into_inner());
    let now = Instant::now();
    if let Some(last) = trail.back_mut() {
        if last.category == category && last.message == message {
            last.times = last.times.saturating_add(1).min(words().limits.times);
            last.at = now;
            return;
        }
    }
    while trail.len() >= words().limits.trail {
        trail.pop_front();
    }
    trail.push_back(CrumbAt {
        category,
        message: message.to_string(),
        at: now,
        times: 1,
    });
}

fn trail_now(now: Instant) -> Vec<Crumb> {
    let trail = TRAIL.lock().unwrap_or_else(|p| p.into_inner());
    trail
        .iter()
        .map(|c| Crumb {
            category: c.category.to_string(),
            message: c.message.clone(),
            before: u32::try_from(now.saturating_duration_since(c.at).as_secs())
                .unwrap_or(u32::MAX)
                .min(words().limits.before),
            times: c.times,
        })
        .collect()
}

/// What the page is showing, as it last said (`telemetry_state`).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageState {
    pub surface: String,
    pub play: String,
}

static STATE: Mutex<Option<PageState>> = Mutex::new(None);

/// The page says what it shows now. Values off the vocabulary are refused.
pub fn set_state(state: PageState) -> bool {
    if !listed(&words().surfaces, &state.surface) || !listed(&words().plays, &state.play) {
        return false;
    }
    let mut held = STATE.lock().unwrap_or_else(|p| p.into_inner());
    let before = held.clone();
    if before.as_ref().map(|s| &s.surface) != Some(&state.surface) {
        crumb("surface", &state.surface);
    }
    if before.as_ref().map(|s| &s.play) != Some(&state.play) {
        crumb("play", &state.play);
    }
    *held = Some(state);
    true
}

fn state_now() -> PageState {
    STATE
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
        .unwrap_or(PageState {
            surface: "starting".into(),
            play: "none".into(),
        })
}

/// The kind of sync service holding the Plays folder, as one vocabulary
/// word: the first a folder is found in, `local` for none, `none` with no
/// folder chosen.
pub fn provider_word(found: Option<&[String]>) -> &'static str {
    let Some(found) = found else {
        return "none";
    };
    match found.first().map(String::as_str) {
        None => "local",
        Some(id) => words()
            .providers
            .iter()
            .find(|p| p.as_str() == id && !["none", "local", "other"].contains(&id))
            .map(String::as_str)
            .unwrap_or("other"),
    }
}

// --- the report -------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Cause {
    pub kind: String,
    pub frames: Vec<Frame>,
}

/// One handled error, as kept on this copy and sent. Validated before it is
/// written and again before it is sent; a file that fails is never sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ErrorRecord {
    pub id: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub channel: String,
    /// Local time only. The envelope rounds it to the UTC day.
    pub at: String,
    /// The code the writer saw, if it was shown.
    pub code: Option<String>,
    pub how: String,
    /// The native failure behind it, innermost frame first.
    pub native: Option<Cause>,
    /// Where the page raised or caught it, innermost frame first.
    pub page: Option<Cause>,
    pub io_kind: Option<String>,
    pub os_error: Option<i32>,
    pub command: Option<String>,
    pub step: Option<String>,
    pub surface: String,
    pub play: String,
    pub provider: String,
    pub trail: Vec<Crumb>,
}

/// The channels a report may name (events.rs `Channel`, as the usage batch names them).
const CHANNELS: &[&str] = &["developer-id", "app-store", "download", "microsoft-store"];

impl ErrorRecord {
    pub fn valid(&self) -> bool {
        let words = words();
        let page_ok = self.page.as_ref().map_or(true, |c| {
            listed(&words.page_kinds, &c.kind)
                && c.frames.len() <= words.limits.frames
                && c.frames.iter().all(|f| {
                    f.function.is_none()
                        && f.lineno.is_some_and(number)
                        && f.colno.is_some_and(number)
                        && f.chunk.map_or(true, chunk_allowed)
                })
        });
        let native_ok = self.native.as_ref().map_or(true, |c| {
            listed(&words.native_kinds, &c.kind)
                && c.frames.len() <= words.limits.frames
                && c.frames.iter().all(|f| {
                    f.function.as_deref().map_or(true, symbol_allowed)
                        && f.lineno.map_or(true, number)
                        && f.colno.map_or(true, number)
                        && f.chunk.is_none()
                        && (f.function.is_some() || f.lineno.is_some())
                })
        });
        let framed = self.page.as_ref().is_some_and(|c| !c.frames.is_empty())
            || self.native.as_ref().is_some_and(|c| !c.frames.is_empty());
        uuid::Uuid::parse_str(&self.id).is_ok_and(|id| {
            id.get_version_num() == 4
                && id.get_variant() == uuid::Variant::RFC4122
                && id.to_string() == self.id
        }) && build_version(&self.version)
            && os_allowed(&self.os)
            && ["aarch64", "x86_64"].contains(&self.arch.as_str())
            && CHANNELS.contains(&self.channel.as_str())
            && DateTime::parse_from_rfc3339(&self.at).is_ok()
            && self
                .code
                .as_deref()
                .map_or(true, |c| ErrorCode::parse(c).is_some())
            && listed(&words.hows, &self.how)
            && (self.how == "shown") == self.code.is_some()
            && page_ok
            && native_ok
            && framed
            && self
                .io_kind
                .as_deref()
                .map_or(true, |k| listed(&words.native_kinds, k) && k != "RustError")
            && self.os_error != Some(0)
            && self
                .command
                .as_deref()
                .map_or(true, |c| listed(&words.commands, c))
            && self
                .step
                .as_deref()
                .map_or(true, |s| listed(&words.steps, s))
            && listed(&words.surfaces, &self.surface)
            && listed(&words.plays, &self.play)
            && listed(&words.providers, &self.provider)
            && self.trail.len() <= words.limits.trail
            && self.trail.iter().all(|c| {
                crumb_allowed(&c.category, &c.message)
                    && c.before <= words.limits.before
                    && (1..=words.limits.times).contains(&c.times)
            })
    }

    pub fn recent(&self, now: DateTime<Utc>) -> bool {
        self.valid()
            && DateTime::parse_from_rfc3339(&self.at).is_ok_and(|at| {
                let age = now.signed_duration_since(at);
                age >= chrono::TimeDelta::zero() && age < super::client::OLDEST
            })
    }

    /// The line Sentry titles the issue with: built from the closed fields
    /// alone, so it carries nothing they do not (the Worker builds it again
    /// and refuses a report whose line differs).
    pub fn summary(&self) -> String {
        let mut parts = vec![
            self.code.clone().unwrap_or_else(|| "no code".into()),
            self.how.clone(),
        ];
        if let Some(c) = &self.command {
            parts.push(c.clone());
        }
        if let Some(s) = &self.step {
            parts.push(s.clone());
        }
        match (self.os_error, &self.io_kind) {
            (Some(n), Some(k)) => parts.push(format!("os error {n} ({k})")),
            (Some(n), None) => parts.push(format!("os error {n}")),
            (None, Some(k)) => parts.push(k.clone()),
            (None, None) => {}
        }
        parts.join(" · ")
    }

    /// The same error from the same place: one report a day each.
    fn place(&self) -> String {
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        (
            &self.code,
            &self.how,
            &self.command,
            &self.step,
            &self.io_kind,
            self.os_error,
        )
            .hash(&mut hasher);
        for cause in [&self.native, &self.page].into_iter().flatten() {
            cause.kind.hash(&mut hasher);
            for f in cause.frames.iter().take(8) {
                // A symbol's hash suffix changes with every build; its name does not.
                f.function
                    .as_deref()
                    .map(|s| s.rsplit_once("::h").map_or(s, |(name, _)| name))
                    .hash(&mut hasher);
                f.lineno.hash(&mut hasher);
                f.colno.hash(&mut hasher);
            }
        }
        format!("{:016x}", hasher.finish())
    }
}

/// What every report of this copy says of it.
pub struct ThisCopy<'a> {
    pub version: &'a str,
    pub os: &'a str,
    pub arch: &'a str,
    pub channel: &'a str,
    pub provider: &'a str,
}

#[allow(clippy::too_many_arguments)]
fn record(
    copy: &ThisCopy,
    at: DateTime<Utc>,
    now: Instant,
    code: Option<ErrorCode>,
    how: &str,
    page: Option<Cause>,
    native: Option<(&Failure, Vec<Frame>)>,
    command: Option<String>,
) -> ErrorRecord {
    let state = state_now();
    let (native, io_kind, os_error, step) = match native {
        Some((f, frames)) => (
            (!frames.is_empty()).then(|| Cause {
                kind: f.kind.to_string(),
                frames,
            }),
            (f.kind != "RustError").then(|| f.kind.to_string()),
            f.os_error.filter(|n| *n != 0),
            f.step.map(str::to_string),
        ),
        None => (None, None, None, None),
    };
    ErrorRecord {
        id: uuid::Uuid::new_v4().to_string(),
        version: copy.version.to_string(),
        os: super::client::os_version(copy.os),
        arch: copy.arch.to_string(),
        channel: copy.channel.to_string(),
        at: at.to_rfc3339_opts(SecondsFormat::Secs, true),
        code: code.map(|c| c.as_str().to_string()),
        how: how.to_string(),
        native,
        page,
        io_kind,
        os_error,
        command,
        step,
        surface: state.surface,
        play: state.play,
        provider: copy.provider.to_string(),
        trail: trail_now(now),
    }
}

/// What the page says of an error it showed or logged (`telemetry_error`):
/// closed words and numbers only, as a page error's are, and whether its code
/// is a fault (src/diagnostics/error-codes.ts `ERROR_SIDE`).
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PageReport {
    pub code: Option<ErrorCode>,
    pub how: String,
    pub kind: String,
    pub frames: Vec<PageFrame>,
    pub command: Option<String>,
    pub fault: bool,
}

/// The page's report, with the native failure behind it when there is one:
/// the newest of the named command's within [`LINK_WINDOW`], or, for a
/// refusal whose command the page could not tell, the newest of all within
/// [`MARK_WINDOW`]. None when the report names nothing it may, and for a
/// refusal the page showed (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-108), whose
/// failure is taken as shown and goes no further.
pub fn from_page(report: PageReport, copy: &ThisCopy, at: DateTime<Utc>) -> Option<ErrorRecord> {
    let words = words();
    if !["shown", "logged"].contains(&report.how.as_str())
        || (report.how == "shown") != report.code.is_some()
    {
        return None;
    }
    let kind = if listed(&words.page_kinds, &report.kind) {
        report.kind
    } else {
        "Error".into()
    };
    let command = report.command.filter(|c| listed(&words.commands, c));
    let frames: Vec<Frame> = report
        .frames
        .into_iter()
        .filter(|f| number(f.lineno) && number(f.colno))
        .take(MAX_FRAMES)
        .map(|f| Frame {
            function: None,
            lineno: Some(f.lineno),
            colno: Some(f.colno),
            chunk: f.chunk.filter(|c| chunk_allowed(*c)),
        })
        .collect();
    let now = Instant::now();
    let mut ring = NATIVE.lock().unwrap_or_else(|p| p.into_inner());
    let mut cause = None;
    for failure in ring.iter_mut().rev() {
        if failure.taken || failure.source != Source::Refused {
            continue;
        }
        let age = now.saturating_duration_since(failure.at);
        let frames = match &command {
            Some(c) if age < LINK_WINDOW => {
                let frames = frames_of(&failure.trace);
                if !ran_through(&frames, c) && age >= MARK_WINDOW {
                    continue;
                }
                frames
            }
            None if kind == "CommandRefused" && age < MARK_WINDOW => frames_of(&failure.trace),
            _ => continue,
        };
        failure.taken = true;
        cause = Some((failure, frames));
        break;
    }
    if !report.fault {
        return None;
    }
    let page = (!frames.is_empty()).then_some(Cause { kind, frames });
    let built = record(
        copy,
        at,
        now,
        report.code,
        &report.how,
        page,
        cause.map(|(f, frames)| (&*f, frames)),
        command,
    );
    built.valid().then_some(built)
}

/// The native failures due a report of their own now: one logged, at once;
/// one refused that the page has not shown within [`UNSHOWN_AFTER`], unless
/// its kind is one of [`NOT_BY_ITSELF`]. Failures too old for either are let go.
pub fn due(copy: &ThisCopy, at: DateTime<Utc>) -> Vec<ErrorRecord> {
    let now = Instant::now();
    let mut out = Vec::new();
    let mut ring = NATIVE.lock().unwrap_or_else(|p| p.into_inner());
    for failure in ring.iter_mut() {
        if failure.taken {
            continue;
        }
        let age = now.saturating_duration_since(failure.at);
        let ready = match failure.source {
            Source::Logged => true,
            Source::Refused => age >= UNSHOWN_AFTER && !NOT_BY_ITSELF.contains(&failure.kind),
        };
        if !ready {
            continue;
        }
        failure.taken = true;
        let frames = frames_of(&failure.trace);
        let command = words()
            .commands
            .iter()
            .find(|c| ran_through(&frames, c))
            .cloned();
        let how = match failure.source {
            Source::Logged => "logged",
            Source::Refused => "unshown",
        };
        let built = record(
            copy,
            at,
            now,
            None,
            how,
            None,
            Some((failure, frames)),
            command,
        );
        if built.valid() {
            out.push(built);
        }
    }
    ring.retain(|f| !f.taken && now.saturating_duration_since(f.at) < LINK_WINDOW * 4);
    out
}

// --- on this copy -----------------------------------------------------------------------

/// The places reported today, and how many reports: one a place, and the
/// vocabulary's `perDay` in all. Kept in app data, never sent.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Today {
    day: String,
    places: Vec<String>,
}

pub const SEEN_FILE: &str = "error-reports-today.json";
static TODAY: Mutex<()> = Mutex::new(());

/// Whether a report is the first of its place today and within the day's
/// count; written down if so.
pub fn first_today(file: &Path, report: &ErrorRecord, now: DateTime<Utc>) -> bool {
    let _guard = TODAY.lock().unwrap_or_else(|p| p.into_inner());
    let day = now.date_naive().to_string();
    let mut today: Today = std::fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .filter(|t: &Today| t.day == day)
        .unwrap_or(Today {
            day,
            places: Vec::new(),
        });
    let place = report.place();
    if today.places.len() >= words().limits.per_day || today.places.contains(&place) {
        return false;
    }
    today.places.push(place);
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    serde_json::to_vec(&today)
        .ok()
        .is_some_and(|bytes| crate::store::write_atomic(file, &bytes).is_ok())
}

pub fn write(dir: &Path, record: &ErrorRecord) -> io::Result<PathBuf> {
    if !record.valid() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid error report",
        ));
    }
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("{}-{}.json", record.at.replace(':', ""), record.id));
    std::fs::write(&path, serde_json::to_vec(record).map_err(io::Error::other)?)?;
    let files = files(dir);
    for old in files.iter().take(files.len().saturating_sub(KEPT)) {
        let _ = std::fs::remove_file(old);
    }
    Ok(path)
}

fn files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<_> = entries
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    files.sort();
    files
}

/// The reports kept, newest first; anything unreadable or off the rules is left out.
pub fn read_all(dir: &Path) -> Vec<(PathBuf, ErrorRecord)> {
    files(dir)
        .into_iter()
        .rev()
        .take(KEPT)
        .filter_map(|path| {
            if std::fs::metadata(&path).ok()?.len() > MAX_FILE {
                return None;
            }
            let record: ErrorRecord = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
            record.valid().then_some((path, record))
        })
        .collect()
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::crash::names_hold;
    use super::*;

    /// The tests share the ring, the trail and the switch: one at a time.
    pub(crate) static SERIAL: Mutex<()> = Mutex::new(());

    pub(crate) fn this_copy() -> ThisCopy<'static> {
        ThisCopy {
            version: "1.1.3",
            os: crate::telemetry::example::FULL,
            arch: "aarch64",
            channel: "developer-id",
            provider: "icloud",
        }
    }

    fn reset() {
        set_recording(true);
        NATIVE.lock().unwrap().clear();
        TRAIL.lock().unwrap().clear();
        *STATE.lock().unwrap() = None;
        MARK.with(|m| *m.borrow_mut() = None);
    }

    pub(crate) fn page(code: Option<ErrorCode>, kind: &str, command: Option<&str>) -> PageReport {
        PageReport {
            code,
            how: if code.is_some() { "shown" } else { "logged" }.into(),
            kind: kind.into(),
            frames: vec![
                PageFrame {
                    lineno: 1,
                    colno: 4021,
                    chunk: None,
                },
                PageFrame {
                    lineno: 1,
                    colno: 88,
                    chunk: None,
                },
            ],
            command: command.map(str::to_string),
            fault: true,
        }
    }

    #[inline(never)]
    fn vault_read_stand_in() -> Result<(), String> {
        let gone = std::io::Error::from_raw_os_error(if cfg!(windows) { 32 } else { 1 });
        at("read", Err::<(), _>(gone)).map_err(refused)
    }

    #[test]
    fn the_vocabulary_parses_and_every_list_is_closed_and_unique() {
        let w = words();
        for (name, list) in [
            ("hows", &w.hows),
            ("pageKinds", &w.page_kinds),
            ("nativeKinds", &w.native_kinds),
            ("commands", &w.commands),
            ("steps", &w.steps),
            ("surfaces", &w.surfaces),
            ("plays", &w.plays),
            ("providers", &w.providers),
            ("crumbs", &w.crumbs),
            ("appMoments", &w.app_moments),
        ] {
            assert!(!list.is_empty(), "{name}");
            let mut seen = std::collections::HashSet::new();
            for word in list {
                assert!(seen.insert(word), "{name}: {word} twice");
                assert!(
                    !word.is_empty()
                        && word.len() <= 40
                        && word
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
                    "{name}: {word}"
                );
            }
        }
        assert_eq!(w.limits.frames, MAX_FRAMES);
    }

    /// Every command the app registers is named in the vocabulary, and nothing
    /// else is: a command added without its word would be a trail the Worker
    /// refuses. Read from lib.rs's own handler list.
    #[test]
    fn the_vocabulary_names_every_command_the_app_registers() {
        let lib = std::fs::read_to_string(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs"),
        )
        .unwrap();
        let start = lib.find("generate_handler![").expect("the handler list");
        let mut registered: Vec<String> = lib[start..]
            .lines()
            .skip(1)
            .map(str::trim)
            .take_while(|l| !l.starts_with(']'))
            .filter(|l| !l.starts_with("#[") && !l.is_empty())
            .map(|l| {
                l.trim_end_matches(',')
                    .rsplit("::")
                    .next()
                    .unwrap()
                    .to_string()
            })
            .filter(|c| !c.starts_with("selftest") && !c.starts_with("ipad_probe"))
            .collect();
        registered.sort();
        let mut words = words().commands.clone();
        words.sort();
        assert_eq!(words, registered);
    }

    #[test]
    fn a_failure_marked_at_its_step_carries_that_step_its_os_error_and_its_stack() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        assert!(vault_read_stand_in().is_err());
        let report = from_page(
            page(Some(ErrorCode::VaultRead), "CommandRefused", None),
            &this_copy(),
            Utc::now(),
        )
        .expect("a report");
        assert_eq!(report.step.as_deref(), Some("read"));
        assert_eq!(report.os_error, Some(if cfg!(windows) { 32 } else { 1 }));
        assert_eq!(
            report.io_kind.as_deref(),
            Some(io_kind_name(
                io::Error::from_raw_os_error(if cfg!(windows) { 32 } else { 1 }).kind()
            ))
        );
        // A build that names its functions names the one that failed, and
        // the capture's own frames are not the innermost. One that cannot
        // names none, rather than the nearest symbol it has, which would be
        // another function's.
        if names_hold() {
            let native = report.native.as_ref().expect("the native cause");
            assert!(
                native.frames.iter().any(|f| f
                    .function
                    .as_deref()
                    .is_some_and(|s| s.contains("vault_read_stand_in"))),
                "{:?}",
                native.frames
            );
            assert!(!native.frames[0]
                .function
                .as_deref()
                .unwrap_or("")
                .contains("backtrace::"));
        } else {
            assert!(report
                .native
                .iter()
                .all(|c| c.frames.iter().all(|f| f.function.is_none())));
        }
        assert!(report.valid());
        assert!(report
            .summary()
            .starts_with("E-VAULT-READ · shown · read · os error"));
    }

    /// What a build without its own symbols reports: no function named, and
    /// everything else that is true of the failure.
    #[test]
    fn a_build_that_cannot_name_its_own_functions_reports_the_failure_without_names() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        super::super::crash::NAMES_HOLD.with(|h| h.set(Some(false)));
        assert!(vault_read_stand_in().is_err());
        let report = from_page(
            page(Some(ErrorCode::VaultRead), "CommandRefused", None),
            &this_copy(),
            Utc::now(),
        );
        super::super::crash::NAMES_HOLD.with(|h| h.set(None));
        let report = report.expect("a report");
        assert!(report
            .native
            .iter()
            .all(|c| c.frames.iter().all(|f| f.function.is_none())));
        assert_eq!(report.step.as_deref(), Some("read"));
        assert_eq!(report.os_error, Some(if cfg!(windows) { 32 } else { 1 }));
        assert!(report.page.is_some() && report.valid());
        assert!(report
            .summary()
            .starts_with("E-VAULT-READ · shown · read · os error"));
    }

    #[test]
    fn the_page_names_the_command_whose_refusal_it_showed() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        assert!(vault_read_stand_in().is_err());
        // A refusal the page cannot name, long after, has no cause.
        let report = from_page(
            page(Some(ErrorCode::Save), "Raised", None),
            &this_copy(),
            Utc::now(),
        )
        .unwrap();
        assert!(report.native.is_none() && report.os_error.is_none());
        // Named, it is the cause; and taken, it is no one else's.
        let report = from_page(
            page(
                Some(ErrorCode::VaultRead),
                "CommandRefused",
                Some("vault_read"),
            ),
            &this_copy(),
            Utc::now(),
        )
        .unwrap();
        assert_eq!(report.command.as_deref(), Some("vault_read"));
        assert_eq!(report.step.as_deref(), Some("read"));
        assert!(report.native.is_some() || !names_hold());
        let again = from_page(
            page(
                Some(ErrorCode::VaultRead),
                "CommandRefused",
                Some("vault_read"),
            ),
            &this_copy(),
            Utc::now(),
        )
        .unwrap();
        assert!(again.native.is_none());
        assert!(
            due(&this_copy(), Utc::now()).is_empty(),
            "a shown failure is not reported twice"
        );
    }

    #[test]
    fn a_page_report_takes_only_closed_words_and_numbers() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        for bad in [
            r#"{"code":"E-SAVE","how":"shown","kind":"Error","frames":[],"command":null,"fault":true,"message":"Hamlet"}"#,
            r#"{"code":"E-SAVE","how":"shown","kind":"Error","frames":[{"lineno":1,"colno":2,"file":"/Users/x"}],"command":null,"fault":true}"#,
            r#"{"code":"/Users/x/Hamlet.fountain","how":"shown","kind":"Error","frames":[],"command":null,"fault":true}"#,
            // Whether it is a fault is the page's to say, every time.
            r#"{"code":"E-SAVE","how":"shown","kind":"Error","frames":[],"command":null}"#,
        ] {
            assert!(serde_json::from_str::<PageReport>(bad).is_err(), "{bad}");
        }
        // Words off the lists are dropped or refused, never carried.
        let mut odd = page(Some(ErrorCode::Save), "Ophelia", Some("open_hamlet"));
        odd.frames.push(PageFrame {
            lineno: 0,
            colno: 99_000_000,
            chunk: None,
        });
        odd.frames.push(PageFrame {
            lineno: 5,
            colno: 6,
            chunk: Some(70_000),
        });
        odd.frames[0].chunk = Some(31_007);
        let report = from_page(odd, &this_copy(), Utc::now()).unwrap();
        assert_eq!(report.page.as_ref().unwrap().kind, "Error");
        assert_eq!(report.command, None);
        let frames = &report.page.as_ref().unwrap().frames;
        assert_eq!(frames.len(), 3);
        // A bundle file's number is kept; one off the range is dropped, its frame kept.
        assert_eq!(frames[0].chunk, Some(31_007));
        assert_eq!(frames[2].chunk, None);
        assert!(report.valid());
        let mut native = report.clone();
        native.native = Some(Cause {
            kind: "NotFound".into(),
            frames: vec![Frame {
                function: None,
                lineno: Some(9),
                colno: None,
                chunk: Some(4),
            }],
        });
        native.io_kind = Some("NotFound".into());
        let unnumbered = {
            let mut n = native.clone();
            n.native.as_mut().unwrap().frames[0].chunk = None;
            n
        };
        assert!(unnumbered.valid(), "{unnumbered:?}");
        assert!(!native.valid(), "a native frame names no bundle file");
        let mut how = page(Some(ErrorCode::Save), "Error", None);
        how.how = "shouted".into();
        assert!(from_page(how, &this_copy(), Utc::now()).is_none());
        // A logged error has no code; a shown one must.
        let mut logged = page(None, "TypeError", None);
        logged.how = "shown".into();
        assert!(from_page(logged, &this_copy(), Utc::now()).is_none());
        let none = PageReport {
            frames: vec![],
            ..page(None, "TypeError", None)
        };
        assert!(
            from_page(none, &this_copy(), Utc::now()).is_none(),
            "nothing to locate it by"
        );
    }

    #[inline(never)]
    fn vault_list_stand_in(kind: io::ErrorKind) -> Result<(), String> {
        at("list", Err::<(), _>(io::Error::from(kind))).map_err(refused)
    }

    fn as_if_unshown_for_long() {
        for f in NATIVE.lock().unwrap().iter_mut() {
            f.at = f.at.checked_sub(UNSHOWN_AFTER).unwrap();
        }
    }

    #[test]
    fn a_failure_nobody_showed_is_reported_by_itself_unless_routine_or_the_computers() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        assert!(vault_list_stand_in(io::ErrorKind::InvalidData).is_err());
        // Asked about on purpose, and the computer's own answers
        // (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-108).
        failed(Some(&io::Error::from(io::ErrorKind::NotFound)));
        failed(Some(&io::Error::from(io::ErrorKind::PermissionDenied)));
        failed(Some(&io::Error::from(io::ErrorKind::TimedOut)));
        assert!(due(&this_copy(), Utc::now()).is_empty(), "too soon");
        as_if_unshown_for_long();
        let reports = due(&this_copy(), Utc::now());
        // Its stack is all a failure nobody showed has to place it by: a
        // build that cannot name its frames names none, and one with no line
        // tables either has no usable stack, and the failure is not sent
        // (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109).
        if !names_hold() {
            assert!(
                reports.iter().all(|r| r
                    .native
                    .iter()
                    .all(|c| c.frames.iter().all(|f| f.function.is_none()))),
                "{reports:?}"
            );
            return;
        }
        assert_eq!(reports.len(), 1, "{reports:?}");
        assert_eq!(reports[0].how, "unshown");
        assert_eq!(reports[0].code, None);
        assert_eq!(reports[0].step.as_deref(), Some("list"));
        assert_eq!(reports[0].io_kind.as_deref(), Some("InvalidData"));
        // Logged, it goes at once, routine or not.
        logged(Some(&io::Error::from(io::ErrorKind::NotFound)));
        let reports = due(&this_copy(), Utc::now());
        assert_eq!(reports.len(), 1);
        assert_eq!(reports[0].how, "logged");
        assert_eq!(reports[0].io_kind.as_deref(), Some("NotFound"));
    }

    #[test]
    fn a_refusal_the_page_showed_is_taken_as_shown_and_never_reported() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        // A fault's kind, so only the page's word keeps it from a report.
        assert!(vault_list_stand_in(io::ErrorKind::InvalidData).is_err());
        let mut said = page(
            Some(ErrorCode::NameTaken),
            "CommandRefused",
            Some("vault_list"),
        );
        said.fault = false;
        assert!(from_page(said, &this_copy(), Utc::now()).is_none());
        as_if_unshown_for_long();
        assert!(due(&this_copy(), Utc::now()).is_empty(), "taken as shown");
        // The same failure shown as a fault is reported, with it as the cause.
        assert!(vault_list_stand_in(io::ErrorKind::InvalidData).is_err());
        let shown = page(
            Some(ErrorCode::PlayCreate),
            "CommandRefused",
            Some("vault_list"),
        );
        let record = from_page(shown, &this_copy(), Utc::now()).expect("a fault is reported");
        assert_eq!(record.code.as_deref(), Some("E-PLAY-CREATE"));
        assert_eq!(record.step.as_deref(), Some("list"));
    }

    #[test]
    fn the_trail_and_state_hold_only_the_vocabulary() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        crumb("command", "vault_write");
        crumb("command", "vault_write");
        crumb("command", "vault_write");
        crumb("command", "Hamlet");
        crumb("shown", "E-SAVE");
        crumb("shown", "/Users/x");
        crumb("diary", "Hamlet");
        assert!(set_state(PageState {
            surface: "script".into(),
            play: "open".into()
        }));
        assert!(!set_state(PageState {
            surface: "Hamlet".into(),
            play: "open".into()
        }));
        let trail = trail_now(Instant::now());
        let said: Vec<_> = trail
            .iter()
            .map(|c| format!("{} {} ×{}", c.category, c.message, c.times))
            .collect();
        assert_eq!(
            said,
            [
                "command vault_write ×3",
                "shown E-SAVE ×1",
                "surface script ×1",
                "play open ×1"
            ]
        );
        for _ in 0..100 {
            crumb("command", "vault_read");
            crumb("command", "vault_write");
        }
        assert_eq!(trail_now(Instant::now()).len(), words().limits.trail);
        let report = from_page(
            page(Some(ErrorCode::Save), "Raised", None),
            &this_copy(),
            Utc::now(),
        )
        .unwrap();
        assert_eq!(
            (report.surface.as_str(), report.play.as_str()),
            ("script", "open")
        );
    }

    #[test]
    fn a_record_off_the_rules_is_refused_whole() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        let good = from_page(
            page(Some(ErrorCode::Save), "TypeError", None),
            &this_copy(),
            Utc::now(),
        )
        .unwrap();
        assert!(good.valid());
        let mut cases: Vec<(&str, ErrorRecord)> = Vec::new();
        let mut r = good.clone();
        r.code = Some("E-HAMLET".into());
        cases.push(("code", r));
        let mut r = good.clone();
        r.how = "logged".into();
        cases.push(("a logged error with a code", r));
        let mut r = good.clone();
        r.command = Some("Hamlet".into());
        cases.push(("command", r));
        let mut r = good.clone();
        r.step = Some("/Users/x".into());
        cases.push(("step", r));
        let mut r = good.clone();
        r.surface = "Act One".into();
        cases.push(("surface", r));
        let mut r = good.clone();
        r.provider = "MyNAS".into();
        cases.push(("provider", r));
        let mut r = good.clone();
        r.channel = "local".into();
        cases.push(("a local build's channel", r));
        let mut r = good.clone();
        r.page.as_mut().unwrap().frames[0].function = Some("Hamlet::act".into());
        cases.push(("a page frame with a name", r));
        let mut r = good.clone();
        r.native = Some(Cause {
            kind: "NotFound".into(),
            frames: vec![Frame {
                function: Some("/Users/x/Hamlet".into()),
                lineno: None,
                colno: None,
                chunk: None,
            }],
        });
        cases.push(("a native frame with a path", r));
        let mut r = good.clone();
        r.trail.push(Crumb {
            category: "command".into(),
            message: "Hamlet".into(),
            before: 1,
            times: 1,
        });
        cases.push(("a crumb off the list", r));
        let mut r = good.clone();
        r.page = None;
        cases.push(("no stack at all", r));
        let mut r = good.clone();
        r.io_kind = Some("RustError".into());
        cases.push(("a native kind as an I/O kind", r));
        for (what, r) in cases {
            assert!(!r.valid(), "{what}");
        }
        let json = serde_json::to_value(&good).unwrap();
        let mut extra = json.clone();
        extra["message"] = "Hamlet".into();
        assert!(serde_json::from_value::<ErrorRecord>(extra).is_err());
    }

    #[test]
    fn one_report_a_place_a_day_and_the_days_count_in_all() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(SEEN_FILE);
        let now = Utc::now();
        let one = from_page(
            page(Some(ErrorCode::Save), "TypeError", None),
            &this_copy(),
            now,
        )
        .unwrap();
        assert!(first_today(&file, &one, now));
        let again = from_page(
            page(Some(ErrorCode::Save), "TypeError", None),
            &this_copy(),
            now,
        )
        .unwrap();
        assert!(!first_today(&file, &again, now), "the same place again");
        assert!(
            first_today(&file, &again, now + chrono::TimeDelta::days(1)),
            "a new day"
        );
        let mut n = 1;
        for line in 2..200 {
            let mut p = page(Some(ErrorCode::Save), "TypeError", None);
            p.frames[0].lineno = line;
            let r = from_page(p, &this_copy(), now).unwrap();
            if first_today(&file, &r, now + chrono::TimeDelta::days(1)) {
                n += 1;
            }
        }
        assert_eq!(n, words().limits.per_day);
    }

    #[test]
    fn kept_reports_are_bounded_and_read_back_only_when_valid() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        let dir = tempfile::tempdir().unwrap();
        let now = Utc::now();
        for i in 0..25 {
            let mut r = from_page(
                page(Some(ErrorCode::Save), "Error", None),
                &this_copy(),
                now,
            )
            .unwrap();
            r.at = (now + chrono::TimeDelta::seconds(i)).to_rfc3339_opts(SecondsFormat::Secs, true);
            write(dir.path(), &r).unwrap();
        }
        assert_eq!(read_all(dir.path()).len(), KEPT);
        let mut bad = from_page(
            page(Some(ErrorCode::Save), "Error", None),
            &this_copy(),
            now,
        )
        .unwrap();
        bad.command = Some("Hamlet".into());
        assert!(write(dir.path(), &bad).is_err());
        assert!(!bad.recent(now));
    }

    #[test]
    fn a_provider_is_one_word_of_the_list() {
        assert_eq!(provider_word(None), "none");
        assert_eq!(provider_word(Some(&[])), "local");
        assert_eq!(provider_word(Some(&["icloud".into()])), "icloud");
        assert_eq!(
            provider_word(Some(&["dropbox".into(), "syncthing".into()])),
            "dropbox"
        );
        assert_eq!(provider_word(Some(&["mynas".into()])), "other");
        assert_eq!(provider_word(Some(&["local".into()])), "other");
    }

    #[test]
    fn an_alpha_is_told_from_a_release_and_a_beta() {
        assert!(is_alpha("1.1.3-alpha.1290"));
        assert!(!is_alpha("1.1.3-beta.1"));
        assert!(!is_alpha("1.1.3"));
    }

    /// The live proof for error reports (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8),
    /// run by hand and never by the gates. A real failure of the system is
    /// marked at its step as the vault marks one, the page shows it, and the
    /// report goes through the app's own envelope and client to
    /// reports.proscenium.ink, which forwards it to Sentry. The words the
    /// writer would have been shown name a play the report must never carry;
    /// check the event in Sentry by the printed id: its stack, its system
    /// error, its tags and its trail.
    /// `PROSCENIUM_CRASH_LIVE=<admitted version> cargo test --release
    /// live_error_report_reaches_sentry -- --ignored --nocapture`
    #[test]
    #[ignore = "sends one real error report to reports.proscenium.ink; see services/edge/README.md"]
    fn live_error_report_reaches_sentry() {
        let _serial = SERIAL.lock().unwrap_or_else(|p| p.into_inner());
        reset();
        let version = std::env::var("PROSCENIUM_CRASH_LIVE").expect("an admitted release version");
        crumb("app", "launched");
        crumb("command", "vault_list");
        set_state(PageState {
            surface: "plays".into(),
            play: "none".into(),
        });
        crumb("command", "vault_open");
        assert!(vault_read_stand_in().is_err());
        let copy = ThisCopy {
            version: &version,
            ..this_copy()
        };
        let mut shown = page(
            Some(ErrorCode::PlayOpen),
            "CommandRefused",
            Some("vault_open"),
        );
        shown.frames = vec![
            PageFrame {
                lineno: 38,
                colno: 17149,
                chunk: None,
            },
            PageFrame {
                lineno: 206,
                colno: 7235,
                chunk: None,
            },
        ];
        let record = from_page(shown, &copy, Utc::now()).expect("a report");
        assert!(record.valid(), "{record:?}");
        assert!(record.native.is_some() && record.os_error.is_some());
        let envelope = super::super::envelope::encode_error(&record).expect("an envelope");
        let text = String::from_utf8(envelope.clone()).unwrap();
        for forbidden in [
            "Operation not permitted",
            "being used by another process",
            "/Users",
            "Hamlet",
            ".fountain",
            ".rs\"",
            "\"message\":\"/",
            "\"user\"",
            "\"level\"",
        ] {
            assert!(!text.contains(forbidden), "{forbidden}");
        }
        let client = super::super::client::Client::new().expect("the allowlisted client");
        let sent = tauri::async_runtime::block_on(
            client.send_crash(envelope, std::time::Duration::from_secs(30)),
        );
        assert_eq!(sent, super::super::client::Outcome::Sent);
        println!(
            "event id: {} ({}; {} native frames, {} page frames, {} steps)",
            record.id.replace('-', ""),
            record.summary(),
            record.native.as_ref().map_or(0, |c| c.frames.len()),
            record.page.as_ref().map_or(0, |c| c.frames.len()),
            record.trail.len()
        );
    }
}
