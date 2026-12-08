// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToTrash, theTrash, trashedDetail } from "../ui/system-words";
import { keyStyle, pressed } from "../ui/keys";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CommentsFeed } from "../comments";
import {
  errorShown,
  playOpened,
  reportState,
  surfaceShown,
  workspaceErrorCode,
} from "../diagnostics";
import { FeedbackSheet } from "../feedback/FeedbackSheet";
import { PlayEditor, RedlineScript } from "../editor";
import { PageOnSheet } from "./PageOnSheet";
import { AddPageSheet } from "./AddPageSheet";
import { showsVersion, titlePageOf } from "../layout/page-files";
import { PlayNameSheet } from "./PlayNameSheet";
import { SaveAsSheet, draftName } from "./SaveAsSheet";
import { DraftSheet } from "./DraftSheet";
import { announce } from "../ui/announce";
import {
  FIELDS,
  backPageList,
  detailsForPage,
  fieldValue,
  frontPageList,
  landsAt,
  pageName,
  readPageFile,
  retemplate,
  scaffoldById,
  scaffoldOf,
  type Field,
} from "../layout";
import { useCaretScene } from "../editor/caret-scene";
import {
  ChangesView,
  buildTimeline,
  type DocumentPage,
  type ScriptPage,
  type Who,
} from "../review";
import { RedlineDocument } from "./RedlineDocument";
import { useRecoveryCopies } from "../review/RecoveryCopies";
import { useSavedCopies, useSeenCopies } from "../review/SavedCopies";
import { useRedlineSteps } from "./use-redline-steps";
import { settings, vault } from "../storage";
import type { Surface as ReportedSurface } from "../storage/ipc";
import { Alert, Button, ToastHost, useToast } from "../ui";
import type { FrontMatter } from "../fountain";
import { TouchTip } from "../ui/TouchTip";
import { isCastSheet } from "../materials";
import { titleOf, type PageSide } from "../workspace";
import { flatten } from "../workspace/binder";
import { Binder } from "../workspace/BinderView";
import { CorkboardView } from "../workspace/CorkboardView";
import { MaterialEditor } from "../workspace/MaterialEditor";
import { OutlinerView } from "../workspace/OutlinerView";
import { hasTag, tagKey, taggableItems } from "../workspace/play-tags";
import { ProseCheckerContext } from "../markdown/prose-checker";
import { AppDialogs } from "./AppDialogs";
import { BannerActions } from "./BannerActions";
import { CastView } from "./CastView";
import { useDocumentSpelling } from "./document-spelling";
import type { ExportRequest } from "./ExportDialog";
import { Inspector, type InspectorTab } from "./Inspector";
import { PaneTree } from "./PaneTree";
import { SceneInspector } from "./SceneInspector";
import { minutesLabel, minutesSpoken } from "../layout";
import { RunningTimeSheet, type RunningTimeOf } from "./RunningTimeGroup";
import { SheetInspector } from "./SheetInspector";
import { StatusBar } from "./StatusBar";
import { Toolbar, type ViewId } from "./Toolbar";
import { VaultScreen } from "./VaultScreen";
import { ImportPanel, type ImportRequest, type ImportSource } from "../import/ImportPanel";
import { WelcomeScreen } from "./WelcomeScreen";
import { LaunchScreen } from "./LaunchScreen";
import { CloudWait, CloudWaitCard } from "./CloudWait";
import { comingDownLabel, keepDownloadedHint } from "../workspace/cloud-words";
import { ZoomControl } from "./ZoomControl";
import {
  closeFormatDesigner,
  editScriptFormat,
  formatDesignerUp,
  useFormatDesignerRequest,
} from "./formats/open";
import { findLeaf, hasSurface, type Surface } from "./panes";
import { usePrivacyNotice } from "./privacy-notice";
import { useLeavingSettle, useQuitGate } from "./quit";
import { playLanding } from "./regions";
import { useSceneComments } from "./scene-comments";
import {
  learnWord,
  openSettings,
  updateSettings,
  useOpenAtLaunch,
  useSettings,
  useSettingsSheet,
} from "./settings";
import { UpdateInstallSheet } from "./update-lock";
import { useUpdateNotices } from "./updates";
import { useCreatedPages } from "./use-created-pages";
import { useKeyboardInset } from "./use-keyboard-inset";
import { useNarrowLayout } from "./use-narrow-layout";
import { RAIL_VAR, RailHandle } from "./RailHandle";
import { type Rail, loadRailWidth, saveRailWidth } from "./rail-width";
import { useShellCommands, VIEW_TO_SURFACE } from "./use-shell-commands";
import { findBinderItem, useWorkspacePanes } from "./use-workspace-panes";
import { clampZoom, findFitTarget, useZoom } from "./use-zoom";
import { COARSE, useMedia } from "../ui/use-media";
import { useFinderOpens } from "./useFinderOpens";
import { useWorkspace } from "./useWorkspace";
import { useTutorial } from "../tutorial/useTutorial";
import { Catalogue, TutorialInvitation } from "../tutorial/Catalogue";
import { CueCard } from "../tutorial/CueCard";
import { swallowed } from "../diagnostics/report";

/** "2m ago" — the only place the app phrases a timestamp loosely, because a
    change that just landed is news and news has an age, not a clock time. */
function ago(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const mins = Math.round(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** What `surface_shown` calls each view (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D3). */
const REPORTED_SURFACE: Record<ViewId, ReportedSurface> = {
  script: "script",
  corkboard: "board",
  outliner: "outline",
  cast: "cast",
  changes: "changes",
};

const BINDER_OPEN_KEY = "proscenium:binderOpen";
const INSPECTOR_OPEN_KEY = "proscenium:inspectorOpen";
const INSPECTOR_TAB_KEY = "proscenium:inspectorTab";
/** The binder's scenes while the row selected is not the open script: one list, so nothing redraws for it. */
const NO_SCENES: never[] = [];
/** How long after a finger lifts Focus waits for the tap's click before its
 * chrome comes back anyway: a click comes well inside it. */
const TAP_CLICK_WAIT_MS = 400;

/* Multi-pane, so the script and its board or outline can be open at once: an arbitrary split tree of tab groups.
   The model is panes.ts, the state shell use-panes.ts, the renderer
   PaneTree.tsx — this file only says what each surface IS. */

/**
 * The shell, inside the toast host so anything under it can raise one (the
 * binder's undo toast, chiefly — Move to Trash stopped asking).
 */
export function App() {
  return (
    <ToastHost onError={errorShown}>
      <AppShell />
      <FeedbackSheet />
      <UpdateInstallSheet />
      {/* A badge's tooltip, read by a finger's tap. */}
      <TouchTip />
    </ToastHost>
  );
}

function AppShell() {
  const ws = useWorkspace();
  const savedCopies = useSavedCopies(ws.mode === "workspace" ? ws.root : null);
  const recoveryCopies = useRecoveryCopies(ws.playId, ws.root, ws.binder);
  /* Every quit — ⌘Q, the Dock, logging out, the window's close button — asks
     here first, and waits while the play keeps its words (quit.ts). */
  const quitGate = useQuitGate(ws.settleForQuit);
  // Leaving the front keeps the words as a quit does, and leaves no note (quit.ts).
  useLeavingSettle(ws.settleForQuit);
  const toast = useToast();
  /* Every preference, from the one store the Settings sheet writes to — so the
     document menu's Check Spelling as You Type and Settings › Writing cannot
     disagree. */
  const prefs = useSettings();
  // "Proscenium x.y.z is ready" when an update has downloaded, and a restart
  // that flushes this workspace's edits before anything is installed; with
  // what the waiting update will do at quit.
  useUpdateNotices(ws.settleForQuit, ws.confirmSaveState, prefs.installUpdatesAutomatically);
  /* The documents' spelling where the system's may not run in them (an
     iPad): the script's own checker, on the script's switch and words. */
  const proseChecker = useDocumentSpelling({
    spellcheck: prefs.spellcheck,
    language: ws.playLanguage,
    cast: ws.cast,
    learnedWords: prefs.learnedWords,
    onLearnWord: learnWord,
  });
  const privacy = usePrivacyNotice(ws.booted, !!ws.root);
  const settingsSheet = useSettingsSheet();
  const designer = useFormatDesignerRequest();
  /* Plays, scripts and .fdx files opened from Finder (docs/app/keeping-work/storage-and-file-format.md#STOR-D5). */
  const [importQueue, setImportQueue] = useState<(ImportRequest & { id: number })[]>([]);
  const importId = useRef(0);
  /* Import follows where the writer is (docs/app/importing/document-import.md#IMPT-95):
     on the Plays screen it makes a play; in a play it adds a script or a
     binder document to that play. Finder always makes a play. */
  const openPlayTitle = ws.mode === "workspace" && ws.playTitle ? ws.playTitle : undefined;
  const beginImport = useCallback(
    (sources: ImportSource[] = [], play?: string, parentId: string | null = null) => {
      if (!ws.vaultRoot) {
        toast({
          kind: "plain",
          title: "Choose where your plays live first",
          detail: "Then use Import a Draft to bring your writing here.",
        });
        return Promise.resolve();
      }
      if (sources.length > 20) {
        toast({
          kind: "plain",
          title: "Choose up to 20 files at a time",
          detail: "Each file is reviewed before it becomes a separate play.",
        });
        return Promise.resolve();
      }
      return new Promise<void>((finish) => {
        const id = ++importId.current;
        const folder = parentId ? findBinderItem(ws.binder, parentId) : null;
        setImportQueue((q) => [
          ...q,
          { id, sources, finish, play, parentId, folder: folder ? titleOf(folder) : undefined },
        ]);
      });
    },
    [ws.vaultRoot, ws.binder, toast],
  );
  const finderOpens = useFinderOpens(ws, toast, (path) => beginImport([{ path }]));
  useEffect(() => {
    const open = () => {
      void beginImport([], openPlayTitle);
    };
    window.addEventListener("proscenium:import-draft", open);
    return () => window.removeEventListener("proscenium:import-draft", open);
  }, [beginImport, openPlayTitle]);
  /* Where the writer was last, on the empty screen — the one fact that turns
     "open a folder" from a question into a reminder. */
  const [lastVault, setLastVault] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void settings.getLastVault().then(
      (v) => live && setLastVault(v),
      () => {
        /* first run has no last vault, which is not an error */
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** Read at key time: ⌘/ may close its own overlay while that overlay is a layer. */
  const showShortcutsRef = useRef(false);
  showShortcutsRef.current = showShortcuts;
  const [showGoToScene, setShowGoToScene] = useState(false);
  /* Focus mode (docs/app/preferences-and-help/accessibility.md#A11Y-7): "chrome earns pixels" taken to its end. Nothing
     new to learn — the same page, the same keys, with everything that is not
     the page slid away until the pointer moves. */
  const [focusMode, setFocusMode] = useState(false);
  /** In focus mode the chrome comes back while the pointer is moving. */
  const [peeking, setPeeking] = useState(false);
  /** Capitalize Character Names in Directions… (docs/app/writing/editor-ux.md#EDIT-208). */
  const [showCastNames, setShowCastNames] = useState(false);
  const openCastNames = useCallback(() => setShowCastNames(true), []);
  /** Latest feed toggle, so the ⌘⇧C listener isn't rebound on every layout. */
  const toggleCommentsRef = useRef<() => void>(() => {});

  /* Narrow layouts (an iPad in portrait, a small desktop window) have no room
     for 624px of rails beside an 816px sheet — the script pane is left with
     about 210px and the page is clipped on both sides. So below the breakpoint
     at most ONE rail shows: whichever was opened last.

     `binderOpen`/`inspectorOpen` stay the writer's *intent* and are never rewritten
     here, so rotating back to landscape restores exactly what they had. And
     because each rail keeps its thin collapsed strip, every tap still does
     something visible — which a plain "hide the rails" would not. Landscape is
     a different problem and gets a different answer: fit-width zoom, since 560px
     for an 816px page overflows too (use-zoom.ts). */
  // Binder ids whose file is gone from disk, for the greyed "missing" chip.
  const missingIds = useMemo(() => new Set(ws.missingItems.map((i) => i.id)), [ws.missingItems]);
  // What of the open play is still in the cloud, marked in the binder
  // (docs/app/keeping-work/storage-and-file-format.md#STOR-211).
  const comingDown = useMemo(
    () =>
      ws.cloudDownload.pending.length
        ? { paths: new Set(ws.cloudDownload.pending), label: comingDownLabel(ws.cloudWhere) }
        : undefined,
    [ws.cloudDownload.pending, ws.cloudWhere],
  );
  /*
   * What the writer has not seen yet (docs/app/keeping-work/storage-and-file-format.md#STOR-183),
   * counted as Changes lists it: a burst of changes from outside is one, however
   * many saves made it, and so is each copy kept during a save or before a
   * crash. Looking at Changes sees them all, and the count goes.
   */
  const seenCopies = useSeenCopies(ws.playId);
  const trackedSteps = useRedlineSteps(ws.editor, ws.showTracked);
  const pendingChanges = useMemo(
    () =>
      buildTimeline(
        [],
        ws.ledger.filter((e) => e.status === "pending"),
        undefined,
        undefined,
        ws.ledgerJoins,
      ).length +
      savedCopies.copies.filter((c) => !seenCopies.has(c.id)).length +
      recoveryCopies.copies.filter((c) => !seenCopies.has(c.id)).length,
    [ws.ledger, ws.ledgerJoins, savedCopies.copies, recoveryCopies.copies, seenCopies],
  );

  const narrow = useNarrowLayout();
  const [narrowRail, setNarrowRail] = useState<"binder" | "inspector" | null>(null);
  // The soft keyboard's inset (iOS); a no-op wherever there isn't one.
  useKeyboardInset();

  /**
   * Version History… opens Changes on the writer's own versions of what was in front:
   * the script, or the sheet or outline note being written in (docs/app/keeping-work/storage-and-file-format.md#STOR-119).
   */
  const [changesFocus, setChangesFocus] = useState<{ who: Who; docId: string | null } | null>(null);
  /** The review of words a crash left behind (docs/app/keeping-work/storage-and-file-format.md#STOR-D10). */
  const [showRecovery, setShowRecovery] = useState(false);
  // Export is a dialog now (which pages, seen first), so the menu item opens
  // it and the export itself happens on the way out. It can open preselected
  // to one character's sides (from the Cast surface), and Print opens the same
  // dialog with printing as its default, so what prints is what exports.
  const [showExport, setShowExport] = useState<ExportRequest | null>(null);
  /** The frame of the Plays and welcome screens. A fit zoom solves against a pane instead (findFitTarget). */
  const mainRef = useRef<HTMLElement | null>(null);

  const {
    panes,
    paneTree,
    openMaterialTab,
    editorParkRef,
    editorHostRef,
    scriptScrollerRef,
    setScriptSlot,
    paneRootRef,
    setPaneRoot,
    hiddenPanes,
    scriptVisible,
    visibleSurfaces,
    labelFor,
    toolbarAddable,
    addableFor,
    onActivateTab,
    switcherView,
    onCloseTab,
    onClosePane,
    closeFocusedPane,
    onSelectBinderItem,
    onDropBinderItem,
    splitFocused,
  } = useWorkspacePanes(ws);
  /* Until the launch has arrived, the launch screen covers the window: the
     Welcome and Plays screens are not mounted under it, and the play loads and
     lays out beneath it, so it is shown once, in place. In place means the
     script has settled at the writer's place and every sheet on screen has
     its words — or could not have them, which the error says. */
  const frontInPlace =
    ws.playSettled &&
    (!!ws.error || visibleSurfaces.every((s) => s.kind !== "material" || !!ws.openMaterials[s.id]));
  const { launching, opening } = useOpenAtLaunch(ws, frontInPlace);
  // An open waiting on its file: the card on the desk, or on the launch
  // screen (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
  const cloudWait = ws.openingWait
    ? {
        wait: ws.openingWait,
        coming: ws.cloudDownload.pending.includes(ws.openingWait.path),
        where: ws.cloudWhere,
        keep: keepDownloadedHint(ws.keepDownloaded),
        onCancel: ws.cancelOpening,
      }
    : null;
  // A new document, sheet or script opens, and its page takes the cursor (docs/app/preferences-and-help/accessibility.md#A11Y-4).
  useCreatedPages(ws, onSelectBinderItem);

  /* The anonymous facts only the page sees (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D3): a
     play opened, with the Plays folder's count for Rust to bucket, and each
     surface as it comes on screen — which Rust reports once a launch. Rust
     decides whether any of it is sent. */
  const playInFront = ws.mode === "workspace" ? ws.root : null;
  const playsInFolder = ws.plays.length;
  useEffect(() => {
    if (playInFront) playOpened(playsInFolder);
    // Once per play entered, not again when the Plays folder is rescanned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playInFront]);
  const surfaceInFront = ws.mode === "workspace" && ws.scriptTitle ? switcherView : null;
  useEffect(() => {
    if (surfaceInFront) surfaceShown(REPORTED_SURFACE[surfaceInFront]);
  }, [surfaceInFront]);
  useEffect(() => {
    if (designer.request) surfaceShown("format-designer");
  }, [designer.request]);

  /* "Saved" is a fact with a time on it, not a badge with a colour. The clock is
     read when the save lands, because reading it at render would make the bar
     re-time itself on every keystroke. */
  const [savedTime, setSavedTime] = useState<string | null>(null);
  useEffect(() => {
    if (ws.status !== "saved") return;
    setSavedTime(new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
  }, [ws.status]);

  /** What the focused pane is showing, for the titlebar. */
  const focusedTitle = useMemo(() => {
    const leaf = panes.focusedLeaf ? findLeaf(paneTree, panes.focusedLeaf) : null;
    const surface = leaf?.tabs[leaf.active];
    if (surface?.kind === "material") {
      const item = findBinderItem(ws.binder, surface.id);
      return item ? titleOf(item) : ws.scriptTitle;
    }
    return ws.scriptTitle;
  }, [paneTree, panes.focusedLeaf, ws.binder, ws.scriptTitle]);

  // Outline and Cast are hosted by whichever pane asks for them, so their props
  // are declared once here and the copies can never drift apart.
  const outlineSurface = useCallback(
    () => (
      <OutlinerView
        cards={ws.cards}
        onReorder={ws.reorderScene}
        onSetCard={ws.setCard}
        onEditSynopsis={ws.editSynopsis}
        onOpenScene={ws.openScene}
        scenePages={ws.scenePages}
        notes={ws.outlineBody}
        notesPath={ws.outlineNotePath}
        onEditNotes={ws.saveOutlineNote}
        onNotesDirty={ws.setOutlineDirty}
        notesReset={ws.outlineReset}
        notesReady={ws.outlineReady}
        notesGate={ws.outlineGate}
        onResolveNotesGate={ws.resolveOutlineGate}
        onRegisterNotesBuffer={ws.registerOutlineBuffer}
      />
    ),
    [ws],
  );

  const panesRef = useRef(panes);
  panesRef.current = panes;

  /**
   * Add Page…: the pages a script can start from, with the side of the script
   * it was asked for from, when it was asked for from one
   * (docs/app/formatting/formats-and-layout.md#FMT-175).
   */
  const [showAddPage, setShowAddPage] = useState<{ side: PageSide | null } | null>(null);
  const openAddPage = useCallback(() => setShowAddPage({ side: null }), []);
  /** Change Template…: the page of the script that is to take another (docs/app/formatting/formats-and-layout.md#FMT-178). */
  const [templateOf, setTemplateOf] = useState<string | null>(null);
  const openChangeTemplate = useCallback((id: string) => setTemplateOf(id), []);
  const openAddPageOn = useCallback((side: PageSide) => setShowAddPage({ side }), []);
  /**
   * The play's details as the two sheets above picture pages with them: with
   * its contents, worked out as a sheet opens, so a Contents page is pictured
   * as it will print (docs/app/formatting/formats-and-layout.md#FMT-179).
   */
  const { frontMatter: detailsNow, contentsNow } = ws;
  const galleryOpen = !!showAddPage || !!templateOf;
  /** A page to edit where it stands in the script's page view: one just added, or one asked for by name. */
  const [frontPageRequest, setFrontPageRequest] = useState<{
    source: string;
    back?: boolean;
  } | null>(null);
  /** The page being edited where it stands, by its source: the binder lights its row. */
  const [editingPage, setEditingPage] = useState<string | null>(null);
  /** A folder of pages asked to go to the Trash: asked about first. */
  const [trashPages, setTrashPages] = useState<{
    id: string;
    title: string;
    side: PageSide;
    pages: number;
  } | null>(null);
  /** The play's speakers, in the order they first speak: what a Characters scaffold lists. */
  const speakers = useMemo(
    () =>
      [...ws.castAppearances().keys()]
        .map((name) => name.trim().toUpperCase())
        .filter((name) => (ws.castWeights.get(name)?.cues ?? 0) > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.castWeights],
  );
  const galleryDetails = useMemo(
    () => (galleryOpen ? { ...detailsNow, contents: contentsNow(), cast: speakers } : detailsNow),
    [galleryOpen, detailsNow, contentsNow, speakers],
  );
  /** A page of the open script, shown where it prints with the caret in it. */
  const openPageInScript = useCallback(
    (source: string, back?: boolean) => {
      if (!ws.paginated) ws.setPaginated(true);
      panesRef.current.show({ kind: "script" });
      setFrontPageRequest({ source, back });
    },
    [ws],
  );
  /** The same, for a page named by a row or by Cast: one argument, the page. */
  const showPage = useCallback((source: string) => openPageInScript(source), [openPageInScript]);
  /**
   * What's New's Show Me for text boxes (src/whats-new/places.ts): the first
   * page before the script, where its bar offers Text Box. Read through a ref,
   * since Show Me may have opened the play a moment before, and its pages come
   * a little after it.
   */
  const latestPages = useRef({ ws, openPageInScript });
  latestPages.current = { ws, openPageInScript };
  const openFirstPage = useCallback(() => {
    const started = performance.now();
    const go = () => {
      const { ws: now, openPageInScript: open } = latestPages.current;
      const first =
        now.mode === "workspace" && now.editable ? frontPageList(now.frontMatter)[0] : undefined;
      if (first) open(first.id);
      else if (performance.now() - started < 3000) window.setTimeout(go, 100);
    };
    go();
  }, []);
  const addPage = useCallback(
    async (scaffoldId: string, side: PageSide) => {
      const scaffold = scaffoldById(scaffoldId);
      if (!scaffold) return;
      const names = [...frontPageList(ws.frontMatter), ...backPageList(ws.frontMatter)].map(
        (page) => page.name,
      );
      const id = await ws.addFrontPage(
        pageName(scaffold.id, names),
        scaffold.text({ speakers }),
        (existing) =>
          side === "back"
            ? existing.length
            : landsAt(
                scaffold.id,
                existing.map((page) => ({
                  name: page.name,
                  layout: readPageFile(page.text).layout,
                })),
              ),
        side,
      );
      // The new page, where it prints, with the caret in it: said to be after
      // the script when it is, since its folder has not been read yet.
      if (id) openPageInScript(id, side === "back");
    },
    [ws, speakers, openPageInScript],
  );
  /**
   * A page of the script takes another template, the other side of the
   * script, or both (docs/app/formatting/formats-and-layout.md#FMT-178). With
   * a template its words stay, and it takes the template's heading, its place
   * on the sheet and, while it still has a template's name, its name. With a
   * side it goes where that template's page stands among that side's pages:
   * last, after the script. The toast takes all of it back.
   */
  const changeTemplate = useCallback(
    async (id: string, change: { template: string | null; side: PageSide | null }) => {
      const to = change.template ? scaffoldById(change.template) : null;
      const front = frontPageList(ws.frontMatter);
      const all = [...front, ...backPageList(ws.frontMatter)];
      const page = all.find((p) => p.id === id);
      if (!page || (change.template && !to) || (!to && !change.side)) return;
      const others = all.filter((p) => p.id !== id).map((p) => p.name);
      let name: string | null = null;
      let before: string | null = null;
      if (to) {
        before = await ws.rewritePage(id, (text) => {
          const out = retemplate({ name: page.name, text }, to, { speakers }, others);
          name = out.name;
          return out.text;
        });
        if (before === null) return;
      }
      const renamed = name !== null && name !== page.name ? name : null;
      if (renamed) ws.renameTo(id, renamed);
      // The template the page has from here on, which says where it stands.
      const as =
        to ?? scaffoldOf({ name: page.name, text: ws.openMaterials[id]?.content ?? page.text });
      const stood = change.side
        ? await ws.movePageToSide(id, change.side, (existing) =>
            change.side === "back"
              ? existing.length
              : landsAt(
                  as.id,
                  existing.map((p) => ({ name: p.name, layout: readPageFile(p.text).layout })),
                ),
          )
        : null;
      const moved = stood ? change.side : null;
      if (!to && !moved) return;
      const where = moved ? (moved === "back" ? "after the script" : "before the script") : null;
      const says = !to
        ? `“${page.name}” is now ${where}`
        : `${
            renamed
              ? `“${page.name}” is now “${renamed}”`
              : `“${page.name}” uses the ${to.name} template`
          }${where ? `, ${where}` : ""}`;
      toast({
        kind: "ok",
        title: says,
        action: {
          label: "Undo",
          run: () =>
            void (async () => {
              if (before !== null) await ws.rewritePage(id, () => before);
              if (renamed) ws.renameTo(id, page.name);
              if (stood) ws.moveTo(id, stood.parentId, stood.index);
            })(),
        },
      });
      // Shown where it prints, set as its new template sets it.
      openPageInScript(id, moved ? moved === "back" : !front.some((p) => p.id === id));
    },
    [ws, speakers, toast, openPageInScript],
  );
  /** A binder row to the Trash, with the toast that says where it went and takes it back. */
  const trashRow = useCallback(
    (id: string) => {
      /* No dialog for a document: the file goes to the OS Trash, which is
         recoverable, so Finder's rule applies — a recoverable action is not
         confirmed. The undo is real, not a pointer at the Finder: the bytes
         were read before the trash. */
      void ws.remove(id).then((res) => {
        if (!res) return;
        toast({
          kind: "trash",
          title: `“${res.title}” moved to ${theTrash()}`,
          detail: trashedDetail(),
          action: res.undo ? { label: "Undo", run: () => void res.undo?.() } : undefined,
        });
      });
    },
    [ws, toast],
  );
  /** The folders that hold a script's pages, and the side of the script each prints on. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: the binder changes with the play file that names them
  const pageFolders = useMemo(() => {
    const out = new Map<string, PageSide>();
    // The open script's alone: Add Page… adds to the script that is open, so
    // another script's folder of pages offers it no more than any folder does.
    const open = ws.openScriptKey?.split(":").pop() ?? null;
    for (const row of flatten(ws.binder)) {
      if (row.type !== "folder") continue;
      const pages = ws.pageFolderOf(row.id);
      if (pages && pages.scriptId === open) out.set(row.id, pages.side);
    }
    return out;
  }, [ws.binder, ws.openScriptKey]);
  /** The open script's pages kept as files, by binder id: a click on one's row goes to its sheet. */
  const pageIds = useMemo(
    () =>
      new Set(
        [...(ws.frontMatter.pages ?? []), ...backPageList(ws.frontMatter)].map((page) => page.id),
      ),
    [ws.frontMatter],
  );
  /**
   * What each page's fields show, for a page opened in a pane of its own: its
   * cast without whoever it lists itself (docs/app/formatting/formats-and-layout.md#FMT-187).
   */
  const pageFields = useMemo(() => {
    const byId = new Map<string, Partial<Record<Field, string>>>();
    for (const page of [...(ws.frontMatter.pages ?? []), ...backPageList(ws.frontMatter)]) {
      const details = detailsForPage(ws.frontMatter, page);
      const out: Partial<Record<Field, string>> = {};
      for (const field of FIELDS) out[field] = fieldValue(field, details);
      byId.set(page.id, out);
    }
    return byId;
  }, [ws.frontMatter]);

  /* Draft Label… (docs/app/formatting/formats-and-layout.md#FMT-185): the
     version, where else it prints, and whether the title page, a file, has a
     line for it yet. */
  const titlePageFile = titlePageOf(ws.frontPages);
  const playVersion = useMemo(
    () => ({
      text: ws.frontMatter.version ?? "",
      print: ws.versionPrint,
      titleLacksLine: !!titlePageFile && !showsVersion(titlePageFile.text),
    }),
    [ws.frontMatter.version, ws.versionPrint, titlePageFile],
  );

  /* Every page before the script, edited where it prints in the script's page
     view (docs/app/formatting/formats-and-layout.md#FMT-169). */
  const {
    frontMatter,
    openMaterials,
    materialGates,
    saveMaterial,
    registerMaterialBuffer,
    setMaterialDirty,
    resolveMaterialGate,
    holdFrontPage,
    materializeFrontMatter,
    settleLeftKeys,
    format: playFormat,
    patchFrontMatter,
    openScriptKey,
  } = ws;
  const setDetails = useCallback(
    (patch: Partial<FrontMatter>) => void patchFrontMatter(patch, openScriptKey),
    [patchFrontMatter, openScriptKey],
  );
  const renderFrontPage = useCallback(
    (
      source: string,
      at: string | null,
      done: () => void,
      bar: HTMLElement | null,
      retarget: (source: string) => void,
    ) => (
      <PageOnSheet
        // One editor for the whole editing, kept when the page's words move to a file.
        key="page-on-sheet"
        source={source}
        name={
          [...frontPageList(frontMatter), ...backPageList(frontMatter)].find(
            (page) => page.id === source,
          )?.name ?? "Page"
        }
        spec={playFormat}
        onSetDetails={setDetails}
        onChangeTemplate={openChangeTemplate}
        onRemovePage={trashRow}
        at={at}
        frontMatter={frontMatter}
        material={openMaterials[source] ?? null}
        gate={materialGates[source] ?? null}
        onSave={async (id, full, base) => {
          const ok = await saveMaterial(id, full, base);
          if (ok) void settleLeftKeys();
          return ok;
        }}
        onRegisterBuffer={registerMaterialBuffer}
        onDirty={setMaterialDirty}
        onResolveGate={resolveMaterialGate}
        onHold={holdFrontPage}
        onMaterialize={materializeFrontMatter}
        onRetarget={retarget}
        onDone={done}
        bar={bar}
      />
    ),
    [
      frontMatter,
      openMaterials,
      materialGates,
      saveMaterial,
      registerMaterialBuffer,
      setMaterialDirty,
      resolveMaterialGate,
      holdFrontPage,
      materializeFrontMatter,
      settleLeftKeys,
      playFormat,
      setDetails,
      openChangeTemplate,
    ],
  );

  const castSurface = useCallback(
    () => (
      <CastView
        pages={[...frontPageList(ws.frontMatter), ...backPageList(ws.frontMatter)]}
        onOpenPage={ws.editable ? showPage : undefined}
        appearances={ws.castAppearances()}
        weights={ws.castWeights}
        sceneCount={ws.sceneCount}
        hidden={ws.castHidden}
        binder={ws.binder}
        onOpenSheet={openMaterialTab}
        onCreateSheet={(name) =>
          ws.createMaterial(null, "character", name, undefined, { home: true })
        }
        onHide={ws.hideFromCast}
        onUnhide={ws.unhideFromCast}
        onAddToPage={(name) => void ws.addToCharactersPage(name)}
        cards={ws.cards}
        onOpenScene={ws.openScene}
        onExportSides={(name) => setShowExport({ sidesFor: name })}
      />
    ),
    [ws, openMaterialTab, showPage],
  );

  const [binderOpen, setBinderOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BINDER_OPEN_KEY) !== "0";
    } catch (caught) {
      swallowed(caught);
      return true;
    }
  });
  const setBinderOpen = (on: boolean) => {
    setBinderOpenState(on);
    if (on) setNarrowRail("binder");
    try {
      localStorage.setItem(BINDER_OPEN_KEY, on ? "1" : "0");
    } catch (caught) {
      swallowed(caught);
      /* chrome preference only */
    }
  };

  const binderVisible = binderOpen && (!narrow || narrowRail === "binder");
  /* The tag the binder shows (docs/app/organizing/workspace-model.md#WORK-100),
     one at a time, and the play it was chosen in: another play opens with
     every page shown. Said as it changes, since the rows change without focus. */
  const [binderTag, setBinderTag] = useState<{ root: string; tag: string } | null>(null);
  // Another play opens with no tag chosen.
  if (binderTag && binderTag.root !== ws.root) setBinderTag(null);
  const shownTag = binderTag && binderTag.root === ws.root ? binderTag.tag : null;
  const chooseTag = (tag: string | null) => {
    if ((tag === null ? null : tagKey(tag)) === (shownTag === null ? null : tagKey(shownTag)))
      return;
    setBinderTag(tag === null || !ws.root ? null : { root: ws.root, tag });
    if (tag === null) {
      announce("Showing every page.");
      return;
    }
    const n = taggableItems(ws.binder).filter((it) => hasTag(ws.pageTags, it.id, tag)).length;
    announce(`Showing the ${n === 1 ? "page" : `${n} pages`} tagged “${tag}”.`);
  };
  /* A tag pressed in a page's header: the binder opens on its pages. Held in
     a ref so the surfaces, which hand it to every page, keep their identity. */
  const showTagRef = useRef((_tag: string) => {});
  showTagRef.current = (tag: string) => {
    if (!binderVisible) setBinderOpen(true);
    chooseTag(tag);
  };
  const showTagInBinder = useCallback((tag: string) => showTagRef.current(tag), []);
  /* Each rail's width, dragged by its edge within its range
     (docs/app/organizing/workspace-model.md#WORK-97). */
  const [railWidths, setRailWidths] = useState<Record<Rail, number>>(() => ({
    binder: loadRailWidth("binder"),
    inspector: loadRailWidth("inspector"),
  }));
  const setRailWidth = useCallback((rail: Rail, px: number) => {
    setRailWidths((w) => ({ ...w, [rail]: px }));
    saveRailWidth(rail, px);
  }, []);
  /* Below 700 points the binder lies over the page, a drawer (window-shell.css):
     choosing something in it shows that thing, so the drawer closes, rather
     than leave the writer looking at the binder over what they opened. */
  const binderOverPage = useMedia("(max-width: 699px)");
  const shownFromBinder = () => {
    if (binderOverPage) setBinderOpen(false);
  };

  /* Zoom (use-zoom.ts): still a pure view transform, so
     the engine's geometry and every page break are identical at every level.
     Declared here because a fit mode has to re-solve whenever the pane's width
     changes, and before the surfaces because a material's sheet takes the same
     zoom as the script's page (MaterialEditor). */
  const zoomCtl = useZoom({
    temporary: ws.practicing,
    // The pane the page is in, wherever it currently is — the script's, or a
    // sheet's when no pane shows the script. A fit has to solve against the box
    // the sheet actually sits in, not a fixed frame.
    target: () => findFitTarget(scriptScrollerRef.current, paneRootRef.current),
    format: ws.format,
    active: ws.mode === "workspace" && !!ws.scriptTitle,
    // The floor that keeps the script's type legible holds while its page shows.
    scriptShown: scriptVisible,
    // The EFFECTIVE layout, not the intent — a rail suppressed by a narrow
    // layout changes the pane's width just as closing it would, and a fit that
    // solved against the wrong width is the bug this token exists to prevent.
    // The whole tree is in the token because ANY reshape can resize the page's
    // pane or move the page to another one; the focused pane, because with no
    // script showing it decides which sheet that is; and the panes the window
    // has no room for, because one coming back is a new pane to solve against.
    layout: `${binderVisible}:${panes.focusedLeaf}:${JSON.stringify(paneTree)}:${[...hiddenPanes].join()}`,
  });
  const { zoom, zoomBy, refit } = zoomCtl;

  /* A pinch on the page zooms the page, through the app's own zoom: a view
     of the page that moves no page break, never WebKit's zoom of the whole
     window, which scaled the toolbar and the sheets with it. WebKit tells the
     page of a pinch on a touch screen as `gesturestart` and `gesturechange`,
     with its scale from the pinch's start: taken anywhere, so the window
     never zooms (touch-controls.css stops it too), and on the page while a
     script is open, the page's zoom. (A viewport tag that refused to scale
     would stop it as well, and fails every audit: WCAG 1.4.4.) A pointer
     keeps the keys and the zoom control, as on a Mac. */
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  const pinchesPage = useRef(false);
  pinchesPage.current = ws.mode === "workspace" && !!ws.scriptTitle;
  const setZoomMode = zoomCtl.setMode;
  useEffect(() => {
    if (!window.matchMedia(COARSE).matches) return;
    let from: number | null = null;
    const onPage = (e: Event) =>
      pinchesPage.current && !!mainRef.current?.contains(e.target as Node);
    const start = (e: Event) => {
      e.preventDefault();
      from = onPage(e) ? zoomNow.current : null;
    };
    const change = (e: Event) => {
      e.preventDefault();
      const scale = (e as Event & { scale?: number }).scale;
      if (from !== null && typeof scale === "number" && scale > 0)
        setZoomMode({ kind: "manual", level: clampZoom(from * scale) });
    };
    const end = (e: Event) => {
      e.preventDefault();
      from = null;
    };
    document.addEventListener("gesturestart", start, { passive: false });
    document.addEventListener("gesturechange", change, { passive: false });
    document.addEventListener("gestureend", end, { passive: false });
    return () => {
      document.removeEventListener("gesturestart", start);
      document.removeEventListener("gesturechange", change);
      document.removeEventListener("gestureend", end);
    };
  }, [setZoomMode]);
  const zoomReset = zoomCtl.reset;

  const clearChangesFocus = useCallback(() => setChangesFocus(null), []);
  /** Changes' reading of the writer's versions, made once, so its list is not read again on every render. */
  const changesHistory = useMemo(
    () => ({
      load: ws.historyDocs,
      read: ws.readHistoryVersion,
      target: ws.historyTarget,
      open: (docId: string) => {
        const item = findBinderItem(ws.binder, docId);
        if (!item) return;
        ws.selectItem(item);
        panes.openBeside(
          item.type === "script" ? { kind: "script" } : { kind: "material", id: item.id },
          "row",
        );
      },
    }),
    [ws.historyDocs, ws.readHistoryVersion, ws.historyTarget, ws.binder, ws.selectItem, panes],
  );

  // Changes reads a script's changes on the script's own page, in the play's format.
  const format = ws.format;
  const scriptPage = useCallback<ScriptPage>(
    (props) => <RedlineScript {...props} format={format} />,
    [format],
  );
  // And a document's on its own page: a note is a page too.
  const documentPage = useCallback<DocumentPage>(
    (props) => <RedlineDocument {...props} format={format} />,
    [format],
  );

  /**
   * The newest changes from outside the open script can draw on itself, and
   * Changes' way to draw them there: the script in front, the redline on it
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-185).
   */
  const inScript = useMemo(
    () =>
      ws.trackedIds.length
        ? {
            ids: ws.trackedIds,
            show: () => {
              ws.setShowTracked(true);
              panes.show({ kind: "script" });
            },
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.trackedIds, ws.setShowTracked, panes],
  );

  const renderSurface = useCallback(
    (surface: Surface): ReactNode => {
      switch (surface.kind) {
        case "script":
          // Just the landing site — the editor's DOM is moved in above.
          return <div className="pane-scriptslot editor-frame--desk" ref={setScriptSlot} />;
        case "corkboard":
          return (
            <CorkboardView
              cards={ws.cards}
              onReorder={ws.reorderScene}
              onSetCard={ws.setCard}
              onEditSynopsis={ws.editSynopsis}
              onAddScene={ws.editable ? () => ws.addScene() : undefined}
              onOpenScene={ws.openScene}
              scenePages={ws.scenePages}
            />
          );
        case "outliner":
          return outlineSurface();
        case "cast":
          return castSurface();
        case "changes":
          return (
            <ChangesView
              key={ws.root}
              entries={ws.ledger}
              joins={ws.ledgerJoins}
              otherVersions={ws.conflictCopies}
              savedCopies={savedCopies.copies}
              savedCopiesError={savedCopies.error}
              recoveryCopies={recoveryCopies}
              loadDiff={ws.changeDiff}
              onSeen={ws.markSeen}
              onSeenCopies={seenCopies.see}
              onRevert={ws.revertChange}
              canRevert={ws.canRevert}
              loadOther={ws.loadOther}
              onKeepOther={ws.keepOther}
              onTrashOther={ws.trashOther}
              history={changesHistory}
              focus={changesFocus}
              onFocusHandled={clearChangesFocus}
              scriptPage={scriptPage}
              documentPage={documentPage}
              inScript={inScript}
            />
          );
        case "comments":
          // The feed reads the comments straight out of the open script — a
          // comment IS text in it, so there is nothing else to keep in sync.
          return <CommentsFeed editor={ws.editor} onJump={ws.openComment} />;
        case "material": {
          // Every open sheet has its own buffer, hash and gate, keyed by binder
          // id — so two of them can be live in two panes at once.
          const open = ws.openMaterials[surface.id];
          // A restored tab whose buffer has not arrived yet. It always does —
          // the effect below asks for it — so this is a beat, not a state.
          if (!open) return <div className="pane-parked">Opening…</div>;
          return (
            <div className="pane-scriptslot editor-frame--desk">
              <MaterialEditor
                key={open.item.id}
                item={open.item}
                content={open.content}
                reset={open.reset}
                onSave={(content, base) => ws.saveMaterial(surface.id, content, base)}
                onRename={ws.readOnly ? undefined : ws.renameTo}
                onEditTags={
                  ws.readOnly ? undefined : (edit) => void ws.editMaterialTags(surface.id, edit)
                }
                onDirty={(dirty) => ws.setMaterialDirty(surface.id, dirty)}
                onRegisterBuffer={(buffer) => ws.registerMaterialBuffer(surface.id, buffer)}
                gate={ws.materialGates[surface.id] ?? null}
                onResolveGate={(choice) => ws.resolveMaterialGate(surface.id, choice)}
                // The script's page, at the script's zoom: a note is a page too.
                format={ws.format}
                language={ws.playLanguage}
                zoom={zoom}
                // Page and Source move the sheet: a fit counts what is above it.
                onSheetMoved={refit}
                pageFields={pageFields.get(surface.id)}
                onShowTag={showTagInBinder}
              />
            </div>
          );
        }
      }
    },
    [
      ws,
      outlineSurface,
      castSurface,
      zoom,
      refit,
      changesHistory,
      changesFocus,
      clearChangesFocus,
      scriptPage,
      documentPage,
      inScript,
      seenCopies.see,
      pageIds,
      pageFields,
      showTagInBinder,
    ],
  );

  // Per-surface scroll memory now lives in the pane that owns the
  // scroller — see PaneTree's LeafView. With one scroller per pane there is no
  // single frame to key it against here any more.

  /* The inspector is the new home for Comments. It is still a pane surface —
     ⤢ moves the active tab into the split tree — so the rail is a default,
     not a cage. */
  const [inspectorOpen, setInspectorOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(INSPECTOR_OPEN_KEY) === "1";
    } catch (caught) {
      swallowed(caught);
      return false;
    }
  });
  const [inspectorTab, setInspectorTabState] = useState<InspectorTab>(() => {
    try {
      const v = localStorage.getItem(INSPECTOR_TAB_KEY);
      return v === "comments" ? v : "scene";
    } catch (caught) {
      swallowed(caught);
      return "scene";
    }
  });
  const setInspectorOpen = useCallback((on: boolean) => {
    setInspectorOpenState(on);
    if (on) setNarrowRail("inspector");
    try {
      localStorage.setItem(INSPECTOR_OPEN_KEY, on ? "1" : "0");
    } catch (caught) {
      swallowed(caught);
      /* chrome preference only */
    }
  }, []);
  const setInspectorTab = useCallback((t: InspectorTab) => {
    setInspectorTabState(t);
    try {
      localStorage.setItem(INSPECTOR_TAB_KEY, t);
    } catch (caught) {
      swallowed(caught);
      /* chrome preference only */
    }
  }, []);

  // How a running time was worked out, a sheet while it is asked for: the
  // scene's from the Scene tab, the play's from the status bar. Nothing of it
  // is kept once it closes (docs/app/organizing/workspace-model.md#WORK-110).
  // It reads the figure live, by the scene's ordinal (null for the play), so an
  // outside change while it is up is counted in it.
  const [timeSheet, setTimeSheet] = useState<{ of: RunningTimeOf; ordinal: number | null } | null>(
    null,
  );
  const timeSheetFigure =
    timeSheet && ws.runningTime
      ? timeSheet.ordinal === null
        ? ws.runningTime.play
        : (ws.runningTime.scenes[timeSheet.ordinal] ?? null)
      : null;

  // `binderVisible` is further up, beside the zoom whose fit it re-solves.
  const inspectorVisible =
    inspectorOpen && !!ws.scriptTitle && (!narrow || narrowRail === "inspector");

  /* The comment feed has TWO homes now: the inspector by default, and the
     split tree when ⤢ pops it out. The toggle means "show me this", wherever
     it happens to live — so a tab already open as a pane is focused rather
     than duplicated into the rail. */
  const commentsPaned = hasSurface(paneTree, { kind: "comments" });

  const showInInspector = useCallback(
    (tab: InspectorTab) => {
      setInspectorTab(tab);
      setInspectorOpen(true);
    },
    [setInspectorTab, setInspectorOpen],
  );

  const toggleComments = useCallback(() => {
    if (commentsPaned) {
      panes.closeSurface({ kind: "comments" });
      return;
    }
    if (inspectorVisible && inspectorTab === "comments") setInspectorOpen(false);
    else showInInspector("comments");
  }, [commentsPaned, panes, inspectorVisible, inspectorTab, setInspectorOpen, showInInspector]);
  toggleCommentsRef.current = toggleComments;

  const commentsOpen = commentsPaned || (inspectorVisible && inspectorTab === "comments");

  /* A comment made where the margin has no room for its card is typed in the
     feed (docs/app/writing/comments.md#COMM-56): show it, wherever it lives. Open as a pane,
     it is showing already. */
  const showComments = useCallback(() => {
    if (!commentsPaned) showInInspector("comments");
  }, [commentsPaned, showInInspector]);

  /** ⤢ — move the inspector's active tab into a pane of its own. */
  const popOutInspector = useCallback(() => {
    if (inspectorTab === "comments") panes.openBeside({ kind: "comments" }, "row");
    else return;
    setInspectorTab("scene");
  }, [inspectorTab, panes, setInspectorTab]);

  /* ── What the inspector is looking at ─────────────────────────────────── */

  /** The scene the caret is in — the inverse of `openScene` (caret-scene.ts). */
  const caretOrdinal = useCaretScene(ws.editor);
  const caretOrdinalRef = useRef<number | null>(null);
  caretOrdinalRef.current = caretOrdinal;
  const caretCard = useMemo(
    () => ws.cards.find((c) => c.anchor.ordinal === caretOrdinal) ?? null,
    [ws.cards, caretOrdinal],
  );

  /** Who speaks in this scene, and how many speeches each has here — from the
      same appearance map the Cast surface and the character sheets read. The
      count is this scene's, never the play's: a part's size across the play
      summed over the people on stage once read "709 speeches" for one scene. */
  const caretSpeakers = useMemo(() => {
    if (caretOrdinal === null) return [];
    const out: { name: string; speeches: number }[] = [];
    for (const [name, scenes] of ws.castAppearances()) {
      const here = scenes.find((sc) => sc.ordinal === caretOrdinal);
      if (here) out.push({ name, speeches: here.speeches });
    }
    return out.sort((a, b) => b.speeches - a.speeches);
  }, [caretOrdinal, ws]);

  /* Comments in this scene. A comment IS text in the script, so this counts the
     same plugin state the feed and the margin read — there is no comment store
     that could disagree with the document — after every change of it. The
     scene is the caret's, by its place and never by its title
     (docs/app/writing/comments.md#COMM-70). */
  const caretComments = useSceneComments(ws.editor, caretOrdinal);

  /** A change that landed from somewhere else and touched this scene. */
  const caretPending = useMemo(() => {
    if (caretOrdinal === null || !ws.changedScenes.has(caretOrdinal)) return null;
    const entry = ws.ledger.find((e) => e.status === "pending");
    if (!entry) return null;
    return { when: ago(entry.ts) };
  }, [caretOrdinal, ws.changedScenes, ws.ledger]);

  /** The open script's scenes, for the rail's rows (docs/app/organizing/workspace-model.md#WORK-5). Derived from the
      same cards and page map the board reads, so the two cannot disagree. */
  const binderScenes = useMemo(
    () =>
      [...ws.cards]
        .sort((a, b) => a.anchor.ordinal - b.anchor.ordinal)
        .map((c) => {
          const pages = ws.scenePages.scenes.find((sc) => sc.ordinal === c.anchor.ordinal);
          return {
            id: c.id,
            ordinal: c.anchor.ordinal,
            label: c.heading || `Scene ${c.anchor.ordinal + 1}`,
            color: c.card.color,
            ...(c.act ? { act: c.act } : {}),
            pages: pages
              ? pages.firstPage === pages.lastPage
                ? `${pages.firstPage}`
                : `${pages.firstPage}–${pages.lastPage}`
              : null,
          };
        }),
    [ws.cards, ws.scenePages],
  );

  /** The open script's acts, for the rail's act rows (docs/app/organizing/workspace-model.md#WORK-89). */
  const binderActs = useMemo(
    () =>
      ws.scenePages.acts.map((a) => ({
        label: a.act,
        pages: a.firstPage === a.lastPage ? `${a.firstPage}` : `${a.firstPage}–${a.lastPage}`,
      })),
    [ws.scenePages],
  );

  /** The material the focused pane holds, if it holds one — the Sheet tab. */
  const focusedMaterial = useMemo(() => {
    const leaf = panes.focusedLeaf ? findLeaf(paneTree, panes.focusedLeaf) : null;
    const surface = leaf?.tabs[leaf.active];
    if (surface?.kind !== "material") return null;
    return ws.openMaterials[surface.id] ?? null;
  }, [paneTree, panes.focusedLeaf, ws.openMaterials]);

  /* What the page shows, for the state an error report says it was in
     (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8): a word for the
     surface in front and whether a play, or a practice one, is open. */
  const reportedSurface = launching
    ? "starting"
    : designer.request
      ? "format-designer"
      : ws.mode !== "workspace"
        ? ws.root
          ? "plays"
          : "welcome"
        : focusedMaterial || !ws.scriptTitle || !switcherView
          ? "page"
          : REPORTED_SURFACE[switcherView];
  const reportedPlay = ws.mode !== "workspace" ? "none" : ws.practicing ? "practice" : "open";
  useEffect(() => {
    reportState({ surface: reportedSurface, play: reportedPlay });
  }, [reportedSurface, reportedPlay]);

  /**
   * Whether the writer was last working in the outliner's notes or its rows.
   * Only focus INSIDE the outliner counts: the document menu, its trigger (which
   * gets focus back before the menu's action runs) and any sheet all take focus
   * on the way to Version History…, and reading the focused element then always said
   * "the script" to someone writing in the notes.
   */
  const inOutlineNotesRef = useRef(false);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(".outline-surface")) {
        inOutlineNotesRef.current = !!el.closest(".outline-notes");
      }
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  /** Versions of what is in front: a sheet, the outline notes being written in, or the script. */
  const openHistory = useCallback(() => {
    const leaf = panes.focusedLeaf ? findLeaf(paneTree, panes.focusedLeaf) : null;
    const surface = leaf?.tabs[leaf.active];
    const docId =
      surface?.kind === "material"
        ? surface.id
        : surface?.kind === "outliner" && inOutlineNotesRef.current
          ? (ws.outlineNoteId ?? null)
          : ws.activeScriptId();
    setChangesFocus({ who: "mine", docId });
    panes.open({ kind: "changes" });
  }, [paneTree, panes, ws.outlineNoteId, ws.activeScriptId]);

  /** What the script says about the character whose sheet is showing. */
  const sheetDerived = useMemo(() => {
    // A sheet filed away outside the play's folder of sheets is not the character's
    // own, so the script's word on them is not put beside it
    // (docs/app/organizing/workspace-model.md#WORK-84).
    if (!focusedMaterial || !isCastSheet(focusedMaterial.item)) return null;
    const name = titleOf(focusedMaterial.item).toUpperCase();
    const weight = ws.castWeights.get(name);
    if (!weight) return null;
    const scenes = ws.castAppearances().get(name) ?? [];
    return {
      lines: weight.lines,
      scenes: weight.scenes,
      appearances: scenes.length
        ? `Appears in ${scenes.map((sc) => sc.label).join(" · ")}`
        : "Not cued in the script yet",
    };
  }, [focusedMaterial, ws]);

  /* The workspace's own errors and notices become toasts, so there is ONE
     transient surface in the app rather than two stacked buttons in a corner.
     Dismissing here as soon as it is shown keeps the workspace's flag from
     re-raising the same toast on the next render. A refused save comes with its
     own code and a detail to read, so it stays up twice as long: the workspace
     says it once, not at every retry. */
  const { error: wsError, notice: wsNotice, dismissError, dismissNotice } = ws;
  useEffect(() => {
    if (!wsError) return;
    toast(
      typeof wsError === "string"
        ? { kind: "error", title: wsError, code: workspaceErrorCode(wsError) }
        : // A detail to read stays up twice as long; a coded error without one does not.
          { kind: "error", ...wsError, ms: wsError.detail ? 12000 : undefined },
    );
    dismissError();
  }, [wsError, toast, dismissError]);
  useEffect(() => {
    if (!wsNotice) return;
    toast({ kind: "ok", title: wsNotice });
    dismissNotice();
  }, [wsNotice, toast, dismissNotice]);

  /* The chrome comes back on a pointer move and goes again two seconds after it
     stops. Not on hover: a writer whose pointer is parked over the toolbar has
     not asked for it, and a bar that flickers with every stray twitch is worse
     than one that stays. */
  useEffect(() => {
    if (!focusMode) {
      setPeeking(false);
      return;
    }
    let timer = 0;
    const onMove = (hold = 2000) => {
      setPeeking(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPeeking(false), hold);
    };
    /* A finger never moves a pointer: a tap brings the chrome back, for
       longer, since the next tap is the one that reaches it (the document
       menu's Focus, which leaves). It comes back once the tap's click has
       landed: brought back at the touch, the bars came in under the finger,
       an iPad held the tap back from its click, and the first tap on the
       page in Focus put no caret there (docs/engineering/cross-platform.md#PLAT-70).
       A tap that gets no click comes back a moment after the finger lifts;
       a finger that scrolls brings nothing back, as a trackpad's scroll does
       not. The mouse move WebKit sends after a tap is the tap's, and leaves
       the longer wait alone. */
    let touchedAt = 0;
    let lifted = 0;
    const mouse = () => {
      if (Date.now() - touchedAt > 1000) onMove();
    };
    const byFinger = (e: PointerEvent) => e.pointerType === "touch" || e.pointerType === "pen";
    const back = (wait: number) => {
      window.clearTimeout(lifted);
      lifted = window.setTimeout(() => {
        lifted = 0;
        onMove(5000);
      }, wait);
    };
    const touch = (e: PointerEvent) => {
      if (byFinger(e)) touchedAt = Date.now();
    };
    const lift = (e: PointerEvent) => {
      if (!byFinger(e)) return;
      touchedAt = Date.now();
      back(TAP_CLICK_WAIT_MS);
    };
    // After the click's own handlers, so nothing moves under it.
    const clicked = () => {
      if (lifted) back(0);
    };
    window.addEventListener("mousemove", mouse);
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("pointerup", lift, true);
    window.addEventListener("click", clicked, true);
    return () => {
      window.removeEventListener("mousemove", mouse);
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("pointerup", lift, true);
      window.removeEventListener("click", clicked, true);
      window.clearTimeout(timer);
      window.clearTimeout(lifted);
    };
  }, [focusMode]);

  /* Collapsed chrome is inert. Height zero and opacity
     zero hide it from the eye, not from the keyboard: ⌃⇥ and Tab used to land
     on invisible controls. Inert takes them out of focus and out of the
     accessibility tree until the chrome comes back — on a peek, only the two
     bars the peek reveals. Focus already in the chrome moves to the page. */
  useEffect(() => {
    const chrome = [
      ...document.querySelectorAll<HTMLElement>(
        ".app-shell > .toolbar, .app-shell > .statusbar, .app-shell .binder, .app-shell .inspector, .app-shell .pane__tabs, .app-shell .elementbar",
      ),
    ];
    for (const el of chrome) {
      const peeks = el.matches(".toolbar, .statusbar");
      el.inert = focusMode && !(peeking && peeks);
    }
    if (focusMode && chrome.some((el) => el.inert && el.contains(document.activeElement))) {
      document.querySelector<HTMLElement>(".pane.is-focused .ProseMirror, .ProseMirror")?.focus();
    }
    return () => {
      for (const el of chrome) el.inert = false;
    };
  }, [focusMode, peeking, binderVisible]);

  /* Esc is the way out of focus mode; ⌃⌘F is the way in and out. Separate from
     the keymap above because it must fire without a modifier, and only then.
     ⌘. is Esc too, as everywhere on an iPad, some of whose keyboards have no
     Esc key, and on a Mac; not in a PC's keys, which have no such chord. */
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      const escape = e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey;
      if (escape || (keyStyle() !== "pc" && pressed(e, "⌘."))) {
        if (!escape) e.preventDefault();
        setFocusMode(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusMode]);

  const guide = useTutorial(ws, {
    welcomeReady: !privacy.waiting,
    show: panes.show,
    view: switcherView,
    revealBinder: () => {
      setBinderOpenState(true);
      setNarrowRail("binder");
    },
    openExport: (anonymous) =>
      setShowExport(anonymous ? { sidesFor: null, anonymous: true } : { sidesFor: null }),
    closeDialogs: () => {
      setShowExport(null);
      setShowCastNames(false);
    },
    formatEditor: { open: editScriptFormat, close: closeFormatDesigner, up: formatDesignerUp },
    // Asked one place at a time, not as one selector list: a list answers with its
    // first match in the page, and the toolbar's Help & Tutorials comes before any
    // pane, so Stop Tutorial handed that button the keyboard instead of the script.
    writing: () =>
      playLanding() ??
      document.querySelector<HTMLElement>(".vault-screen__title") ??
      document.querySelector<HTMLElement>(".welcome button"),
    material: focusedMaterial,
  });
  const practiceChrome = useRef<{ binder: boolean; focus: boolean } | null>(null);
  useEffect(() => {
    if (ws.practicing && !practiceChrome.current) {
      practiceChrome.current = { binder: binderOpen, focus: focusMode };
      setFocusMode(false);
    } else if (!ws.practicing && practiceChrome.current) {
      setBinderOpenState(practiceChrome.current.binder);
      setFocusMode(practiceChrome.current.focus);
      practiceChrome.current = null;
    }
  }, [ws.practicing]);
  /** File › New Play… (⌘N): the Plays screen names a blank play for each new count. */
  const [newPlayAsk, setNewPlayAsk] = useState(0);
  const askNewPlay = useCallback(() => setNewPlayAsk((n) => n + 1), []);
  /** File › Save As…, over the open play (docs/app/organizing/workspace-model.md#WORK-95). */
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const inPlay = ws.mode === "workspace" && !!ws.playTitle;
  const askSaveAs = useCallback(() => {
    if (inPlay) setSaveAsOpen(true);
  }, [inPlay]);
  /** File › Rename Play…, with what the title page says (docs/app/keeping-work/storage-and-file-format.md#STOR-208). */
  const [renameAsk, setRenameAsk] = useState<{ dir: string; titleAsk: string | null } | null>(null);
  const { titleOfPlay, playTitle } = ws;
  const askRenamePlay = useCallback(() => {
    if (!inPlay) return;
    void titleOfPlay(playTitle).then((facts) =>
      setRenameAsk({ dir: playTitle, titleAsk: facts.isName ? facts.title : null }),
    );
  }, [inPlay, titleOfPlay, playTitle]);
  const { exportPlay } = ws;
  const exportOpenPlay = useCallback(() => exportPlay(), [exportPlay]);
  /** File › Save Draft…, over the open script (docs/app/keeping-work/storage-and-file-format.md#STOR-203). */
  const [draftAsk, setDraftAsk] = useState(false);
  const askSaveDraft = useCallback(() => {
    if (inPlay && ws.scriptTitle) setDraftAsk(true);
  }, [inPlay, ws.scriptTitle]);
  const { saveDraft, showDraft } = ws;
  /** A draft saved: said, with the way to read it. */
  const keepDraft = useCallback(
    async (name: string) => {
      const res = await saveDraft(name);
      if (res.ok) {
        const id = res.dir;
        toast({
          kind: "plain",
          title: `Saved the draft “${name.trim()}”`,
          detail: "It is in the Drafts folder, and does not change.",
          action: { label: "Open", run: () => showDraft(id) },
        });
      }
      return res;
    },
    [saveDraft, showDraft, toast],
  );
  /* A Save the writer asked for is said aloud once it is true (docs/app/keeping-work/storage-and-file-format.md#STOR-201). */
  const saveNoted = ws.saveNote && (ws.status === "saved" || ws.status === "idle");
  useEffect(() => {
    if (saveNoted) announce("Saved. Proscenium saves as you write.");
  }, [saveNoted]);
  const { runMenuCommand } = useShellCommands(ws, {
    panes,
    binderVisible,
    inspectorVisible,
    setBinderOpen,
    setInspectorOpen,
    toggleComments,
    splitFocused,
    closeFocusedPane,
    zoomBy,
    zoomReset,
    zoomCtl,
    openAddPage,
    openCastNames,
    openHistory,
    askNewPlay,
    askSaveAs,
    askRenamePlay,
    askSaveDraft,
    exportPlay: exportOpenPlay,
    toast,
    caretOrdinalRef,
    showShortcutsRef,
    toggleCommentsRef,
    setShowShortcuts,
    setFocusMode,
    setShowExport,
    setShowGoToScene,
  });

  return (
    <ProseCheckerContext.Provider value={proseChecker}>
      <div
        className={`app-shell${focusMode ? " is-focus" : ""}${
          focusMode && peeking ? " is-peeking" : ""
        }`}
        aria-busy={launching || undefined}
      >
        <Toolbar
          title={focusedTitle || "Proscenium"}
          scriptOpen={ws.mode === "workspace" && !!ws.scriptTitle}
          binderOpen={binderVisible}
          onToggleBinder={() => setBinderOpen(!binderVisible)}
          inspectorOpen={inspectorVisible}
          onToggleInspector={() => setInspectorOpen(!inspectorVisible)}
          view={switcherView}
          onSetView={(v) => panes.show(VIEW_TO_SURFACE[v])}
          addable={toolbarAddable}
          onAddSurface={(sf) => panes.open(sf)}
          pendingChanges={pendingChanges}
          hasTrackedChanges={ws.hasTrackedChanges}
          showTracked={ws.showTracked}
          onSetShowTracked={ws.setShowTracked}
          trackedSteps={trackedSteps}
          onSplit={splitFocused}
          document={
            ws.mode === "workspace" && ws.scriptTitle
              ? {
                  onAllPlays: ws.backToVault,
                  onReveal: ws.canReveal ? () => void vault.reveal() : undefined,
                  onSaveAs: askSaveAs,
                  onSaveDraft: askSaveDraft,
                  onRenamePlay: askRenamePlay,
                  onExportPlay: () => setShowExport({ sidesFor: null, type: "play" }),
                  formats: ws.formats,
                  activeFormatId: ws.format.id,
                  onSetFormat: ws.setFormat,
                  language: ws.playLanguage,
                  onSaveLanguage: (value) => ws.savePlayLanguage(value, ws.openScriptKey),
                  paginated: ws.paginated,
                  onSetPaginated: ws.setPaginated,
                  spellcheck: prefs.spellcheck,
                  onSetSpellcheck: (on) => updateSettings({ spellcheck: on }),
                  onAddFrontPage: openAddPage,
                  onCapitalizeNames: openCastNames,
                  version: playVersion,
                  onSaveVersion: (text, print, titleLine) =>
                    ws.savePlayVersion(text, print, titleLine, ws.openScriptKey),
                  onShowHistory: () => openHistory(),
                  onExportAny: () => setShowExport({ sidesFor: null, last: true }),
                  onExport: () => setShowExport({ sidesFor: null }),
                  onExportAs: (type) => setShowExport({ sidesFor: null, type }),
                  onExportAnonymous: () => setShowExport({ sidesFor: null, anonymous: true }),
                  onPrint: () => setShowExport({ sidesFor: null, action: "print" }),
                  exporting: ws.exporting,
                  onSettings: () => openSettings(),
                  onEditFormats: () => editScriptFormat(ws.format.id),
                  onCommand: runMenuCommand,
                  focusMode,
                }
              : null
          }
        />

        {/* Ambient, never modal (docs/app/keeping-work/storage-and-file-format.md#STOR-109). "Another version" rather than "conflict":
          nothing went wrong, the file simply changed somewhere else, and both
          sides are kept either way (docs/app/keeping-work/storage-and-file-format.md#STOR-D1, docs/app/keeping-work/storage-and-file-format.md#STOR-D9). */}
        {ws.gate && (
          <section className="banner-area" aria-label="Another version of this script">
            <div className="banner banner--conflict" role="alert">
              <span className="banner__text">
                This script changed somewhere else. Your writing is safe — both versions are kept.
              </span>
              <BannerActions
                label="Which version to keep"
                actions={[
                  { text: "Keep this one", onClick: ws.keepMine },
                  { text: "Use the other", onClick: ws.loadTheirs, primary: true },
                ]}
              />
            </div>
          </section>
        )}

        {/* Words from before the app stopped (docs/app/keeping-work/storage-and-file-format.md#STOR-D10). Ambient like the
          banner above (docs/app/keeping-work/storage-and-file-format.md#STOR-109): the writer can keep writing and answer later, and
          nothing is applied until they choose. */}
        {ws.recoveryOffer && ws.mode === "workspace" && (
          <section className="banner-area" aria-label="Changes from before Proscenium closed">
            <div className="banner banner--conflict banner--recovery" role="alert">
              <span className="banner__text">
                Proscenium closed before these changes were saved.
              </span>
              <BannerActions
                label="What to do with these changes"
                actions={[
                  { text: "Discard", onClick: ws.discardOffer },
                  { text: "Review…", onClick: () => setShowRecovery(true), primary: true },
                ]}
              />
            </div>
          </section>
        )}

        <div
          className="workspace-body"
          style={
            {
              [RAIL_VAR.binder]: `${railWidths.binder}px`,
              [RAIL_VAR.inspector]: `${railWidths.inspector}px`,
            } as CSSProperties
          }
        >
          {/* No edge strip when the binder is closed: the toolbar's sidebar
            button is the one way in and out, which is where a Mac user looks
            for it (docs/app/organizing/workspace-model.md#WORK-D1). */}
          {ws.root && ws.mode === "workspace" && binderVisible && (
            <Binder
              binder={ws.binder}
              activeId={ws.activeId}
              playTitle={ws.playTitle}
              readOnly={ws.readOnly}
              tags={ws.pageTags}
              tag={shownTag}
              onTag={chooseTag}
              justCreated={ws.justCreated}
              onConsumeCreated={ws.consumeCreated}
              onSelect={(item) => {
                // A page of the open script is edited on its sheet, where it
                // prints: one editor for a page, not two
                // (docs/app/formatting/formats-and-layout.md#FMT-175).
                if (pageIds.has(item.id) && ws.editable) openPageInScript(item.id);
                else onSelectBinderItem(item);
                shownFromBinder();
              }}
              pageOpenId={editingPage}
              pageFolders={pageFolders}
              onAddPage={ws.editable ? openAddPageOn : undefined}
              onChangeTemplate={ws.editable ? openChangeTemplate : undefined}
              onOpenInNewPane={(item) => {
                ws.selectItem(item);
                panes.openBeside(
                  item.type === "script" ? { kind: "script" } : { kind: "material", id: item.id },
                  "row",
                );
              }}
              onReorder={ws.reorder}
              onMove={ws.moveTo}
              onRename={ws.renameTo}
              onDelete={(id) => {
                /* A script's folder of pages is asked about: it looks like
                   any folder, and with it go the title page and every page
                   beside it (docs/app/formatting/formats-and-layout.md#FMT-175). */
                const pages = ws.pageFolderOf(id);
                const folder = pages && findBinderItem(ws.binder, id);
                const held = folder?.children?.filter((c) => /\.md$/i.test(c.path)).length ?? 0;
                if (pages && folder && held > 0) {
                  setTrashPages({ id, title: titleOf(folder), side: pages.side, pages: held });
                  return;
                }
                trashRow(id);
              }}
              onDuplicate={ws.duplicate}
              onReveal={ws.canReveal ? ws.revealItem : undefined}
              onNewFolder={ws.createFolder}
              onNewMaterial={ws.createMaterial}
              onNewScript={ws.createScript}
              onImport={(parentId) => void beginImport([], ws.playTitle, parentId)}
              onImportFiles={(files, parentId) =>
                void beginImport(
                  files.map((file) => ({ file })),
                  ws.playTitle,
                  parentId,
                )
              }
              onOpenCast={ws.scriptTitle ? () => ws.setView("cast") : undefined}
              castActive={visibleSurfaces.some((s) => s.kind === "cast")}
              newlyFiled={ws.newlyFiled}
              missingIds={missingIds}
              comingDown={comingDown}
              onAcknowledgeFiled={ws.acknowledgeFiled}
              /* The open script's scenes go under the row selected, and only
                 while that row is the open script: a script still opening is
                 selected at the click, and the scenes of the one still open
                 never hang under it while its file comes down
                 (docs/app/keeping-work/storage-and-file-format.md#STOR-210). */
              scenes={ws.activeId === ws.activeScriptId() ? binderScenes : NO_SCENES}
              acts={binderActs}
              caretScene={caretOrdinal}
              onOpenScene={(ordinal) => {
                ws.openScene(ordinal);
                shownFromBinder();
              }}
              onSetSceneColor={ws.readOnly ? undefined : (id, color) => ws.setCard(id, { color })}
            />
          )}
          {ws.root && ws.mode === "workspace" && binderVisible && (
            <RailHandle
              rail="binder"
              width={railWidths.binder}
              onWidth={(px) => setRailWidth("binder", px)}
            />
          )}
          {ws.mode === "workspace" && ws.root ? (
            /* The one `main` landmark: VoiceOver's rotor jumps binder →
             panes → inspector, and with a play open the panes were a div,
             so the rotor listed a navigation and a complementary and no
             place to write.

             `data-settled`: the open has laid the script out at the
             writer's place, so what moves the page after it is the writer's
             own doing. Nothing on screen says it; a check waits on it. */
            <main
              ref={setPaneRoot}
              className="paneroot"
              aria-label="Play"
              data-settled={ws.playSettled ? "" : undefined}
            >
              <PaneTree
                node={paneTree}
                activeLeafId={panes.focusedLeaf}
                onFocusLeaf={panes.setFocusedLeaf}
                onActivateTab={onActivateTab}
                onCloseTab={onCloseTab}
                onClosePane={onClosePane}
                hidden={hiddenPanes}
                onResize={panes.resize}
                onAddSurface={panes.openInLeaf}
                onDropTab={panes.dropTab}
                onDropBinderItem={onDropBinderItem}
                labelFor={labelFor}
                addable={addableFor}
                renderSurface={renderSurface}
              />
              {cloudWait && <CloudWait {...cloudWait} />}
            </main>
          ) : (
            <main ref={mainRef} className="editor-frame">
              {!launching && ws.root && ws.mode === "picker" && (
                <VaultScreen
                  tutorialInvitation={<TutorialInvitation guide={guide} />}
                  vaultRoot={ws.vaultRoot ?? ws.root}
                  wherePlaysLive={ws.wherePlaysLive}
                  plays={ws.plays}
                  hint={ws.playsFolderHint}
                  lookingBelow={ws.lookingBelow}
                  cloud={ws.cloudDownload}
                  cloudWhere={ws.cloudWhere}
                  onUseFolder={ws.openFolderBelow}
                  onKeepFolder={ws.keepPlaysFolder}
                  onOpen={ws.enterPlay}
                  onCreate={ws.createPlay}
                  onUpdate={ws.updatePlay}
                  onImport={(files) => {
                    void beginImport(files?.map((file) => ({ file })));
                  }}
                  newPlayAsk={newPlayAsk}
                  onPutBack={ws.putBackFromTrash}
                  onRename={async (play, name, title) => {
                    const res = await ws.renamePlay(play.dir, name, title);
                    if (res.ok)
                      toast({ kind: "plain", title: `“${play.title}” is now “${res.dir}”` });
                    return res;
                  }}
                  titleOfPlay={ws.titleOfPlay}
                  onDuplicate={(play, name) => ws.duplicatePlay(play.dir, name)}
                  onNewLike={(play, name) => ws.newPlayLike(play.dir, name)}
                  onExportPlay={(play) => ws.exportPlay(play.dir)}
                  onAddZip={(file) => {
                    void ws.addPlayFromZip(file).then((res) => {
                      if (!res.ok)
                        toast({
                          kind: "error",
                          title: `“${file.name}” was not added`,
                          detail: res.said,
                          ms: 12000,
                        });
                    });
                  }}
                  onTrash={(play) => {
                    /* Asked twice already (TrashPlayAsk.tsx). The toast says
                       where it went; the question said how to have it back. */
                    void ws.trashPlay(play).then((res) =>
                      toast(
                        res.ok
                          ? {
                              kind: "trash",
                              title: `“${play.title}” moved to ${theTrash()}`,
                              detail: trashedDetail(),
                            }
                          : {
                              kind: "error",
                              title: `“${play.title}” could not be moved to ${theTrash()}`,
                              detail: res.said,
                              code: "E-PLAY-TRASH",
                              ms: 12000,
                            },
                      ),
                    );
                  }}
                />
              )}
              {!launching && cloudWait && <CloudWait {...cloudWait} />}
              {!launching && !ws.root && (
                <WelcomeScreen
                  cloudRoot={ws.cloudRoot}
                  suggestedFolder={ws.suggestedFolder}
                  lastVault={lastVault}
                  onChooseCloud={ws.openCloudFolder}
                  onChooseDocuments={ws.openDocumentsFolder}
                  onChooseFolder={ws.openFolder}
                  onReopenLast={ws.openFolder}
                  privacyNotice={privacy.notice}
                  onPrivacyNoticeSeen={() => updateSettings({ privacyNoticeSeen: true })}
                  onPrivacySettings={() => openSettings("privacy")}
                />
              )}
            </main>
          )}
          {inspectorVisible && (
            <RailHandle
              rail="inspector"
              width={railWidths.inspector}
              onWidth={(px) => setRailWidth("inspector", px)}
            />
          )}
          {inspectorVisible && (
            <Inspector
              tab={inspectorTab}
              onSetTab={setInspectorTab}
              sheetMode={focusedMaterial !== null}
              onPopOut={popOutInspector}
            >
              {inspectorTab === "scene" &&
                (focusedMaterial ? (
                  <SheetInspector
                    key={focusedMaterial.item.id}
                    item={focusedMaterial.item}
                    content={focusedMaterial.content}
                    locked={!!ws.materialGates[focusedMaterial.item.id]}
                    onSetField={(key, value) =>
                      void ws.setMaterialField(focusedMaterial.item.id, key, value)
                    }
                    onEditTags={(edit) => void ws.editMaterialTags(focusedMaterial.item.id, edit)}
                    derived={sheetDerived}
                    onOpenCast={() => panes.open({ kind: "cast" })}
                    onExportSides={
                      sheetDerived
                        ? () => setShowExport({ sidesFor: titleOf(focusedMaterial.item) })
                        : undefined
                    }
                  />
                ) : (
                  <SceneInspector
                    key={caretCard?.id ?? "no-scene"}
                    scene={caretCard}
                    scenePages={ws.scenePages}
                    running={prefs.runningTime ? ws.runningTime : null}
                    onRunningTime={(of, ordinal) => setTimeSheet({ of, ordinal })}
                    whole={ws.wholeScript}
                    scriptTitle={ws.scriptTitle}
                    onSetCard={ws.setCard}
                    onEditSynopsis={ws.editSynopsis}
                    speakers={caretSpeakers}
                    commentCount={caretComments.total}
                    todoCount={caretComments.todo}
                    onShowComments={() => setInspectorTab("comments")}
                    pendingChange={caretPending}
                    onReviewChange={() => panes.open({ kind: "changes" })}
                  />
                ))}
              {inspectorTab === "comments" &&
                (commentsPaned ? (
                  <PoppedOut
                    what="The comment list"
                    onBringBack={() => panes.closeSurface({ kind: "comments" })}
                  />
                ) : (
                  <div className="inspector__surface">
                    <CommentsFeed editor={ws.editor} onJump={ws.openComment} />
                  </div>
                ))}
            </Inspector>
          )}
        </div>

        {/*
        The editor is mounted EXACTLY ONCE, here, and its DOM node is moved into
        whichever pane currently shows the Script (the layout effect above).
        Rendering it inside the recursive pane tree instead would remount
        ProseMirror every time the tree reshaped — losing the selection, the
        undo history and the scroll position on every split. React keeps owning
        this subtree; only the parent element changes, which ProseMirror does
        not care about.
      */}
        <div className="editorpark" ref={editorParkRef} aria-hidden={!scriptVisible}>
          <div className="editormount" ref={editorHostRef}>
            <PlayEditor
              tutorialActive={ws.practicing}
              editable={ws.editable}
              cast={ws.cast}
              onReady={ws.onEditorReady}
              onChange={ws.onEditorChange}
              onSaveShortcut={ws.onSaveShortcut}
              format={ws.format}
              language={ws.playLanguage}
              paginated={ws.paginated}
              layoutMeta={ws.layoutMeta}
              frontMatter={ws.frontMatter}
              // A play that cannot be written keeps its pages as they print.
              renderFrontPage={ws.editable ? renderFrontPage : undefined}
              openFrontPage={frontPageRequest}
              onAddPage={openAddPageOn}
              onFrontEdit={setEditingPage}
              scriptKey={ws.openScriptKey}
              redline={ws.trackedRedline}
              zoom={zoom}
              commentsOpen={commentsOpen}
              onToggleComments={toggleComments}
              onShowComments={showComments}
              spellcheck={prefs.spellcheck}
              autoCaps={prefs.autoCaps}
              learnedWords={prefs.learnedWords}
              onLearnWord={learnWord}
              cards={ws.cards}
              scenePages={ws.scenePages}
              onJumpToScene={ws.openScene}
              showRunningTime={prefs.runningTimeStrip}
              sceneStripStyle={prefs.sceneStripStyle}
              showScenePlace={prefs.scenePlaceMarker}
            />
          </div>
        </div>

        <StatusBar
          root={ws.root}
          onReveal={ws.canReveal ? () => void vault.reveal() : undefined}
          status={ws.status}
          savedTime={savedTime}
          formatWarnings={ws.formatWarnings}
          fontNotice={ws.fontNotice}
          conflictCopies={ws.conflictCopies}
          preserved={ws.preserved}
          saveNote={ws.saveNote}
          updateAtQuit={prefs.installUpdatesAutomatically}
          runningTime={
            prefs.runningTime && ws.mode === "workspace" && ws.scriptTitle && ws.runningTime
              ? {
                  label: minutesLabel(ws.runningTime.play).replace(/^about/, "About"),
                  spoken: minutesSpoken(ws.runningTime.play),
                  onOpen: () => {
                    setTimeSheet({ of: "The play", ordinal: null });
                  },
                }
              : null
          }
        >
          {/* Zoom lives here, not in the document menu: it is a view transform,
            not a property of the script, and buried three clicks deep it read
            as missing entirely. */}
          {ws.mode === "workspace" && ws.scriptTitle && (
            <ZoomControl
              mode={zoomCtl.mode}
              label={zoomCtl.label}
              onDelta={zoomBy}
              onSetMode={zoomCtl.setMode}
              onReset={zoomReset}
            />
          )}
        </StatusBar>

        {saveAsOpen && inPlay && (
          <SaveAsSheet
            playName={ws.playTitle}
            scriptName={ws.scriptTitle || null}
            onDraft={keepDraft}
            onScript={ws.duplicateScript}
            onPlay={(name) => ws.duplicatePlay(ws.playTitle, name)}
            onFile={(kind) =>
              setShowExport({ sidesFor: null, type: kind === "zip" ? "play" : kind })
            }
            onVersions={() => openHistory()}
            onClose={() => setSaveAsOpen(false)}
          />
        )}
        {draftAsk && ws.scriptTitle && (
          <PlayNameSheet
            title="Save Draft"
            intro={`“${ws.scriptTitle}” as it is now, kept in the Drafts folder while you go on writing. It does not change.`}
            initial={draftName(ws.scriptTitle)}
            confirm="Save Draft"
            busyLabel="Saving…"
            onSubmit={(name) => keepDraft(name)}
            onClose={() => setDraftAsk(false)}
          />
        )}
        {timeSheet && timeSheetFigure && (
          <RunningTimeSheet
            of={timeSheet.of}
            time={timeSheetFigure}
            onClose={() => setTimeSheet(null)}
          />
        )}
        {ws.openDraft && (
          <DraftSheet
            id={ws.openDraft}
            load={ws.draftView}
            format={ws.format}
            onRestore={ws.restoreDraft}
            onWorkingCopy={ws.workingCopy}
            onClose={() => ws.showDraft(null)}
          />
        )}
        {renameAsk && (
          <PlayNameSheet
            title="Rename Play"
            intro={`“${renameAsk.dir}” and its play file take the new name.`}
            initial={renameAsk.dir}
            unchanged={renameAsk.dir}
            confirm="Rename"
            busyLabel="Renaming…"
            titleAsk={renameAsk.titleAsk}
            onSubmit={(name, title) => ws.renamePlay(renameAsk.dir, name, title)}
            onClose={() => setRenameAsk(null)}
          />
        )}
        {importQueue[0] && (
          <ImportPanel
            key={importQueue[0].id}
            request={importQueue[0]}
            destination={ws.vaultRoot ?? "Plays"}
            onCreate={ws.createPlayFrom}
            onAdd={(as, title, content, kept) =>
              ws.addImport(as, title, content, kept, importQueue[0]?.parentId ?? null)
            }
            onClose={() => {
              importQueue[0]?.finish?.();
              setImportQueue((q) => q.slice(1));
            }}
          />
        )}
        {showAddPage && (
          <AddPageSheet
            spec={ws.format}
            details={galleryDetails}
            speakers={speakers}
            side={showAddPage.side}
            front={frontPageList(ws.frontMatter)}
            back={backPageList(ws.frontMatter)}
            onAdd={(id, side) => {
              setShowAddPage(null);
              void addPage(id, side);
            }}
            onShow={(source) => {
              setShowAddPage(null);
              showPage(source);
            }}
            onCancel={() => setShowAddPage(null)}
          />
        )}
        {templateOf &&
          (() => {
            const front = frontPageList(ws.frontMatter);
            const back = backPageList(ws.frontMatter);
            const page = [...front, ...back].find((p) => p.id === templateOf);
            if (!page) return null;
            return (
              <AddPageSheet
                spec={ws.format}
                details={galleryDetails}
                speakers={speakers}
                side={null}
                front={front}
                back={back}
                // The page as its file holds it now: its words may be newer than the last reading of its folder.
                change={{ ...page, text: ws.openMaterials[page.id]?.content ?? page.text }}
                onAdd={() => {}}
                onShow={() => {}}
                onChange={(to) => {
                  setTemplateOf(null);
                  void changeTemplate(page.id, to);
                }}
                onCancel={() => setTemplateOf(null)}
              />
            );
          })()}
        {trashPages && (
          <Alert
            title={`Move “${trashPages.title}” to ${theTrash()}?`}
            body={`It holds the ${trashPages.pages === 1 ? "page" : `${trashPages.pages} pages`} ${
              trashPages.side === "front" ? "before" : "after"
            } the script${
              trashPages.side === "front" ? ", the title page among them" : ""
            }. The script will print without ${trashPages.pages === 1 ? "it" : "them"}.`}
            confirmLabel={moveToTrash()}
            cancelLabel="Keep the Pages"
            destructive
            cancelIsDefault
            onConfirm={() => {
              const { id } = trashPages;
              setTrashPages(null);
              trashRow(id);
            }}
            onCancel={() => setTrashPages(null)}
          />
        )}
        <AppDialogs
          ws={ws}
          showCastNames={showCastNames}
          setShowCastNames={setShowCastNames}
          showExport={showExport}
          setShowExport={setShowExport}
          exportPlay={exportOpenPlay}
          showShortcuts={showShortcuts}
          setShowShortcuts={setShowShortcuts}
          showGoToScene={showGoToScene}
          setShowGoToScene={setShowGoToScene}
          settingsSheet={settingsSheet}
          designer={designer}
          finderOpens={finderOpens}
          quitGate={quitGate}
          showRecovery={showRecovery}
          setShowRecovery={setShowRecovery}
          launchSettled={!launching}
          openFirstPage={openFirstPage}
        />
        {launching && (
          <LaunchScreen play={opening} wait={cloudWait ? <CloudWaitCard {...cloudWait} /> : null} />
        )}
      </div>
      <Catalogue guide={guide} practicing={ws.practicing} />
      <CueCard guide={guide} editor={ws.editor} />
    </ProseCheckerContext.Provider>
  );
}

/**
 * A tab the writer popped out. The rail says where it went and offers the way
 * back, rather than rendering a second copy of a surface that is already open.
 */
function PoppedOut({ what, onBringBack }: { what: string; onBringBack: () => void }) {
  return (
    <div className="emptysurface">
      <p className="emptysurface__title">{what} is open in a pane</p>
      <p className="emptysurface__body">
        It kept everything — this rail is just not where it lives right now.
      </p>
      <Button size="small" onClick={onBringBack}>
        Bring It Back Here
      </Button>
    </div>
  );
}
