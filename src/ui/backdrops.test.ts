// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The backdrops and page colours in tokens.css against the rule that lets them
 * be a choice at all (docs/engineering/design-system.md#UI-D113): every
 * surface of every backdrop sits at Muslin's own WCAG luminance or further
 * from the ink (lighter by day, darker at night), so no label, no accent text
 * and no edge of the page reads worse under one than under Muslin. Only hue
 * and chroma move, and only so far that each stays a tinted neutral.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { BACKDROP_IDS, PAGE_COLOR_IDS } from "../storage/settings-model";
import { DAY_SURFACES, NIGHT_SURFACES } from "./system-accent";

const css = readFileSync(new URL("../app/styles/tokens.css", import.meta.url), "utf8");

const DAY_TOKENS = ["desk", "desk-deep", "rail", "chrome", "band", "findbar"] as const;
/** Bronze by day is the warmest, at 0.042; past this a surface is a colour, not a neutral. */
const MAX_CHROMA = 0.05;
const NIGHT_TOKENS = [...DAY_TOKENS, "paper", "cream"] as const;

/** The declarations of the first block that opens with `selector {`, after `from`. */
function block(selector: string, from = 0): Record<string, string> {
  const at = css.indexOf(`${selector} {`, from);
  if (at < 0) throw new Error(`tokens.css has no ${selector}`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** The backdrop blocks between a pair of markers, as id → declarations. */
function backdrops(scheme: "light" | "dark"): Map<string, Record<string, string>> {
  const start = css.indexOf(`/* backdrop:${scheme}:start */`);
  const end = css.indexOf(`/* backdrop:${scheme}:end */`);
  expect(start).toBeGreaterThan(0);
  const out = new Map<string, Record<string, string>>();
  const head = /\[data-backdrop="([a-z]+)"\]\s*\{/g;
  head.lastIndex = start;
  for (let m = head.exec(css); m && m.index < end; m = head.exec(css)) {
    if (out.has(m[1])) continue;
    out.set(m[1], block(css.slice(m.index, css.indexOf("{", m.index)).trim(), m.index));
  }
  return out;
}

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** OKLCH chroma, for how far a surface is from grey. */
function chroma(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return Math.hypot(a, bb);
}

const light = backdrops("light");
const dark = backdrops("dark");
const root = block(":root");
const rootDark = block(':root[data-theme="dark"]');

describe("the backdrops in tokens.css", () => {
  it("are the model's, in its order, by day and at night", () => {
    expect([...light.keys()]).toEqual([...BACKDROP_IDS]);
    expect([...dark.keys()]).toEqual([...BACKDROP_IDS]);
  });

  it("say Muslin again exactly as the app has always been", () => {
    for (const t of DAY_TOKENS) expect(light.get("muslin")?.[t]).toBe(root[t]);
    for (const t of NIGHT_TOKENS) expect(dark.get("muslin")?.[t]).toBe(rootDark[t]);
  });

  for (const id of BACKDROP_IDS) {
    it(`hold ${id} at Muslin's luminance or further from the ink`, () => {
      const day = light.get(id) ?? {};
      const night = dark.get(id) ?? {};
      for (const t of DAY_TOKENS) {
        expect(`${t} ${lum(day[t]) >= lum(root[t]) - 1e-9}`).toBe(`${t} true`);
        expect(chroma(day[t])).toBeLessThanOrEqual(MAX_CHROMA);
      }
      for (const t of NIGHT_TOKENS) {
        expect(`${t} ${lum(night[t]) <= lum(rootDark[t]) + 1e-9}`).toBe(`${t} true`);
        expect(chroma(night[t])).toBeLessThanOrEqual(MAX_CHROMA);
      }
      // The translucent menus are the chrome, as Muslin's are.
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(night.chrome.slice(i, i + 2), 16));
      expect(night.vibrant).toBe(`rgba(${r}, ${g}, ${b}, 0.94)`);
    });
  }

  it("never leave the surfaces Follow Mac derives its accent text against", () => {
    // system-accent.ts walks the Mac's colour until it reads on every one of
    // these; a backdrop surface past them would be one it never checked.
    // The tokens checked are the ones it names in Muslin (the desk's deeper
    // well carries no text).
    const darkestDay = Math.min(...DAY_SURFACES.map(lum));
    const lightestNight = Math.max(...NIGHT_SURFACES.map(lum));
    const dayText = DAY_TOKENS.filter((t) => DAY_SURFACES.includes(root[t]));
    const nightText = NIGHT_TOKENS.filter((t) => NIGHT_SURFACES.includes(rootDark[t]));
    expect(dayText).toEqual(["desk", "rail", "chrome"]);
    expect(nightText).toEqual(["desk", "rail", "chrome", "paper", "cream"]);
    for (const id of BACKDROP_IDS) {
      for (const t of dayText)
        expect(lum(light.get(id)?.[t] ?? "")).toBeGreaterThan(darkestDay - 1e-9);
      for (const t of nightText)
        expect(lum(dark.get(id)?.[t] ?? "")).toBeLessThan(lightestNight + 1e-9);
    }
  });
});

describe("the page colours in tokens.css", () => {
  it("are Cream, today's paper, and White, which only lifts it", () => {
    expect(PAGE_COLOR_IDS).toEqual(["cream", "white"]);
    const cream = block(":root", css.indexOf("--sheet:") - 40).sheet;
    expect(cream).toBe(root.paper);
    const white = block(':root[data-page-color="white"]').sheet;
    expect(lum(white)).toBeGreaterThan(lum(cream));
    // Never pure white: every neutral in the app is tinted.
    expect(white.toLowerCase()).not.toBe("#ffffff");
  });

  it("are the sheets' paper in both schemes, the cards' and menus' left alone", () => {
    const repin = css.slice(css.lastIndexOf(".play-page,"));
    expect(repin.slice(0, repin.indexOf("}"))).toContain("--paper: var(--sheet);");
    expect(rootDark.paper).not.toContain("--sheet");
  });
});
