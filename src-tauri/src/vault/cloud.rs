// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! What a desktop's sync service holds online-only, brought down ahead of the
//! writer (docs/engineering/cross-platform.md#PLAT-83).
//!
//! A Mac's iCloud Drive sends files nobody has opened for a while to iCloud to
//! save space (Optimize Mac Storage), and OneDrive on a PC keeps files "online
//! only" the same way. Both bring a file back when something reads it, and no
//! Mac app may keep a folder downloaded (Finder's Keep Downloaded is
//! Finder's alone), so the app reads them itself:
//! each download pass walks the open folder, asks for every online-only file
//! small enough to be a play's, a few at a time, and says which are still
//! coming, for the Plays screen's count and the marks on what is not on this
//! computer yet. On a Mac an open's own read joins a fetch already under
//! way rather than starting a second, and waits for it a bounded time
//! (docs/engineering/cross-platform.md#PLAT-84); a PC's read brings its file
//! down as it always has.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
#[cfg(target_os = "macos")]
use std::time::Duration;

#[cfg(target_os = "macos")]
/// How long an open's read waits for an online-only file before it is refused
/// in docs/engineering/cross-platform.md#PLAT-31's words: as long as an iPad's
/// coordinated read waits (docs/engineering/cross-platform.md#PLAT-68). The
/// fetch goes on after the wait; the page keeps asking.
pub const READ_WAIT: Duration = Duration::from_secs(20);

/// A file larger than this is not brought down ahead of an open: a play file,
/// a script or a page is far smaller, and a large material the writer has let
/// the system send away comes down when it is opened.
pub const AHEAD_LIMIT: u64 = 10 * 1024 * 1024;

/// At most this many fetches run at once ahead of an open, so a folder sent
/// away whole never floods the sync service. An open's own fetch never waits
/// for this.
const AHEAD_AT_ONCE: usize = 4;

/// At most this many paths are named in one pass's answer.
const NAMED: usize = 500;

/// How deep a pass looks: a Plays folder, a play, its folders and theirs.
const DEPTH: usize = 8;

/// How many entries a pass looks at before it stops: a folder this large is
/// not a Plays folder, and the next pass looks again.
const ENTRIES: usize = 20_000;

/// One fetch under way, and its answer once it has one.
struct Flight {
    done: Mutex<Option<bool>>,
    landed: Condvar,
}

fn flights() -> &'static Mutex<HashMap<PathBuf, Arc<Flight>>> {
    static FLIGHTS: OnceLock<Mutex<HashMap<PathBuf, Arc<Flight>>>> = OnceLock::new();
    FLIGHTS.get_or_init(Default::default)
}

/// The fetch of `path` under way, joined, or a new one started on a thread of
/// its own. `ahead` is a pass's ask, refused while [`AHEAD_AT_ONCE`] are out.
fn start(path: &Path, read: fn(&Path) -> bool, ahead: bool) -> Option<Arc<Flight>> {
    let mut map = flights().lock().unwrap_or_else(|p| p.into_inner());
    if let Some(flight) = map.get(path) {
        return Some(flight.clone());
    }
    if ahead && map.len() >= AHEAD_AT_ONCE {
        return None;
    }
    let flight = Arc::new(Flight {
        done: Mutex::new(None),
        landed: Condvar::new(),
    });
    map.insert(path.to_path_buf(), flight.clone());
    drop(map);
    let (at, theirs) = (path.to_path_buf(), flight.clone());
    let spawned = std::thread::Builder::new()
        .name("cloud-fetch".into())
        .spawn(move || {
            let came = read(&at);
            *theirs.done.lock().unwrap_or_else(|p| p.into_inner()) = Some(came);
            theirs.landed.notify_all();
            let mut map = flights().lock().unwrap_or_else(|p| p.into_inner());
            if map.get(&at).is_some_and(|f| Arc::ptr_eq(f, &theirs)) {
                map.remove(&at);
            }
        });
    if spawned.is_err() {
        flights()
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(path);
        return None;
    }
    Some(flight)
}

#[cfg(target_os = "macos")]
/// Brings `path` down, waiting at most `wait`: whether it came down in time.
/// A fetch still going when the wait ends goes on, and the next ask joins it.
pub fn fetch(path: &Path, wait: Duration) -> bool {
    fetch_with(path, wait, read_through)
}

#[cfg(target_os = "macos")]
fn fetch_with(path: &Path, wait: Duration, read: fn(&Path) -> bool) -> bool {
    let Some(flight) = start(path, read, false) else {
        return false;
    };
    let done = flight.done.lock().unwrap_or_else(|p| p.into_inner());
    let (done, _) = flight
        .landed
        .wait_timeout_while(done, wait, |answer| answer.is_none())
        .unwrap_or_else(|p| p.into_inner());
    *done == Some(true)
}

/// Reads a file through once, into nothing: on a Mac and a PC that is how an
/// online-only file comes down (its File Provider, or Windows' cloud files
/// filter, downloads it while the read waits). Says whether the read went
/// through; nothing read is kept.
#[cfg(any(target_os = "macos", windows))]
pub fn read_through(path: &Path) -> bool {
    // A stub stands for a file that is not here to read: the form before
    // dataless files, which no macOS the app runs on still makes.
    path.is_file()
        && std::fs::File::open(path)
            .and_then(|mut file| std::io::copy(&mut file, &mut std::io::sink()))
            .is_ok()
}

/// Elsewhere a read is not how a file comes down: an iPad asks through its
/// file coordinator and the picker plugin (docs/engineering/cross-platform.md#PLAT-68).
#[cfg(not(any(target_os = "macos", windows)))]
pub fn read_through(_path: &Path) -> bool {
    false
}

/// One pass's answer: whether a sync service keeps the folder, and which of
/// its files are not on this computer yet, each of them asked for.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Pass {
    pub ubiquitous: bool,
    pub waiting: u32,
    /// Folder-relative, `/`-separated, at most [`NAMED`] of them.
    pub pending: Vec<String>,
}

/// One pass over `root`: every online-only file up to [`AHEAD_LIMIT`] is asked
/// for (a few at a time; the rest at a later pass) and named. `kept` says a
/// sync service keeps the folder; one that holds a file online-only keeps it
/// whatever detection said.
pub fn download(root: &Path, kept: bool) -> Pass {
    download_with(
        root,
        kept,
        |_, meta| super::icloud::online_only(meta),
        read_through,
    )
}

fn download_with(
    root: &Path,
    kept: bool,
    is_online_only: impl Fn(&Path, &std::fs::Metadata) -> bool,
    read: fn(&Path) -> bool,
) -> Pass {
    let mut pass = Pass {
        ubiquitous: kept,
        ..Pass::default()
    };
    let mut seen = 0usize;
    let mut stack: Vec<(PathBuf, String, usize)> = vec![(root.to_path_buf(), String::new(), 0)];
    while let Some((dir, rel, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > ENTRIES {
                return pass;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let child = if rel.is_empty() {
                name.clone()
            } else {
                format!("{rel}/{name}")
            };
            let path = entry.path();
            // Never through a link: it may lead anywhere, the folder itself included.
            let Ok(meta) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            if meta.is_dir() {
                if depth + 1 < DEPTH {
                    stack.push((path, child, depth + 1));
                }
                continue;
            }
            if !meta.is_file() || meta.len() > AHEAD_LIMIT || !is_online_only(&path, &meta) {
                continue;
            }
            pass.ubiquitous = true;
            pass.waiting += 1;
            if pass.pending.len() < NAMED {
                pass.pending.push(child);
            }
            let _ = start(&path, read, true);
        }
    }
    pass.pending.sort();
    pass
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn an_open_waits_for_its_file_to_come_down() {
        fn quick(_: &Path) -> bool {
            true
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(fetch_with(&dir.path().join("a.fountain"), READ_WAIT, quick));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_that_does_not_come_down_in_time_is_not_taken_and_the_next_ask_joins_it() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::time::Instant;
        // An open's read once waited as long as the system did, with nothing
        // on screen. Now it gives up in time, and the fetch goes on: the next
        // ask joins it instead of starting another.
        static READS: AtomicUsize = AtomicUsize::new(0);
        fn slow(_: &Path) -> bool {
            READS.fetch_add(1, Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(400));
            true
        }
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("b.fountain");
        let began = Instant::now();
        assert!(!fetch_with(&file, Duration::from_millis(50), slow));
        assert!(
            began.elapsed() < Duration::from_millis(350),
            "the wait was bounded"
        );
        assert!(fetch_with(&file, Duration::from_secs(5), slow));
        assert_eq!(READS.load(Ordering::SeqCst), 1, "one fetch, joined");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_fetch_that_fails_is_not_taken() {
        fn refused(_: &Path) -> bool {
            false
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(!fetch_with(
            &dir.path().join("c.fountain"),
            READ_WAIT,
            refused
        ));
    }

    #[test]
    fn a_pass_names_what_is_not_here_and_leaves_large_files_and_links_alone() {
        fn never(_: &Path) -> bool {
            false
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("Trifles")).unwrap();
        std::fs::write(root.join("Trifles/Trifles.proscenium"), b"{}").unwrap();
        std::fs::write(root.join("Trifles/Act One.away.fountain"), b"").unwrap();
        std::fs::write(root.join("Trifles/notes.md"), b"here").unwrap();
        // A large material is left to come down when it is opened.
        let big = std::fs::File::create(root.join("Trifles/score.away.pdf")).unwrap();
        big.set_len(AHEAD_LIMIT + 1).unwrap();
        // A play's file sent away too.
        std::fs::create_dir_all(root.join("Hay Fever")).unwrap();
        std::fs::write(root.join("Hay Fever/Hay Fever.away.proscenium"), b"").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("Trifles"), root.join("Elsewhere")).unwrap();

        let away = |p: &Path, _: &std::fs::Metadata| p.to_string_lossy().contains(".away.");
        let pass = download_with(root, false, away, never);
        assert_eq!(
            pass,
            Pass {
                ubiquitous: true,
                waiting: 2,
                pending: vec![
                    "Hay Fever/Hay Fever.away.proscenium".to_string(),
                    "Trifles/Act One.away.fountain".to_string(),
                ],
            }
        );
    }

    #[test]
    fn a_folder_with_nothing_away_says_so() {
        fn never(_: &Path) -> bool {
            false
        }
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.fountain"), b"here").unwrap();
        let none = |_: &Path, _: &std::fs::Metadata| false;
        assert_eq!(
            download_with(dir.path(), false, none, never),
            Pass::default()
        );
        let kept = download_with(dir.path(), true, none, never);
        assert!(kept.ubiquitous && kept.waiting == 0 && kept.pending.is_empty());
    }
}
