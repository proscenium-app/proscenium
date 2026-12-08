// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useSyncExternalStore } from "react";
export function openHelp() {
  window.dispatchEvent(new Event("proscenium:help"));
}
export interface ExportFacts {
  open: boolean;
  range: boolean;
  rangeError: boolean;
  opening: boolean;
  preview: boolean;
  /** Anonymous copy is ticked; with it, the sheets that still name the writer. */
  anonymous: boolean;
  naming: string[];
  /** What the export writes (pdf, docx, odt, rtf), and the name the Save window will suggest. */
  fileType: string;
  fileName: string;
}
export const CLOSED_EXPORT: ExportFacts = {
  open: false,
  range: false,
  rangeError: false,
  opening: false,
  preview: false,
  anonymous: false,
  naming: [],
  fileType: "pdf",
  fileName: "",
};
const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => x === b[i])
    : a === b;
let facts: ExportFacts = CLOSED_EXPORT;
const listeners = new Set<() => void>();
export function publishExportFacts(next: ExportFacts) {
  if (
    Object.keys(next).every((k) =>
      same(next[k as keyof ExportFacts], facts[k as keyof ExportFacts]),
    )
  )
    return;
  facts = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export function useExportFacts() {
  return useSyncExternalStore(subscribe, () => facts);
}
/** The export sheet's facts as they are now, for a wait that runs outside render. */
export const exportFactsNow = () => facts;
/**
 * Show Me for the steps in a sheet: the Export screen's and the format
 * editor's own setters, registered while the sheet is open, each given the
 * lesson's value where it has one.
 */
export const tutorialActions = new Map<string, (value?: string) => void>();
