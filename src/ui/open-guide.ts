// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Proscenium Guide, docs.proscenium.ink, in the writer's browser: Help ›
 * Proscenium Guide and the Guide row in Help & Tutorials
 * (docs/app/preferences-and-help/tutorials.md#TUT-D102). The address is
 * Rust's, a go.proscenium.ink one in the allowlist
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-9); the page names none.
 * A browser that would not open says so: a press that opens nothing reads as
 * one the app dropped.
 */
import { settings } from "../storage";
import type { ToastSpec } from "./Toast";

export function openGuide(toast: (t: ToastSpec) => void): void {
  void settings
    .openGuide()
    .catch(() => toast({ kind: "error", title: "Could not open the Proscenium Guide." }));
}
