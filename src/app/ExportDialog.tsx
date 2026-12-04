// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useRef, useState } from "react";
import {
  castOnPages,
  frontPageList,
  paginateBackMatter,
  paginateFrontMatter,
  readPageFile,
} from "../layout";
import { anonymousFrontMatter, identityOf } from "../pdf/anonymous";
import type { FrontSheet } from "../pdf/plan";
import type { ExportFileType } from "../storage/ipc";
import { compareByWeight } from "../workspace";
import type { Workspace } from "./useWorkspace";
import { ExportPanel, type ExportAction } from "./ExportPanel";

export type { ExportAction } from "./ExportPanel";

/**
 * The Part picker's sides: each character with lines, as `single` orders
 * them, and before an actor's first role there, one choice for all the roles
 * the actor plays, named with their names joined by " / ". `actors` are the
 * pages' entries; one that plays a single role adds nothing. `actors` in the
 * result gives each such choice's cue names.
 */
export function sidesChoices(
  single: readonly string[],
  entries: readonly (readonly string[])[],
): { characters: string[]; actors: Map<string, string[]> } {
  const has = new Set(single);
  const byFirst = new Map<string, string[]>();
  const actors = new Map<string, string[]>();
  for (const names of entries) {
    if (names.length < 2 || !names.some((name) => has.has(name))) continue;
    const label = names.join(" / ");
    if (has.has(label)) continue;
    const first = single.find((name) => names.includes(name)) ?? "";
    byFirst.set(first, [...(byFirst.get(first) ?? []), label]);
    actors.set(label, [...names]);
  }
  return {
    characters: single.flatMap((name) => [...(byFirst.get(name) ?? []), name]),
    actors,
  };
}

/** What the writer asked for: File ▸ Export PDF…, Export .docx…, Export
 * .odt… or Print…. The one dialog does them all; the request only decides
 * which is the default. */
export interface ExportRequest {
  /**
   * Open on one character's sides rather than the whole script, or on one
   * actor's: their roles joined by " / ", as the Part picker names them.
   */
  sidesFor: string | null;
  /** Omitted: export. */
  action?: ExportAction;
  /** The file type the dialog opens on; omitted, a PDF. */
  type?: ExportFileType;
}

/**
 * The export dialog's data: the play paginated once, on open. Kept out of
 * ExportPanel so the panel stays a pure function of pages — and out of the
 * app's render path, since nothing pays for pagination until the writer asks
 * to export or print.
 *
 * The Part select (whole script vs one character's sides) lives at
 * this level because changing it changes the PAGINATION, not a filter over it:
 * the panel is remounted (`key`) so its page selection starts fresh — a range
 * chosen against the script means nothing against the sides.
 *
 * The front-sheet choice lives here too, for the opposite reason: a title page
 * and a cast list mean the same thing in front of the sides as in front of the
 * script, so a choice the writer made survives changing the part. Until they
 * make one (`null`), the panel follows its default. The pages after the script
 * (docs/app/formatting/formats-and-layout.md#FMT-174) are in the same choice.
 *
 * So does the file type (docs/app/formatting/formats-and-layout.md#FMT-145):
 * a PDF, a .docx or an .odt of the same pages is still the same choice after
 * the part changes.
 *
 * So does the anonymous copy (docs/app/formatting/formats-and-layout.md#FMT-143):
 * it changes what the title page and the headers print, so the pages are laid
 * out again, and the choice survives changing the part. It is never saved —
 * each export starts with the writer's name on it.
 */
export function ExportDialog(props: {
  ws: Pick<
    Workspace,
    | "castWeights"
    | "frontMatter"
    | "format"
    | "fontNotice"
    | "scriptTitle"
    | "playLanguage"
    | "exporting"
    | "savePlayLanguage"
    | "openScriptKey"
    | "exportScript"
    | "layoutForExport"
    | "layoutMeta"
  >;
  initialSidesFor: string | null;
  action: ExportAction;
  /** The menu item's request, as asked: each new one sets the file type it names. */
  request: ExportRequest;
  onClose: () => void;
}) {
  const { ws } = props;
  const { layoutForExport } = ws;
  const [sidesFor, setSidesFor] = useState<string | null>(props.initialSidesFor);
  const [frontChoice, setFrontChoice] = useState<FrontSheet[] | null>(null);
  const [anonymous, setAnonymous] = useState(false);
  const [fileType, setFileType] = useState<ExportFileType>(props.request.type ?? "pdf");
  // Export .docx… with the dialog already open asks for a .docx, whatever the
  // writer switched it to since (docs/app/formatting/formats-and-layout.md#FMT-145).
  useEffect(() => setFileType(props.request.type ?? "pdf"), [props.request]);
  const [savingLanguage, setSavingLanguage] = useState<ExportAction | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const languageSavePending = useRef(false);
  // Anyone with lines can have sides, heaviest part first; an actor who
  // plays several roles (docs/app/formatting/formats-and-layout.md#FMT-186)
  // can have them all in one, named with slashes, just before their first.
  const { characters, actors } = useMemo(() => {
    const single = [...ws.castWeights.keys()]
      .filter((name) => (ws.castWeights.get(name)?.lines ?? 0) > 0)
      .sort((a, b) => compareByWeight(a, b, ws.castWeights));
    return sidesChoices(
      single,
      castOnPages(frontPageList(ws.frontMatter), ws.castWeights.keys()).map((entry) => entry.names),
    );
  }, [ws.castWeights, ws.frontMatter]);
  const sidesNames = (sidesFor && actors.get(sidesFor)) || sidesFor;
  const layout = useMemo(
    () => layoutForExport(sidesNames, anonymous),
    [layoutForExport, sidesNames, anonymous],
  );
  // The same pages the renderer draws, for the script and the sides alike.
  const fallbackTitle = ws.layoutMeta.title || ws.scriptTitle;
  const exportFrontMatter = useMemo(
    () => (anonymous ? anonymousFrontMatter(ws.frontMatter, fallbackTitle) : ws.frontMatter),
    [ws.frontMatter, anonymous, fallbackTitle],
  );
  const frontPages = useMemo(
    () => paginateFrontMatter(exportFrontMatter, ws.format),
    [exportFrontMatter, ws.format],
  );
  // The sheets after the script's last page, laid out as the renderer draws them.
  const backPages = useMemo(
    () => paginateBackMatter(exportFrontMatter, ws.format),
    [exportFrontMatter, ws.format],
  );
  const identity = useMemo(() => identityOf(ws.frontMatter), [ws.frontMatter]);
  // A page whose file says so starts unticked, before the script or after it
  // (docs/app/formatting/formats-and-layout.md#FMT-169).
  const leftOut = useMemo(
    () =>
      new Set(
        [...(ws.frontMatter.pages ?? []), ...(ws.frontMatter.backPages ?? [])]
          .filter((page) => !readPageFile(page.text).exports)
          .map((page) => page.id),
      ),
    [ws.frontMatter],
  );
  if (!layout) return null;
  return (
    <ExportPanel
      key={sidesFor ?? ""}
      scriptTitle={sidesFor ? `${ws.scriptTitle} — ${sidesFor} sides` : ws.scriptTitle}
      spec={ws.format}
      fontNotice={ws.fontNotice?.long ?? null}
      layout={layout}
      frontPages={frontPages}
      backPages={backPages}
      frontChoice={frontChoice}
      leftOut={leftOut}
      onFrontChoice={setFrontChoice}
      characters={characters}
      sidesFor={sidesFor}
      onSidesFor={setSidesFor}
      anonymous={anonymous}
      onAnonymous={setAnonymous}
      fileType={fileType}
      onFileType={setFileType}
      identity={identity}
      action={props.action}
      language={ws.playLanguage}
      languageError={languageError}
      busy={savingLanguage ?? (ws.exporting ? props.action : null)}
      onExport={async ({ language, action, ...opts }) => {
        if (languageSavePending.current) return;
        languageSavePending.current = true;
        setSavingLanguage(action);
        setLanguageError(null);
        try {
          if (!(await ws.savePlayLanguage(language, ws.openScriptKey))) {
            setLanguageError(
              "The language could not be saved. Check that this play is still open and writable, then try again.",
            );
            return;
          }
          ws.exportScript({
            ...opts,
            sidesFor: sidesNames,
            anonymous,
            type: fileType,
            to: action === "print" ? "print" : "file",
          });
          props.onClose();
        } finally {
          languageSavePending.current = false;
          setSavingLanguage(null);
        }
      }}
      onClose={props.onClose}
    />
  );
}
