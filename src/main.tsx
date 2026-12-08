// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { isTauri } from "@tauri-apps/api/core";
import { applyStoredAccent } from "./ui/use-accent";
import { startScrollBars } from "./ui/scroll-bars";
import { startSystemAccent } from "./app/settings/system-accent";
import { startSystemCaret } from "./app/settings/system-caret";
import { pageErrorSignal } from "./diagnostics/page-error";
import { platform, telemetry } from "./storage/ipc";
import { setKeyStyle } from "./ui/keys";
import { setSystemTraits } from "./ui/system-traits";
import { setSystemWords } from "./ui/system-words";
import "./app/styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

// Before the first paint, not inside a mount effect: the accent decides the
// colour of every selection and fill on screen, and a frame of the wrong one is
// the kind of flash you see once and then cannot stop seeing.
applyStoredAccent();
// Follow Mac asks the Mac for its accent now, and again whenever the window comes forward.
startSystemAccent();
startSystemCaret();
// Scroll bars that take room are drawn in the backdrop's colours (scroll-bars.ts).
startScrollBars();

/*
 * A boot failure has to say so.
 *
 * An uncaught error before or during the first render leaves a window that is
 * simply blank — no message, no console in a release build, nothing to act on.
 * This puts the error where it can be read: on screen, for the writer.
 *
 * The diagnostics log keeps it as E-BOOT (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D5) — the
 * code, never the message, which can hold a path.
 */
function reportBootFailure(what: string, detail: string) {
  // Before React has drawn anything, #root holds only index.html's own launch
  // screen, which says nothing: that counts as blank.
  if (root && (root.childElementCount === 0 || root.querySelector(":scope > .launch-screen"))) {
    telemetry.record({ name: "error_shown", code: "E-BOOT" });
    root.innerHTML = "";
    const box = document.createElement("pre");
    box.setAttribute("role", "alert");
    box.style.cssText =
      "margin:0;padding:24px;font:12px/1.5 ui-monospace,monospace;" +
      "white-space:pre-wrap;color:#1f2933;background:#f4ecd8;height:100%;" +
      "box-sizing:border-box;overflow:auto";
    box.textContent = `Proscenium could not start.\n\n${what}\n${detail}`;
    root.appendChild(box);
  }
}

/*
 * Every uncaught error is also a crash signal (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D4): its
 * name and the top frame of its stack go to a crash file through IPC, never its
 * message. An `error` event with no Error behind it — a ResizeObserver notice,
 * a script another origin threw — says nothing about this app, and is skipped.
 */
window.addEventListener("error", (e) => {
  if (e.error instanceof Error) {
    const signal = pageErrorSignal(
      e.error,
      e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : "",
    );
    telemetry.pageError(signal.name, signal.frames);
  }
  reportBootFailure(String(e.message), e.error?.stack ?? `${e.filename}:${e.lineno}`);
});
window.addEventListener("unhandledrejection", (e) => {
  const signal = pageErrorSignal(e.reason, "", "UnhandledRejection");
  telemetry.pageError(signal.name, signal.frames);
  reportBootFailure("Unhandled rejection", String((e.reason as Error)?.stack ?? e.reason));
});

/*
 * What this system writes and calls things, from the capability record
 * (docs/engineering/cross-platform.md#PLAT-35), before the first render: every
 * key the app shows goes through one formatter (ui/keys.ts) and every
 * platform word through one store (ui/system-words.ts), which read it
 * synchronously. A record that cannot be read leaves a Mac's, which is what a
 * page that has not been told anything has always said.
 */
function render() {
  ReactDOM.createRoot(root as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void platform
  .capabilities()
  .then((caps) => {
    setKeyStyle(caps.keys);
    setSystemWords(caps.words);
    setSystemTraits({
      menuBar: caps.menuBar !== false,
      systemSpelling: caps.systemSpelling !== false,
      windowDrag: caps.windowDrag !== false,
      closeAt: caps.closeAt === "right" ? "right" : "left",
    });
    /* Where the system's spelling may not run (an iPad), no field has spell
       checking on: WebKit turns smart quotes and dashes off only for a field
       whose spell checking is off, and iPadOS's Smart Punctuation would
       otherwise rewrite a quote or a dash as it is typed, in the play's bytes,
       where no rule can undo it. A Mac turns those substitutions off for the
       whole app instead (src-tauri/src/smartsubs.rs). Every field inherits
       this from the body, sheets and menus included; a field that set
       spellcheck="true" would turn it back on, and none does. */
    if (caps.systemSpelling === false) document.body.spellcheck = false;
    /* macOS draws its traffic lights OVER the toolbar (`titleBarStyle:
       Overlay` in tauri.conf.json), so the toolbar's left group holds 70px
       clear for them, and a sheet keeps a strip of title bar above it. From
       the record, never the user agent: an iPad's WebKit says it is a Mac's,
       and an iPad has no traffic lights. And only in the native shell:
       browser dev runs in a browser on the same Mac, with no overlay, where
       the reserve would be a 70px hole with nothing in it. */
    if (isTauri() && caps.titleBarOverlay) document.documentElement.classList.add("is-macos");
  })
  .catch(() => {})
  .finally(render);

/*
 * Two frames on, the page has painted: WebKit may draw its own background
 * again. It is off from the window's first instant so that instant is the
 * desk rather than WebKit's grey or white (src-tauri/src/window_color.rs), and
 * back on after because a window left off would show that bare desk, not the
 * page, for a moment each time it comes back from behind another app's. A
 * window opened behind others gets no frames at all, so a timer stands in.
 */
let painted = false;
const pagePainted = () => {
  if (painted) return;
  painted = true;
  void platform.pagePainted().catch(() => {});
};
requestAnimationFrame(() => requestAnimationFrame(pagePainted));
window.setTimeout(pagePainted, 1000);
