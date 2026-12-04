// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The script faces' TTFs for PDF embedding (docs/app/formatting/formats-and-layout.md#FMT-D112:
 * each face's licence and copyright are in REUSE.toml, and its licence text in
 * LICENSES/ and beside the files; the editor's woff2 copies of Courier Prime
 * live in src/ui/fonts, and the page sets every other face from these files).
 * Vite fingerprints and bundles the files; fetched lazily only when an export
 * runs, and only the face the format sets
 * (docs/app/formatting/formats-and-layout.md#FMT-193).
 */
import {
  COURIER_PRIME,
  type FaceId,
  type FaceStyleKey,
  measuredFont,
  type ScriptFace,
} from "../format/faces";
import caladeaBoldItalicUrl from "./fonts/Caladea-BoldItalic.ttf?url";
import caladeaBoldUrl from "./fonts/Caladea-Bold.ttf?url";
import caladeaItalicUrl from "./fonts/Caladea-Italic.ttf?url";
import caladeaRegularUrl from "./fonts/Caladea-Regular.ttf?url";
import carlitoBoldItalicUrl from "./fonts/Carlito-BoldItalic.ttf?url";
import carlitoBoldUrl from "./fonts/Carlito-Bold.ttf?url";
import carlitoItalicUrl from "./fonts/Carlito-Italic.ttf?url";
import carlitoRegularUrl from "./fonts/Carlito-Regular.ttf?url";
import courierPrimeBoldItalicUrl from "./fonts/CourierPrime-BoldItalic.ttf?url";
import courierPrimeBoldUrl from "./fonts/CourierPrime-Bold.ttf?url";
import courierPrimeItalicUrl from "./fonts/CourierPrime-Italic.ttf?url";
import courierPrimeRegularUrl from "./fonts/CourierPrime-Regular.ttf?url";
import gelasioBoldItalicUrl from "./fonts/Gelasio-BoldItalic.ttf?url";
import gelasioBoldUrl from "./fonts/Gelasio-Bold.ttf?url";
import gelasioItalicUrl from "./fonts/Gelasio-Italic.ttf?url";
import gelasioRegularUrl from "./fonts/Gelasio-Regular.ttf?url";
import liberationMonoBoldItalicUrl from "./fonts/LiberationMono-BoldItalic.ttf?url";
import liberationMonoBoldUrl from "./fonts/LiberationMono-Bold.ttf?url";
import liberationMonoItalicUrl from "./fonts/LiberationMono-Italic.ttf?url";
import liberationMonoRegularUrl from "./fonts/LiberationMono-Regular.ttf?url";
import liberationSansBoldItalicUrl from "./fonts/LiberationSans-BoldItalic.ttf?url";
import liberationSansBoldUrl from "./fonts/LiberationSans-Bold.ttf?url";
import liberationSansItalicUrl from "./fonts/LiberationSans-Italic.ttf?url";
import liberationSansRegularUrl from "./fonts/LiberationSans-Regular.ttf?url";
import liberationSerifBoldItalicUrl from "./fonts/LiberationSerif-BoldItalic.ttf?url";
import liberationSerifBoldUrl from "./fonts/LiberationSerif-Bold.ttf?url";
import liberationSerifItalicUrl from "./fonts/LiberationSerif-Italic.ttf?url";
import liberationSerifRegularUrl from "./fonts/LiberationSerif-Regular.ttf?url";
import type { PdfFontBytes } from "./render";

const FILES: Record<Exclude<FaceId, "installed">, Record<FaceStyleKey, string>> = {
  "courier-prime": {
    regular: courierPrimeRegularUrl,
    bold: courierPrimeBoldUrl,
    italic: courierPrimeItalicUrl,
    boldItalic: courierPrimeBoldItalicUrl,
  },
  "courier-new": {
    regular: liberationMonoRegularUrl,
    bold: liberationMonoBoldUrl,
    italic: liberationMonoItalicUrl,
    boldItalic: liberationMonoBoldItalicUrl,
  },
  "times-new-roman": {
    regular: liberationSerifRegularUrl,
    bold: liberationSerifBoldUrl,
    italic: liberationSerifItalicUrl,
    boldItalic: liberationSerifBoldItalicUrl,
  },
  arial: {
    regular: liberationSansRegularUrl,
    bold: liberationSansBoldUrl,
    italic: liberationSansItalicUrl,
    boldItalic: liberationSansBoldItalicUrl,
  },
  georgia: {
    regular: gelasioRegularUrl,
    bold: gelasioBoldUrl,
    italic: gelasioItalicUrl,
    boldItalic: gelasioBoldItalicUrl,
  },
  calibri: {
    regular: carlitoRegularUrl,
    bold: carlitoBoldUrl,
    italic: carlitoItalicUrl,
    boldItalic: carlitoBoldItalicUrl,
  },
  cambria: {
    regular: caladeaRegularUrl,
    bold: caladeaBoldUrl,
    italic: caladeaItalicUrl,
    boldItalic: caladeaBoldItalicUrl,
  },
};

async function bytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not load embedded font ${url}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * The four files of the face a format sets its script in. An installed
 * font's are the very bytes the app measured
 * (docs/app/formatting/formats-and-layout.md#FMT-202).
 */
export async function loadPdfFonts(face: ScriptFace = COURIER_PRIME): Promise<PdfFontBytes> {
  if (face.id === "installed") {
    const font = measuredFont(face.name);
    if (!font) throw new Error(`${face.name} is not measured on this computer`);
    return { ...font.files, whole: font.whole };
  }
  const files = FILES[face.id];
  const [regular, bold, italic, boldItalic] = await Promise.all([
    bytes(files.regular),
    bytes(files.bold),
    bytes(files.italic),
    bytes(files.boldItalic),
  ]);
  return { regular, bold, italic, boldItalic };
}
