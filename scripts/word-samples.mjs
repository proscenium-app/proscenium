// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Synthetic Word documents set the ways playwrights set plays in Word, for the
 * import's fidelity tests (docs/app/importing/document-import.md#IMPT-105).
 *
 * Synthetic on purpose: fixtures ship with the code, so no writer's play is
 * one. The words are an original scene written for the tests, and a short
 * passage of Susan Glaspell's *Trifles* (1916, public domain in the United
 * States). The layouts follow the geometry of the app's own formats
 * (formats/dg-modern.json, formats/dg-traditional.json): a cue and a stage
 * direction 2.5 inches into the text in the modern layout, a direction 1.5
 * inches in and in parentheses in the traditional one.
 *
 * Each sample is a whole package as Word writes it: content types, the
 * relationships, styles with their geometry, settings, a running header,
 * comments and core properties where the sample has them, so it opens in Word
 * and in macOS's own reader (`textutil`). Each carries what a playwright meant
 * by every paragraph, `expected`, which the tests hold the reading against:
 * a script element, or the title-page or Characters-page field it belongs in,
 * or `omit` for what must not reach the play (a deleted line, a running header).
 *
 * It uses nothing but fflate, so smoke can build the same files in Node.
 */
import { strToU8, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const IN = 1440; // twips in an inch

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A run of text. `\t` is a tab, `\n` a soft return (Shift-Return), `\f` a
 * manual page break. `props` is the run's own formatting, as XML.
 */
export function run(text, props = "") {
  const inner = text
    .split(/([\t\n\f])/)
    .map((x) =>
      x === "\t"
        ? "<w:tab/>"
        : x === "\n"
          ? "<w:br/>"
          : x === "\f"
            ? '<w:br w:type="page"/>'
            : x
              ? `<w:t xml:space="preserve">${esc(x)}</w:t>`
              : "",
    )
    .join("");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${inner}</w:r>`;
}

/**
 * A paragraph. `o.style` is a style id; `o.jc` its alignment; `o.ind` its
 * indents in inches ({ left, hanging, firstLine }); `o.runs` raw runs in place
 * of `text`; `o.rPr` formatting for every run of `text`; `o.pPr` anything else
 * for the paragraph's properties.
 */
export function para(text, o = {}) {
  const ind = o.ind
    ? `<w:ind${o.ind.left != null ? ` w:left="${Math.round(o.ind.left * IN)}"` : ""}${o.ind.hanging != null ? ` w:hanging="${Math.round(o.ind.hanging * IN)}"` : ""}${o.ind.firstLine != null ? ` w:firstLine="${Math.round(o.ind.firstLine * IN)}"` : ""}/>`
    : "";
  const pPr = `${o.style ? `<w:pStyle w:val="${o.style}"/>` : ""}${o.pageBreakBefore ? "<w:pageBreakBefore/>" : ""}${o.tabs ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="left" w:pos="${Math.round(t * IN)}"/>`).join("")}</w:tabs>` : ""}${ind}${o.jc ? `<w:jc w:val="${o.jc}"/>` : ""}${o.pPr ?? ""}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${o.runs ?? (text ? run(text, o.rPr ?? "") : "")}</w:p>`;
}
/** An empty paragraph, as a writer makes space on a title page. */
export const blank = (n = 1) => "<w:p/>".repeat(n);
/** A paragraph holding only a page break, as Insert › Page Break makes one. */
export const pageBreak = () => `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;

const style = (id, name, { pPr = "", rPr = "", basedOn = "Normal", type = "paragraph" } = {}) =>
  `<w:style w:type="${type}" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/>${basedOn ? `<w:basedOn w:val="${basedOn}"/>` : ""}<w:qFormat/>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`;
const ind = (left, extra = "") => `<w:ind w:left="${Math.round(left * IN)}"${extra}/>`;

/** Word's styles part: Normal in `font` at 12 points, Title, Subtitle, and `extra`. */
export function stylesXml(font, extra = "") {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:caps/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style>${extra}</w:styles>`;
}

/** A whole Word package around a body: styles, settings, header, comments, title. */
export function packageOf({ body, styles, title, header, comments, settings = "" }) {
  const parts = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}${comments ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ""}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/settings" Target="settings.xml"/>${header ? `<Relationship Id="rId3" Type="${R}/header" Target="header1.xml"/>` : ""}${comments ? `<Relationship Id="rId4" Type="${R}/comments" Target="comments.xml"/>` : ""}</Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}<w:sectPr>${header ? '<w:headerReference w:type="default" r:id="rId3"/>' : ""}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="2160" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": styles,
    "word/settings.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/>${settings}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${title ? `<dc:title>${esc(title)}</dc:title>` : ""}<dc:creator>Writer</dc:creator></cp:coreProperties>`,
  };
  if (header)
    parts["word/header1.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="${W}">${header}</w:hdr>`;
  if (comments)
    parts["word/comments.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="${W}">${comments}</w:comments>`;
  return zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])));
}

/* ---------------------------------------------------------------- words */

/** The Tide Clock: an original scene, in script elements. */
export const TIDE = [
  ["act", "ACT ONE"],
  ["scene", "Scene 1"],
  [
    "action",
    "A ferry dock before dawn. Fog. A bench, and a station clock with no hands. MARA, forties, sits with a thermos.",
  ],
  ["character", "MARA"],
  ["dialogue", "You’re late."],
  ["action", "JONAH enters with a toolbox, out of breath."],
  ["character", "JONAH"],
  ["parenthetical", "(setting it down)"],
  ["dialogue", "The clock’s late. I’m exactly on time."],
  ["character", "MARA"],
  ["dialogue", "That clock hasn’t had hands since March."],
  ["dialogue", "Nobody’s fixed it. Nobody’s even asked."],
  ["character", "JONAH"],
  ["dialogue", "Then how do you know I’m late?"],
  ["action", "She pours him coffee. He doesn’t take it."],
  ["character", "MARA"],
  ["parenthetical", "(beat)"],
  ["dialogue", "Because the boat left."],
  ["character", "JONAH"],
  ["dialogue", "I timed it once, you know."],
  ["parenthetical", "(He taps the empty clock face.)"],
  ["dialogue", "Forty-one minutes, door to dock. Every single day."],
  ["action", "Gulls. The foghorn, twice."],
  ["character", "JONAH (cont’d)"],
  ["dialogue", "That’s the second boat."],
  ["scene", "Scene 2"],
  ["action", "Noon. The fog has lifted. The clock has one hand."],
  ["character", "MARA"],
  ["dialogue", "“Progress,” he says. It’s pointing at nine."],
  ["character", "JONAH"],
  ["dialogue", "It’s pointing at nine somewhere."],
  ["action", "Lights fade."],
  ["centered", "END OF PLAY"],
];

/** Its title page and Characters page, each line with the field it belongs in. */
const TIDE_TITLE = [
  ["title", "THE TIDE CLOCK"],
  ["subtitle", "A Play in One Act"],
  ["by", "by"],
  ["authors", "Delphine Aster"],
];
const TIDE_CONTACT = [
  ["contact", "Delphine Aster"],
  ["contact", "12 Harbour Lane"],
  ["contact", "Port Ellery, ME 04000"],
  ["contact", "(555) 010-0142"],
  ["contact", "delphine@example.com"],
];
const TIDE_CAST = [
  ["characters", "MARA", "forties. Keeps the ferry office, and her own time."],
  ["characters", "JONAH", "thirties. Her brother-in-law. Handy, mostly."],
];
const TIDE_TIME = "The present. Late autumn.";
const TIDE_PLACE = "A ferry dock on a small northern island.";

/** What a sample expects of the reading, one entry per thing a writer typed. */
const expectScript = (lines) => lines.map(([as, text]) => ({ as, text }));
const tideFront = ({ contact = true, draft = true } = {}) => [
  { as: "title", text: "THE TIDE CLOCK" },
  { as: "subtitle", text: "A Play in One Act" },
  { as: "authors", text: "Delphine Aster" },
  ...(contact ? TIDE_CONTACT.map(([as, text]) => ({ as, text })) : []),
  ...(draft ? [{ as: "draftDate", text: "Draft 3, November 2026" }] : []),
  ...TIDE_CAST.map(([, name, description]) => ({ as: "characters", text: name, description })),
  { as: "time", text: TIDE_TIME },
  { as: "place", text: TIDE_PLACE },
];

/* -------------------------------------------- 1. DG Modern, built with styles */

/** A playwright's own template: paragraph styles carrying the DG Modern
 * geometry in Times New Roman, the title page in Word's Title and Subtitle. */
function dgModernStyled() {
  const styles = stylesXml(
    "Times New Roman",
    style("Act", "Act", { pPr: '<w:keepNext/><w:jc w:val="center"/>', rPr: "<w:b/><w:caps/>" }) +
      style("Scene", "Scene", {
        pPr: '<w:keepNext/><w:spacing w:before="240"/><w:jc w:val="center"/>',
        rPr: '<w:u w:val="single"/>',
      }) +
      style("StageDirection", "Stage Direction", {
        pPr: `<w:spacing w:before="240" w:after="240"/>${ind(2.5)}`,
      }) +
      style("Character", "Character", {
        pPr: `<w:keepNext/><w:spacing w:before="240"/>${ind(2.5)}`,
        rPr: "<w:caps/>",
      }) +
      style("Dialogue", "Dialogue") +
      style("Parenthetical", "Parenthetical", { pPr: `<w:keepNext/>${ind(2)}` }) +
      style("EndofPlay", "End of Play", {
        pPr: '<w:spacing w:before="480"/><w:jc w:val="center"/>',
        rPr: "<w:b/>",
      }),
  );
  const ids = {
    act: "Act",
    scene: "Scene",
    action: "StageDirection",
    character: "Character",
    dialogue: "Dialogue",
    parenthetical: "Parenthetical",
    centered: "EndofPlay",
  };
  // The cue style's All Caps shows a cue typed in lower case as capitals.
  const typed = (kind, text) => (kind === "character" && text === "MARA" ? "Mara" : text);
  const body =
    para("THE TIDE CLOCK", { style: "Title" }) +
    para("A Play in One Act", { style: "Subtitle" }) +
    blank(2) +
    para("by", { jc: "center" }) +
    para("Delphine Aster", { jc: "center" }) +
    blank(12) +
    TIDE_CONTACT.map(([, t]) => para(t)).join("") +
    blank() +
    para("Draft 3, November 2026") +
    pageBreak() +
    para("CHARACTERS", { jc: "center", rPr: '<w:u w:val="single"/>' }) +
    blank() +
    TIDE_CAST.map(([, name, d]) => para(`${name}, ${d}`)).join("") +
    blank() +
    para(`TIME: ${TIDE_TIME}`) +
    para(`PLACE: ${TIDE_PLACE}`) +
    pageBreak() +
    TIDE.map(([kind, text]) => para(typed(kind, text), { style: ids[kind] })).join("");
  return {
    bytes: packageOf({ body, styles, title: "Stage Play Template" }),
    expected: [...tideFront(), ...expectScript(TIDE)],
  };
}

/* ------------------------------------- 2. the same layout, built by hand */

/** DG Modern again, typed into Normal with no styles: cues pushed across with
 * the indent ruler, with five tabs or with spaces, directions on the ruler or
 * on tabs, parentheticals a half inch short of the cue. */
function dgModernByHand() {
  const styles = stylesXml("Times New Roman");
  let cue = 0;
  const line = ([kind, text]) => {
    switch (kind) {
      case "act":
        return para(text, { jc: "center", rPr: "<w:b/>" });
      case "scene":
        return blank() + para(text, { jc: "center", rPr: '<w:u w:val="single"/>' });
      case "character":
        // Three ways a cue is pushed across the page, in turn.
        cue++;
        return (
          blank() +
          (cue % 3 === 1
            ? para(text, { ind: { left: 2.5 } })
            : cue % 3 === 2
              ? para(`\t\t\t\t\t${text}`)
              : para(`${" ".repeat(30)}${text}`))
        );
      case "parenthetical":
        return para(text, { ind: { left: 2 } });
      case "dialogue":
        return para(text);
      case "centered":
        return blank(2) + para(text, { jc: "center" });
      default:
        // Directions on the ruler, and one typed after five tabs.
        return (
          blank() +
          (text.startsWith("Gulls")
            ? para(`\t\t\t\t\t${text}`)
            : para(text, { ind: { left: 2.5 } }))
        );
    }
  };
  const body =
    blank(10) +
    para("THE TIDE CLOCK", { jc: "center", rPr: "<w:b/>" }) +
    blank() +
    para("A Play in One Act", { jc: "center" }) +
    blank(2) +
    para("by", { jc: "center" }) +
    blank() +
    para("Delphine Aster", { jc: "center" }) +
    blank(14) +
    TIDE_CONTACT.map(([, t]) => para(t)).join("") +
    blank() +
    para("Draft 3, November 2026") +
    pageBreak() +
    para("CHARACTERS", { jc: "center", rPr: '<w:u w:val="single"/>' }) +
    blank() +
    // A hanging indent: the name, a tab, and the description wrapped under it.
    TIDE_CAST.map(
      ([, name, d]) => para(`${name}\t${d}`, { ind: { left: 1.5, hanging: 1.5 } }) + blank(),
    ).join("") +
    blank() +
    para(`TIME:\t${TIDE_TIME}`, { ind: { left: 1.5, hanging: 1.5 } }) +
    blank() +
    para(`PLACE:\t${TIDE_PLACE}`, { ind: { left: 1.5, hanging: 1.5 } }) +
    pageBreak() +
    TIDE.map(line).join("");
  return {
    bytes: packageOf({ body, styles }),
    expected: [...tideFront(), ...expectScript(TIDE)],
  };
}

/* ---------------------------------- 3. a traditional manuscript, by hand */

/** Centered capitals for every cue, speeches margin to margin, directions
 * 1.5 inches in, in parentheses and italic; act and scene headings centered and
 * underlined; one personal direction run into the start of its speech. */
function traditional() {
  const styles = stylesXml("Times New Roman");
  const words = TIDE.map(([kind, text]) =>
    kind === "action"
      ? ["action", `(${text})`]
      : kind === "scene"
        ? ["scene", text.toUpperCase()]
        : [kind, text],
  );
  // "(setting it down)" runs into its speech, as many traditional scripts set it.
  const at = words.findIndex(([, t]) => t === "(setting it down)");
  words.splice(at, 2, ["dialogue", `(setting it down) ${words[at + 1][1]}`]);
  const line = ([kind, text]) => {
    switch (kind) {
      case "act":
      case "scene":
        return blank() + para(text, { jc: "center", rPr: '<w:u w:val="single"/>' });
      case "character":
        return blank() + para(text, { jc: "center" });
      case "parenthetical":
        return para(text, { ind: { left: 1 }, rPr: "<w:i/>" });
      case "dialogue":
        return para(text);
      case "centered":
        return blank(2) + para(text, { jc: "center" });
      default:
        return blank() + para(text, { ind: { left: 1.5 }, rPr: "<w:i/>" });
    }
  };
  const body =
    blank(12) +
    para("THE TIDE CLOCK", { jc: "center" }) +
    para("A Play in One Act", { jc: "center" }) +
    blank(2) +
    para("by", { jc: "center" }) +
    para("Delphine Aster", { jc: "center" }) +
    blank(16) +
    TIDE_CONTACT.map(([, t]) => para(t, { jc: "right" })).join("") +
    pageBreak() +
    para("CAST OF CHARACTERS", { jc: "center" }) +
    blank() +
    TIDE_CAST.map(([, name, d]) => para(`${name}, ${d}`)).join("") +
    blank() +
    para(`TIME: ${TIDE_TIME}`) +
    para(`PLACE: ${TIDE_PLACE}`) +
    pageBreak() +
    words.map(line).join("");
  return {
    bytes: packageOf({ body, styles }),
    expected: [...tideFront({ draft: false }), ...expectScript(words)],
  };
}

/* ------------------------------------------------ 4. a ten-minute comedy */

const VALIDATION = [
  [
    "action",
    "AT RISE: A parking garage’s validation booth. A bell. A sign: PLEASE HAVE TICKET READY. The CLERK reads a paperback.",
  ],
  ["action", "WENDELL approaches, patting every pocket he owns."],
  ["character", "WENDELL"],
  ["dialogue", "I had it. I had it in my hand."],
  ["character", "CLERK"],
  ["parenthetical", "(not looking up)"],
  ["dialogue", "Everyone had it in their hand."],
  ["character", "WENDELL"],
  ["dialogue", "Can’t you just — look me up? I’m in the system."],
  ["character", "CLERK"],
  ["dialogue", "Sir, there is no system. There’s a shoebox."],
  ["action", "The CLERK produces a shoebox. It is full of tickets."],
  ["character", "WENDELL"],
  ["dialogue", "Mine’s the blue one."],
  ["character", "CLERK"],
  ["dialogue", "They’re all the blue one."],
  ["action", "A long look. The bell rings, by itself. Blackout."],
  ["centered", "END OF PLAY"],
];

/** A ten-minute comedy: a title page, a Characters page with a casting note and
 * the time and place, AT RISE, and END OF PLAY, set in a 12-point Courier the
 * writer kept from an old template, with cues on tab stops. */
function tenMinute() {
  const styles = stylesXml("Courier New");
  const line = ([kind, text]) => {
    switch (kind) {
      case "character":
        return blank() + para(`\t${text}`, { tabs: [3.5] });
      case "parenthetical":
        return para(`\t${text}`, { tabs: [3] });
      case "dialogue":
        return para(text, { ind: { left: 1 } });
      case "centered":
        return blank(2) + para(text, { jc: "center" });
      default:
        return blank() + para(text);
    }
  };
  const body =
    blank(8) +
    para("PARKING VALIDATION", { jc: "center", rPr: "<w:b/>" }) +
    para("a ten-minute comedy", { jc: "center" }) +
    blank() +
    para("by Ash Penhallow", { jc: "center" }) +
    blank(18) +
    para("ash.penhallow@example.com") +
    para("(555) 010-0177") +
    pageBreak() +
    para("CHARACTERS", { rPr: "<w:b/>" }) +
    blank() +
    para("WENDELL: fifties. Has lost his ticket, and some dignity.") +
    para("CLERK: any age. Unflappable.") +
    blank() +
    para("The Clerk may be played by an actor of any gender.") +
    blank() +
    para("SETTING", { rPr: "<w:b/>" }) +
    para("The validation booth of a parking garage. Thursday, 4:59 p.m.") +
    pageBreak() +
    VALIDATION.map(line).join("");
  return {
    bytes: packageOf({ body, styles }),
    expected: [
      { as: "title", text: "PARKING VALIDATION" },
      { as: "subtitle", text: "a ten-minute comedy" },
      { as: "authors", text: "Ash Penhallow" },
      { as: "contact", text: "ash.penhallow@example.com" },
      { as: "contact", text: "(555) 010-0177" },
      {
        as: "characters",
        text: "WENDELL",
        description: "fifties. Has lost his ticket, and some dignity.",
      },
      { as: "characters", text: "CLERK", description: "any age. Unflappable." },
      { as: "productionNotes", text: "The Clerk may be played by an actor of any gender." },
      { as: "setting", text: "The validation booth of a parking garage. Thursday, 4:59 p.m." },
      ...expectScript(VALIDATION),
    ],
  };
}

/* ---------------------------------------------------- 5. a messy draft */

const ins = (id, xml) =>
  `<w:ins w:id="${id}" w:author="Reader" w:date="2026-11-30T10:00:00Z">${xml}</w:ins>`;
const del = (id, text) =>
  `<w:del w:id="${id}" w:author="Reader" w:date="2026-11-30T10:00:00Z"><w:r><w:delText xml:space="preserve">${esc(text)}</w:delText></w:r></w:del>`;

/** A draft that has been through a few hands: a running header with the
 * author's name, the title and by-line run straight into the play with no
 * page break, cues and speeches in one paragraph split by soft returns, a whole
 * exchange typed as one paragraph, a manual page break mid-scene, a reader's
 * tracked changes and comments left in, smart quotes, a cue typed in lower case
 * under All Caps, a non-breaking hyphen, a shouted one-word speech, and two
 * speeches side by side in a table. */
function messy() {
  const styles = stylesXml("Times New Roman");
  const centered = (text, o = {}) => blank() + para(text, { jc: "center", ...o });
  const body =
    para("THE TIDE CLOCK", { jc: "center", rPr: "<w:b/>" }) +
    para("by Delphine Aster", { jc: "center" }) +
    blank(2) +
    centered("ACT ONE") +
    centered("Scene 1") +
    blank() +
    para("A ferry dock before dawn. Fog. A bench, and a station clock with no hands.", {
      ind: { left: 2.5 },
    }) +
    // A cue and its speech in one paragraph, split by a soft return.
    blank() +
    para("MARA\nYou’re late.", { ind: { left: 0 } }) +
    blank() +
    para("JONAH\n(setting it down)\nThe clock’s late. I’m exactly on time.") +
    blank() +
    // A reader's change: "April" deleted for "March", tracked; and a comment.
    para("", {
      runs:
        run("MARA") +
        "<w:r><w:br/></w:r>" +
        run("That clock hasn’t had hands since ") +
        del(1, "April") +
        ins(2, run("March")) +
        run(". ") +
        '<w:commentRangeStart w:id="0"/>' +
        run("Nobody’s fixed it.") +
        '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>',
    }) +
    // A whole paragraph deleted by the reader, tracked: its words must not come in.
    `<w:p><w:pPr><w:rPr>${'<w:del w:id="3" w:author="Reader" w:date="2026-11-30T10:00:00Z"/>'}</w:rPr></w:pPr>${del(4, "JONAH\tWait, which boat?")}</w:p>` +
    blank() +
    // A whole exchange typed as one paragraph, blank lines made with soft returns.
    para("JONAH\nThen how do you know I’m late?\n\nMARA\nBecause the boat left.") +
    blank() +
    para("She pours him coffee. He doesn’t take it.\f", { ind: { left: 2.5 } }) +
    // A cue typed in lower case, shown in capitals by All Caps.
    centered("", { runs: run("jonah", "<w:caps/>") }) +
    para("", {
      runs:
        run("Forty-one minutes, door") +
        "<w:r><w:noBreakHyphen/></w:r>" +
        run("to") +
        "<w:r><w:noBreakHyphen/></w:r>" +
        run("dock."),
    }) +
    centered("MARA") +
    para("NO!") +
    blank() +
    // Two speeches at once, side by side in a two-column table.
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="4680"/><w:gridCol w:w="4680"/></w:tblGrid><w:tr><w:tc>${para("MARA", { jc: "center" })}${para("Don’t.")}</w:tc><w:tc>${para("JONAH", { jc: "center" })}${para("Don’t.")}</w:tc></w:tr></w:tbl>` +
    blank() +
    para("Lights fade.", { ind: { left: 2.5 } }) +
    centered("END OF PLAY");
  return {
    bytes: packageOf({
      body,
      styles,
      header: para("Delphine Aster / THE TIDE CLOCK / Draft 4", { style: "Header", jc: "right" }),
      comments: `<w:comment w:id="0" w:author="Reader" w:date="2026-11-30T10:00:00Z" w:initials="R">${para("Cut this line?")}</w:comment>`,
      title: "THE TIDE CLOCK",
    }),
    expected: [
      { as: "title", text: "THE TIDE CLOCK" },
      { as: "authors", text: "Delphine Aster" },
      { as: "omit", text: "Draft 4" },
      { as: "omit", text: "April" },
      { as: "omit", text: "Wait, which boat?" },
      { as: "act", text: "ACT ONE" },
      { as: "scene", text: "Scene 1" },
      {
        as: "action",
        text: "A ferry dock before dawn. Fog. A bench, and a station clock with no hands.",
      },
      { as: "character", text: "MARA" },
      { as: "dialogue", text: "You’re late." },
      { as: "character", text: "JONAH" },
      { as: "parenthetical", text: "(setting it down)" },
      { as: "dialogue", text: "The clock’s late. I’m exactly on time." },
      { as: "character", text: "MARA" },
      { as: "dialogue", text: "That clock hasn’t had hands since March. Nobody’s fixed it." },
      { as: "character", text: "JONAH" },
      { as: "dialogue", text: "Then how do you know I’m late?" },
      { as: "character", text: "MARA" },
      { as: "dialogue", text: "Because the boat left." },
      { as: "action", text: "She pours him coffee. He doesn’t take it." },
      { as: "character", text: "JONAH" },
      { as: "dialogue", text: "Forty-one minutes, door-to-dock." },
      { as: "character", text: "MARA" },
      { as: "dialogue", text: "NO!" },
      { as: "character", text: "MARA" },
      { as: "dialogue", text: "Don’t." },
      { as: "character", text: "JONAH", dual: true },
      { as: "dialogue", text: "Don’t." },
      { as: "action", text: "Lights fade." },
      { as: "centered", text: "END OF PLAY" },
      { as: "action", text: "Comments from the original document" },
      { as: "action", text: "Cut this line?" },
    ],
  };
}

/* --------------------------- 6. a reading edition: the cue run into the speech */

const TRIFLES = [
  ["COUNTY ATTORNEY", "[Rubbing his hands.] This feels good. Come up to the fire, ladies."],
  ["MRS. PETERS", "[After taking a step forward.] I’m not — cold."],
  [
    "SHERIFF",
    "[Unbuttoning his overcoat and stepping away from the stove as if to mark the beginning of official business.] Now, Mr. Hale, before we move things, you explain to Mr. Henderson just what you saw when you came here yesterday morning.",
  ],
  [
    "COUNTY ATTORNEY",
    "By the way, has anything been moved? Are things just as you left them yesterday?",
  ],
  ["SHERIFF", "[Looking about.] It’s just the same."],
];

/** The opening of *Trifles* as a reading edition sets it, and as a writer who
 * typed a play like a novel sets it: each speech one paragraph, its speaker's
 * name first and a full stop after it. */
function readingEdition() {
  const styles = stylesXml("Georgia");
  const body =
    para("TRIFLES", { jc: "center", rPr: "<w:b/>" }) +
    para("by Susan Glaspell", { jc: "center" }) +
    blank() +
    para("CHARACTERS", { jc: "center" }) +
    para("GEORGE HENDERSON, County Attorney") +
    para("HENRY PETERS, Sheriff") +
    para("LEWIS HALE, A Neighboring Farmer") +
    para("MRS. PETERS") +
    para("MRS. HALE") +
    blank() +
    para(
      "SCENE: The kitchen in the now abandoned farmhouse of JOHN WRIGHT, a gloomy kitchen, and left without having been put in order.",
      { rPr: "<w:i/>" },
    ) +
    blank() +
    TRIFLES.map(([name, speech]) =>
      para(`${name}. ${speech}`, { ind: { left: 0.5, hanging: 0.5 } }),
    ).join("");
  return {
    bytes: packageOf({ body, styles }),
    expected: [
      { as: "title", text: "TRIFLES" },
      { as: "authors", text: "Susan Glaspell" },
      { as: "characters", text: "GEORGE HENDERSON", description: "County Attorney" },
      { as: "characters", text: "HENRY PETERS", description: "Sheriff" },
      { as: "characters", text: "LEWIS HALE", description: "A Neighboring Farmer" },
      { as: "characters", text: "MRS. PETERS" },
      { as: "characters", text: "MRS. HALE" },
      {
        as: "setting",
        text: "The kitchen in the now abandoned farmhouse of JOHN WRIGHT, a gloomy kitchen, and left without having been put in order.",
      },
      ...TRIFLES.flatMap(([name, speech]) => [
        { as: "character", text: name },
        { as: "dialogue", text: speech },
      ]),
    ],
  };
}

/* ------------------------------ 7. a template's own names for its styles */

/** The Tide Clock in a downloaded template whose styles are named its own way:
 * "Character Name", "Dialog", "Stage Directions - Indented", "Parenthetical
 * (wryly)", "Act Title", "Scene Title", and a "Cast List" for the Characters page. */
function templateNames() {
  const styles = stylesXml(
    "Times New Roman",
    style("ActTitle", "Act Title", { pPr: '<w:jc w:val="center"/>', rPr: "<w:b/>" }) +
      style("SceneTitle", "Scene Title", { pPr: '<w:jc w:val="center"/>' }) +
      style("StageDirections-Indented", "Stage Directions - Indented", {
        pPr: ind(2.5),
        rPr: "<w:i/>",
      }) +
      style("CharacterName", "Character Name", { pPr: ind(2.5), rPr: "<w:caps/>" }) +
      style("Dialog", "Dialog") +
      style("Parentheticalwryly", "Parenthetical (wryly)", { pPr: ind(2) }) +
      style("CastList", "Cast List", { pPr: ind(1.5, ' w:hanging="2160"') }) +
      style("TitlePage", "Title Page", { pPr: '<w:jc w:val="center"/>' }),
  );
  const ids = {
    act: "ActTitle",
    scene: "SceneTitle",
    action: "StageDirections-Indented",
    character: "CharacterName",
    dialogue: "Dialog",
    parenthetical: "Parentheticalwryly",
    centered: "SceneTitle",
  };
  const body =
    para("THE TIDE CLOCK", { style: "TitlePage" }) +
    para("A Play in One Act", { style: "TitlePage" }) +
    para("by", { style: "TitlePage" }) +
    para("Delphine Aster", { style: "TitlePage" }) +
    blank(10) +
    TIDE_CONTACT.map(([, t]) => para(t)).join("") +
    pageBreak() +
    para("CHARACTERS", { style: "CastList" }) +
    TIDE_CAST.map(([, name, d]) => para(`${name}\t${d}`, { style: "CastList" })).join("") +
    para(`TIME:\t${TIDE_TIME}`, { style: "CastList" }) +
    para(`PLACE:\t${TIDE_PLACE}`, { style: "CastList" }) +
    pageBreak() +
    TIDE.map(([kind, text]) => para(text, { style: ids[kind] })).join("");
  return {
    bytes: packageOf({ body, styles }),
    // END OF PLAY in a heading's style reads as that heading's element.
    expected: [
      ...tideFront({ draft: false }),
      ...expectScript(TIDE.map(([k, t]) => (k === "centered" ? ["scene", t] : [k, t]))),
    ],
  };
}

/* ------------------------------ 8. a different geometry, an agent's block */

const GLASSHOUSE = [
  ["scene", "SCENE ONE"],
  ["action", "A greenhouse at night. Torchlight. PIM, a botanist, crouches by a crate."],
  ["character", "PIM"],
  ["dialogue", "Don’t touch the orchids."],
  ["character", "OSKAR (into phone)"],
  ["dialogue", "She says don’t touch the orchids."],
  ["action", "A crash, off."],
  ["character", "PIM"],
  ["parenthetical", "(standing)"],
  ["dialogue", "That was the orchids."],
  ["character", "OSKAR"],
  ["dialogue", "I didn’t touch anything."],
  ["parenthetical", "(beat)"],
  ["dialogue", "The cat did."],
  ["action", "The torch dies."],
  ["centered", "END OF SCENE ONE"],
];

/** Another writer's geometry, typed by hand in Courier New: speeches 1 inch
 * in, cues on a custom tab stop at 3 inches, directions italic at 2 inches,
 * parentheticals at 2.5; a "Written by" title page with an agent's block, and
 * the characters' names on lines of their own with each description below. */
function glasshouse() {
  const body =
    blank(8) +
    para("GLASSHOUSE", { jc: "center", rPr: '<w:b/><w:u w:val="single"/>' }) +
    blank(2) +
    para("Written by", { jc: "center" }) +
    para("Noor Calloway", { jc: "center" }) +
    blank(12) +
    para("Represented by") +
    para("Fern & Partners") +
    para("agent@example.com") +
    pageBreak() +
    para("THE CHARACTERS", { jc: "center", rPr: "<w:b/>" }) +
    blank() +
    para("PIM", { rPr: "<w:b/>" }) +
    para("A botanist. Forties. Precise.", { ind: { left: 0.5 } }) +
    blank() +
    para("OSKAR", { rPr: "<w:b/>" }) +
    para("Her assistant. Twenties. Not precise.", { ind: { left: 0.5 } }) +
    blank() +
    para("TIME AND PLACE: A greenhouse, now.") +
    pageBreak() +
    GLASSHOUSE.map(([kind, text]) =>
      kind === "scene"
        ? para(text, { jc: "center", rPr: "<w:b/>" })
        : kind === "character"
          ? blank() + para(`\t${text}`, { tabs: [3] })
          : kind === "dialogue"
            ? para(text, { ind: { left: 1 } })
            : kind === "parenthetical"
              ? para(text, { ind: { left: 2.5 } })
              : kind === "centered"
                ? blank() + para(text, { jc: "center" })
                : blank() + para(text, { ind: { left: 2 }, rPr: "<w:i/>" }),
    ).join("");
  return {
    bytes: packageOf({ body, styles: stylesXml("Courier New") }),
    expected: [
      { as: "title", text: "GLASSHOUSE" },
      { as: "authors", text: "Noor Calloway" },
      { as: "contact", text: "Represented by" },
      { as: "contact", text: "Fern & Partners" },
      { as: "contact", text: "agent@example.com" },
      { as: "characters", text: "PIM", description: "A botanist. Forties. Precise." },
      { as: "characters", text: "OSKAR", description: "Her assistant. Twenties. Not precise." },
      { as: "setting", text: "A greenhouse, now." },
      ...expectScript(GLASSHOUSE),
    ],
  };
}

/* ------------------------------ 9. the British layout */

const LADDER = [
  ["MAEVE", "You’ve brought the wrong ladder."],
  ["", "DECLAN looks at the ladder. It is the wrong ladder."],
  ["DECLAN", "It’s a ladder."],
  ["MAEVE", "It’s a stepladder, Declan."],
  ["DECLAN", "(defensive) It has steps."],
  ["", "Pause."],
  ["MAEVE", "Go home."],
];

/** The layout British plays are set in: a speaker's name, a colon and a tab,
 * then the speech, on a hanging indent; directions in italic at 1.5 inches. */
function wrongLadder() {
  const body =
    para("THE WRONG LADDER", { jc: "center", rPr: "<w:b/>" }) +
    para("by Ciarán Doyle-Ash", { jc: "center" }) +
    blank(2) +
    para("Scene 1", { rPr: "<w:b/>" }) +
    blank() +
    LADDER.map(([name, text]) =>
      name
        ? para(`${name}:\t${text}`, { ind: { left: 1.5, hanging: 1.5 } })
        : blank() + para(text, { ind: { left: 1.5 }, rPr: "<w:i/>" }) + blank(),
    ).join("");
  return {
    bytes: packageOf({ body, styles: stylesXml("Arial") }),
    expected: [
      { as: "title", text: "THE WRONG LADDER" },
      { as: "authors", text: "Ciarán Doyle-Ash" },
      { as: "scene", text: "Scene 1" },
      ...LADDER.flatMap(([name, text]) =>
        name
          ? [
              { as: "character", text: name },
              { as: "dialogue", text },
            ]
          : [{ as: "action", text }],
      ),
    ],
  };
}

/**
 * What *Low Water* means by each paragraph: a short play typed in macOS's
 * TextEdit and kept as the files TextEdit writes (src/import/fixtures/:
 * `low-water.rtf`, `low-water.docx` from its Word writer, `low-water.txt`),
 * so a reader other than this file's is measured too. Its title page and
 * CAST page end at page breaks; cues and directions sit 2.5 inches in.
 */
export const LOW_WATER = [
  { as: "title", text: "LOW WATER" },
  { as: "subtitle", text: "a play" },
  { as: "authors", text: "Imogen Vale" },
  { as: "contact", text: "Imogen Vale" },
  { as: "contact", text: "imogen.vale@example.com" },
  { as: "contact", text: "(555) 010-0190" },
  { as: "characters", text: "ROSALIND", description: "sixty. A retired lock-keeper." },
  { as: "characters", text: "TOMAS", description: "seventeen. Her neighbour’s boy." },
  { as: "characters", text: "A VOICE", description: "on the radio." },
  { as: "setting", text: "A canal lock in high summer." },
  ...expectScript([
    ["scene", "SCENE ONE"],
    ["action", "A canal lock. Morning. ROSALIND oils a gate."],
    ["character", "TOMAS"],
    ["dialogue", "You’re not supposed to do that anymore."],
    ["character", "ROSALIND"],
    ["parenthetical", "(not stopping)"],
    ["dialogue", "Nobody told the gate."],
    ["action", "TOMAS sits on the bollard."],
    ["character", "TOMAS"],
    ["dialogue", "They’re draining it Thursday."],
    ["dialogue", "The whole stretch. Down to the mud."],
    ["character", "ROSALIND"],
    ["dialogue", "Then I’ll oil it Wednesday."],
    ["character", "A VOICE (V.O.)"],
    ["dialogue", "— and that’s the shipping forecast."],
    ["action", "She switches off the radio."],
    ["centered", "END OF SCENE"],
    ["scene", "SCENE TWO"],
    ["action", "Thursday. The lock is empty."],
    ["character", "TOMAS"],
    ["dialogue", "There’s a bicycle down there."],
    ["character", "ROSALIND"],
    ["dialogue", "That’s mine."],
    ["action", "Blackout."],
    ["centered", "END OF PLAY"],
  ]),
];

/** Every sample: its file name, what it imitates, and how to build it. */
export const WORD_SAMPLES = [
  {
    file: "Tide Clock (DG Modern styles).docx",
    about: "DG Modern, built with paragraph styles",
    build: dgModernStyled,
  },
  {
    file: "Tide Clock (DG Modern by hand).docx",
    about: "the same layout typed with tabs, spaces and indents, no styles",
    build: dgModernByHand,
  },
  {
    file: "Tide Clock (traditional).docx",
    about: "a traditional manuscript: centered capital cues, directions in parentheses",
    build: traditional,
  },
  {
    file: "Parking Validation.docx",
    about: "a ten-minute comedy: title page, Characters page, setting, END OF PLAY",
    build: tenMinute,
  },
  {
    file: "Tide Clock (messy draft).docx",
    about: "soft returns, page breaks, a header, tracked changes, comments, a side-by-side table",
    build: messy,
  },
  {
    file: "Trifles (reading edition).docx",
    about: "each speech one paragraph, the speaker's name run into it",
    build: readingEdition,
  },
  {
    file: "Tide Clock (template names).docx",
    about: "a template's own names for its styles",
    build: templateNames,
  },
  {
    file: "Glasshouse.docx",
    about: "another geometry by hand: a custom cue tab, an agent's block, names above descriptions",
    build: glasshouse,
  },
  {
    file: "The Wrong Ladder (UK).docx",
    about: "the British layout: NAME, colon, tab and speech on a hanging indent",
    build: wrongLadder,
  },
];
