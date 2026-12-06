// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import {
  castOnPages,
  frontPageList,
  paginateBackMatter,
  paginateFrontMatter,
  readPageFile,
  minutesLabel,
} from "../layout";
import { anonymousFrontMatter, identityOf } from "../pdf/anonymous";
import { exportBaseName, type FrontSheet } from "../pdf/plan";
import { sidesNames as sidesNamesOf } from "../pdf/sides";
import { compareByWeight } from "../workspace";
import { scriptFileBase, type Workspace } from "./useWorkspace";
import { ExportPanel, hasPages, type ExportAction, type ExportFormat } from "./ExportPanel";
import { useSettings } from "../ui/settings-store";

export type { ExportAction, ExportFormat } from "./ExportPanel";

/**
 * The file type the last export of this session wrote, which File › Export…
 * opens on (docs/app/formatting/formats-and-layout.md#FMT-221): a PDF until
 * then. Print is not an export and leaves it as it is.
 */
let lastFormat: ExportFormat = "pdf";
/** Whether anything has been exported yet, so Export… can say it opened on the last type. */
let exportedOnce = false;
const remember = (type: ExportFormat) => {
  lastFormat = type;
  exportedOnce = true;
};

/** The file type a request opens the dialog on. */
function requested(request: ExportRequest): ExportFormat {
  return request.type ?? (request.last ? lastFormat : "pdf");
}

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

/** What the writer asked for: File ▸ Export…, Export PDF…, Export .docx…,
 * Export Play… or Print…. The one dialog does them all; the request only
 * decides which is the default. */
export interface ExportRequest {
  /**
   * Open on one character's sides rather than the whole script, or on one
   * actor's: their roles joined by " / ", as the Part picker names them.
   */
  sidesFor: string | null;
  /** Omitted: export. */
  action?: ExportAction;
  /**
   * The file type the dialog opens on; omitted, a PDF, or with `last` the
   * one the session last exported.
   */
  type?: ExportFormat;
  /** File › Export…: open on the file type the last export wrote. */
  last?: boolean;
  /**
   * Export Anonymous Copy…: the dialog opens with Anonymous copy ticked
   * (docs/app/formatting/formats-and-layout.md#FMT-208). Omitted, it opens
   * with the writer's name on it.
   */
  anonymous?: boolean;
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
 * So does the file type (docs/app/formatting/formats-and-layout.md#FMT-221):
 * a PDF, a .docx or an .odt of the same pages is still the same choice after
 * the part changes.
 *
 * So does the anonymous copy (docs/app/formatting/formats-and-layout.md#FMT-207):
 * it changes what the title page and the headers print, so the pages are laid
 * out again, and the choice survives changing the part. It is never saved —
 * each export starts with the writer's name on it, unless the writer asked
 * for an anonymous copy by name (docs/app/formatting/formats-and-layout.md#FMT-208).
 */
export function ExportDialog(props: {
  ws: Pick<
    Workspace,
    | "castWeights"
    | "frontMatter"
    | "format"
    | "fontNotice"
    | "scriptTitle"
    | "exporting"
    | "exportScript"
    | "exportFountain"
    | "fountainText"
    | "playTitle"
    | "layoutForExport"
    | "runningTime"
    | "layoutMeta"
    | "scriptPath"
  >;
  initialSidesFor: string | null;
  action: ExportAction;
  /** The menu item's request, as asked: each new one sets the file type it names. */
  request: ExportRequest;
  /** The whole play as one .zip (docs/app/keeping-work/storage-and-file-format.md#STOR-199). */
  onExportPlay?: () => void;
  onClose: () => void;
}) {
  const { ws } = props;
  const { runningTime: showTime } = useSettings();
  const { layoutForExport } = ws;
  const [sidesFor, setSidesFor] = useState<string | null>(props.initialSidesFor);
  const [frontChoice, setFrontChoice] = useState<FrontSheet[] | null>(null);
  const [anonymous, setAnonymous] = useState(!!props.request.anonymous);
  const [fileType, setFileType] = useState<ExportFormat>(() => requested(props.request));
  // Export .docx… with the dialog already open asks for a .docx, whatever the
  // writer switched it to since (docs/app/formatting/formats-and-layout.md#FMT-224).
  // A request for an anonymous copy ticks the box, and one that does not ask
  // leaves the writer's own tick as it is
  // (docs/app/formatting/formats-and-layout.md#FMT-208).
  useEffect(() => {
    setFileType(requested(props.request));
    if (props.request.anonymous) setAnonymous(true);
  }, [props.request]);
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
      runningTime={showTime && ws.runningTime ? minutesLabel(ws.runningTime.play) : null}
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
      fountainText={ws.fountainText}
      playName={ws.playTitle}
      identity={identity}
      fileName={(pages) =>
        exportBaseName(scriptFileBase(ws.scriptPath ?? ws.scriptTitle), {
          sidesFor: sidesNames ? sidesNamesOf(sidesNames) : [],
          pages,
          anonymous,
        })
      }
      action={props.action}
      typeFirst={!!props.request.last && !props.request.type}
      remembered={!!props.request.last && !props.request.type && exportedOnce}
      busy={ws.exporting ? props.action : null}
      onExport={({ action, ...opts }) => {
        if (action === "export") remember(fileType);
        // The script whole, or the play whole: nothing of the screen's
        // choices to hand on.
        if (action === "export" && !hasPages(fileType)) {
          if (fileType === "fountain") ws.exportFountain();
          else props.onExportPlay?.();
          props.onClose();
          return;
        }
        // The file's language is the play's, set in Play Language…
        // (docs/app/formatting/formats-and-layout.md#FMT-226).
        ws.exportScript({
          ...opts,
          sidesFor: sidesNames,
          anonymous,
          type: hasPages(fileType) ? fileType : "pdf",
          to: action === "print" ? "print" : "file",
        });
        props.onClose();
      }}
      onClose={props.onClose}
    />
  );
}
