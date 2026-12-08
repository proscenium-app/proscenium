// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Deep links into Settings: `openSettings("privacy")` from the Welcome notice,
 * `openSettings("formats")` from the document menu, a bare
 * `openSettings()` from ⌘, and the menu bar. A link may also name a place in
 * its section, which that section brings into view with the keyboard there:
 * the Plays screen's Edit Statuses… opens General at its statuses
 * (docs/app/organizing/workspace-model.md#WORK-105).
 *
 * A plain function rather than a prop, because the places that open Settings
 * are scattered — a menu entry, a notice, a plugin — and threading a callback
 * down to each of them is how the next one gets missed. The shell registers
 * the one sheet with `useSettingsSheet`; everything else just calls this.
 */
import { useCallback, useEffect, useState } from "react";
import type { SettingsSection } from "../app/settings/sections";

let show: ((section: SettingsSection) => void) | null = null;
/** A request made before the shell mounted, delivered when it does. */
let queued: SettingsSection | null = null;
/** Where the writer last was: a bare ⌘, reopens there, as a native Settings window does. */
let last: SettingsSection = "general";

/** A place inside a section that a link into Settings can name. */
export type SettingsSpot = "play-statuses";
/** The place the last open asked for, until its section takes it. */
let spot: SettingsSpot | null = null;

/**
 * Open Settings at `section` — or, with none, where the writer last left it —
 * and, with `at`, at that place in it.
 */
export function openSettings(section?: SettingsSection, at?: SettingsSpot): void {
  spot = at ?? null;
  const to = section ?? last;
  if (show) show(to);
  else queued = to;
}

/** Whether the last open asked for `which`: true once, and the ask is spent. */
export function takeSettingsSpot(which: SettingsSpot): boolean {
  if (spot !== which) return false;
  spot = null;
  return true;
}

/**
 * The shell's side: which section the sheet is showing, or null while it is
 * closed. Only one component may hold this at a time — the app has one sheet.
 */
export function useSettingsSheet(): {
  section: SettingsSection | null;
  setSection: (section: SettingsSection) => void;
  close: () => void;
} {
  const [section, setSectionState] = useState<SettingsSection | null>(null);
  const setSection = useCallback((to: SettingsSection) => {
    last = to;
    setSectionState(to);
  }, []);
  useEffect(() => {
    show = setSection;
    if (queued) {
      setSection(queued);
      queued = null;
    }
    return () => {
      if (show === setSection) show = null;
    };
  }, [setSection]);
  const close = useCallback(() => setSectionState(null), []);
  return { section, setSection, close };
}
