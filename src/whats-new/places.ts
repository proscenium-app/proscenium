// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where each Show Me goes (docs/app/preferences-and-help/tutorials.md#TUT-16):
 * what it opens, and the control it points at there, found as the tutorials'
 * coach finds a control, by its `data-tutorial` id. A place that needs a play
 * opens the writer's most recent one first, from the Plays screen.
 *
 * A place whose control may be missing names another to fall back to: the
 * running time is drawn only while Settings › Writing shows it and the script
 * has words, so its Show Me goes to that switch instead.
 */
import type { Settings } from "../storage/settings-model";
import type { PlaceId } from "./model";

/** What a place may ask the app to do. */
export interface PlaceActions {
  openExport: () => void;
  openSettings: (section: "appearance" | "writing") => void;
  openFormatEditor: () => void;
  /** The page view of the script, at its first page before the script. */
  openFrontPage: () => void;
}

export interface Place {
  /** The control's `data-tutorial` id. */
  target: string;
  /** A play has to be open for the control to be there. */
  needsPlay: boolean;
  /** What opens the place; nothing when the control is already in the window. */
  open?: (act: PlaceActions) => void;
  /** Where to point instead when the control is not there. */
  fallback?: { target: string; open: (act: PlaceActions) => void; say: string };
  /** A setting has the control hidden: Show Me goes to the fallback at once. */
  hiddenBy?: (settings: Settings) => boolean;
}

export const PLACES: Readonly<Record<PlaceId, Place>> = {
  "export-type": { target: "export-type", needsPlay: true, open: (a) => a.openExport() },
  "text-box": { target: "text-box", needsPlay: true, open: (a) => a.openFrontPage() },
  "running-time": {
    target: "running-time",
    needsPlay: true,
    hiddenBy: (s) => !s.runningTime,
    fallback: {
      target: "running-time-setting",
      open: (a) => a.openSettings("writing"),
      say: "Turn this on to see the play's running time in the status bar.",
    },
  },
  backdrop: { target: "backdrop", needsPlay: false, open: (a) => a.openSettings("appearance") },
  "format-fit": { target: "format-fit", needsPlay: false, open: (a) => a.openFormatEditor() },
};
