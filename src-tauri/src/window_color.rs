// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The colour the window shows before the page has painted anything.
//!
//! A launch used to pass through colours no one chose: the window's own
//! background, then WebKit's white, then the page in its light tokens (the
//! dark ones are switched on by script), and only then the app, each one a
//! flash. Now the window, the page's first frame (index.html) and the
//! launch screen are one flat colour: the desk (tokens.css `--desk`), light or
//! dark as the page will be, in the writer's backdrop
//! (docs/engineering/design-system.md#UI-D113). The play is the first thing
//! that changes it.
//!
//! For the window's colour to show, WebKit must not paint its own background
//! over it (webview_policy.rs turns that off, in the download build only: it is
//! private API). It is turned back on once the page has painted
//! (`draw_webkit_background`, from main.tsx): a web view left without it goes
//! bare after a few seconds behind another app's window, and a probe of the
//! real window showed the desk where the page had been — a flash, each time
//! the window came back to the front.

use tauri::webview::Color;

/// Whether this build turns WebKit's own background off through its private
/// key, said in the binary itself for scripts/check-bundle.mjs `--app-store`,
/// which refuses a store build that does. The key's own name is no sign: since
/// wry 0.56 it is in every build, dormant unless a web view is transparent or
/// given a background colour (webview_policy.rs). `#[used]` keeps the mark
/// though nothing reads it.
#[cfg(all(target_os = "macos", feature = "webkit-background"))]
#[used]
static WEBKIT_BACKGROUND_MARK: [u8; 40] = *b"proscenium-webkit-background-compiled-in";
#[cfg(all(target_os = "macos", not(feature = "webkit-background")))]
#[used]
static WEBKIT_BACKGROUND_MARK: [u8; 37] = *b"proscenium-webkit-background-left-out";

/// Each backdrop's `--desk` in tokens.css, light then dark, in the order of
/// [`crate::settings::BACKDROPS`]. The tests below hold every one to its
/// block there, and the list to that one.
pub const DESKS: [(&str, Color, Color); 6] = [
    (
        "muslin",
        Color(0xdb, 0xd2, 0xc4, 0xff),
        Color(0x19, 0x17, 0x14, 0xff),
    ),
    (
        "linen",
        Color(0xd8, 0xd2, 0xcf, 0xff),
        Color(0x1b, 0x16, 0x14, 0xff),
    ),
    (
        "bronze",
        Color(0xdb, 0xd2, 0xc6, 0xff),
        Color(0x1f, 0x15, 0x0c, 0xff),
    ),
    (
        "graphite",
        Color(0xd4, 0xd3, 0xd0, 0xff),
        Color(0x18, 0x17, 0x16, 0xff),
    ),
    (
        "baize",
        Color(0xd0, 0xd5, 0xd0, 0xff),
        Color(0x11, 0x19, 0x15, 0xff),
    ),
    (
        "slate",
        Color(0xcf, 0xd4, 0xd7, 0xff),
        Color(0x12, 0x17, 0x1f, 0xff),
    ),
];

/// The desk for Settings › Appearance: its light or dark (`system`, `light`
/// or `dark`, with `system` resolved as the page resolves it in
/// ui/use-accent.ts) in its backdrop, Muslin's for one this build does not know.
pub fn desk(appearance: &str, backdrop: &str, system_dark: bool) -> Color {
    let dark = match appearance {
        "dark" => true,
        "light" => false,
        _ => system_dark,
    };
    let (_, light, night) = DESKS
        .iter()
        .find(|(id, _, _)| *id == backdrop)
        .unwrap_or(&DESKS[0]);
    if dark {
        *night
    } else {
        *light
    }
}

/// WebKit paints its own background again: the page has painted its first
/// frame, so nothing of it shows (see the module comment for why it was off).
#[cfg(all(target_os = "macos", feature = "webkit-background"))]
pub fn draw_webkit_background(webview: &tauri::Webview) {
    let _ = webview.with_webview(|platform| {
        use objc2::runtime::NSObject;
        use objc2_foundation::{NSNumber, NSObjectNSKeyValueCoding, NSString};
        // SAFETY: on macOS the platform web view is the WKWebView, and
        // with_webview runs this on the main thread. `drawsBackground` is the
        // key webview_policy.rs set on its configuration.
        unsafe {
            let view = &*(platform.inner() as *const NSObject);
            view.setValue_forKey(
                Some(&NSNumber::numberWithBool(true)),
                &NSString::from_str("drawsBackground"),
            );
        }
    });
}

/// The store build's desk: what Tauri's background colour gives the
/// download build, the window's background and the colour of the page's
/// overscroll, through AppKit's and WebKit's public calls alone. WebKit keeps
/// painting its own background over it until the page paints, as it always
/// has in the store build (webview_policy.rs).
#[cfg(all(target_os = "macos", not(feature = "webkit-background")))]
pub fn paint_store_window(window: &tauri::WebviewWindow, Color(r, g, b, a): Color) {
    let _ = window.with_webview(move |platform| {
        use objc2_app_kit::{NSColor, NSWindow};
        use objc2_web_kit::WKWebView;
        let channel = |c: u8| f64::from(c) / 255.0;
        let color = NSColor::colorWithSRGBRed_green_blue_alpha(
            channel(r),
            channel(g),
            channel(b),
            channel(a),
        );
        // SAFETY: on macOS the platform web view is the WKWebView and its
        // window the NSWindow, and with_webview runs this on the main thread.
        unsafe {
            (*(platform.ns_window() as *const NSWindow)).setBackgroundColor(Some(&color));
            (*(platform.inner() as *const WKWebView)).setUnderPageBackgroundColor(Some(&color));
        }
    });
}

/// Whether the Mac is in Dark mode right now — what `prefers-color-scheme`
/// will say to the page. False off the main thread, where AppKit can't be asked.
#[cfg(target_os = "macos")]
pub fn system_is_dark() -> bool {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSApplication};
    use objc2_foundation::NSArray;
    let Some(mtm) = MainThreadMarker::new() else {
        return false;
    };
    let appearance = NSApplication::sharedApplication(mtm).effectiveAppearance();
    // SAFETY: AppKit's appearance-name statics, read on the main thread.
    let (aqua, dark) = unsafe { (NSAppearanceNameAqua, NSAppearanceNameDarkAqua) };
    appearance
        .bestMatchFromAppearancesWithNames(&NSArray::from_slice(&[aqua, dark]))
        .is_some_and(|name| name.isEqualToString(dark))
}

/// Whether Windows has apps in Dark mode right now — what
/// `prefers-color-scheme` will say to the page.
#[cfg(windows)]
pub fn system_is_dark() -> bool {
    use crate::registry::{dword, Root};
    dword(
        Root::User,
        r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
        "AppsUseLightTheme",
    ) == Some(0)
}

/// The window's own theme for Settings › Appearance: Windows draws the title
/// bar dark or light with it. None follows the system, as the page does.
#[cfg(windows)]
pub fn theme(appearance: &str) -> Option<tauri::Theme> {
    match appearance {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The value of the first `--desk:` after `from` in tokens.css.
    fn desk_in_tokens(from: &str) -> Color {
        let css = include_str!("../../src/app/styles/tokens.css");
        let at = css
            .find(from)
            .unwrap_or_else(|| panic!("tokens.css has no {from}"))
            + from.len();
        let rest = &css[at..];
        let value = &rest[rest.find("--desk:").expect("no --desk") + "--desk:".len()..];
        let hex = value
            .trim_start()
            .strip_prefix('#')
            .expect("--desk is a hex colour");
        let byte = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex");
        Color(byte(0), byte(2), byte(4), 0xff)
    }

    #[test]
    fn the_window_is_the_desk_the_page_will_draw() {
        let ids: Vec<&str> = DESKS.iter().map(|(id, _, _)| *id).collect();
        assert_eq!(
            ids,
            crate::settings::BACKDROPS,
            "a backdrop with no desk here"
        );
        let (_, muslin, muslin_dark) = DESKS[0];
        assert_eq!(desk_in_tokens(""), muslin, "light --desk in :root changed");
        assert_eq!(
            desk_in_tokens(":root[data-theme=\"dark\"] {"),
            muslin_dark,
            "dark --desk in :root changed",
        );
        for (id, light, dark) in DESKS {
            assert_eq!(
                desk_in_tokens(&format!("[data-backdrop=\"{id}\"] {{")),
                light,
                "{id}'s light --desk in tokens.css changed; change DESKS with it",
            );
            assert_eq!(
                desk_in_tokens(&format!(
                    ":root[data-theme=\"dark\"][data-backdrop=\"{id}\"],"
                )),
                dark,
                "{id}'s dark --desk in tokens.css changed; change DESKS with it",
            );
        }
    }

    #[test]
    fn appearance_decides_and_system_follows_the_mac() {
        let (_, light, dark) = DESKS[0];
        assert_eq!(desk("light", "muslin", true), light);
        assert_eq!(desk("dark", "muslin", false), dark);
        assert_eq!(desk("system", "muslin", true), dark);
        assert_eq!(desk("system", "muslin", false), light);
        assert_eq!(desk("", "muslin", false), light);
    }

    #[test]
    fn the_backdrop_decides_the_colour_and_an_unknown_one_is_muslin() {
        let (_, slate, slate_dark) = DESKS[5];
        assert_eq!(desk("light", "slate", false), slate);
        assert_eq!(desk("dark", "slate", false), slate_dark);
        assert_eq!(desk("light", "eggshell", false), DESKS[0].1);
    }
}
