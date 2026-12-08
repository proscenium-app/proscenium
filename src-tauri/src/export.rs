// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Export delivery: write bytes the frontend rendered (a PDF, a .docx or an
//! .odt — docs/app/formatting/formats-and-layout.md#FMT-224 — or the script as
//! one .fountain with its pages before the script in it,
//! docs/app/formatting/formats-and-layout.md#FMT-225) to a path the
//! user chose in the platform save dialog. Same durability manners as the
//! vault (docs/app/keeping-work/storage-and-file-format.md#STOR-D102 docs/app/keeping-work/storage-and-file-format.md#STOR-106): write a sibling temp file, then rename into place —
//! a crash never leaves a truncated export. Payload arrives base64-encoded
//! (Tauri IPC args are JSON; raw byte arrays would be 3-4× larger on the wire).
//!
//! Or print them (File › Print…, the export dialog's other button): the same bytes an export would save, handed to
//! the system print panel. The page cannot do it — WKWebView ignores
//! `window.print()`, the app's policy refuses the frame a PDF would need, and
//! printing the web view would print the app — so the PDF goes to PDFKit.

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use std::path::PathBuf;
use tauri::AppHandle;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

const MAX_EXPORT_BYTES: usize = 256 * 1024 * 1024;

fn decode_export(base64: &str) -> Result<Vec<u8>, String> {
    if base64.len() > MAX_EXPORT_BYTES.div_ceil(3) * 4 {
        return Err("the export is too large (maximum 256 MB)".into());
    }
    let bytes = B64.decode(base64.as_bytes()).map_err(estr)?;
    if bytes.len() > MAX_EXPORT_BYTES {
        return Err("the export is too large (maximum 256 MB)".into());
    }
    Ok(bytes)
}

fn estr<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// What the save panel says for one kind of export. An iPad's share sheet has
/// no title or filter, only the name.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(target_os = "ios", allow(dead_code))]
struct ExportKind {
    title: &'static str,
    filter: &'static str,
    extension: &'static str,
    /// The file name when the page's suggestion has none.
    fallback: &'static str,
}

/// The page names the kind; anything else is refused rather than guessed.
fn export_kind(kind: &str) -> Result<ExportKind, String> {
    let (title, filter, extension, fallback) = match kind {
        "pdf" => ("Export PDF", "PDF", "pdf", "Script.pdf"),
        "docx" => ("Export .docx", ".docx", "docx", "Script.docx"),
        "odt" => ("Export .odt", ".odt", "odt", "Script.odt"),
        "rtf" => ("Export .rtf", ".rtf", "rtf", "Script.rtf"),
        // Titled as the export screen names it (docs/app/formatting/formats-and-layout.md#FMT-221).
        "fountain" => (
            "Export .fountain",
            ".fountain",
            "fountain",
            "Script.fountain",
        ),
        // The whole play as one .zip (docs/app/keeping-work/storage-and-file-format.md#STOR-199).
        "zip" => ("Export Play", ".zip", "zip", "Play.zip"),
        _ => return Err(format!("cannot export a {kind:?} file")),
    };
    Ok(ExportKind {
        title,
        filter,
        extension,
        fallback,
    })
}

#[tauri::command]
#[cfg(desktop)]
pub async fn save_export(
    app: AppHandle,
    suggested_name: String,
    base64: String,
    kind: String,
) -> Result<Option<String>, String> {
    let ExportKind {
        title,
        filter,
        extension,
        fallback,
    } = export_kind(&kind)?;
    let bytes = decode_export(&base64)?;
    // The page can suggest only a leaf name. The destination is the
    // native panel's answer inside this command, never a caller-supplied path.
    let name = PathBuf::from(suggested_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| fallback.into());
    // A self-test answers the one panel it cannot drive, as it does the folder
    // picker's: the file is written for real, where the run keeps its evidence
    // (docs/engineering/release-engineering.md#REL-121).
    #[cfg(feature = "selftest")]
    if let Some(target) = crate::selftest::export_destination(&name) {
        let _ = (&title, &filter, &extension, &app);
        let delivered = deliver(&bytes, Some(target));
        if delivered.as_ref().is_ok_and(Option::is_some) {
            crate::selftest_fixture::keep_export(&name, &bytes);
        }
        return delivered;
    }
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title(title)
            .set_file_name(name)
            .add_filter(filter, &[extension])
            .blocking_save_file()
    })
    .await
    .map_err(estr)?;
    deliver(&bytes, picked.and_then(|p| p.into_path().ok()))
}

/// On an iPad no Save panel names a path, so an export goes through the share
/// sheet, to Files, a printer, Mail or AirDrop
/// (docs/engineering/cross-platform.md#PLAT-36). The file is staged in the
/// app's cache under the name the page suggested; the last one staged is the
/// only one kept. Returns the file's name once the writer has sent it
/// somewhere, or null when they dismissed the sheet.
#[tauri::command]
#[cfg(target_os = "ios")]
pub async fn save_export(
    app: AppHandle,
    suggested_name: String,
    base64: String,
    kind: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_vault_picker::VaultPickerExt;
    let ExportKind { fallback, .. } = export_kind(&kind)?;
    let bytes = decode_export(&base64)?;
    let name = PathBuf::from(suggested_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| fallback.into());
    let staged = stage(&app, "exports", &name, &bytes)?;
    let shared = tauri::async_runtime::spawn_blocking(move || {
        app.vault_picker()
            .share_file(staged.to_string_lossy().into_owned())
    })
    .await
    .map_err(estr)?
    .map_err(estr)?;
    Ok(shared.completed.then_some(name))
}

#[tauri::command]
#[cfg(target_os = "android")]
pub async fn save_export(
    _app: AppHandle,
    _suggested_name: String,
    _base64: String,
    _kind: String,
) -> Result<Option<String>, String> {
    Err("this platform cannot save an export yet".into())
}

/// `bytes` as `<app cache>/<folder>/<name>`, alone in that folder: what was
/// staged before is removed first, so the cache never grows.
#[cfg(target_os = "ios")]
pub(crate) fn stage(
    app: &AppHandle,
    folder: &str,
    name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app.path().app_cache_dir().map_err(estr)?.join(folder);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(estr)?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(estr)?;
    Ok(path)
}

/// Open the print panel on the window for a PDF the page rendered. Resolves
/// once the panel is up; printing, cancelling and "Save as PDF" are the
/// panel's, and the operation keeps the document alive until it ends.
#[tauri::command]
#[cfg(target_os = "macos")]
pub async fn print_export(
    window: tauri::WebviewWindow,
    job_title: String,
    base64: String,
) -> Result<(), String> {
    let bytes = decode_export(&base64)?;
    // A test keeps what it was asked to print instead of putting the print
    // panel over the test machine, as it answers the save panel.
    #[cfg(feature = "selftest")]
    if crate::selftest_fixture::keep_print(&job_title, &bytes) {
        let _ = window;
        return Ok(());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    // AppKit, so on the main thread, with the NSWindow the panel attaches to.
    window
        .with_webview(move |webview| {
            let _ = tx.send(print::present(webview.ns_window(), &job_title, &bytes));
        })
        .map_err(estr)?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(30))
            .map_err(|_| "the print panel did not open".to_string())?
    })
    .await
    .map_err(estr)?
}

/// Print on Windows (docs/engineering/cross-platform.md#PLAT-35, `print:
/// "pdf-app"`): the PDF the page rendered opens in the writer's PDF app,
/// whose Print prints it at its own size. It is written to the app's cache
/// under the play's name, and the last one written is the only one kept.
#[tauri::command]
#[cfg(windows)]
pub async fn print_export(app: AppHandle, job_title: String, base64: String) -> Result<(), String> {
    use tauri::Manager;
    let bytes = decode_export(&base64)?;
    let dir = app.path().app_cache_dir().map_err(estr)?.join("print");
    std::fs::create_dir_all(&dir).map_err(estr)?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    let path = dir.join(format!("{}.pdf", print_name(&job_title)));
    std::fs::write(&path, &bytes).map_err(estr)?;
    // A test keeps what it was asked to open instead of opening a PDF app on
    // the test machine, as it keeps a reveal.
    #[cfg(feature = "selftest")]
    if crate::selftest::record_reveal(("print", &path)) {
        crate::selftest_fixture::keep_print(&job_title, &bytes);
        return Ok(());
    }
    crate::shell::open(&path)
}

/// Print on an iPad (docs/engineering/cross-platform.md#PLAT-35, `print:
/// "panel"`): the PDF the page rendered, in the system's print panel, as on a
/// Mac. Staged in the app's cache under the play's name, which the panel shows
/// as the job's, and removed when the panel closes.
#[tauri::command]
#[cfg(target_os = "ios")]
pub async fn print_export(app: AppHandle, job_title: String, base64: String) -> Result<(), String> {
    use tauri_plugin_vault_picker::VaultPickerExt;
    let bytes = decode_export(&base64)?;
    let staged = stage(
        &app,
        "print",
        &format!("{}.pdf", print_name(&job_title)),
        &bytes,
    )?;
    tauri::async_runtime::spawn_blocking(move || {
        app.vault_picker()
            .print_file(staged.to_string_lossy().into_owned(), job_title)
    })
    .await
    .map_err(estr)?
    .map_err(estr)
}

/// A job title as a file name: no character Windows refuses, no trailing dot
/// or space, a hundred characters at most. An iPad's staged print takes the
/// same name.
#[cfg(any(windows, target_os = "ios", test))]
fn print_name(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                ' '
            } else {
                c
            }
        })
        .take(100)
        .collect();
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    if trimmed.is_empty() {
        "Proscenium".to_string()
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
#[cfg(not(any(target_os = "macos", windows, target_os = "ios")))]
pub async fn print_export(_job_title: String, _base64: String) -> Result<(), String> {
    Err("this platform cannot print yet".into())
}

#[cfg(target_os = "macos")]
mod print {
    use std::ffi::c_void;

    use objc2::rc::Retained;
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSPrintInfo, NSWindow};
    use objc2_foundation::{NSCopying, NSData, NSSize, NSString};
    use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPrintScalingMode};

    /// The PDF as PDFKit reads it, and the size of its first page — the paper
    /// the panel starts on. Any thread: only the print operation needs the main one.
    pub fn read(bytes: &[u8]) -> Result<(Retained<PDFDocument>, Option<NSSize>), String> {
        let data = NSData::with_bytes(bytes);
        // SAFETY: `data` is a live NSData; PDFKit copies what it keeps.
        let document = unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }
            .ok_or("the PDF could not be read for printing")?;
        // SAFETY: page 0 of a document PDFKit just read; bounds is a plain rect.
        let paper = unsafe { document.pageAtIndex(0) }
            .map(|first| unsafe { first.boundsForBox(PDFDisplayBox::MediaBox) }.size);
        Ok((document, paper))
    }

    /// The print panel, as a sheet on `ns_window`.
    ///
    /// At 100%: a script's geometry is its format's, and PDFKit's "scale down
    /// to fit" shrinks every page to the printer's imageable area — measured,
    /// a Letter page came out at 93%, Courier 12 at about 11pt, every margin
    /// moved. The white margins a printer cannot reach are the script's own
    /// inch and more, so nothing is lost at full size. The paper starts at the
    /// PDF's own size, Letter or A4 as the format says; the panel can change it.
    pub fn present(ns_window: *mut c_void, job_title: &str, bytes: &[u8]) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("printing has to start on the main thread")?;
        if ns_window.is_null() {
            return Err("there is no window to print from".into());
        }
        // SAFETY: the webview's own NSWindow, handed over on the main thread
        // for the length of this call.
        let window = unsafe { &*(ns_window as *const NSWindow) };
        if window.attachedSheet().is_some() {
            return Err("another panel is already open on this window".into());
        }
        let (document, paper) = read(bytes)?;
        // A copy: the shared print info is every later print's starting point.
        let info = NSPrintInfo::sharedPrintInfo().copy();
        if let Some(size) = paper {
            info.setPaperSize(size);
        }
        // SAFETY: main thread (mtm), a live document and print info.
        let operation = unsafe {
            document.printOperationForPrintInfo_scalingMode_autoRotate(
                Some(&info),
                PDFPrintScalingMode::PageScaleNone,
                true,
                mtm,
            )
        }
        .ok_or("the print job could not be prepared")?;
        operation.setJobTitle(Some(&NSString::from_str(job_title)));
        operation.setShowsPrintPanel(true);
        operation.setShowsProgressPanel(true);
        // SAFETY: no delegate and no selector, so nothing is called back.
        unsafe {
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                window,
                None,
                None,
                std::ptr::null_mut(),
            );
        }
        Ok(())
    }
}

#[cfg(any(desktop, test))]
fn deliver(bytes: &[u8], selected: Option<PathBuf>) -> Result<Option<String>, String> {
    let Some(target) = selected else {
        return Ok(None);
    };
    if target.parent().is_none() || target.file_name().is_none() {
        return Err("export path has no parent directory or file name".to_string());
    }
    // The vault's writer for a file the panel granted: its temp file is created
    // exclusively, where the fixed `.<name>.proscenium-tmp` this used to write
    // could be planted ahead of time as a link to any file the writer may
    // change, and truncated by the next export; and it is staged where the
    // sandbox lets it be, not beside the export (docs/app/keeping-work/storage-and-file-format.md#STOR-187).
    crate::vault::write_granted(&target, bytes).map_err(estr)?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_print_is_named_as_windows_allows() {
        assert_eq!(print_name("The Tide"), "The Tide");
        assert_eq!(print_name("Act 1: \"Home\"?"), "Act 1   Home");
        assert_eq!(print_name("  ..  "), "Proscenium");
        assert_eq!(print_name("Draft..."), "Draft");
        assert_eq!(print_name(&"x".repeat(300)).len(), 100);
    }

    #[test]
    fn names_the_panel_for_each_kind_and_refuses_others() {
        assert_eq!(
            export_kind("pdf").unwrap(),
            ExportKind {
                title: "Export PDF",
                filter: "PDF",
                extension: "pdf",
                fallback: "Script.pdf"
            }
        );
        assert_eq!(export_kind("docx").unwrap().extension, "docx");
        assert_eq!(export_kind("odt").unwrap().title, "Export .odt");
        assert_eq!(export_kind("rtf").unwrap().extension, "rtf");
        // The script as one Fountain file (docs/app/formatting/formats-and-layout.md#FMT-225),
        // named as the iPad's share sheet names it too when the page suggests none.
        assert_eq!(
            export_kind("fountain").unwrap(),
            ExportKind {
                title: "Export .fountain",
                filter: ".fountain",
                extension: "fountain",
                fallback: "Script.fountain"
            }
        );
        // The whole play (docs/app/keeping-work/storage-and-file-format.md#STOR-199).
        assert_eq!(
            export_kind("zip").unwrap(),
            ExportKind {
                title: "Export Play",
                filter: ".zip",
                extension: "zip",
                fallback: "Play.zip"
            }
        );
        assert!(export_kind("exe").is_err());
        assert!(export_kind("").is_err());
    }

    #[test]
    fn round_trips_bytes() {
        let payload = b"%PDF-1.7 test";
        let encoded = B64.encode(payload);
        assert_eq!(B64.decode(encoded.as_bytes()).unwrap(), payload);
        assert_eq!(decode_export(&encoded).unwrap(), payload);
        assert!(decode_export("not base64").is_err());
    }

    /// A one-page PDF of the given size, with a real cross-reference table.
    #[cfg(target_os = "macos")]
    fn one_page_pdf(width: u32, height: u32) -> Vec<u8> {
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
            format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] >>"),
        ];
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offsets = Vec::new();
        for (i, body) in objects.iter().enumerate() {
            offsets.push(out.len());
            out.extend(format!("{} 0 obj\n{body}\nendobj\n", i + 1).as_bytes());
        }
        let xref = out.len();
        out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
        for offset in offsets {
            out.extend(format!("{offset:010} 00000 n \n").as_bytes());
        }
        out.extend(
            format!(
                "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
                objects.len() + 1
            )
            .as_bytes(),
        );
        out
    }

    /// Print's first step, short of the panel: PDFKit is linked and found,
    /// reads the bytes, and the paper starts at the script's own page size.
    /// A class that did not resolve here would panic on the main thread at the
    /// first ⌘P — the app gone, not an error said.
    #[cfg(target_os = "macos")]
    #[test]
    fn print_reads_the_pdf_and_starts_on_its_own_paper() {
        let (_, letter) = print::read(&one_page_pdf(612, 792)).unwrap();
        let letter = letter.expect("a page");
        assert_eq!((letter.width, letter.height), (612.0, 792.0));
        let (_, a4) = print::read(&one_page_pdf(595, 842)).unwrap();
        let a4 = a4.expect("a page");
        assert_eq!((a4.width, a4.height), (595.0, 842.0));
        assert!(print::read(b"not a pdf").is_err());
    }

    #[test]
    fn a_cancelled_export_writes_nothing_and_only_the_panel_target_is_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("unpicked.pdf");
        let selected = dir.path().join("selected.pdf");
        std::fs::write(&outside, b"private").unwrap();
        std::fs::write(&selected, b"old export").unwrap();
        assert_eq!(deliver(b"new export", None).unwrap(), None);
        assert_eq!(std::fs::read(&selected).unwrap(), b"old export");
        assert_eq!(
            deliver(b"new export", Some(selected.clone())).unwrap(),
            Some(selected.to_string_lossy().into_owned())
        );
        assert_eq!(std::fs::read(&selected).unwrap(), b"new export");
        assert_eq!(std::fs::read(&outside).unwrap(), b"private");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}
