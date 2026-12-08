// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The lines of text a PDF draws, read the way a reader copies text out of it:
 * each page's content streams, each run of text through its font's ToUnicode
 * map. For smoke, which reads what an export printed in every engine, the real
 * apps included, with nothing but pdf-lib.
 *
 * It reads what the app's own renderer writes (src/pdf/render.ts, through
 * pdf-lib): a text matrix set by `Tm` or moved by `Td`, and runs shown by `Tj`
 * or `TJ`. Runs on one baseline are one line, joined left to right; a line is
 * where its first run starts. It is no general PDF reader.
 */

/** A string's bytes, from a hex string `<…>` or a literal `(…)`. */
function bytesOf(token) {
  if (token.hex !== undefined) {
    const hex = token.hex.replace(/\s+/g, "");
    const padded = hex.length % 2 ? `${hex}0` : hex;
    const out = [];
    for (let i = 0; i < padded.length; i += 2)
      out.push(Number.parseInt(padded.slice(i, i + 2), 16));
    return out;
  }
  const out = [];
  const s = token.literal;
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "\\") {
      out.push(s.charCodeAt(i) & 0xff);
      continue;
    }
    const next = s[++i];
    const named = { n: 10, r: 13, t: 9, b: 8, f: 12 }[next];
    if (named !== undefined) out.push(named);
    else if (/[0-7]/.test(next)) {
      let oct = next;
      while (oct.length < 3 && /[0-7]/.test(s[i + 1] ?? "")) oct += s[++i];
      out.push(Number.parseInt(oct, 8) & 0xff);
    } else if (next !== undefined && next !== "\n") out.push(next.charCodeAt(0) & 0xff);
  }
  return out;
}

/** UTF-16BE hex to text. */
function utf16(hex) {
  const units = [];
  for (let i = 0; i + 4 <= hex.length; i += 4) units.push(Number.parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...units);
}

/** A ToUnicode CMap's codes and the text each stands for. */
export function cmapOf(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, src, dst] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(Number.parseInt(src, 16), utf16(dst));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, lo, hi, dst] of block[1].matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g,
    )) {
      const first = utf16(dst);
      const base = first.charCodeAt(first.length - 1);
      const head = first.slice(0, -1);
      for (let c = Number.parseInt(lo, 16), k = 0; c <= Number.parseInt(hi, 16); c++, k++) {
        map.set(c, head + String.fromCharCode(base + k));
      }
    }
  }
  return map;
}

/** The tokens of a content stream: operands and the operators that take them. */
function* tokens(src) {
  const re =
    /\s*(?:(<<)|(>>)|(\[)|(\])|<([0-9a-fA-F\s]*)>|\(((?:\\[\s\S]|[^\\()])*)\)|(\/[^\s/[\]<>()%]*)|([-+]?(?:\d+\.?\d*|\.\d+))|([A-Za-z'"*][A-Za-z0-9*]*)|(%[^\n]*)|(\S))/gy;
  let m = re.exec(src);
  while (m && m[0] !== "") {
    if (m[1]) yield { dict: "open" };
    else if (m[2]) yield { dict: "close" };
    else if (m[3]) yield { array: "open" };
    else if (m[4]) yield { array: "close" };
    else if (m[5] !== undefined) yield { hex: m[5] };
    else if (m[6] !== undefined) yield { literal: m[6] };
    else if (m[7] !== undefined) yield { name: m[7].slice(1) };
    else if (m[8] !== undefined) yield { number: Number(m[8]) };
    else if (m[9] !== undefined) yield { op: m[9] };
    if (re.lastIndex >= src.length) break;
    m = re.exec(src);
  }
}

/**
 * Every line of text `bytes` (a PDF) draws, page by page from the top:
 * `{ page, x, y, size, text }`, in points from the page's bottom left.
 */
export async function pdfLines(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, PDFStream, decodePDFRawStream } =
    await import("pdf-lib");
  const doc = await PDFDocument.load(bytes);
  const contentOf = (stream) => {
    const raw =
      stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
    let s = "";
    for (let i = 0; i < raw.length; i += 0x8000)
      s += String.fromCharCode(...raw.subarray(i, i + 0x8000));
    return s;
  };
  const lines = [];
  doc.getPages().forEach((pdfPage, pageIndex) => {
    const fonts = new Map();
    const resources = pdfPage.node.Resources();
    const fontDict = resources?.lookup(PDFName.of("Font"), PDFDict);
    for (const [key, ref] of fontDict?.entries() ?? []) {
      const font = doc.context.lookup(ref, PDFDict);
      const twoByte = String(font.get(PDFName.of("Subtype"))) === "/Type0";
      const toUnicode = font.lookup(PDFName.of("ToUnicode"));
      const map = toUnicode instanceof PDFStream ? cmapOf(contentOf(toUnicode)) : new Map();
      fonts.set(key.asString().slice(1), { twoByte, map });
    }
    const contents = pdfPage.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : contents
          ? [contents]
          : [];
    const runs = [];
    let font = null;
    let size = 0;
    let line = [1, 0, 0, 1, 0, 0];
    const operands = [];
    let array = null;
    let dicts = 0;
    const show = (strings) => {
      if (!font) return;
      let text = "";
      for (const s of strings) {
        const b = bytesOf(s);
        const step = font.twoByte ? 2 : 1;
        for (let i = 0; i + step <= b.length; i += step) {
          const code = font.twoByte ? (b[i] << 8) | b[i + 1] : b[i];
          text += font.map.get(code) ?? (font.twoByte ? "" : String.fromCharCode(code));
        }
      }
      if (text) runs.push({ x: line[4], y: line[5], size, text });
    };
    for (const stream of streams) {
      for (const t of tokens(contentOf(stream))) {
        if (t.dict) {
          dicts += t.dict === "open" ? 1 : -1;
          continue;
        }
        if (dicts > 0) continue;
        if (t.array === "open") {
          array = [];
          continue;
        }
        if (t.array === "close") {
          operands.push({ list: array ?? [] });
          array = null;
          continue;
        }
        if (array) {
          array.push(t);
          continue;
        }
        if (!t.op) {
          operands.push(t);
          continue;
        }
        const nums = operands.filter((o) => o.number !== undefined).map((o) => o.number);
        switch (t.op) {
          case "BT":
            line = [1, 0, 0, 1, 0, 0];
            break;
          case "Tf": {
            const name = operands.find((o) => o.name !== undefined)?.name;
            font = fonts.get(name) ?? null;
            size = nums[nums.length - 1] ?? size;
            break;
          }
          case "Tm":
            if (nums.length >= 6) line = nums.slice(-6);
            break;
          case "Td":
          case "TD":
            if (nums.length >= 2) {
              const [tx, ty] = nums.slice(-2);
              line = [
                line[0],
                line[1],
                line[2],
                line[3],
                line[4] + tx * line[0] + ty * line[2],
                line[5] + tx * line[1] + ty * line[3],
              ];
            }
            break;
          case "Tj":
          case "'":
          case '"':
            show(operands.filter((o) => o.hex !== undefined || o.literal !== undefined));
            break;
          case "TJ": {
            const list = operands.find((o) => o.list)?.list ?? [];
            show(list.filter((o) => o.hex !== undefined || o.literal !== undefined));
            break;
          }
        }
        operands.length = 0;
      }
    }
    const rows = new Map();
    for (const run of runs) {
      const key = run.y.toFixed(1);
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(run);
    }
    const pageLines = [...rows.values()].map((row) => {
      row.sort((a, b) => a.x - b.x);
      return {
        page: pageIndex + 1,
        x: row[0].x,
        y: row[0].y,
        size: row[0].size,
        text: row.map((r) => r.text).join(""),
      };
    });
    pageLines.sort((a, b) => b.y - a.y);
    lines.push(...pageLines);
  });
  return lines;
}
