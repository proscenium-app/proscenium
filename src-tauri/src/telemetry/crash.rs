// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Pathless stack records. Neither the panic payload nor a symbol's filename is read.
use super::events::{build_version, CrashKind};
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

pub const KEPT: usize = 20;
pub const MAX_FRAMES: usize = 64;
const MAX_FILE: u64 = 64 * 1024;
const PAGE_ERRORS_PER_LAUNCH: usize = 10;
pub const ERROR_NAMES: &[&str] = &[
    "Error",
    "TypeError",
    "RangeError",
    "SyntaxError",
    "ReferenceError",
    "EvalError",
    "URIError",
    "AggregateError",
    "InternalError",
    "UnhandledRejection",
    "PageError",
    "AbortError",
    "DataCloneError",
    "InvalidStateError",
    "NotFoundError",
    "NotAllowedError",
    "NotSupportedError",
    "SecurityError",
    "QuotaExceededError",
    "NetworkError",
    "TimeoutError",
    "InvalidCharacterError",
    "HierarchyRequestError",
    "IndexSizeError",
];
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub function: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lineno: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colno: Option<u64>,
}
/// Page IPC accepts numbers only, never a URL, filename or arbitrary function name.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageFrame {
    pub lineno: u64,
    pub colno: u64,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CrashRecord {
    pub id: String,
    pub kind: CrashKind,
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub frames: Vec<Frame>,
    /// Local time only. The envelope rounds to the UTC day.
    pub at: String,
}
struct Target {
    dir: PathBuf,
    version: String,
    os: String,
    arch: String,
}
static TARGET: Mutex<Option<Target>> = Mutex::new(None);
static PAGE_SEEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
pub(super) fn number(v: u64) -> bool {
    (1..=10_000_000).contains(&v)
}
pub(super) fn symbol_allowed(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 256
        && s.contains("::")
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_:<>, &[](){}#;!?=-".contains(&c))
}
/// A Mac's `major.minor` from 14, an iPad's from iPadOS 17, its floor, or
/// Windows' `10.0.<build>` from 19045, Windows 10 22H2
/// (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-15).
pub(super) fn os_allowed(s: &str) -> bool {
    if cfg!(windows) {
        return windows_os_allowed(s);
    }
    apple_os_allowed(s, if cfg!(target_os = "ios") { 17 } else { 14 })
}
/// `major.minor` of a Mac's or an iPad's system, from `floor`. Pure.
fn apple_os_allowed(s: &str, floor: u32) -> bool {
    let parts: Vec<_> = s.split('.').collect();
    parts.len() == 2
        && parts[0]
            .parse::<u32>()
            .is_ok_and(|n| (floor..=99).contains(&n))
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.len() <= 2
                && (p.len() == 1 || !p.starts_with('0'))
                && p.bytes().all(|c| c.is_ascii_digit())
        })
}
fn windows_os_allowed(s: &str) -> bool {
    let Some(build) = s.strip_prefix("10.0.") else {
        return false;
    };
    build.len() <= 6
        && !build.starts_with('0')
        && build.bytes().all(|c| c.is_ascii_digit())
        && build.parse::<u32>().is_ok_and(|n| n >= 19045)
}

impl CrashRecord {
    pub fn valid(&self) -> bool {
        uuid::Uuid::parse_str(&self.id).is_ok_and(|id| {
            id.get_version_num() == 4
                && id.get_variant() == uuid::Variant::RFC4122
                && id.to_string() == self.id
        }) && build_version(&self.version)
            && os_allowed(&self.os)
            && ["aarch64", "x86_64"].contains(&self.arch.as_str())
            && DateTime::parse_from_rfc3339(&self.at).is_ok()
            && match self.kind {
                CrashKind::RustPanic => self.name == "RustPanic",
                CrashKind::JsError => ERROR_NAMES.contains(&self.name.as_str()),
            }
            && !self.frames.is_empty()
            && self.frames.len() <= MAX_FRAMES
            && self.frames.iter().all(|f| {
                f.function.as_ref().map_or(true, |s| {
                    self.kind == CrashKind::RustPanic && symbol_allowed(s)
                }) && f.lineno.map_or(true, number)
                    && f.colno.map_or(true, number)
                    && (f.function.is_some() || f.lineno.is_some())
            })
    }
    pub fn recent(&self, now: DateTime<Utc>) -> bool {
        self.valid()
            && DateTime::parse_from_rfc3339(&self.at).is_ok_and(|at| {
                let age = now.signed_duration_since(at);
                age >= chrono::TimeDelta::zero() && age < super::client::OLDEST
            })
    }
}
pub fn set_target(dir: PathBuf, version: String, os: String, arch: String) {
    if let Ok(mut target) = TARGET.lock() {
        *target = Some(Target {
            dir,
            version,
            os,
            arch,
        });
    }
}
/// Whether this build names the functions on its stack truly
/// (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109). A frame is named
/// after the symbol found where it ran. A build that carries its own symbols,
/// as a Mac's does and any build with debug tables, finds the function that
/// ran. One that does not, as a Windows build without its program database,
/// finds the nearest symbol it has, which is another function's, and would
/// name the frame after that, confidently and wrongly. So the build is asked
/// once to name a private function of its own; one that cannot names no frame.
pub(super) fn names_hold() -> bool {
    #[cfg(test)]
    if let Some(hold) = NAMES_HOLD.with(std::cell::Cell::get) {
        return hold;
    }
    static HOLD: OnceLock<bool> = OnceLock::new();
    *HOLD.get_or_init(name_check)
}
#[cfg(test)]
thread_local! {
    /// What [`names_hold`] answers on this thread, in place of the build.
    pub(super) static NAMES_HOLD: std::cell::Cell<Option<bool>> =
        const { std::cell::Cell::new(None) };
}
/// Whether the frame of this very function is named after it. Private, called
/// from here alone and never inlined, so it is no symbol a build would carry
/// for another module's sake: a build that names it names its own functions.
#[inline(never)]
fn name_check() -> bool {
    let mut named = false;
    let mut seen = 0;
    backtrace::trace(|frame| {
        backtrace::resolve_frame(frame, |symbol| {
            named |= symbol
                .name()
                .is_some_and(|n| format!("{n:#}").ends_with("telemetry::crash::name_check"));
        });
        seen += 1;
        !named && seen < 32
    });
    named
}
fn native_frames() -> Vec<Frame> {
    let named = names_hold();
    let mut frames = Vec::new();
    backtrace::trace(|frame| {
        backtrace::resolve_frame(frame, |symbol| {
            if frames.len() >= MAX_FRAMES {
                return;
            }
            let function = symbol
                .name()
                .filter(|_| named)
                .map(|name| name.to_string())
                .filter(|s| symbol_allowed(s));
            // No filename(), address(), registers, memory or panic message.
            let lineno = symbol.lineno().map(u64::from).filter(|n| number(*n));
            let colno = symbol.colno().map(u64::from).filter(|n| number(*n));
            if function.is_some() || lineno.is_some() {
                frames.push(Frame {
                    function,
                    lineno,
                    colno,
                });
            }
        });
        frames.len() < MAX_FRAMES
    });
    frames
}
pub fn install_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Ok(target) = TARGET.try_lock() {
            if let Some(t) = target.as_ref() {
                let record = make_record(
                    CrashKind::RustPanic,
                    "RustPanic",
                    native_frames(),
                    &t.version,
                    &t.os,
                    &t.arch,
                    Utc::now(),
                );
                let _ = write(&t.dir, &record);
            }
        }
        previous(info);
    }));
}
pub fn make_record(
    kind: CrashKind,
    name: &str,
    frames: Vec<Frame>,
    version: &str,
    os: &str,
    arch: &str,
    at: DateTime<Utc>,
) -> CrashRecord {
    CrashRecord {
        id: uuid::Uuid::new_v4().to_string(),
        kind,
        name: name.to_string(),
        frames,
        version: version.to_string(),
        os: super::client::os_version(os),
        arch: arch.to_string(),
        at: at.to_rfc3339_opts(SecondsFormat::Secs, true),
    }
}
pub fn write_page_error(
    dir: &Path,
    name: &str,
    frames: Vec<PageFrame>,
    context: &super::client::Context,
) -> io::Result<Option<PathBuf>> {
    let name = if ERROR_NAMES.contains(&name) {
        name
    } else {
        "Error"
    };
    let frames: Vec<Frame> = frames
        .into_iter()
        .take(MAX_FRAMES)
        .filter(|f| number(f.lineno) && number(f.colno))
        .map(|f| Frame {
            function: None,
            lineno: Some(f.lineno),
            colno: Some(f.colno),
        })
        .collect();
    if frames.is_empty() {
        return Ok(None);
    }
    let key = serde_json::to_string(&(name, &frames)).map_err(io::Error::other)?;
    {
        let mut seen = PAGE_SEEN.lock().unwrap_or_else(|p| p.into_inner());
        let seen = seen.get_or_insert_with(HashSet::new);
        if seen.contains(&key) || seen.len() >= PAGE_ERRORS_PER_LAUNCH {
            return Ok(None);
        }
        seen.insert(key);
    }
    write(
        dir,
        &make_record(
            CrashKind::JsError,
            name,
            frames,
            &context.app_version,
            &context.os_version,
            context.arch,
            Utc::now(),
        ),
    )
    .map(Some)
}
pub fn write(dir: &Path, record: &CrashRecord) -> io::Result<PathBuf> {
    if !record.valid() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid stack record",
        ));
    }
    fs::create_dir_all(dir)?;
    let path = dir.join(format!("{}-{}.json", record.at.replace(':', ""), record.id));
    // A panic may interrupt this write. A torn record is skipped on the next launch.
    fs::write(&path, serde_json::to_vec(record).map_err(io::Error::other)?)?;
    let files = files(dir);
    for old in files.iter().take(files.len().saturating_sub(KEPT)) {
        let _ = fs::remove_file(old);
    }
    Ok(path)
}
fn files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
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
pub fn read_all(dir: &Path) -> Vec<(PathBuf, CrashRecord)> {
    files(dir)
        .into_iter()
        .rev()
        .take(KEPT)
        .filter_map(|path| {
            if fs::metadata(&path).ok()?.len() > MAX_FILE {
                return None;
            }
            use std::io::Read;
            let mut bytes = Vec::new();
            fs::File::open(&path)
                .ok()?
                .take(MAX_FILE + 1)
                .read_to_end(&mut bytes)
                .ok()?;
            if bytes.len() as u64 > MAX_FILE {
                return None;
            }
            let record: CrashRecord = serde_json::from_slice(&bytes).ok()?;
            record.valid().then_some((path, record))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Mac's from macOS 14 and an iPad's from iPadOS 17, its floor, each its
    /// major and minor alone, as the reports service takes them
    /// (docs/engineering/services-and-feedback.md#SERV-282).
    #[test]
    fn an_apple_systems_version_is_its_major_and_minor_from_its_floor() {
        for (version, mac, ipad) in [
            ("14.0", true, false),
            ("16.7", true, false),
            ("17.0", true, true),
            ("26.5", true, true),
            ("26.5.1", false, false),
            ("26", false, false),
            ("13.6", false, false),
            ("026.5", false, false),
            ("10.0.26100", false, false),
        ] {
            assert_eq!(apple_os_allowed(version, 14), mac, "a Mac's {version}");
            assert_eq!(apple_os_allowed(version, 17), ipad, "an iPad's {version}");
        }
    }

    pub(super) fn sample(at: DateTime<Utc>) -> CrashRecord {
        make_record(
            CrashKind::RustPanic,
            "RustPanic",
            vec![Frame {
                function: Some("proscenium_lib::vault::save".into()),
                lineno: Some(120),
                colno: None,
            }],
            "1.0.0",
            crate::telemetry::example::SENT,
            "aarch64",
            at,
        )
    }
    #[test]
    fn the_panic_hook_keeps_stack_symbols_without_message_or_paths() {
        let dir = tempfile::tempdir().unwrap();
        set_target(
            dir.path().to_owned(),
            "1.0.0".into(),
            crate::telemetry::example::SENT.into(),
            "aarch64".into(),
        );
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(|_| {}));
        install_hook();
        let outcome = std::panic::catch_unwind(|| {
            panic!("could not write /Users/synthetic/Plays/Secret.fountain")
        });
        let _ = std::panic::take_hook();
        std::panic::set_hook(previous);
        *TARGET.lock().unwrap() = None;
        assert!(outcome.is_err());
        let records = read_all(dir.path());
        // A build that cannot name its frames, and has no line tables, has
        // no usable stack, and a crash without one is not kept.
        assert!(!names_hold() || !records.is_empty());
        for (_, record) in &records {
            panic_record_is_pathless(record);
        }
        if names_hold() {
            assert!(records[0].1.frames.iter().any(|f| f
                .function
                .as_ref()
                .is_some_and(|s| s.contains("the_panic_hook"))));
        } else {
            assert!(records
                .iter()
                .all(|(_, r)| r.frames.iter().all(|f| f.function.is_none())));
        }
    }
    fn panic_record_is_pathless(record: &CrashRecord) {
        let raw = serde_json::to_string(record).unwrap();
        for forbidden in [
            "could not write",
            "/Users",
            "synthetic",
            "Secret",
            ".fountain",
            ".rs",
            "\"filename\"",
            "\"abs_path\"",
            "\"message\"",
        ] {
            assert!(!raw.contains(forbidden), "{forbidden}");
        }
    }
    /// A Mac build carries its own symbols, debug tables or none: were the
    /// check to fail there, every Mac report would lose its names unseen.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_mac_build_names_its_own_functions() {
        assert!(name_check());
    }
    #[test]
    fn a_build_that_cannot_name_its_own_functions_names_no_frame() {
        NAMES_HOLD.with(|h| h.set(Some(false)));
        let frames = native_frames();
        NAMES_HOLD.with(|h| h.set(None));
        assert!(frames.iter().all(|f| f.function.is_none()), "{frames:?}");
        if names_hold() {
            assert!(native_frames().iter().any(|f| f.function.is_some()));
        }
    }
    #[test]
    fn local_files_are_bounded_and_revalidated_before_any_payload() {
        let dir = tempfile::tempdir().unwrap();
        let now = Utc::now();
        for i in 0..25 {
            write(dir.path(), &sample(now + chrono::TimeDelta::seconds(i))).unwrap();
        }
        assert_eq!(read_all(dir.path()).len(), KEPT);
        let mut bad = sample(now);
        bad.frames[0].function = Some("/Users/synthetic/Secret".into());
        assert!(write(dir.path(), &bad).is_err());
        let mut json = serde_json::to_value(sample(now)).unwrap();
        json["message"] = "Secret".into();
        fs::write(
            dir.path().join("zz-invalid.json"),
            serde_json::to_vec(&json).unwrap(),
        )
        .unwrap();
        assert!(!read_all(dir.path())
            .iter()
            .any(|(p, _)| p.ends_with("zz-invalid.json")));
        assert!(!sample(now - chrono::TimeDelta::days(8)).recent(now));
        assert!(!sample(now + chrono::TimeDelta::days(1)).recent(now));
        assert!(sample(now).recent(now));
    }
    /// The live proof for crash reports (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D4), run by
    /// hand and never by the gates. A real panic goes through the app's own
    /// hook, is encoded as its SDK envelope and sent to reports.proscenium.ink,
    /// which forwards it to Sentry. The panic message names a play the report
    /// must never carry; check the event in Sentry by the printed id.
    /// `PROSCENIUM_CRASH_LIVE=<admitted version> cargo test --release
    /// live_crash_report_reaches_sentry -- --ignored --nocapture`
    #[test]
    #[ignore = "sends one real crash report to reports.proscenium.ink; see services/edge/README.md"]
    fn live_crash_report_reaches_sentry() {
        let version = std::env::var("PROSCENIUM_CRASH_LIVE").expect("an admitted release version");
        let dir = tempfile::tempdir().unwrap();
        set_target(
            dir.path().to_owned(),
            version,
            "26.6".into(),
            std::env::consts::ARCH.into(),
        );
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(|_| {}));
        install_hook();
        let outcome = std::panic::catch_unwind(|| {
            panic!("could not write /Users/synthetic/Plays/Live Proof.fountain")
        });
        let _ = std::panic::take_hook();
        std::panic::set_hook(previous);
        *TARGET.lock().unwrap() = None;
        assert!(outcome.is_err());
        let (_, record) = read_all(dir.path())
            .into_iter()
            .next()
            .expect("the hook wrote a record");
        let envelope = super::super::envelope::encode(&record).expect("an envelope");
        let text = String::from_utf8(envelope.clone()).unwrap();
        for forbidden in [
            "could not write",
            "/Users",
            "synthetic",
            "Live Proof",
            ".fountain",
            ".rs\"",
            "\"message\"",
            "\"user\"",
        ] {
            assert!(!text.contains(forbidden), "{forbidden}");
        }
        let client = super::super::client::Client::new().expect("the allowlisted client");
        let sent = tauri::async_runtime::block_on(
            client.send_crash(envelope, std::time::Duration::from_secs(30)),
        );
        assert_eq!(sent, super::super::client::Outcome::Sent);
        println!(
            "event id: {} ({} frames)",
            record.id.replace('-', ""),
            record.frames.len()
        );
    }
    #[test]
    fn frames_have_no_place_for_text_from_the_page() {
        assert!(
            serde_json::from_str::<PageFrame>(r#"{"lineno":1,"colno":2,"function":"Secret"}"#)
                .is_err()
        );
        let mut r = sample(Utc::now());
        r.kind = CrashKind::JsError;
        r.name = "TypeError".into();
        assert!(!r.valid());
        r.frames[0].function = None;
        assert!(r.valid());
        r.name = "Ophelia".into();
        assert!(!r.valid());
        r.name = "Error".into();
        r.frames.clear();
        assert!(!r.valid());
    }
    /// A beta's crash says its whole version, which the service counts apart
    /// (docs/engineering/services-and-feedback.md#SERV-272); a version of no build's form is refused.
    #[test]
    fn a_record_carries_the_builds_whole_version() {
        let now = Utc::now();
        for version in ["1.0.1-beta.2", "1.0.1-alpha.57", "1.0.1"] {
            let mut r = sample(now);
            r.version = version.into();
            assert!(r.valid(), "{version}");
            let envelope = super::super::envelope::encode(&r).unwrap();
            let event: serde_json::Value =
                serde_json::from_str(String::from_utf8(envelope).unwrap().lines().nth(2).unwrap())
                    .unwrap();
            assert_eq!(event["release"], version);
        }
        for version in ["1.0.1-rc.1", "1.0", "/Users/synthetic/1.0.1"] {
            let mut r = sample(now);
            r.version = version.into();
            assert!(!r.valid(), "{version}");
        }
    }
}
