// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
/** Types for word-samples.mjs, for the TypeScript tests that use it. */
export interface Expected {
  /** A script element, a title-page or Characters-page field, or `omit`. */
  as: string;
  text: string;
  description?: string;
  dual?: boolean;
}
export interface WordSample {
  file: string;
  about: string;
  build(): { bytes: Uint8Array; expected: Expected[] };
}
export const WORD_SAMPLES: WordSample[];
export const TIDE: [kind: string, text: string][];
export function run(text: string, props?: string): string;
export function para(text: string, o?: Record<string, unknown>): string;
export function blank(n?: number): string;
export function pageBreak(): string;
export function stylesXml(font: string, extra?: string): string;
export function packageOf(parts: {
  body: string;
  styles: string;
  title?: string;
  header?: string;
  comments?: string;
  settings?: string;
}): Uint8Array;
export const LOW_WATER: Expected[];
