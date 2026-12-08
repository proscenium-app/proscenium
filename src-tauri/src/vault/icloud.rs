// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! iCloud eviction artifacts.
//!
//! iCloud removes the *contents* of files it decides are not needed locally,
//! leaving a hidden stub named `.<original>.icloud` where the file's bytes used
//! to be. The stub is not a material, and its name is not the file's name.
//!
//! Treating it as either would be actively dangerous: a synced vault on a fresh
//! iPad would list as a folder of hidden junk with **every real play missing**,
//! and docs/app/keeping-work/storage-and-file-format.md#STOR-D8 reconciliation would faithfully report the writer's plays as
//! missing — a frightening lie about someone's work. So the vault maps a stub
//! back to the name it stands for, and fetches the bytes on read. Nothing above
//! the vault needs to know eviction exists.

use std::path::Path;

/// A name with remote-only bytes is occupied, and is not a readable empty file.
pub fn unavailable(path: &Path) -> bool {
    if !path.exists() {
        return path.file_name().is_some_and(|name| {
            path.with_file_name(format!(".{}.icloud", name.to_string_lossy()))
                .exists()
        });
    }
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        // `darwin`, which both systems have; `std::os::macos` is the Mac's alone.
        use std::os::darwin::fs::MetadataExt;
        // sys/stat.h SF_DATALESS: the provider owns the bytes but has evicted them.
        const SF_DATALESS: u32 = 0x4000_0000;
        std::fs::symlink_metadata(path).is_ok_and(|meta| meta.st_flags() & SF_DATALESS != 0)
    }
    #[cfg(not(any(target_os = "macos", target_os = "ios")))]
    false
}

/// Whether a file's bytes are with its sync service rather than on this
/// device, from what was already read of it: dataless on a Mac or an iPad
/// (`SF_DATALESS`), recalled on access on a PC
/// (`FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, which only Windows' cloud files
/// filter sets). Windows' offline and unpinned attributes say what the writer
/// asked of a file, not where its bytes are, so neither counts. Listings and
/// download passes ask this (docs/engineering/cross-platform.md#PLAT-83);
/// whether a read is refused stays [`unavailable`]'s question.
pub fn online_only(meta: &std::fs::Metadata) -> bool {
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        use std::os::darwin::fs::MetadataExt;
        const SF_DATALESS: u32 = 0x4000_0000;
        meta.st_flags() & SF_DATALESS != 0
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
        meta.file_attributes() & FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS != 0
    }
    #[cfg(not(any(target_os = "macos", target_os = "ios", windows)))]
    {
        let _ = meta;
        false
    }
}

/// A file whose bytes are on this device, or WouldBlock in the contract's words:
/// in iCloud and not finished downloading, never missing
/// (docs/engineering/cross-platform.md#PLAT-31). Where reading a file is how
/// its bytes come down, a Mac, they are brought down first
/// (docs/engineering/cross-platform.md#PLAT-82).
pub fn require_available(path: &Path) -> std::io::Result<()> {
    require_with(path, unavailable, bring_down)
}

/// [`require_available`] with the device's two questions handed in, so the
/// decision is tested where no File Provider can make a dataless file. A read
/// that went through counts only once the flag is gone: what was read of a
/// file still marked dataless never becomes a baseline
/// (docs/app/keeping-work/storage-and-file-format.md#STOR-89).
fn require_with(
    path: &Path,
    is_unavailable: impl Fn(&Path) -> bool,
    bring_down: impl FnOnce(&Path) -> bool,
) -> std::io::Result<()> {
    if !is_unavailable(path) || (bring_down(path) && !is_unavailable(path)) {
        return Ok(());
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::WouldBlock,
        "This file is in iCloud and has not finished downloading yet.",
    ))
}

/// Reads a dataless file through once, which on a Mac is how its bytes come
/// down: the File Provider that holds it (iCloud Drive, and Dropbox's,
/// OneDrive's or Google Drive's) downloads it while the read waits, and clears
/// its flag (docs/engineering/cross-platform.md#PLAT-82). The vault once asked
/// the flag first and refused, so no read was ever made: a script that
/// Optimize Mac Storage had sent to iCloud stayed "not finished downloading"
/// at every open, and nothing ever asked for it. The read joins a download
/// pass's fetch of the same file, and waits for it at most
/// [`super::cloud::READ_WAIT`] (docs/engineering/cross-platform.md#PLAT-84):
/// unbounded, an open met offline waited as long as the system did, with
/// nothing on screen. Says whether the read went through; nothing read is kept.
#[cfg(target_os = "macos")]
fn bring_down(path: &Path) -> bool {
    super::cloud::fetch(path, super::cloud::READ_WAIT)
}

/// Elsewhere a read is not how a file comes down: an iPad fetches through its
/// file coordinator and the picker plugin (docs/engineering/cross-platform.md#PLAT-31,
/// docs/engineering/cross-platform.md#PLAT-68), and Windows marks no file unavailable.
#[cfg(not(target_os = "macos"))]
fn bring_down(_path: &Path) -> bool {
    false
}

/// The real filename a `.icloud` stub stands for, or `None` when `name` is an
/// ordinary file.
pub fn placeholder_target(name: &str) -> Option<&str> {
    let inner = name.strip_prefix('.')?;
    let target = inner.strip_suffix(".icloud")?;
    if target.is_empty() {
        None
    } else {
        Some(target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_a_stub_to_the_file_it_stands_for() {
        assert_eq!(
            placeholder_target(".running.fountain.icloud"),
            Some("running.fountain")
        );
        assert_eq!(
            placeholder_target(".the-weight-of-water.index.json.icloud"),
            Some("the-weight-of-water.index.json")
        );
        assert_eq!(
            placeholder_target(".project.json.icloud"),
            Some("project.json")
        );
    }

    #[test]
    fn leaves_ordinary_files_alone() {
        assert_eq!(placeholder_target("running.fountain"), None);
        assert_eq!(placeholder_target("project.json"), None);
        // Our own cache directory is dot-prefixed but is not a stub.
        assert_eq!(placeholder_target(".proscenium"), None);
        // Nor is a Syncthing marker.
        assert_eq!(placeholder_target(".stfolder"), None);
    }

    #[test]
    fn a_file_on_this_device_is_never_read_to_bring_it_down() {
        let here = |_: &Path| false;
        let never = |_: &Path| -> bool { panic!("a file already here was read through") };
        assert!(require_with(Path::new("a.fountain"), here, never).is_ok());
    }

    #[test]
    fn an_online_only_file_is_brought_down_and_then_read() {
        // The 1.1.2 field failure: a script Optimize Mac Storage had sent to
        // iCloud was refused at every open, since nothing ever read it.
        let dataless = std::cell::Cell::new(true);
        let asked = std::cell::Cell::new(0);
        let result = require_with(
            Path::new("a.fountain"),
            |_| dataless.get(),
            |_| {
                asked.set(asked.get() + 1);
                dataless.set(false);
                true
            },
        );
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(asked.get(), 1, "brought down once");
    }

    #[test]
    fn an_online_only_file_that_does_not_come_down_is_refused_as_downloading() {
        // Offline, or a provider that gave up: still the file, never missing.
        let err = require_with(Path::new("a.fountain"), |_| true, |_| false).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::WouldBlock);
        assert_eq!(
            err.to_string(),
            "This file is in iCloud and has not finished downloading yet."
        );
    }

    #[test]
    fn a_read_that_leaves_the_file_still_dataless_is_not_taken() {
        // Whatever came back from a file still marked dataless is no baseline
        // (docs/app/keeping-work/storage-and-file-format.md#STOR-89).
        let err = require_with(Path::new("a.fountain"), |_| true, |_| true).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::WouldBlock);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn on_a_mac_a_file_is_read_through_and_a_stub_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.fountain");
        std::fs::write(&file, b"INT. KITCHEN - NIGHT\n").unwrap();
        assert!(bring_down(&file));
        assert_eq!(std::fs::read(&file).unwrap(), b"INT. KITCHEN - NIGHT\n");

        // A stub alone names a file that is not here: nothing to read, and the
        // vault goes on refusing it as before.
        std::fs::write(dir.path().join(".b.fountain.icloud"), b"provider stub").unwrap();
        let stubbed = dir.path().join("b.fountain");
        assert!(!bring_down(&stubbed));
        assert_eq!(
            require_available(&stubbed).unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
    }

    #[test]
    fn rejects_degenerate_names_rather_than_inventing_an_empty_file() {
        // A stub with nothing in front of the suffix names no file at all;
        // mapping it to "" would put a nameless entry in the binder.
        assert_eq!(placeholder_target(".icloud"), None);
        assert_eq!(placeholder_target("..icloud"), None);
        // Not dot-prefixed, so not a stub even though it ends the same way.
        assert_eq!(placeholder_target("notes.icloud"), None);
    }
}
