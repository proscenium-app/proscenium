// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The native self-test (docs/engineering/release-engineering.md#REL-D4): smoke's checks, run inside
//! this app's own WKWebView, on the real Rust vault, on every Mac CI has.
//!
//! `bun run smoke` proves the shipped bundle in headless Chromium. The app is
//! WebKit, and before this nothing had ever run it below macOS 26.6 or on an
//! Intel Mac: every claim about an older Mac was a feature table. Launched with
//! `PROSCENIUM_SELFTEST=<report.json>`, a `selftest` build:
//!
//!  1. points the whole app at an empty temporary home and "picks" a fresh copy
//!     of sample-vault/ as its Plays folder — the real vault, watcher and
//!     settings code, on data nobody minds losing;
//!  2. runs scripts/smoke-checks.mjs in the page through the harness
//!     (scripts/selftest/harness.mjs), which asks this module for native key and
//!     mouse events, so input arrives through the menu bar and WebKit exactly as
//!     a writer's does;
//!  3. runs every check once, in the light scheme, capturing the window after
//!     each; at every surface a check audits, the window is switched to dark,
//!     audited, held and captured again, and switched back; then the acts
//!     whose checks mean something else from a dark launch run once more,
//!     the window dark from its first frame;
//!  4. writes the report and exits non-zero on any failure, or when the
//!     watchdog fires because the page never got far enough to say.
//!
//! **Unreachable in a shipped build.** The module, its commands, the
//! environment variable and the harness exist only with the Cargo feature;
//! `scripts/check-bundle.mjs --release` fails a binary that contains the word.
//! A self-test app is also a different app — its own bundle id, and a
//! non-persistent webview (scripts/build-app.mjs) — so a run on a writer's Mac
//! cannot touch their preferences, their WebKit storage or their plays.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::plugin::{Builder as PluginBuilder, TauriPlugin};
use tauri::{Runtime, Theme, WebviewWindow};

/// sample-vault/, embedded at build time (build.rs).
const VAULT: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/selftest_vault.rs"));

/// sample-outside/, the files a check opens from outside the Plays folder: laid
/// beside each launch's Plays folder as the in-memory vault has them, in "/dev".
const OUTSIDE: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/selftest_outside.rs"));

/// scripts/selftest/harness.mjs, bundled by scripts/build-app.mjs --selftest.
const HARNESS: &str = include_str!(env!("PROSCENIUM_SELFTEST_HARNESS"));

/// Behaviour once, the look in both schemes, as smoke has it
/// (docs/app/preferences-and-help/accessibility.md#A11Y-16). The light pass
/// runs every act, and audits each surface again in dark, in place
/// (`selftest_scheme`). The dark pass runs only the acts that must start
/// dark (`Run::dark_acts`), and is no pass at all when the run has none.
const PASSES: [(&str, Theme); 2] = [("light", Theme::Light), ("dark", Theme::Dark)];

/// How long an act may go without reporting back: long enough for the slowest
/// act on a loaded runner, short enough that a page that never loads fails in
/// minutes rather than at the job's timeout, however many acts a pass runs.
const DEFAULT_TIMEOUT_SECS: u64 = 300;

struct Run {
    report: PathBuf,
    shots: PathBuf,
    /// Where each launch's Plays folder and the files beside it are laid out:
    /// the scratch folder, or under the App Sandbox a folder of the driver's
    /// outside the container, which only a grant opens (selftest_sandbox.rs).
    root: PathBuf,
    /// This process's own temporary folder, which holds `home`.
    scratch: PathBuf,
    home: PathBuf,
    /// What the sandbox did, when there is one.
    sandbox: crate::selftest_sandbox::Facts,
    brk: Option<String>,
    /// Only the checks whose names contain this (`selftest.mjs --only`).
    only: Option<String>,
    /// The features a narrowed run keeps (`selftest.mjs --features`, the
    /// pipeline's plan), for the report: the acts below are what it chose.
    features: Option<String>,
    /// The acts the light pass runs, in order (scripts/smoke-checks.mjs ACTS,
    /// `selftest.mjs --acts`): one per page load, each from a fresh first launch.
    acts: Vec<String>,
    /// Those of them that run again from a dark launch (an act's `darkLaunch`
    /// in scripts/smoke-checks.mjs): the dark pass, in the same order.
    dark_acts: Vec<String>,
    /// Whether an act with a failing check runs once more from its start.
    retry: bool,
    /// Surfaces whose tree a commit declared changed (`ARIA:` trailers): their
    /// WebKit trees are recorded on first read, not held.
    aria: Vec<String>,
    started: Instant,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    pass: usize,
    /// Finished passes.
    results: Vec<Value>,
    /// The running pass's checks, kept as they land: a run the watchdog ends
    /// still reports what failed before it hung.
    checks: Vec<Value>,
    /// Set when a check reloaded the page mid-pass: where the next page's
    /// harness resumes, and the console errors and advice the old page saw.
    resume_at: usize,
    carried_console: Vec<Value>,
    carried_advisories: serde_json::Map<String, Value>,
    finished: bool,
    /// The act running, by its place in `Run::acts`, and which try of it (0 is the first).
    act: usize,
    retried: bool,
    /// Fresh first launches so far: each gets a vault of its own.
    resets: usize,
    /// When the running act began (none: the run's start), for the watchdog.
    act_began: Option<Instant>,
}

pub use crate::selftest_sandbox::{grant, write_outside};

static RUN: OnceLock<Run> = OnceLock::new();

/// Where the app's own data resolved (`app_config_dir`), for the report: inside
/// the container under the App Sandbox (docs/app/keeping-work/storage-and-file-format.md#STOR-142).
static APP_DATA: OnceLock<PathBuf> = OnceLock::new();

/// The test window's number, for captures made off the main thread.
static WINDOW_NUMBER: OnceLock<isize> = OnceLock::new();

/// What WebKit was told so the page keeps running and drawing behind a locked
/// screen (native::keep_drawing), as the report records it.
static DRAWING: OnceLock<Value> = OnceLock::new();

/// Whether the test window stood in as key behind a locked screen
/// (native::claim_key_status), as the report records it.
static KEY_STATUS: OnceLock<&'static str> = OnceLock::new();

impl Run {
    /// The acts a pass runs: every act in light, the dark-launch acts in dark.
    fn acts_of(&self, pass: usize) -> &[String] {
        if pass == 0 {
            &self.acts
        } else {
            &self.dark_acts
        }
    }

    /// How many passes this run makes: the dark one only when an act asks for it.
    fn passes(&self) -> usize {
        if self.dark_acts.is_empty() {
            1
        } else {
            PASSES.len()
        }
    }
}

fn run() -> Result<&'static Run, String> {
    RUN.get()
        .ok_or_else(|| "no self-test is running".to_string())
}

fn say(line: &str) {
    let ms = RUN
        .get()
        .map(|r| r.started.elapsed().as_millis())
        .unwrap_or(0);
    println!("[selftest {:>6}ms] {line}", ms);
}

/// The plugin that carries the harness into every page load. Commands are app
/// commands (lib.rs), because a plugin's commands need an ACL grant and this
/// must never have one.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let builder = PluginBuilder::new("selftest");
    if begin_proof() {
        return proof_plugin(builder);
    }
    if begin_reopen() {
        return behind_the_lock(builder.js_init_script(REOPEN_SCRIPT))
            .setup(|_app, _api| {
                reopen_watchdog();
                Ok(())
            })
            .build();
    }
    if !begin() {
        return builder.build();
    }
    let builder = builder.js_init_script(HARNESS).setup(|app, _api| {
        use tauri::Manager;
        if let Ok(dir) = app.path().app_config_dir() {
            let _ = APP_DATA.set(dir);
        }
        start_watchdog();
        native::report_synthesized_buttons();
        Ok(())
    });
    behind_the_lock(builder).build()
}

/// What every self-test launch needs behind the build host's locked screen:
/// a page that keeps drawing and running its timers, and a window that stands
/// in as key, the light scheme first.
fn behind_the_lock<R: Runtime>(builder: PluginBuilder<R>) -> PluginBuilder<R> {
    builder
        // Before the page runs a line: a check that starts while the screen is
        // locked must already be drawing.
        .on_webview_ready(|webview| {
            if webview.label() == "main" {
                let _ = webview.with_webview(|platform| {
                    let applied = native::keep_drawing(platform.inner());
                    say(&format!("drawing behind a locked screen: {applied}"));
                    let _ = DRAWING.set(applied);
                });
            }
        })
        // The config window is created after plugins set up, so it is met here.
        .on_window_ready(|window| {
            if window.label() == "main" {
                if let Ok(ns_window) = window.ns_window() {
                    let _ = WINDOW_NUMBER.set(native::window_number(ns_window));
                    if native::claim_key_status(ns_window) {
                        say("the screen is locked: the test window stands in as key");
                        let _ = KEY_STATUS.set("claimed behind a locked screen");
                    }
                }
                let _ = window.set_theme(Some(PASSES[0].1));
                // Input goes to the key window, so the test window must be it.
                let _ = window.set_focus();
            }
        })
}

// --- the update proof ---------------------------------------------------------

/// scripts/update-proof/drive.js: what the proof does in the page.
const PROOF_DRIVE: &str = include_str!("../../scripts/update-proof/drive.js");

/// A run of the update proof: a self-test build of the version being updated
/// from, started with `PROSCENIUM_UPDATE_PROOF=<log>` by the build host's proof
/// script, which checks what the copy comes back as once the update is done. Unlike a self-test, its updater asks the real
/// update service, which is the point, and the home it runs in is the one it
/// was given, with the scratch play the script put there. An update-proof
/// build may be given a stand-in of the service instead
/// (`PROSCENIUM_UPDATE_PROOF_ORIGIN`, telemetry/allowlist.rs `proof`), which
/// it then asks alone.
struct Proof {
    log: PathBuf,
    line: String,
    started: Instant,
    /// The stand-in's origin, when the proof asks one rather than the real service.
    #[cfg(feature = "update-proof")]
    origin: Option<reqwest::Url>,
}

static PROOF: OnceLock<Proof> = OnceLock::new();

/// Whether this process is the update proof, whose updater asks the real service.
/// A store build has no updater to ask (docs/engineering/release-engineering.md#REL-56).
#[cfg_attr(not(feature = "updater"), allow(dead_code))]
pub fn proving_update() -> bool {
    PROOF.get().is_some()
}

/// The stand-in an update proof asks, given at launch; none, for the real service.
#[cfg(feature = "update-proof")]
pub fn proof_origin() -> Option<&'static reqwest::Url> {
    PROOF.get().and_then(|proof| proof.origin.as_ref())
}

fn begin_proof() -> bool {
    let Some(log) = std::env::var_os("PROSCENIUM_UPDATE_PROOF").map(PathBuf::from) else {
        return false;
    };
    let line = std::env::var("PROSCENIUM_UPDATE_PROOF_LINE").unwrap_or_default();
    if line.is_empty()
        || !line
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == ' ')
    {
        eprintln!("[update-proof] PROSCENIUM_UPDATE_PROOF_LINE must be letters, digits, spaces and hyphens");
        std::process::exit(2);
    }
    // A stand-in's origin, or nothing: one that is not a loopback address and
    // a port ends the run rather than be ignored, since the proof would then
    // ask the real service.
    #[cfg(feature = "update-proof")]
    let origin = {
        use crate::telemetry::allowlist::proof;
        match std::env::var(proof::ORIGIN_VAR) {
            Ok(given) if !given.is_empty() => match proof::loopback_origin(&given) {
                Some(origin) => Some(origin),
                None => {
                    eprintln!(
                        "[update-proof] {} must be {}",
                        proof::ORIGIN_VAR,
                        proof::SHAPE
                    );
                    std::process::exit(2);
                }
            },
            _ => None,
        }
    };
    let _ = PROOF.set(Proof {
        log,
        line,
        started: Instant::now(),
        #[cfg(feature = "update-proof")]
        origin,
    });
    proof_say(&format!(
        "v{} {} · macOS {} · HOME {}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::ARCH,
        macos_version(),
        std::env::var("HOME").unwrap_or_default()
    ));
    true
}

/// The app's configuration, for a proof that asks a stand-in: the updater's one
/// address is the stand-in's (telemetry/allowlist.rs `proof::point_updater`),
/// and nothing else changes, the key an update is verified with least of all,
/// so the stand-in serves the release's own signed archive. Called before the
/// app is built, since the plugin reads its configuration once, as it starts.
#[cfg(feature = "update-proof")]
pub fn proof_context<R: Runtime>(mut context: tauri::Context<R>) -> tauri::Context<R> {
    let Some(origin) = proof_origin() else {
        return context;
    };
    match context
        .config_mut()
        .plugins
        .0
        .get_mut("updater")
        .and_then(Value::as_object_mut)
    {
        Some(updater) => {
            let endpoint = crate::telemetry::allowlist::proof::point_updater(updater, origin);
            proof_say(&format!(
                "the updater asks a stand-in of the service: {endpoint}"
            ));
        }
        None => {
            proof_say("FAILED: this build has no updater configuration to point at the stand-in");
            std::process::exit(2);
        }
    }
    context
}

/// One line of the proof's log, which the script reads after this process is gone.
fn proof_say(line: &str) {
    use std::io::Write as _;
    let Some(proof) = PROOF.get() else { return };
    let line = format!("[{:>7}ms] {line}\n", proof.started.elapsed().as_millis());
    print!("[update-proof] {line}");
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&proof.log)
    {
        let _ = f.write_all(line.as_bytes());
    }
}

/// The proof's page runs drive.js, drawing and taking keys behind the locked
/// screen as a self-test's page does.
fn proof_plugin<R: Runtime>(builder: PluginBuilder<R>) -> TauriPlugin<R> {
    builder
        .js_init_script(PROOF_DRIVE)
        .on_webview_ready(|webview| {
            if webview.label() == "main" {
                let _ = webview.with_webview(|platform| {
                    let applied = native::keep_drawing(platform.inner());
                    proof_say(&format!("drawing behind a locked screen: {applied}"));
                });
            }
        })
        .on_window_ready(|window| {
            if window.label() == "main" {
                if let Ok(ns_window) = window.ns_window() {
                    if native::claim_key_status(ns_window) {
                        proof_say("the screen is locked: the window stands in as key");
                    }
                }
                let _ = window.set_focus();
            }
        })
        .build()
}

/// What the proof's page needs: the line to type.
#[tauri::command]
pub fn selftest_proof_context() -> Result<Value, String> {
    let proof = PROOF.get().ok_or("no update proof is running")?;
    Ok(json!({ "line": proof.line }))
}

/// A line from the proof's page, into its log.
#[tauri::command]
pub fn selftest_proof_log(line: String) -> Result<(), String> {
    PROOF.get().ok_or("no update proof is running")?;
    proof_say(&line);
    Ok(())
}

/// The relaunch proof, under the App Sandbox: a second process, given the
/// home a first one left (`PROSCENIUM_SELFTEST_REOPEN`), reopens the Plays
/// folder that first launch picked with nothing but the security-scoped
/// bookmark it stored (docs/app/keeping-work/storage-and-file-format.md#STOR-D12).
/// The folder panel's grant ended with that process: before anything
/// resolves, the folder must be refused, and once the page has asked the app
/// to reopen its last folder, as every launch does, it must be listed.
struct Reopen {
    report: PathBuf,
    /// The Plays folder settings.json remembers.
    last: Option<String>,
    /// Whether a bookmark is stored beside it.
    bookmark: bool,
    /// What listing the folder said before anything resolved the bookmark.
    before: Option<String>,
    started: Instant,
}

static REOPEN: OnceLock<Reopen> = OnceLock::new();

/// In the page: ask what every launch asks, wait until the app is no longer
/// on its first screens, and hand both to `selftest_reopened`.
const REOPEN_SCRIPT: &str = r#"
(() => {
  if (window.top !== window) return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const log = (line) => invoke("selftest_log", { line }).catch(() => {});
  const settle = async () => {
    for (let i = 0; i < 100 && !window.__TAURI_INTERNALS__; i++) await new Promise((r) => setTimeout(r, 100));
    log("the relaunched page asks for its last Plays folder");
    let grant = null, error = null;
    try { grant = await invoke("vault_reopen_last"); } catch (e) { error = String(e); }
    log(`it answered ${grant ? grant.path : `nothing (${error})`}`);
    // The Welcome screen asks where plays live: a launch that reopened its
    // folder never shows it once the launch screen has gone.
    let text = "";
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 100));
      text = document.body ? document.body.innerText : "";
      if (text && !document.querySelector("[aria-busy='true']") && i > 20) break;
    }
    await invoke("selftest_reopened", { result: { grant, error, welcome: /Where should your plays live/.test(text), text: text.slice(0, 2000) } });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", settle, { once: true });
  else settle();
})();
"#;

fn begin_reopen() -> bool {
    let Some(home) = std::env::var_os("PROSCENIUM_SELFTEST_REOPEN").map(PathBuf::from) else {
        return false;
    };
    reopen_no_windows();
    let Some(report) = std::env::var_os("PROSCENIUM_SELFTEST").map(PathBuf::from) else {
        eprintln!("[selftest] PROSCENIUM_SELFTEST names no report for the relaunch proof");
        std::process::exit(2);
    };
    if let Err(e) = crate::selftest_sandbox::consume_launch_grants() {
        eprintln!("[selftest] the driver's grants did not take: {e}");
        std::process::exit(2);
    }
    // settings.json as the first launch left it, read before the app reads it.
    let settings = std::fs::read_dir(home.join("Library/Application Support"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path().join("settings.json"))
        .find(|p| p.is_file())
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .unwrap_or(Value::Null);
    let last = settings["lastVault"].as_str().map(str::to_string);
    let before = last.as_ref().map(|p| match std::fs::read_dir(p) {
        Ok(_) => "listed".to_string(),
        Err(e) => e.to_string(),
    });
    std::env::set_var("HOME", &home);
    let _ = REOPEN.set(Reopen {
        report,
        bookmark: settings["lastVaultBookmark"].as_str().is_some(),
        last,
        before,
        started: Instant::now(),
    });
    say("the relaunch proof: reopening the Plays folder the last launch picked");
    true
}

/// A relaunch whose page never answers is a failure with a report, not a
/// process killed in silence.
fn reopen_watchdog() {
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(120));
        let _ = selftest_reopened(json!({ "silent": true }));
    });
}

/// The page's answer in the relaunch proof: the report, and the end of it.
#[tauri::command]
pub fn selftest_reopened(result: Value) -> Result<(), String> {
    let reopen = REOPEN.get().ok_or("no relaunch proof is running")?;
    let after = reopen.last.as_ref().map(|p| match std::fs::read_dir(p) {
        Ok(entries) => {
            let mut names: Vec<String> = entries
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            json!({ "listed": names })
        }
        Err(e) => json!({ "error": e.to_string() }),
    });
    let reopened = result["grant"]["path"].as_str();
    let same = match (reopened, reopen.last.as_deref()) {
        (Some(a), Some(b)) => {
            crate::long_path::canonical(Path::new(a)).ok()
                == crate::long_path::canonical(Path::new(b)).ok()
        }
        _ => false,
    };
    let mut failures = Vec::new();
    if result["silent"] == true {
        failures.push("the relaunched page never answered, two minutes in".to_string());
    }
    if reopen.last.is_none() {
        failures.push("the first launch remembered no Plays folder".to_string());
    }
    if !reopen.bookmark {
        failures.push("the first launch stored no bookmark beside its Plays folder".to_string());
    }
    if !reopen
        .before
        .as_deref()
        .is_some_and(|b| b.contains("not permitted"))
    {
        failures.push(format!(
            "before its bookmark resolved, the Plays folder said {:?}, not that it was refused: nothing here proves the bookmark",
            reopen.before
        ));
    }
    if !same {
        failures.push(format!(
            "the launch reopened {reopened:?}, not the Plays folder {:?} ({})",
            reopen.last,
            result["error"].as_str().unwrap_or("no error")
        ));
    }
    if !after.as_ref().is_some_and(|a| a.get("listed").is_some()) {
        failures.push(format!(
            "after it reopened, the Plays folder said {after:?}"
        ));
    }
    if result["welcome"] == true {
        failures.push("the relaunch showed the Welcome screen, asking for a folder again".into());
    }
    let ok = failures.is_empty();
    let report = json!({
        "ok": ok,
        "failures": failures,
        "lastVault": reopen.last,
        "bookmark": reopen.bookmark,
        "before": reopen.before,
        "after": after,
        "page": result,
        "sandbox": crate::selftest_sandbox::report(
            &crate::selftest_sandbox::Facts { container_home: None, refused: None },
            None,
            crate::scope::cloud_root(),
        ),
        "durationMs": reopen.started.elapsed().as_millis() as u64,
    });
    std::fs::write(
        &reopen.report,
        serde_json::to_string_pretty(&report).unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;
    say(if ok {
        "the relaunch proof: the bookmark reopened the Plays folder"
    } else {
        "the relaunch proof failed"
    });
    for f in &failures {
        say(&format!("  {f}"));
    }
    std::process::exit(if ok { 0 } else { 1 })
}

/// A test build reopens no window an earlier launch left, and so never asks
/// whether to. After a launch of the build crashes, AppKit asks it in a modal
/// alert as the next launch finishes launching, before the app makes its
/// window; behind the build host's locked screen no one answers, and every
/// later launch of the build waited there with no window and no report
/// (2026-12-04). Written in the test build's own defaults, which AppKit reads
/// when it finishes launching, after this.
fn reopen_no_windows() {
    use objc2_foundation::{NSString, NSUserDefaults};
    NSUserDefaults::standardUserDefaults()
        .setBool_forKey(true, &NSString::from_str("ApplePersistenceIgnoreState"));
}

/// Read the environment and prepare the run, before anything resolves a path.
fn begin() -> bool {
    let Some(report) = std::env::var_os("PROSCENIUM_SELFTEST").map(PathBuf::from) else {
        return false;
    };
    reopen_no_windows();
    let report = if report.is_absolute() {
        report
    } else {
        std::env::current_dir()
            .map(|d| d.join(&report))
            .unwrap_or(report)
    };
    // Under the App Sandbox, the run's evidence folder and the expected trees
    // are the driver's to grant, before anything is read or written there.
    if let Err(e) = crate::selftest_sandbox::consume_launch_grants() {
        eprintln!("[selftest] the driver's grants did not take: {e}");
        std::process::exit(2);
    }
    let shots = report.parent().map(Path::to_path_buf).unwrap_or_default();
    let _ = std::fs::create_dir_all(&shots);

    // Inside the container when sandboxed: the sandbox points TMPDIR there.
    let scratch = std::env::temp_dir().join(format!("proscenium-selftest-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&scratch);
    let home = scratch.join("home");
    if let Err(e) = std::fs::create_dir_all(&home) {
        eprintln!("[selftest] cannot create {}: {e}", home.display());
        std::process::exit(2);
    }
    let root = match std::env::var_os("PROSCENIUM_SELFTEST_WORLD") {
        Some(world) if crate::selftest_sandbox::sandboxed() => PathBuf::from(world),
        _ if crate::selftest_sandbox::sandboxed() => {
            eprintln!("[selftest] sandboxed, and PROSCENIUM_SELFTEST_WORLD names no folder outside the container: scripts/selftest.mjs names it");
            std::process::exit(2);
        }
        _ => scratch.clone(),
    };
    let sandbox = crate::selftest_sandbox::Facts {
        container_home: crate::selftest_sandbox::sandboxed()
            .then(|| std::env::var_os("HOME").map(PathBuf::from))
            .flatten(),
        refused: crate::selftest_sandbox::try_refused(&root),
    };
    // Every per-user directory the app resolves — settings, the play stores,
    // the debug log, Documents — now lives under an empty home: inside the
    // container still, when sandboxed. This runs before the Tauri builder
    // exists, while the process has one thread.
    std::env::set_var("HOME", &home);

    let brk = std::env::var("PROSCENIUM_SELFTEST_BREAK")
        .ok()
        .filter(|b| !b.is_empty());
    let only = std::env::var("PROSCENIUM_SELFTEST_ONLY")
        .ok()
        .filter(|o| !o.is_empty());
    let features = std::env::var("PROSCENIUM_SELFTEST_FEATURES")
        .ok()
        .filter(|f| !f.is_empty());
    // The acts, as JSON: names hold spaces, never a list separator.
    let acts: Vec<String> = std::env::var("PROSCENIUM_SELFTEST_ACTS")
        .ok()
        .and_then(|a| serde_json::from_str(&a).ok())
        .unwrap_or_default();
    if acts.is_empty() {
        eprintln!(
            "[selftest] PROSCENIUM_SELFTEST_ACTS names no act: scripts/selftest.mjs names them"
        );
        std::process::exit(2);
    }
    // Those of them that run again from a dark launch, in the acts' own order.
    let dark: Vec<String> = std::env::var("PROSCENIUM_SELFTEST_DARK_ACTS")
        .ok()
        .and_then(|a| serde_json::from_str(&a).ok())
        .unwrap_or_default();
    let dark_acts: Vec<String> = acts.iter().filter(|a| dark.contains(a)).cloned().collect();
    let retry = std::env::var("PROSCENIUM_SELFTEST_RETRY").map_or(true, |r| r != "0");
    let aria: Vec<String> = std::env::var("PROSCENIUM_SELFTEST_ARIA_DECLARED")
        .ok()
        .and_then(|a| serde_json::from_str(&a).ok())
        .unwrap_or_default();
    let run = RUN.get_or_init(|| Run {
        report,
        shots,
        root,
        scratch,
        home,
        sandbox,
        brk,
        only,
        features,
        acts,
        dark_acts,
        retry,
        aria,
        started: Instant::now(),
        state: Mutex::new(State::default()),
    });
    if let Err(e) = lay_world(run, &plays_dir(run, 0)) {
        eprintln!("[selftest] cannot copy the sample vault: {e}");
        std::process::exit(2);
    }
    say(&format!(
        "v{} {} {}translated · macOS {} · report {}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::ARCH,
        if is_translated() { "" } else { "not " },
        macos_version(),
        run.report.display()
    ));
    true
}

fn start_watchdog() {
    let timeout = std::env::var("PROSCENIUM_SELFTEST_TIMEOUT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_TIMEOUT_SECS);
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(5));
        let Ok(run) = run() else { return };
        let (quiet, pass, act) = {
            let state = run.state.lock().unwrap_or_else(|p| p.into_inner());
            if state.finished {
                return;
            }
            (
                state.act_began.unwrap_or(run.started).elapsed(),
                state.pass,
                state.act,
            )
        };
        if quiet < Duration::from_secs(timeout) {
            continue;
        }
        // The window only, never the whole screen: on a desktop the screen is
        // someone's other work.
        if let Some(number) = WINDOW_NUMBER.get() {
            crate::selftest_sandbox::capture(*number, &run.shots.join("timeout.window.png"));
        }
        finish(Some(format!(
            "timed out: the act {} reported nothing for {timeout}s in the {} pass — the page never reported back",
            run.acts_of(pass).get(act).map(String::as_str).unwrap_or("?"),
            PASSES.get(pass).map(|p| p.0).unwrap_or("last")
        )));
    });
}

/// Each fresh first launch (a pass, an act, an act's second try) gets its own
/// copy of the vault, so a watcher still holding the last one never sees this
/// one's files move. It sits in a folder called `dev` with sample-outside/'s
/// folders beside it, as the in-memory vault's Plays folder sits in "/dev"
/// (selftest_fixture.rs reads one for the other).
fn plays_dir(run: &Run, launch: usize) -> PathBuf {
    run.root
        .join(launch.to_string())
        .join("dev")
        .join(format!("plays-{launch}"))
}

/// A fresh first launch, as smoke's fresh browser context is: no settings, no
/// play stores, no remembered Plays folder, no local storage, and an untouched
/// copy of the vault; then the page loads again.
fn fresh_launch(run: &Run, window: &WebviewWindow, launch: usize) -> Result<(), String> {
    run.state
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .act_began = Some(Instant::now());
    // Whatever the last act left held or refused goes, as a reload clears
    // the in-memory vault's gates.
    crate::selftest_fixture::reset();
    for dir in [run.home.join("Library"), run.home.join("Documents")] {
        if dir.starts_with(&run.scratch) {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    lay_world(run, &plays_dir(run, launch))?;
    // In its pass's scheme, whatever an audit that never finished left it in.
    let pass = run.state.lock().unwrap_or_else(|p| p.into_inner()).pass;
    let _ = window.set_theme(Some(PASSES[pass.min(PASSES.len() - 1)].1));
    window
        .eval("try { localStorage.clear(); sessionStorage.clear(); } catch {} location.reload();")
        .map_err(|e| e.to_string())
}

/// The Plays folder at `plays`, and sample-outside/'s folders beside it.
/// Under the App Sandbox the app may not write there, as it may not write in
/// a writer's Documents before they pick it: it writes them in its container
/// once, and the driver copies them out.
fn lay_world(run: &Run, plays: &Path) -> Result<(), String> {
    let beside = plays.parent().unwrap_or(plays);
    if !crate::selftest_sandbox::sandboxed() {
        return write_files(plays, VAULT)
            .and_then(|()| write_files(beside, OUTSIDE))
            .map_err(|e| e.to_string());
    }
    let template = run.scratch.join("world");
    if !template.exists() {
        write_files(&template.join("plays"), VAULT)
            .and_then(|()| write_files(&template.join("outside"), OUTSIDE))
            .map_err(|e| e.to_string())?;
    }
    crate::selftest_sandbox::copy_dir(&template.join("plays"), plays)?;
    crate::selftest_sandbox::copy_dir(&template.join("outside"), beside)
}

fn write_files(dest: &Path, files: &[(&str, &[u8])]) -> std::io::Result<()> {
    for (rel, bytes) in files {
        let path = dest.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, bytes)?;
    }
    Ok(())
}

/// The folder the welcome screen's "A folder I choose…" gets in a self-test:
/// the system panel is the one thing that cannot be driven, and everything
/// after it — the bookmark, the stored path, the open — runs for real.
pub fn picked_folder() -> Option<String> {
    let run = RUN.get()?;
    let launch = run.state.lock().ok()?.resets;
    Some(plays_dir(run, launch).to_string_lossy().to_string())
}

/// Where this run's exports go, for the checks' fixture (selftest_fixture.rs):
/// beside the report, or under the App Sandbox in the driver's folder, outside
/// every grant, where only the Save panel's grant of the one file lets an
/// export in. The driver keeps them with the evidence after.
pub fn exports_dir() -> Option<PathBuf> {
    let run = RUN.get()?;
    Some(if crate::selftest_sandbox::sandboxed() {
        run.root.join("exports")
    } else {
        run.shots.join("exports")
    })
}

/// The Plays folder this launch picked, for the checks' fixture
/// (selftest_fixture.rs).
pub fn plays_root() -> Option<PathBuf> {
    picked_folder().map(PathBuf::from)
}

/// Where an export goes in a self-test: the save panel is the one thing that
/// cannot be driven, and everything after it — the bytes, the atomic write,
/// the file on disk — runs for real (docs/engineering/release-engineering.md#REL-121).
/// A folder of the run's own evidence, beside the report, so a CI run keeps
/// what each slice wrote.
///
/// Under the App Sandbox the file is granted as the Save panel grants it: that
/// one file, and not the folder it is in (docs/app/keeping-work/storage-and-file-format.md#STOR-187).
pub fn export_destination(name: &str) -> Option<PathBuf> {
    let dir = exports_dir()?;
    if !crate::selftest_sandbox::sandboxed() {
        std::fs::create_dir_all(&dir).ok()?;
    }
    let target = dir.join(Path::new(name).file_name()?);
    if let Err(e) = crate::selftest_sandbox::grant(&target, true, "the Save panel") {
        say(&format!("export: {e}"));
        return None;
    }
    EXPORTS
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .push(target.clone());
    Some(target)
}

/// Every file an export was sent to, in order. Read back by name: the folder
/// they are in is not the app's to list under the sandbox.
static EXPORTS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// The file the last export wrote, by name and base64, for a check to read
/// back: what landed on disk, not what the page meant to write.
#[tauri::command]
pub fn selftest_exported() -> Result<Option<Value>, String> {
    use base64::Engine as _;
    run()?;
    let newest = EXPORTS
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .iter()
        .filter_map(|path| Some((std::fs::metadata(path).ok()?.modified().ok()?, path.clone())))
        .max();
    let Some((_, path)) = newest else {
        return Ok(None);
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(Some(json!({
        "name": path.file_name().map(|n| n.to_string_lossy().into_owned()),
        "base64": base64::engine::general_purpose::STANDARD.encode(bytes),
    })))
}

/// What the app asked Finder to show, in order, while a self-test runs.
static REVEALS: Mutex<Vec<Value>> = Mutex::new(Vec::new());

/// Keep a reveal instead of running it, when a self-test is running: `open`
/// would put a Finder window on the build host for every pass. Returns whether
/// it was kept.
pub fn record_reveal((how, path): (&str, &Path)) -> bool {
    if RUN.get().is_none() {
        return false;
    }
    say(&format!("reveal: {how} {}", path.display()));
    REVEALS
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .push(json!({
            "how": how,
            "path": path.to_string_lossy(),
            "exists": path.exists(),
            "isDir": path.is_dir(),
        }));
    true
}

/// Every reveal kept so far.
#[tauri::command]
pub fn selftest_reveals() -> Result<Value, String> {
    run()?;
    Ok(Value::Array(
        REVEALS.lock().unwrap_or_else(|p| p.into_inner()).clone(),
    ))
}

/// Which slice this is and whether it runs translated, for a check that must
/// say what it proved (the Intel slice under Rosetta, docs/engineering/release-engineering.md#REL-121).
#[tauri::command]
pub fn selftest_slice() -> Value {
    json!({ "arch": std::env::consts::ARCH, "translated": is_translated() })
}

#[tauri::command]
pub fn selftest_context() -> Result<Value, String> {
    let run = run()?;
    let state = run.state.lock().unwrap_or_else(|p| p.into_inner());
    let pass = state.pass;
    Ok(json!({
        "pass": PASSES[pass.min(PASSES.len() - 1)].0,
        "index": pass,
        "total": run.passes(),
        "break": run.brk,
        "only": run.only,
        "features": run.features,
        "acts": run.acts_of(pass),
        // The acts that audit dark from a dark launch of their own, and so
        // not in place in the light pass.
        "darkActs": run.dark_acts,
        "aria": run.aria,
        // A store build: no updater, since the store updates it.
        "store": !cfg!(feature = "updater"),
        "act": state.act,
        "attempt": if state.retried { 2 } else { 1 },
        "resumeAt": state.resume_at,
    }))
}

/// An act is done: once
/// more from its start when a check failed and it has not had its second try,
/// else the next act, from a fresh first launch; after the last, the pass is
/// done. A stop (a deliberate break, the Mac taken) ends the pass here.
#[tauri::command]
pub fn selftest_act_done(window: WebviewWindow, result: Value) -> Result<(), String> {
    let run = run()?;
    if result["stop"] == true {
        return selftest_done(window, result);
    }
    let failed = result["failed"] == true;
    let (pass_over, launch) = {
        let mut state = run.state.lock().unwrap_or_else(|p| p.into_inner());
        let again = failed && run.retry && !state.retried;
        // What the page said belongs to the pass, but a first try that the
        // second makes good is a flake: its console stays with its checks.
        if !again {
            state
                .carried_console
                .extend(result["console"].as_array().cloned().unwrap_or_default());
        }
        if let Some(Value::Object(seen)) = result.get("advisories").cloned() {
            merge_advisories(&mut state.carried_advisories, seen);
        }
        if again {
            state.retried = true;
        } else {
            state.retried = false;
            state.act += 1;
        }
        state.resume_at = 0;
        let over = state.act >= run.acts_of(state.pass).len();
        if !over {
            state.resets += 1;
        }
        (over, state.resets)
    };
    if pass_over {
        // The pass's own result carries nothing more: each act's was carried.
        let mut done = result;
        done["console"] = Value::Array(Vec::new());
        done["advisories"] = Value::Object(serde_json::Map::new());
        return selftest_done(window, done);
    }
    fresh_launch(run, &window, launch)
}

#[tauri::command]
pub fn selftest_log(line: String) {
    say(&line);
}

/// A check is about to reload the page (smoke-checks.mjs allows it only as a
/// check's last statement): keep what the page knew, for the page after it.
#[tauri::command]
pub fn selftest_reload(
    resume_at: usize,
    console: Vec<Value>,
    advisories: serde_json::Map<String, Value>,
) -> Result<(), String> {
    let run = run()?;
    let mut state = run.state.lock().unwrap_or_else(|p| p.into_inner());
    state.resume_at = resume_at;
    state.carried_console.extend(console);
    merge_advisories(&mut state.carried_advisories, advisories);
    say("the page reloads; the next check resumes on the new one");
    Ok(())
}

/// Union the surfaces each piece of advice was seen on.
fn merge_advisories(
    into: &mut serde_json::Map<String, Value>,
    from: serde_json::Map<String, Value>,
) {
    for (id, advice) in from {
        let entry = into
            .entry(id)
            .or_insert_with(|| json!({ "help": advice["help"], "surfaces": [] }));
        let mut surfaces: Vec<Value> = entry["surfaces"].as_array().cloned().unwrap_or_default();
        for surface in advice["surfaces"].as_array().into_iter().flatten() {
            if !surfaces.contains(surface) {
                surfaces.push(surface.clone());
            }
        }
        entry["surfaces"] = Value::Array(surfaces);
    }
}

/// One check's result, the moment it has one.
#[tauri::command]
pub fn selftest_check(result: Value) -> Result<(), String> {
    run()?
        .state
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .checks
        .push(result);
    Ok(())
}

/// One key, down and up, as the NSEvent fields AppKit would have made for it.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct KeyEvent {
    key_code: u16,
    characters: String,
    characters_ignoring_modifiers: String,
    modifier_flags: usize,
}

#[tauri::command]
pub async fn selftest_key(window: WebviewWindow, event: KeyEvent) -> Result<(), String> {
    on_webview(&window, move |webview, ns_window| {
        native::key(webview, ns_window, &event)
    })
    .await
}

/// A left click at a point in the page's CSS pixels.
#[tauri::command]
pub async fn selftest_click(
    window: WebviewWindow,
    x: f64,
    y: f64,
    press: Option<bool>,
    clicks: Option<u8>,
) -> Result<(), String> {
    // `press: false` only moves the pointer there: where it rests decides hover.
    let press = press.unwrap_or(true);
    // `clicks: 2` is a double-click: two presses, the second counted as such.
    let clicks = clicks.unwrap_or(1).clamp(1, 3);
    on_webview(&window, move |webview, ns_window| {
        native::click(webview, ns_window, x, y, press, clicks)
    })
    .await
}

/// One half of a drag, or the pointer moved with the button held: `down`
/// presses the left button at a point, `drag` moves it there still pressed,
/// `up` lets it go there. A click is a down and an up at one point; a drag is
/// the drags between, which AppKit sends as `LeftMouseDragged` and WebKit turns
/// into a selection that follows the pointer.
#[tauri::command]
pub async fn selftest_mouse(
    window: WebviewWindow,
    kind: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    on_webview(&window, move |webview, ns_window| {
        native::mouse(webview, ns_window, &kind, x, y)
    })
    .await
}

/// Where native input would go now, for a key or click the page never saw.
#[tauri::command]
pub async fn selftest_input_facts(window: WebviewWindow) -> Result<Value, String> {
    run()?;
    on_webview(&window, |_, ns_window| {
        Ok(json!({
            "firstResponder": native::first_responder(ns_window),
            "markedText": native::marked_text(ns_window),
            "locked": native::screen_locked(),
        }))
    })
    .await
}

/// Playwright's setViewportSize: the page's content becomes exactly this size.
/// A check narrows the window below the app's own minimum to prove the layout
/// reflows, so the self-test lifts that minimum for the run; the shipped app
/// never has this command.
#[tauri::command]
pub fn selftest_resize(window: WebviewWindow, width: f64, height: f64) -> Result<(), String> {
    run()?;
    window
        .set_min_size(Some(tauri::LogicalSize::new(320.0, 240.0)))
        .map_err(|e| e.to_string())?;
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|e| e.to_string())
}

/// The window as the screen shows it (`screencapture -l`, which needs the
/// Screen Recording grant and silently draws only the desktop without it), and
/// what WebKit itself drew (a WKWebView snapshot, which needs no grant). The
/// second is the one that proves a blank page is blank.
#[tauri::command]
pub async fn selftest_capture(window: WebviewWindow, name: String) -> Result<(), String> {
    let run = run()?;
    let safe: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let number = on_webview(&window, |_, ns_window| Ok(native::window_number(ns_window))).await?;
    let shot = run.shots.join(format!("{safe}.window.png"));
    tauri::async_runtime::spawn_blocking(move || crate::selftest_sandbox::capture(number, &shot))
        .await
        .map_err(|e| e.to_string())?;

    let (tx, rx) = mpsc::channel();
    on_webview(&window, move |webview, _| {
        native::snapshot(webview, tx);
        Ok(())
    })
    .await?;
    let png = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| "the webview snapshot never came back".to_string())?
    })
    .await
    .map_err(|e| e.to_string())??;
    std::fs::write(run.shots.join(format!("{safe}.png")), png).map_err(|e| e.to_string())
}

/// scripts/selftest/ax-walk.js: WebKit's accessibility tree, read in the inspector.
const AX_WALK: &str = include_str!("../../scripts/selftest/ax-walk.js");

/// How long one walk may take to answer.
const AX_ANSWER: Duration = Duration::from_secs(120);

/// WebKit's own accessibility tree for the element `selector` names
/// (docs/app/preferences-and-help/accessibility.md#A11Y-16), as JSON: the roles,
/// names, states and live regions its NSAccessibility wrapper gives VoiceOver.
///
/// Read through the app's own Web Inspector, connected in-process: the
/// inspector's `DOM.getAccessibilityPropertiesForNode` answers from WebKit's
/// AccessibilityObject in the web content process. The other routes need a
/// grant a person clicks: the AX API on this pid needs the Accessibility
/// permission, and an NSAccessibility walk from the window stops at WebKit's
/// remote element, which crosses into the web process only for a trusted
/// client. This one needs nothing, and a shipped build has no inspector to
/// connect (no `selftest`, no developer extras).
#[tauri::command]
pub async fn selftest_ax(window: WebviewWindow, selector: String) -> Result<String, String> {
    run()?;
    let script = format!(
        "const selector = {};\n{AX_WALK}",
        serde_json::to_string(&selector).map_err(|e| e.to_string())?
    );
    // The inspector's page loads after it connects: wait for it, a few seconds at most.
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let (tx, rx) = mpsc::channel();
        let script = script.clone();
        on_webview(&window, move |webview, _| {
            native::ax_tree(webview, &script, tx);
            Ok(())
        })
        .await?;
        // A walk usually answers within a second or two. After the tutorial
        // checks' relaunch it has taken 15 to 60 seconds, so the wait is long,
        // and the harness does not start a second walk behind this one.
        let answer = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(AX_ANSWER)
                .map_err(|_| "the inspector never answered".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?;
        match answer {
            Ok(json) => return Ok(json),
            Err(e) if Instant::now() < deadline && native::inspector_loading(&e) => {
                tokio_sleep(Duration::from_millis(250)).await;
            }
            Err(e) => return Err(e),
        }
    }
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

/// One surface's accessibility tree, as the harness wrote it in one scheme:
/// kept with the run's evidence (`<report dir>/aria/<name>.<scheme>.yml`),
/// and held against the checked-in expectation, which is returned, or null
/// when there is none. The expectation is `PROSCENIUM_SELFTEST_ARIA/<name>.yml`,
/// or `<name>.dark.yml` in the dark scheme where it reads the surface
/// otherwise (an Appearance menu naming the scheme it is in).
#[tauri::command]
pub fn selftest_aria(
    name: String,
    text: String,
    scheme: Option<String>,
) -> Result<Option<String>, String> {
    let run = run()?;
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(format!("{name:?} is not a surface's file name"));
    }
    let scheme = scheme.unwrap_or_else(|| "light".into());
    if !matches!(scheme.as_str(), "light" | "dark") {
        return Err(format!("{scheme:?} is not a scheme"));
    }
    let dir = run.shots.join("aria");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(
        dir.join(format!("{name}.{scheme}.yml")),
        format!("{text}\n"),
    )
    .map_err(|e| e.to_string())?;
    let Some(expected) = std::env::var_os("PROSCENIUM_SELFTEST_ARIA").map(PathBuf::from) else {
        return Ok(None);
    };
    let variant = expected.join(format!("{name}.{scheme}.yml"));
    // A store build reads a surface its own way where it has no updater (the
    // Updates pane): `<name>.store.yml`, or `<name>.store.dark.yml` in the
    // dark scheme, before the download build's.
    let store = [
        (scheme != "light").then(|| expected.join(format!("{name}.store.{scheme}.yml"))),
        Some(expected.join(format!("{name}.store.yml"))),
    ]
    .into_iter()
    .flatten()
    .find(|f| !cfg!(feature = "updater") && f.exists());
    let file = if let Some(store) = store {
        store
    } else if scheme != "light" && variant.exists() {
        variant
    } else {
        expected.join(format!("{name}.yml"))
    };
    match std::fs::read_to_string(file) {
        Ok(t) => Ok(Some(t.trim_end().to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// The window in one scheme, for an audit of the surface it shows in the
/// other (scripts/selftest/harness.mjs `inScheme`): the page follows it as it
/// follows the Mac's own, through its media query. The harness puts it back.
#[tauri::command]
pub fn selftest_scheme(window: WebviewWindow, scheme: String) -> Result<(), String> {
    run()?;
    let theme = PASSES
        .iter()
        .find(|p| p.0 == scheme)
        .ok_or_else(|| format!("{scheme:?} is not a scheme"))?
        .1;
    window.set_theme(Some(theme)).map_err(|e| e.to_string())
}

/// A pass is over: keep its results, then start the next from nothing, or end.
#[tauri::command]
pub fn selftest_done(window: WebviewWindow, result: Value) -> Result<(), String> {
    let run = run()?;
    let next = {
        let mut state = run.state.lock().unwrap_or_else(|p| p.into_inner());
        let mut result = result;
        result["checks"] = Value::Array(std::mem::take(&mut state.checks));
        // What a mid-pass reload carried over belongs to this pass.
        let mut console = std::mem::take(&mut state.carried_console);
        console.extend(result["console"].as_array().cloned().unwrap_or_default());
        result["console"] = Value::Array(console);
        let mut advisories = std::mem::take(&mut state.carried_advisories);
        if let Some(Value::Object(seen)) = result.get("advisories").cloned() {
            merge_advisories(&mut advisories, seen);
        }
        result["advisories"] = Value::Object(advisories);
        state.resume_at = 0;
        state.act = 0;
        state.retried = false;
        state.resets += 1;
        state.results.push(result);
        state.pass += 1;
        state.pass
    };
    let stop = run
        .state
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .results
        .last()
        .is_some_and(|r| r["stop"] == true);
    if next >= run.passes() || stop {
        finish(None);
    }
    let launch = run.state.lock().unwrap_or_else(|p| p.into_inner()).resets;
    window
        .set_theme(Some(PASSES[next].1))
        .map_err(|e| e.to_string())?;
    say(&format!("starting the {} pass", PASSES[next].0));
    fresh_launch(run, &window, launch)
}

/// Write the report and exit: 0 only when every pass ran and nothing failed.
fn finish(error: Option<String>) -> ! {
    let Ok(run) = run() else {
        std::process::exit(2)
    };
    let results = {
        // A thread that panicked while holding the state still gets the report written.
        let mut state = run.state.lock().unwrap_or_else(|p| p.into_inner());
        if state.finished {
            // The watchdog and the last pass can race; one report is enough.
            drop(state);
            loop {
                std::thread::sleep(Duration::from_secs(60));
            }
        }
        state.finished = true;
        let mut results = state.results.clone();
        if !state.checks.is_empty() {
            results.push(json!({
                "scheme": PASSES.get(state.pass).map(|p| p.0).unwrap_or("?"),
                "checks": state.checks,
                "console": [],
                "unfinished": true,
            }));
        }
        results
    };

    let mut failures: Vec<String> = Vec::new();
    let mut failed: Vec<Value> = Vec::new();
    let mut flakes: Vec<Value> = Vec::new();
    for pass in &results {
        let scheme = pass["scheme"].as_str().unwrap_or("?");
        if let Some(crash) = pass["crash"].as_str() {
            // The first line is the message; the stack stays in the report.
            failures.push(format!(
                "{scheme} · harness crashed: {}",
                crash.lines().next().unwrap_or("")
            ));
        }
        let checks: Vec<&Value> = pass["checks"].as_array().into_iter().flatten().collect();
        // Only an act's last try counts. A check that failed in a first try
        // the second made good is a flake, named apart, and fails nothing.
        let last_try = |act: &str| {
            checks
                .iter()
                .filter(|c| c["act"].as_str() == Some(act))
                .filter_map(|c| c["attempt"].as_u64())
                .max()
                .unwrap_or(1)
        };
        for check in &checks {
            if check["ok"] == true {
                continue;
            }
            let act = check["act"].as_str().unwrap_or("");
            let first_line = check["error"]
                .as_str()
                .unwrap_or("")
                .lines()
                .next()
                .unwrap_or("")
                .to_string();
            let last = last_try(act);
            if check["attempt"].as_u64().unwrap_or(1) < last {
                // An earlier try never counts: the last try's own entry decides.
                // It is a flake only if the same check passed there.
                let passed_later = checks.iter().any(|c| {
                    c["act"].as_str() == Some(act)
                        && c["name"] == check["name"]
                        && c["attempt"].as_u64().unwrap_or(1) == last
                        && c["ok"] == true
                });
                if passed_later {
                    flakes.push(json!({
                        "scheme": scheme,
                        "act": act,
                        "check": check["name"],
                        "first": first_line,
                    }));
                }
                continue;
            }
            failures.push(format!(
                "{scheme} · {}: {first_line}",
                check["name"].as_str().unwrap_or("?"),
            ));
            failed.push(json!({
                "scheme": scheme,
                "act": act,
                "check": check["name"],
                "error": check["error"],
            }));
        }
        // Smoke fails a scheme on any console error, and so does this.
        if pass["console"].as_array().is_some_and(|c| !c.is_empty()) {
            failures.push(format!("{scheme} · console: {}", pass["console"][0]));
        }
    }
    if let Some(e) = &error {
        failures.push(e.clone());
    }
    let completed = results
        .iter()
        .filter(|p| p.get("unfinished").is_none())
        .count();
    if completed < run.passes() && error.is_none() {
        failures.push(format!("only {completed} of {} passes ran", run.passes()));
    }

    let ok = failures.is_empty();
    let report = json!({
        "ok": ok,
        "failures": failures,
        "failed": failed,
        "flakes": flakes,
        "acts": run.acts,
        // The passes this run was to make, and the acts of each: every act in
        // light, each surface audited in dark in place, then the dark-launch acts.
        "planned": (0..run.passes())
            .map(|pass| json!({ "scheme": PASSES[pass].0, "acts": run.acts_of(pass) }))
            .collect::<Vec<_>>(),
        "app": {
            "version": env!("CARGO_PKG_VERSION"),
            "arch": std::env::consts::ARCH,
            "translated": is_translated(),
            "macos": macos_version(),
            "drawing": DRAWING.get().cloned().unwrap_or(Value::Null),
            "keyStatus": KEY_STATUS.get().copied().unwrap_or("real"),
            "break": run.brk,
            "only": run.only,
            "features": run.features,
        },
        "durationMs": run.started.elapsed().as_millis() as u64,
        "passes": results,
        "sandbox": crate::selftest_sandbox::report(
            &run.sandbox,
            APP_DATA.get().map(PathBuf::as_path),
            crate::scope::cloud_root(),
        ),
        "home": run.home.to_string_lossy(),
    });
    let text = serde_json::to_string_pretty(&report).unwrap_or_default();
    if let Err(e) = std::fs::write(&run.report, text) {
        eprintln!("[selftest] could not write {}: {e}", run.report.display());
    }
    if std::env::var_os("PROSCENIUM_SELFTEST_KEEP").is_none()
        && run.scratch.starts_with(std::env::temp_dir())
    {
        let _ = std::fs::remove_dir_all(&run.scratch);
    }

    if ok {
        say(&format!(
            "clean — {} in {}s",
            if run.passes() == 1 {
                "the light pass, each surface in dark too"
            } else {
                "the light pass, each surface in dark too, and the dark-launch acts"
            },
            run.started.elapsed().as_secs()
        ));
    } else {
        say(&format!("{} failure(s):", failures.len()));
        for f in &failures {
            say(&format!("  {f}"));
        }
    }
    std::process::exit(if ok { 0 } else { 1 })
}

/// Run `f` on the main thread with the WKWebView and its NSWindow, and wait.
async fn on_webview<T, F>(window: &WebviewWindow, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(*mut std::ffi::c_void, *mut std::ffi::c_void) -> Result<T, String> + Send + 'static,
{
    let (tx, rx) = mpsc::channel();
    window
        .with_webview(move |webview| {
            let _ = tx.send(f(webview.inner(), webview.ns_window()));
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| "the main thread never ran the self-test's request".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether this process is an Intel slice running under Rosetta. The CI Intel
/// runner must say no: a universal app that only ever ran translated has not
/// proved its x86_64 slice runs natively.
fn is_translated() -> bool {
    let mut value: libc::c_int = 0;
    let mut size = std::mem::size_of::<libc::c_int>();
    let rc = unsafe {
        libc::sysctlbyname(
            c"sysctl.proc_translated".as_ptr(),
            (&mut value as *mut libc::c_int).cast(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    rc == 0 && value == 1
}

fn macos_version() -> String {
    objc2_foundation::NSProcessInfo::processInfo()
        .operatingSystemVersionString()
        .to_string()
}

/// The AppKit half, main thread only.
mod native {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use std::sync::mpsc::Sender;

    use block2::RcBlock;
    use std::sync::atomic::{AtomicPtr, AtomicUsize};

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool, Imp, NSObjectProtocol, Sel};
    use objc2::{msg_send, sel, ClassType, MainThreadMarker};
    use objc2_app_kit::{
        NSApplication, NSBitmapImageFileType, NSBitmapImageRep, NSEvent, NSEventModifierFlags,
        NSEventType, NSImage, NSView, NSWindow,
    };
    use objc2_app_kit::{
        NSWindowDidBecomeKeyNotification, NSWindowDidBecomeMainNotification,
        NSWindowDidChangeOcclusionStateNotification,
    };
    use objc2_foundation::{
        NSDictionary, NSError, NSNotificationCenter, NSPoint, NSProcessInfo, NSString,
    };
    use objc2_web_kit::{WKInactiveSchedulingPolicy, WKWebView};

    use super::KeyEvent;

    static EVENT_NUMBER: AtomicIsize = AtomicIsize::new(1);

    /// What the harness waits out: another app has the keyboard.
    pub const NOT_KEY: &str = "not-key-window";

    fn now() -> f64 {
        NSProcessInfo::processInfo().systemUptime()
    }

    /// Whether the console session's screen is locked. Then no app can become
    /// active, so no window is ever key — and nobody can be using the Mac.
    pub fn screen_locked() -> bool {
        #[link(name = "ApplicationServices", kind = "framework")]
        extern "C" {
            fn CGSessionCopyCurrentDictionary() -> *const c_void;
        }
        #[link(name = "CoreFoundation", kind = "framework")]
        extern "C" {
            fn CFRelease(cf: *const c_void);
        }
        let dict = unsafe { CGSessionCopyCurrentDictionary() };
        if dict.is_null() {
            return false;
        }
        let dictionary =
            unsafe { &*(dict as *const NSDictionary<NSString, objc2::runtime::AnyObject>) };
        let key = NSString::from_str("CGSSessionScreenIsLocked");
        let locked = dictionary.objectForKey(&key).is_some_and(|v| {
            let on: bool = unsafe { msg_send![&*v, boolValue] };
            on
        });
        unsafe { CFRelease(dict) };
        locked
    }

    /// The mouse buttons a synthesized click holds down: bit 0 is the left.
    static PRESSED: AtomicUsize = AtomicUsize::new(0);

    extern "C-unwind" fn pressed_mouse_buttons(_class: &AnyObject, _cmd: Sel) -> usize {
        PRESSED.load(Ordering::Relaxed)
    }

    /// WebKit reads which buttons are down from `+[NSEvent pressedMouseButtons]`,
    /// which reports the hardware, and a synthesized click never touches the
    /// hardware: every pointerdown said no button was held (`buttons` 0), as no
    /// real click does, and a handler that reads `buttons` would have been
    /// tested against a press that cannot happen. WebKit's own test runner
    /// answers the same way: the class method reports the synthesized state.
    /// Only in the self-test build, which never ships.
    pub fn report_synthesized_buttons() {
        let meta = NSEvent::class().metaclass();
        if let Some(method) = meta.instance_method(sel!(pressedMouseButtons)) {
            let imp: Imp = unsafe {
                std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel) -> usize, Imp>(
                    pressed_mouse_buttons,
                )
            };
            unsafe { method.set_implementation(imp) };
        }
    }

    /// The test window, while it stands in as key behind a locked screen.
    static STAND_IN: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());

    fn standing_in() -> bool {
        !STAND_IN.load(Ordering::Relaxed).is_null()
    }

    extern "C-unwind" fn stand_in_window(_this: &AnyObject, _cmd: Sel) -> *mut AnyObject {
        STAND_IN.load(Ordering::Relaxed)
    }

    extern "C-unwind" fn is_stand_in(this: &AnyObject, _cmd: Sel) -> Bool {
        Bool::new(std::ptr::eq(this, STAND_IN.load(Ordering::Relaxed)))
    }

    /// Behind a locked screen no app can become active, so no window is ever
    /// key, and three things a writer's Mac never sees break at once: a menu
    /// item with no target (Tauri's Undo, Copy, Paste, Select All) sends its
    /// action down the key window's responder chain and it goes nowhere; the
    /// page never has focus, so `:focus`, focus rings and the caret are off;
    /// and AppKit drops a plain key sent through the application. So, for the
    /// whole run and only while the screen is locked, the test window tells
    /// AppKit and WebKit it is key and main, so the self-test never needs the
    /// screen unlocked. Proven on the build host with
    /// a probe first: an untargeted undo: then reaches the page, and it has focus.
    pub fn claim_key_status(ns_window: *mut c_void) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        if !screen_locked() {
            return false;
        }
        STAND_IN.store(ns_window as *mut AnyObject, Ordering::Relaxed);
        let window = unsafe { &*(ns_window as *const NSWindow) };
        let app = NSApplication::sharedApplication(mtm);
        // Tauri subclasses both; replace on the classes the objects really are.
        let app_class = app.class();
        let window_class = window.class();
        let window_getter: Imp = unsafe {
            std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel) -> *mut AnyObject, Imp>(
                stand_in_window,
            )
        };
        let is_window: Imp = unsafe {
            std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel) -> Bool, Imp>(is_stand_in)
        };
        for (class, selector, imp) in [
            (app_class, sel!(keyWindow), window_getter),
            (app_class, sel!(mainWindow), window_getter),
            (window_class, sel!(isKeyWindow), is_window),
            (window_class, sel!(isMainWindow), is_window),
        ] {
            if let Some(method) = class.instance_method(selector) {
                unsafe { method.set_implementation(imp) };
            }
        }
        announce_key(window);
        true
    }

    /// WebKit reads focus again when told its window became key and main.
    fn announce_key(window: &NSWindow) {
        let center = NSNotificationCenter::defaultCenter();
        unsafe {
            center.postNotificationName_object(NSWindowDidBecomeKeyNotification, Some(window));
            center.postNotificationName_object(NSWindowDidBecomeMainNotification, Some(window));
        }
    }

    /// Key events go to the key window. Nobody is at a CI runner to take it
    /// away; on a desktop, clicking elsewhere mid-run would, so take it back.
    fn make_key(mtm: MainThreadMarker, window: &NSWindow) {
        if !window.isKeyWindow() {
            NSApplication::sharedApplication(mtm).activate();
            window.makeKeyAndOrderFront(None);
        }
    }

    /// Keep the page running and drawing while nobody can see it — behind the
    /// build host's locked screen, where the self-test runs
    /// unattended. Only the self-test build has
    /// this, and it never ships. Returns what took effect, for the report.
    ///
    /// - An inactive webview's timers are neither throttled nor suspended:
    ///   `inactiveSchedulingPolicy`, public since macOS 14.
    /// - WebKit stops lowering the page to hidden when its window is covered,
    ///   as the lock screen covers every window: `_windowOcclusionDetectionEnabled`,
    ///   WebKit SPI, asked for by selector and reported when a WebKit lacks it.
    pub fn keep_drawing(webview: *mut c_void) -> serde_json::Value {
        let webview = unsafe { &*(webview as *const WKWebView) };
        let policy = unsafe {
            let preferences = webview.configuration().preferences();
            preferences.setInactiveSchedulingPolicy(WKInactiveSchedulingPolicy::None);
            preferences.inactiveSchedulingPolicy() == WKInactiveSchedulingPolicy::None
        };
        let occlusion = if webview.respondsToSelector(sel!(_setWindowOcclusionDetectionEnabled:)) {
            let _: () = unsafe { msg_send![webview, _setWindowOcclusionDetectionEnabled: false] };
            // WebKit decides visibility again only when told the window's
            // occlusion changed, and a window already behind the lock screen
            // has been decided hidden. Tell it, now that occlusion is ignored.
            if let Some(window) = webview.window() {
                let center = NSNotificationCenter::defaultCenter();
                unsafe {
                    center.postNotificationName_object(
                        NSWindowDidChangeOcclusionStateNotification,
                        Some(&window),
                    );
                }
                if standing_in() {
                    announce_key(&window);
                }
            }
            if webview.respondsToSelector(sel!(_windowOcclusionDetectionEnabled)) {
                let on: bool = unsafe { msg_send![webview, _windowOcclusionDetectionEnabled] };
                if on {
                    "still on"
                } else {
                    "off"
                }
            } else {
                "set, not readable"
            }
        } else {
            "not offered by this WebKit"
        };
        serde_json::json!({
            "inactiveSchedulingPolicy": if policy { "none" } else { "unchanged" },
            "occlusionDetection": occlusion,
        })
    }

    /// The class of the window's first responder: the page's input goes to it.
    pub fn first_responder(ns_window: *mut c_void) -> String {
        let window = unsafe { &*(ns_window as *const NSWindow) };
        window.firstResponder().map_or_else(
            || "none".to_string(),
            |r| r.class().name().to_string_lossy().into_owned(),
        )
    }

    /// Whether the text input system holds marked text in the first responder —
    /// a composition, or inline predictive text — which takes the next click.
    pub fn marked_text(ns_window: *mut c_void) -> Option<bool> {
        let window = unsafe { &*(ns_window as *const NSWindow) };
        let responder = window.firstResponder()?;
        if !responder.respondsToSelector(sel!(hasMarkedText)) {
            return None;
        }
        let marked: bool = unsafe { msg_send![&*responder, hasMarkedText] };
        Some(marked)
    }

    pub fn window_number(ns_window: *mut c_void) -> isize {
        let window = unsafe { &*(ns_window as *const NSWindow) };
        window.windowNumber()
    }

    pub fn key(
        _webview: *mut c_void,
        ns_window: *mut c_void,
        event: &KeyEvent,
    ) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let window = unsafe { &*(ns_window as *const NSWindow) };
        make_key(mtm, window);
        // Activation lands a moment later, so the harness asks again; a key sent
        // now would go nowhere, since AppKit gives keys only to the key window.
        // Except behind a locked screen, where no window can ever be key and no
        // one can have taken the keyboard: there the application still hands a
        // synthesized key to the window's first responder, and the page gets it.
        if !window.isKeyWindow() && !screen_locked() {
            return Err(NOT_KEY.to_string());
        }
        let app = NSApplication::sharedApplication(mtm);
        let flags = NSEventModifierFlags(event.modifier_flags);
        let chars = NSString::from_str(&event.characters);
        let ignoring = NSString::from_str(&event.characters_ignoring_modifiers);
        for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
            let ns_event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                kind,
                NSPoint::new(0.0, 0.0),
                flags,
                now(),
                window.windowNumber(),
                None,
                &chars,
                &ignoring,
                false,
                event.key_code,
            )
            .ok_or("AppKit would not make the key event")?;
            // Through the application, not the window: that is the path that
            // offers a ⌘-chord to the menu bar before the page sees it. Standing
            // in behind a locked screen, AppKit drops a plain key sent that way,
            // so a plain key goes to the window, whose first responder is the page.
            if !standing_in() {
                app.sendEvent(&ns_event);
            } else if !flags.contains(NSEventModifierFlags::Command) {
                window.sendEvent(&ns_event);
            } else if kind == NSEventType::KeyDown {
                // AppKit's own order for a key equivalent: the key window's views
                // first — the page, whose shortcuts handle ⌘Z and ⌘F themselves —
                // and the menu only if nothing in the window took it.
                let taken = window
                    .contentView()
                    .is_some_and(|view| view.performKeyEquivalent(&ns_event));
                if !taken {
                    app.sendEvent(&ns_event);
                }
            } else {
                window.sendEvent(&ns_event);
            }
        }
        Ok(())
    }

    pub fn click(
        webview: *mut c_void,
        ns_window: *mut c_void,
        x: f64,
        y: f64,
        press: bool,
        clicks: u8,
    ) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let window = unsafe { &*(ns_window as *const NSWindow) };
        let view = unsafe { &*(webview as *const NSView) };
        make_key(mtm, window);
        let point = window_point(view, x, y);
        let app = NSApplication::sharedApplication(mtm);
        // Each press carries its place in a run of clicks, as AppKit counts
        // them: the page's `detail`, and its dblclick after the second.
        let mut events = vec![(NSEventType::MouseMoved, 0)];
        if press {
            for n in 1..=isize::from(clicks) {
                events.push((NSEventType::LeftMouseDown, n));
                events.push((NSEventType::LeftMouseUp, n));
            }
        }
        for (kind, count) in events {
            PRESSED.store(
                usize::from(kind == NSEventType::LeftMouseDown),
                Ordering::Relaxed,
            );
            let ns_event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                kind,
                point,
                NSEventModifierFlags(0),
                now(),
                window.windowNumber(),
                None,
                EVENT_NUMBER.fetch_add(1, Ordering::Relaxed),
                count,
                if kind == NSEventType::LeftMouseDown { 1.0 } else { 0.0 },
            )
            .ok_or("AppKit would not make the mouse event")?;
            app.sendEvent(&ns_event);
        }
        Ok(())
    }

    /// A point in the page's CSS pixels, in the window's coordinates.
    fn window_point(view: &NSView, x: f64, y: f64) -> NSPoint {
        let bounds = view.bounds();
        let local = NSPoint::new(
            x,
            if view.isFlipped() {
                y
            } else {
                bounds.size.height - y
            },
        );
        view.convertPoint_toView(local, None)
    }

    /// The left button pressed, moved while pressed, or let go (`selftest_mouse`).
    pub fn mouse(
        webview: *mut c_void,
        ns_window: *mut c_void,
        kind: &str,
        x: f64,
        y: f64,
    ) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let window = unsafe { &*(ns_window as *const NSWindow) };
        let view = unsafe { &*(webview as *const NSView) };
        let (event_type, held) = match kind {
            "down" => (NSEventType::LeftMouseDown, true),
            "drag" => (NSEventType::LeftMouseDragged, true),
            "up" => (NSEventType::LeftMouseUp, false),
            other => return Err(format!("no mouse event \"{other}\"")),
        };
        if event_type == NSEventType::LeftMouseDown {
            make_key(mtm, window);
        }
        PRESSED.store(usize::from(held), Ordering::Relaxed);
        let ns_event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            event_type,
            window_point(view, x, y),
            NSEventModifierFlags(0),
            now(),
            window.windowNumber(),
            None,
            EVENT_NUMBER.fetch_add(1, Ordering::Relaxed),
            1,
            if held { 1.0 } else { 0.0 },
        )
        .ok_or("AppKit would not make the mouse event")?;
        NSApplication::sharedApplication(mtm).sendEvent(&ns_event);
        Ok(())
    }

    /// Whether an inspector error means only that its page has not loaded yet.
    pub fn inspector_loading(error: &str) -> bool {
        error.contains("inspector is still loading")
            || error.contains("Can't find variable: WI")
            || error.contains("mainTarget")
    }

    /// Run `script` (scripts/selftest/ax-walk.js) in this webview's own Web
    /// Inspector, connecting it the first time, and deliver what it returns.
    /// Developer extras are turned on for the self-test's webview alone; the
    /// inspector's window is never shown.
    pub fn ax_tree(webview: *mut c_void, script: &str, tx: Sender<Result<String, String>>) {
        let webview = unsafe { &*(webview as *const WKWebView) };
        let fail = |tx: &Sender<Result<String, String>>, e: &str| {
            let _ = tx.send(Err(e.to_string()));
        };
        if !webview.respondsToSelector(sel!(_inspector)) {
            return fail(&tx, "this WebKit has no _inspector");
        }
        unsafe {
            let preferences = webview.configuration().preferences();
            let yes = objc2_foundation::NSNumber::new_bool(true);
            let _: () = msg_send![&*preferences, setValue: &*yes, forKey: &*NSString::from_str("developerExtrasEnabled")];
        }
        let inspector: *mut AnyObject = unsafe { msg_send![webview, _inspector] };
        let Some(inspector) = (unsafe { inspector.as_ref() }) else {
            return fail(&tx, "the webview gave no inspector");
        };
        let connected: bool = unsafe { msg_send![inspector, isConnected] };
        if !connected {
            let _: () = unsafe { msg_send![inspector, connect] };
        }
        let frontend: *mut WKWebView = unsafe { msg_send![inspector, inspectorWebView] };
        let Some(frontend) = (unsafe { frontend.as_ref() }) else {
            return fail(&tx, "the inspector is still loading");
        };
        // The inspector's own page is hidden, and behind a locked screen WebKit
        // throttles a hidden page's timers until its promises stop answering
        // (the first CI run lost a surface's tree to that every few checks).
        // It runs as the app's page does; it is never shown, and never key.
        unsafe {
            frontend
                .configuration()
                .preferences()
                .setInactiveSchedulingPolicy(WKInactiveSchedulingPolicy::None);
            if frontend.respondsToSelector(sel!(_setWindowOcclusionDetectionEnabled:)) {
                let _: () = msg_send![frontend, _setWindowOcclusionDetectionEnabled: false];
            }
        }
        let body = NSString::from_str(script);
        let arguments = NSDictionary::<NSString, AnyObject>::new();
        let world: *mut AnyObject = unsafe { msg_send![objc2::class!(WKContentWorld), pageWorld] };
        let block = RcBlock::new(move |result: *mut AnyObject, error: *mut NSError| {
            if let Some(error) = unsafe { error.as_ref() } {
                let message = error
                    .userInfo()
                    .objectForKey(&NSString::from_str("WKJavaScriptExceptionMessage"))
                    .and_then(|m| m.downcast::<NSString>().ok())
                    .map(|m| m.to_string())
                    .unwrap_or_else(|| error.localizedDescription().to_string());
                let _ = tx.send(Err(message));
                return;
            }
            let text = unsafe { Retained::retain(result) }
                .and_then(|r| r.downcast::<NSString>().ok())
                .map(|r| r.to_string());
            let _ = tx.send(text.ok_or_else(|| "the inspector returned no text".to_string()));
        });
        unsafe {
            let _: () = msg_send![
                frontend,
                callAsyncJavaScript: &*body,
                arguments: &*arguments,
                inFrame: std::ptr::null::<AnyObject>(),
                inContentWorld: world,
                completionHandler: &*block
            ];
        }
    }

    /// What WebKit drew, as PNG bytes, delivered on `tx` when WebKit is done.
    pub fn snapshot(webview: *mut c_void, tx: Sender<Result<Vec<u8>, String>>) {
        let webview = unsafe { &*(webview as *const WKWebView) };
        let block = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
            let png = (|| {
                let image = unsafe { image.as_ref() }.ok_or("WebKit returned no image")?;
                let tiff = image
                    .TIFFRepresentation()
                    .ok_or("the snapshot has no bitmap")?;
                let rep = NSBitmapImageRep::imageRepWithData(&tiff)
                    .ok_or("the snapshot has no bitmap")?;
                let data = unsafe {
                    rep.representationUsingType_properties(
                        NSBitmapImageFileType::PNG,
                        &NSDictionary::new(),
                    )
                }
                .ok_or("the snapshot would not encode as PNG")?;
                Ok::<_, &str>(data.to_vec())
            })()
            .map_err(str::to_string);
            let _ = tx.send(png);
        });
        unsafe { webview.takeSnapshotWithConfiguration_completionHandler(None, &block) };
    }
}
