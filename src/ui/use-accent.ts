// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The accents (docs/engineering/design-system.md#UI-D102): their names and swatches, and the first
 * paint.
 *
 * Seven CSS tokens describe every accent use in the app, and `data-accent` on
 * the document element says which set of seven is live. There is no colour
 * anywhere else in the stylesheet, so the whole app recolours in one paint —
 * including menus and toasts, which is why the attribute goes on `:root` rather
 * than on `.app-shell`: they render through a portal.
 *
 * **Gilt is the default** — theatre's own gold, and the only candidate that
 * reads as *this* theatre before a word is read. It is also the only one whose
 * fills carry ink text: gold on cream is 2.3:1, so exactly like macOS's Yellow
 * accent it splits into a fill (ink on gilt, 6.1:1) and a text colour (bronze
 * on paper, 5.1:1). The other four set `--accent-text = --accent`.
 *
 * The preference itself is a setting like any other (settings.json, through
 * `src/ui/settings-store.ts`, which keeps `data-accent` in step). This file
 * only has to get the FIRST frame right, before any of that has run.
 */
import {
  readMirror,
  browserStorage,
  type AccentId,
  type Appearance,
  type BackdropId,
  type PageColorId,
} from "../storage/settings-model";
import { applySystemAccent, rememberedSystemAccent } from "./system-accent";

export type { AccentId, BackdropId, PageColorId };

/*
 * The swatch and its name are the whole description: a colour needs no
 * sentence. Each accent used to carry one ("the house curtain", "the most
 * “writing” of the set"), and the last said System followed macOS, which it
 * never did: `system` was one fixed blue in tokens.css. It follows the Mac now
 * (accent.rs, ui/system-accent.ts) and is called Follow Mac, as the light and
 * dark choice is; the id stays, so a writer who chose it keeps it. Its swatch
 * here is the stand-in blue: Settings draws the Mac's own colour.
 */
export const ACCENTS = [
  { id: "gilt", name: "Gilt", swatch: "#c9a227" },
  { id: "velvet", name: "Velvet", swatch: "#7a3b6a" },
  { id: "inkblue", name: "Ink", swatch: "#34508c" },
  { id: "iris", name: "Iris", swatch: "#5b4e9e" },
  { id: "system", name: "Follow Mac", swatch: "#0a66e0" },
] as const satisfies readonly { id: AccentId; name: string; swatch: string }[];

export const DEFAULT_ACCENT: AccentId = "gilt";

/**
 * The backdrops (docs/engineering/design-system.md#UI-D113), named as the
 * accents are: for what they are made of. Their colours live in tokens.css
 * alone; Settings draws each swatch by setting `data-backdrop` on it.
 */
export const BACKDROPS = [
  { id: "muslin", name: "Muslin" },
  { id: "linen", name: "Linen" },
  { id: "bronze", name: "Bronze" },
  { id: "graphite", name: "Graphite" },
  { id: "baize", name: "Baize" },
  { id: "slate", name: "Slate" },
] as const satisfies readonly { id: BackdropId; name: string }[];

export const DEFAULT_BACKDROP: BackdropId = "muslin";

/** The page on screen (docs/engineering/design-system.md#UI-D113); its colour is tokens.css's. */
export const PAGE_COLORS = [
  { id: "cream", name: "Cream" },
  { id: "white", name: "White" },
] as const satisfies readonly { id: PageColorId; name: string }[];

export const DEFAULT_PAGE_COLOR: PageColorId = "cream";

/** `data-page-color` on the document element: the sheets' paper. */
export function applyPageColor(pageColor: PageColorId): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.pageColor = pageColor;
}

/** `data-backdrop` on the document element, and the chrome's theme colour with it. */
export function applyBackdrop(backdrop: BackdropId): void {
  if (typeof document === "undefined") return;
  if (document.documentElement.dataset.backdrop === backdrop) return;
  document.documentElement.dataset.backdrop = backdrop;
  applyThemeColor();
}

/**
 * Applied before React mounts, so the first paint is never the wrong colour —
 * a frame of the wrong accent is the kind of flash you see once and then cannot
 * stop seeing. Reads the settings mirror (or the pre-model accent key, on the
 * first launch after the upgrade); settings.json corrects it moments later if
 * the two ever disagree.
 */
export function applyStoredAccent(): void {
  const settings = readMirror(browserStorage());
  document.documentElement.dataset.accent = settings.accent;
  document.documentElement.dataset.backdrop = settings.backdrop;
  document.documentElement.dataset.pageColor = settings.pageColor;
  // The Mac's accent as it last answered, for Follow Mac; asked again at once (main.tsx).
  applySystemAccent(rememberedSystemAccent());
  applyAppearance(settings.appearance);
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (document.documentElement.dataset.appearance === "system") applyAppearance("system");
  });
  applyInterfaceTextSize(settings.interfaceTextSize);
}

export function applyAppearance(appearance: Appearance): void {
  if (typeof document === "undefined") return;
  const dark =
    appearance === "dark" ||
    (appearance === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.appearance = appearance;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  applyThemeColor();
}

/**
 * The page's chrome, the toolbar's and the status bar's own `--chrome`, as its
 * theme colour (`<meta name="theme-color">`), light or dark as the page now is.
 * An iPad paints it behind the page (the folder-picker plugin), so the strip
 * iPadOS keeps above the toolbar for its status bar and window controls, and
 * the home indicator's below the status bar, are the app's chrome rather than
 * the system's white or black (docs/engineering/cross-platform.md#PLAT-80).
 * Nothing else reads it.
 */
export function applyThemeColor(): void {
  // Only a page with styles has a chrome to name (a test's stand-in has none).
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return;
  if (typeof document.querySelector !== "function" || !document.head) return;
  const chrome = getComputedStyle(document.documentElement).getPropertyValue("--chrome").trim();
  if (!chrome) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  if (meta.content !== chrome) meta.content = chrome;
}

/** Shared tokens reach every portal while leaving the writing format alone. */
export function applyInterfaceTextSize(percent: number): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--ui-scale", String(percent / 100));
  document.documentElement.dataset.largeText = String(percent > 100);
}
