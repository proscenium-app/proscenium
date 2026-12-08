// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/** Types for face-metrics.mjs, for the TypeScript test that uses it. */
type Style = "regular" | "bold" | "italic" | "boldItalic";
export interface Table {
  name: string;
  unitsPerEm: number;
  styles: Record<Style, { missing: number; runs: number[][] }>;
}
export const MEASURED_FACES: { table: string; files: Record<Style, string> }[];
export function styleWidths(bytes: Uint8Array): {
  name: string;
  unitsPerEm: number;
  missing: number;
  runs: number[][];
};
export function faceTable(files: Record<Style, string>, read?: (path: string) => Uint8Array): Table;
export function serializeTable(table: Table): string;
