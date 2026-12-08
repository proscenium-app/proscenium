// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The workspace orchestrator: open the Plays folder → pick a play → read its
 * play file → render the binder → open a script → edit → autosave, with the
 * conflict floor live and binder edits mapped to disk.
 *
 * Two scopes, and the vault is reopened between them (docs/app/keeping-work/storage-and-file-format.md#STOR-D2, docs/app/keeping-work/storage-and-file-format.md#STOR-D3). On the
 * Plays screen the vault is the Plays folder and the app only ever lists it.
 * Inside a play the vault is that play's own folder, so every path the rest of
 * this file handles — binder entries, autosave, the watcher — is relative to
 * the play and needs no prefix. There is no sub-project layer any more.
 *
 * Mutable orchestration state lives in refs so the autosave/watcher callbacks
 * never see stale closures; React state drives rendering.
 */
import type { KeptName } from "../editor/names-in-directions";
import {
  settleWorkspaceDocuments,
  settleQuitDocuments,
  type ScriptSettlement as Settled,
  type WorkspaceSettlement,
} from "./workspace-transition";
import type { KeptFile } from "../storage/import-bytes";
import { useOutlineSession } from "./use-outline-session";
import { captureDocumentScope } from "./document-scope";
import { useMaterialSessions, type MaterialGate, type OpenMaterial } from "./use-material-sessions";
export type { MaterialGate, OpenMaterial } from "./use-material-sessions";
import { joinPath, matchingPath, pathKey } from "../storage/path-key";
import { flatten } from "../workspace/binder";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { flushSync } from "react-dom";
import type { Editor } from "@tiptap/core";
import { revertReviewedFile } from "../review/revert";
import type { RawPlayDetails } from "./RawPlaySheet";
import { recoverBinderMoves } from "../workspace/binder-relocation";
import {
  CLOUD_FAST_MS,
  CLOUD_IDLE,
  CLOUD_LOOKING,
  cloudDownloader,
  type CloudDownloader,
  type CloudState,
} from "../workspace/cloud-download";
import { isStillDownloading } from "../workspace/cloud-words";
import type { OpeningWait } from "./CloudWait";
import { reviewRecoveryFiles } from "../storage/recover-sessions";
import { BufferRecovery, type RecoveryBuffer } from "../storage/buffer-recovery";
import { canonicalLanguage, DEFAULT_PLAY_LANGUAGE } from "../workspace/language";
import { commentJumpTarget, liveRangeIds } from "../comments";
import { settleOpenComments } from "../comments/settle";
import { syncAppearances } from "../materials";
import {
  burstTexts,
  changesTo,
  joinKey,
  markEntry,
  newestBurst,
  openChanges,
  recordExternalChange,
  touchedScenes,
  type ChangesStore,
  type ChangeTexts,
  type LedgerEntry,
  type HistoryDoc,
} from "../review";
import {
  castFromBinder,
  ensureNonEmpty,
  fromEditorDoc,
  layoutPending,
  scrollPosIntoView,
  toEditorDoc,
} from "../editor";
import { scriptRedline } from "../editor/redline-doc";
import { sceneStarts } from "../editor/scene-starts";
import { recallCaret, rememberCaret } from "./caret-memory";
import {
  type ComingBack,
  restoreScriptPlace,
  scriptToTop,
  takeScriptPlace,
  type ScriptPlace,
} from "./script-place";
import { recallScript, rememberScript, scriptToOpen } from "./script-memory";
import { oneAtATime, type Line } from "./one-at-a-time";
import {
  addSceneToDoc,
  moveSceneInDoc,
  sameSceneOutline,
  parse,
  serialize,
  setSceneSynopsis,
  wholeScript,
  type Doc,
  type FrontMatter,
  type FrontPageSource,
} from "../fountain";
import type { FormatSpec } from "../format";
import { defaultVersionPrint, withVersionPrint, type VersionPrint } from "../layout/furniture";
import { titlePageOf, withVersionLine } from "../layout/page-files";
import { detailValue } from "./play-details";
import { useFormatRegistry } from "./formats/use-formats";
import { fontNotice, useInstalledFont } from "./formats/installed-fonts";
import { settingsStore } from "../ui/settings-store";
import { theTrash } from "../ui/system-words";
import { announce } from "../ui/announce";
import {
  FOOT_MARK,
  fountainWithPages,
  backPageList,
  frontPageList,
  legacyPageFiles,
  namedOnPage,
  openingParagraphs,
  paginateDoc,
  readPageFile,
  writePageFile,
  scenePageMap,
  playRunningTime,
  type PlayRunningTime,
  contentsBothFor,
  contentsFor,
  listsCast,
  listsContents,
  speakersListed,
  type LayoutMeta,
  type LayoutResult,
  type ScenePageMap,
} from "../layout";
import { noteRaised, pdfExported, raisedError, type ShownError } from "../diagnostics";
import { revalidateFiles } from "../storage/revalidate";
import { writeState } from "../storage/own-writes";
import { watcherHealth } from "../storage/ipc";
import { copyPractice } from "../tutorial/copy-practice";
import { ulid } from "../storage/ulid";
import { tutorials, type ExportFileType, type PracticeSource } from "../storage/ipc";
import type { TrashEntry } from "../storage/ipc";
import { playNote, putBackEntry, type PutBackOutcome } from "../workspace/trash";
import { anonymousFrontMatter, anonymousMeta } from "../pdf/anonymous";
import { exportBaseName, type FrontSheet } from "../pdf/plan";
import { sidesDoc, sidesNames } from "../pdf/sides";
import {
  AutosaveScheduler,
  DEFAULT_AUTOSAVE,
  DocumentSession,
  KEPT_AT_QUIT,
  NO_FILE_YET,
  RecoverySnapshots,
  WritingVersions,
  decodeKeptAtQuit,
  encodeKeptAtQuit,
  exporter,
  keptAtQuitMessage,
  onConflictCopy,
  onExternalChange,
  onOwnWrite,
  platform,
  playStore,
  recovery,
  sameScriptText,
  saveProblem,
  saveRefusal,
  settings,
  vault,
  VaultWriteError,
  versions,
  type KeptAtQuit,
  type SaveProblem,
  type SaveRefusal,
  type SaveSubject,
  type VersionEntry,
} from "../storage";
import type { QuitSettled } from "./quit";
import {
  allPlayFiles,
  commitPlay,
  computeAppearances,
  conflictOriginal,
  computeWeights,
  deleteItem,
  duplicateItem,
  discoverPlays,
  discoverPlaysBelow,
  ignoredFile,
  isPlayFileName,
  isReadOnly,
  playFileName,
  readPlayFile,
  resolvePlayFile,
  scriptDataFor,
  titleFromFileName,
  titleOf,
  withScriptData,
  moveItem,
  newFolder,
  newMaterial,
  newScript,
  importIntoPlay,
  playsFolderHint as hintFor,
  playsFolderRefusal,
  providerKind,
  providerName,
  samePath,
  wherePlaysLiveSentence,
  reconcileCards,
  reconcileBinder,
  toRecord,
  renameItem,
  followPlayRename,
  isKeptScript,
  saveDraftItem,
  workingCopyItem,
  addZippedPlay,
  carryPlayMemory,
  duplicatePlay as duplicatePlayIn,
  newPlayLike as newPlayLikeIn,
  playZip,
  PlayNameTaken,
  readZippedPlay,
  renamePlay as renamePlayIn,
  scriptToFollow,
  titleFacts,
  reorderItem,
  reorderSceneCards,
  scaffoldPlayInVault,
  scaffoldPlayAt,
  updatePlayMeta,
  commitBinder,
  restoreBinderItem,
  locateBinderItem,
  splitFrontMatter,
  withFrontMatter,
  backFolderId,
  backPageItems,
  frontFolderId,
  frontPageItems,
  frontPageSource,
  readPageSources,
  pageFolderId,
  pageFolderOf,
  type PageSide,
  hasPageKeys,
  makeFrontMatterFolder,
  newPageFile,
  withoutPageKeys,
  type ApplyResult,
  type SceneAppearance,
  type SceneCard,
  type CharacterWeight,
  type BinderContext,
  type BinderItem,
  type BinderItemType,
  type Card,
  type FolderOfPlays,
  type Loaded,
  type PlayFile,
  type DraftRecord,
  type PlaysFolderHint,
  type ScriptData,
  type VaultPlay,
  type BufferLease,
  type MaterialBuffer,
  type ParkedWords,
  type PlayShape,
} from "../workspace";
import { swallowed } from "../diagnostics/report";
import {
  NO_TAGS,
  tagsOfContent,
  taggableItems,
  withOpenTags,
  type PageTags,
} from "../workspace/play-tags";

/**
 * The one status line. `unsaved`: the disk refused a save, and the words are
 * still waiting in the window (save-failure.ts) — said once in a toast, and
 * here for as long as it lasts.
 */
export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "conflict" | "unsaved";

/**
 * Words a recovery snapshot held that never reached the script — offered when
 * the script opens, applied only if the writer chooses (docs/app/keeping-work/storage-and-file-format.md#STOR-D10).
 */
export interface RecoveryOffer {
  playId: string;
  owner: string;
  scriptId: string;
  /** The script's name, for the banner and the review. */
  title: string;
  /** The words as they were when the app stopped. */
  words: string;
  /** When they were captured, ISO-8601. */
  savedAt: string;
  /**
   * The pinned version already holding them, so Discard loses nothing; null
   * only when that version could not be written, in which case the snapshot
   * itself is held until the writer answers.
   */
  versionName: string | null;
}

/** The file as the app would write it — what a snapshot is compared against. */
function canonicalFountain(text: string): string {
  return serialize(parse(text));
}

/**
 * A file is there, as its folder lists it — which counts one whose bytes are
 * still in iCloud, where reading it fails and a bare `exists` says no. A folder
 * that cannot be listed says yes: when unsure, a file is there.
 */
async function isListed(path: string): Promise<boolean> {
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  try {
    const entries = await vault.list(slash < 0 ? "" : path.slice(0, slash));
    return (
      matchingPath(
        name,
        entries.map((e) => e.name),
      ) !== undefined
    );
  } catch (caught) {
    swallowed(caught);
    return true;
  }
}

/** A file's last-modified time, from its directory listing; null when unknown. */
async function modifiedMsOf(path: string): Promise<number | null> {
  const slash = path.lastIndexOf("/");
  // Composed on both sides: a name the disk hands back decomposed is still this
  // file, and missing it would make every snapshot look newer than the script.
  const name = path.slice(slash + 1);
  try {
    const entries = await vault.list(slash < 0 ? "" : path.slice(0, slash));
    const match = matchingPath(
      name,
      entries.filter((e) => !e.isDir).map((e) => e.name),
    );
    return entries.find((e) => e.name === match)?.modifiedMs ?? null;
  } catch (caught) {
    swallowed(caught);
    return null;
  }
}
/** What a trash returns: enough to phrase the toast, and the way back. */
/** An item just made in the binder, and whether the binder names it first (docs/app/preferences-and-help/accessibility.md#A11Y-4). */
export interface CreatedItem {
  id: string;
  /** Rename mode in the binder, then the page; false goes straight to the page. */
  name: boolean;
}
export interface TrashResult {
  title: string;
  /** Null for a folder, whose subtree is not held in memory to restore. */
  undo: (() => Promise<void>) | null;
}
export type ScriptView = "editor" | "corkboard" | "outliner" | "cast" | "changes";
/** Which screen the shell is showing: the vault's play picker, or one play. */
export type ShellMode = "picker" | "workspace";

function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? p : p.slice(i + 1);
}
/** A script file's name without its folder or extension: what an export is named for. */
export const scriptFileBase = (p: string) => baseName(p).replace(/\.fountain$/, "");

/** App-level (non-canonical) chrome preference: page view vs galley. */
const PAGE_VIEW_KEY = "proscenium:pageView";

/** Idle gap before the caret's position is written down (caret-memory.ts). */
const CARET_SAVE_MS = 600;
/** Long enough for an open to finish rendering before the place is re-asserted. */
const CARET_SETTLE_MS = 180;
/** The longest an open waits on a page relayout still due before it calls itself settled. */
const LAYOUT_PATIENCE_MS = 1000;

/** Calls `done` once the page layout has caught up with the document (pagination.ts). */
function whenLaidOut(editor: Editor, done: () => void): void {
  if (!layoutPending(editor.state)) {
    done();
    return;
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    editor.off("transaction", check);
    window.clearTimeout(late);
    done();
  };
  const check = () => {
    if (!layoutPending(editor.state)) finish();
  };
  editor.on("transaction", check);
  const late = window.setTimeout(finish, LAYOUT_PATIENCE_MS);
}

/**
 * Idle gap before character sheets' managed sections are refreshed. Slower than
 * autosave: nobody is reading a sheet this millisecond, and each write is a
 * file event in a watched tree.
 */
const APPEARANCES_DEBOUNCE_MS = 2000;

/** No changes for the script to draw. */
const NO_IDS: readonly string[] = [];

/** Idle gap before an external file event triggers a binder walk. */
const RECONCILE_DEBOUNCE_MS = 1200;

/** Idle gap before a play coming or going looks at the Plays folder again. */
const PLAYS_SETTLE_MS = 400;

/**
 * Run `fn` at most once per `delayMs`, scheduling on the FIRST call and letting
 * later ones ride along — a throttle, deliberately not a debounce.
 *
 * The distinction is load-bearing here. The character sheets are refreshed from
 * an effect whose dependencies (`cards`, `binder`) move constantly while the app
 * works: one autofile pass produces a new binder per material it files, and
 * every save produces new cards. A debounce clears its
 * timer on each of those, so under exactly the churn these features exist to
 * respond to, the timer is reset forever and the work never happens. That is
 * not a hypothetical — it is what the first build of this did.
 */
function scheduleThrottled(
  ref: { current: ReturnType<typeof setTimeout> | null },
  delayMs: number,
  fn: () => void,
): void {
  if (ref.current) return; // already scheduled; this change rides along
  ref.current = setTimeout(() => {
    ref.current = null;
    fn();
  }, delayMs);
}

/** A document's versions, for Changes: a script, a sheet, or the outline note. */
export interface VersionsTarget {
  title: string;
  list: () => Promise<VersionEntry[]>;
  read: (name: string) => Promise<string>;
  restore: (name: string) => Promise<boolean>;
  /** The text as it stands right now, unsaved words included. */
  current: () => string;
}

/**
 * Is a change to this path worth showing the writer? The app's own file is
 * excluded — a list full of the app's bookkeeping is a list nobody reads —
 * and so is anything the binder itself would never show. What is left is the
 * writer's own work: scripts and prose.
 */
function isReviewable(relPath: string): boolean {
  const name = relPath.slice(relPath.lastIndexOf("/") + 1);
  if (isPlayFileName(name)) return false;
  if (ignoredFile(name)) return false;
  return /\.(fountain|md|markdown|txt)$/i.test(name);
}

/**
 * Could a change to this path change what the binder should hold?
 *
 * Anything the reconciler ignores cannot, and walking the whole tree for each
 * of them would mean a directory scan for every change that lands. Note what is
 * NOT excluded any more: `archive/` and `exports/` are ordinary folders since
 * 1.0, so a `.fountain` appearing in one really does belong in the binder
 * (docs/app/keeping-work/storage-and-file-format.md#STOR-D3, docs/app/keeping-work/storage-and-file-format.md#STOR-D8).
 */
function affectsBinder(relPath: string): boolean {
  const name = relPath.slice(relPath.lastIndexOf("/") + 1);
  return !isPlayFileName(name) && !ignoredFile(name);
}

/** The binder item for a play-relative path, compared the way the Mac compares names. */
function findByPath(binder: BinderItem[], path: string): BinderItem | null {
  const rows = flatten(binder);
  const match = matchingPath(
    path,
    rows.map((item) => item.path),
  );
  return rows.find((item) => item.path === match) ?? null;
}

/** A file to keep in a new play beside its script — the `.fdx` it was made from. */
export type { KeptFile } from "../storage/import-bytes";

/**
 * The front matter as the layout and the export take it: with the script's
 * page files when it has a folder of them
 * (docs/app/formatting/formats-and-layout.md#FMT-169), and without any when it
 * has none. The script's own text never carries them: its writer writes only
 * the title page's keys.
 */
function withPagesOf(fm: FrontMatter, pages: FrontPageSource[] | undefined): FrontMatter {
  if (pages === undefined) {
    if (fm.pages === undefined) return fm;
    const { pages: _none, ...rest } = fm;
    return rest;
  }
  return fm.pages === pages ? fm : { ...fm, pages };
}

/**
 * The same, for the pages after the script
 * (docs/app/formatting/formats-and-layout.md#FMT-174): the files of the
 * script's Back Matter folder, and no key at all when it has none.
 */
function withBackOf(fm: FrontMatter, back: FrontPageSource[]): FrontMatter {
  if (!back.length) {
    if (fm.backPages === undefined) return fm;
    const { backPages: _none, ...rest } = fm;
    return rest;
  }
  return fm.backPages === back ? fm : { ...fm, backPages: back };
}

/** The pages after the script held, if they were read for the script open now. */
function backOf(
  held: { key: string | null; pages: FrontPageSource[] },
  playId: string | null,
  scriptId: string | null,
): FrontPageSource[] {
  return playId && scriptId && held.key === `${playId}:${scriptId}` ? held.pages : NO_PAGES;
}
const NO_PAGES: FrontPageSource[] = [];

/** The pages held, if they were read for the script open now. */
function pagesOf(
  held: { key: string | null; pages: FrontPageSource[] | undefined },
  playId: string | null,
  scriptId: string | null,
): FrontPageSource[] | undefined {
  return playId && scriptId && held.key === `${playId}:${scriptId}` ? held.pages : undefined;
}

/** The most files a trashed folder is read into memory for, so that Undo can put it back. */
const UNDO_FOLDER_FILES = 60;

function findById(binder: BinderItem[], id: string): BinderItem | null {
  for (const it of binder) {
    if (it.id === id) return it;
    if (it.children) {
      const found = findById(it.children, id);
      if (found) return found;
    }
  }
  return null;
}

/** The row `id` is `target`, or a folder with `target` somewhere inside it. */
function holdsItem(binder: BinderItem[], id: string, target: string): boolean {
  const item = findById(binder, id);
  return item !== null && (item.id === target || findById(item.children ?? [], target) !== null);
}

export interface Workspace {
  /** Tutorial practice uses the same workspace and guarded writers, with a separate root. */
  practicing: boolean;
  startPractice: (
    title: string,
    script: string,
    resumeDir?: string,
    session?: string,
  ) => Promise<{ id: string; dir: string; session?: string } | null>;
  keepPractice: (title: string) => Promise<{ dir: string; base: string }>;
  openPracticeCopy: (copy: { dir: string; base: string }) => Promise<boolean>;
  canKeepPractice: boolean;
  stopPractice: () => Promise<boolean>;
  isPractice: (id: string) => boolean;
  browsePractice: () => Promise<boolean>;
  // vault of plays (picker screen)
  mode: ShellMode;
  /** The plays-vault root, when the open context came from one (else null). */
  vaultRoot: string | null;
  plays: VaultPlay[];
  /** Settles once the play is open, or back on the Plays screen if it could not be. */
  enterPlay: (play: VaultPlay) => Promise<void>;
  /**
   * The open play's script is read, laid out and scrolled to where the writer
   * left it — or there was none to read, or it could not be read. False from
   * the moment a play starts to close. Launch keeps the play covered until it.
   */
  playSettled: boolean;
  backToVault: () => void;
  /**
   * `script` seeds the new play's one .fountain — a draft, or the sample.
   * `keep` is written beside it: the `.fdx` it was made from. `shape`: how a
   * play begun blank begins (docs/app/organizing/workspace-model.md#WORK-109).
   */
  createPlay: (title: string, script?: string, keep?: KeptFile, shape?: PlayShape) => void;
  /** The same, awaitable; resolves to whether the play was made and opened. */
  createPlayFrom: (
    title: string,
    script?: string,
    keep?: KeptFile,
    shape?: PlayShape,
  ) => Promise<boolean>;
  /** Open a play of the Plays folder by its folder's name, with a script in front. */
  /** `inFolder`: the Plays folder the play was found in, checked when its turn comes. */
  openPlayByDir: (dirName: string, script: string | null, inFolder?: string) => Promise<boolean>;
  /** Make a folder the Plays folder — asking for the grant when the app needs one. */
  adoptPlaysFolder: (path: string) => Promise<boolean>;
  /**
   * The Plays folder looks chosen one level too high: it holds no plays, and
   * folders inside it do (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). Null otherwise, and null once the
   * writer keeps the folder anyway.
   */
  playsFolderHint: PlaysFolderHint | null;
  /** Make `dir`, a folder inside the Plays folder, the Plays folder; resolves to whether it opened. */
  openFolderBelow: (dir: string) => Promise<boolean>;
  /** Keep the Plays folder the hint is about; the Plays screen stops asking. */
  keepPlaysFolder: () => void;
  /**
   * True until the folders inside the open Plays folder have been looked into.
   * The Plays screen offers no first play meanwhile.
   */
  lookingBelow: boolean;
  /**
   * What is still coming down from iCloud into the open folder
   * (docs/engineering/cross-platform.md#PLAT-69). The Plays screen says so,
   * and offers no first play meanwhile.
   */
  cloudDownload: CloudState;
  /**
   * An open waiting on its file, for the card on the desk
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-210), and its Cancel.
   */
  openingWait: OpeningWait | null;
  cancelOpening: () => void;
  /**
   * Where the writer can keep the Plays folder's files on this computer
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-212), and the sync
   * service's name for what is coming down.
   */
  keepDownloaded: "finder" | "explorer" | null;
  cloudWhere: string;
  /** The last Plays folder has been tried: what opens from Finder can be routed. */
  booted: boolean;
  /** Edit a play's dashboard metadata (status / logline) from the picker. */
  updatePlay: (dir: string, patch: { status?: string; logline?: string }) => void;
  // workspace
  root: string | null;
  playId: string | null;
  /** The play's name, which is its folder's name (docs/app/keeping-work/storage-and-file-format.md#STOR-D4). */
  playTitle: string;
  binder: BinderItem[];
  /** What arrived from outside the app, newest last. */
  ledger: LedgerEntry[];
  /**
   * What a run of changes to one file did: the text before the first, and
   * what the last left. Null when nothing was kept from before.
   */
  changeDiff: (entryIds: readonly string[]) => Promise<{ before: string; after: string } | null>;
  /** The writer has seen these changes: they stop asking for attention, and stay listed. */
  markSeen: (entryIds: readonly string[]) => void;
  /**
   * Put a run of changes to one file back, through the same guarded writers an
   * edit uses. Only while the file still reads as the last of them left it.
   */
  revertChange: (entryIds: readonly string[]) => Promise<boolean>;
  /** The file still reads as the last of these changes left it, so they can be put back. */
  canRevert: (entryIds: readonly string[]) => Promise<boolean>;
  /** A provider conflict copy beside the file it is a copy of (docs/app/keeping-work/storage-and-file-format.md#STOR-D11). */
  loadOther: (path: string) => Promise<{ theirs: string; ours: string } | null>;
  /** Promote one over the file it copies, then trash it. */
  keepOther: (path: string) => Promise<boolean>;
  /** Move one to the OS trash. */
  trashOther: (path: string) => Promise<boolean>;
  /** Scene ordinals touched by a pending change, for the board/outliner marks. */
  changedScenes: Set<number>;
  /**
   * The newest changes from outside drawn on the script itself
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-185): a view
   * layer, never the document.
   */
  showTracked: boolean;
  setShowTracked: (on: boolean) => void;
  /** The texts that redline is drawn between, while it is shown. */
  trackedRedline: { before: string; after: string } | null;
  /** The changes it draws, oldest first: the newest burst from outside to the open script. */
  trackedIds: readonly string[];
  /**
   * For two changes to one file, one after the other: whether the second began
   * from exactly what the first left, where both texts were kept (`joinKey`).
   * What groups changes into bursts, in Changes and on its tab
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-184).
   */
  ledgerJoins: ReadonlyMap<string, boolean>;
  /** True when the script has changes from outside the writer has not seen; the toggle hides itself otherwise. */
  hasTrackedChanges: boolean;
  /** Binder entries whose file is missing on disk — surfaced, never removed. */
  missingItems: BinderItem[];
  /** Ids the app filed for the writer; shown with a dot until acknowledged. */
  newlyFiled: Set<string>;
  /** Drop the dots — the writer has seen what arrived. */
  acknowledgeFiled: () => void;
  /** Cast names from the binder's `character` items, for autocomplete. */
  cast: string[];
  activeId: string | null;
  readOnly: boolean;
  rawPlay: RawPlayDetails | null;
  closeRawPlay(): void;
  retryRawPlay(): void;
  revealRawPlay(): void;
  conflictCopies: string[];
  preserved: string[];
  /** A sentence to show, or a refused save's title, detail and code (save-failure.ts). */
  error: string | ShownError | null;
  // editor / script
  scriptTitle: string;
  /** Vault-relative path of the open script (null when none). */
  scriptPath: string | null;
  status: SaveStatus;
  gate: boolean;
  editable: boolean;
  /** Words from before the app stopped, waiting on the writer (docs/app/keeping-work/storage-and-file-format.md#STOR-D10). */
  recoveryOffer: RecoveryOffer | null;
  /** Put the offered words back into the script, through the guarded write. */
  recoverOffer: () => Promise<boolean>;
  /** Decline them. They stay in Version History. */
  discardOffer: () => void;
  // Versions (docs/app/keeping-work/storage-and-file-format.md#STOR-D10)
  /**
   * Versions of an open sheet, or of the outline note (`"outline"` for its id
   * before the note exists): the same panel as a script's, on another ring.
   * Null when there is no such sheet or note open.
   */
  versionsOf: (id: string) => VersionsTarget | null;
  /** The outline note's id, when it exists. */
  outlineNoteId: string | null;
  listVersions: () => Promise<VersionEntry[]>;
  readVersion: (name: string) => Promise<string>;
  restoreVersion: (name: string) => Promise<boolean>;
  /** The script as it stands, serialized — the live side of a version compare. */
  currentScriptText: () => string;
  /** Every document of the play that has versions, with them: the writer's half of Changes (docs/app/keeping-work/storage-and-file-format.md#STOR-119). */
  historyDocs: () => Promise<HistoryDoc[]>;
  /** The binder id of the script in the editor, or null. */
  activeScriptId: () => string | null;
  /** One version of any document of the play. */
  readHistoryVersion: (docId: string, name: string) => Promise<string>;
  /**
   * What Changes can do with a document's versions: its words as they stand,
   * and a restore through that document's guarded write. Null while it is not
   * open — a restore writes through the open session, so it is opened first.
   */
  historyTarget: (docId: string) => Pick<VersionsTarget, "current" | "restore"> | null;
  // corkboard / outliner
  view: ScriptView;
  cards: SceneCard[];
  setView: (v: ScriptView) => void;
  openScene: (ordinal: number) => void;
  /**
   * Go to a comment in the script — the feed's click (docs/app/writing/comments.md#COMM-D5).
   * `fromWords`: the click was on the comment's words, where it may be the
   * first press of a double-click that selects one; that selection is left.
   */
  openComment: (pos: number, fromWords?: boolean) => void;
  /** The live editor, for the surfaces that read comments out of it. */
  editor: Editor | null;
  /** ⌘F / ⌘⌥F — open the find bar on the script from wherever the writer is. */
  openFind: (replace?: boolean) => void;
  setCard: (sceneId: string, partial: Partial<Card>) => void;
  reorderScene: (from: number, to: number) => void;
  editSynopsis: (ordinal: number, text: string) => void;
  /** Make a scene from the board, before it is written: on a corkboard the card can come first. */
  addScene: (title?: string) => void;
  // script format & layout (docs/app/formatting/formats-and-layout.md#SCHEMA-D100)
  /** The play's resolved format spec — drives the renderer + pagination. */
  format: FormatSpec;
  /** All registered formats (built-ins + user files), for the picker. */
  formats: FormatSpec[];
  setFormat: (id: string) => void;
  playLanguage: string;
  savePlayLanguage: (language: string, forScript: string | null) => Promise<boolean>;
  /** Non-fatal format-load problems (bad user files, unknown ids). */
  formatWarnings: string[];
  /**
   * Where the format names a font installed on a computer that is not set
   * here, what it is set in instead and why
   * (docs/app/formatting/formats-and-layout.md#FMT-203).
   */
  fontNotice: { short: string; long: string } | null;
  /** Page view (engine page breaks) vs continuous galley. */
  paginated: boolean;
  setPaginated: (on: boolean) => void;
  /** Title/author for header tokens. */
  layoutMeta: LayoutMeta;
  /** Current front matter (title page fields; fountain title keys). */
  frontMatter: FrontMatter;
  /**
   * `forScript`: the script the edit was made for (`openScriptKey` when the
   * sheet opened). False, and nothing changed, when another script is open now.
   */
  saveFrontMatter: (fm: FrontMatter, forScript?: string | null) => boolean;
  /** Which script is open, as a key that changes when another one opens; null for none. */
  openScriptKey: string | null;
  /** The command's declined names for the open script, from the play file (docs/app/keeping-work/storage-and-file-format.md#STOR-194). */
  castKeptNow: () => KeptName[];
  /** Write the command's declined names for the open script. */
  saveCastKept: (entries: KeptName[]) => Promise<void>;
  /**
   * Where the open script's version prints besides its title page: as the play
   * file says, or where it goes when it says nothing
   * (docs/app/formatting/formats-and-layout.md#FMT-185).
   */
  versionPrint: VersionPrint;
  /** Draft Label…: the version, where else it prints, a title page line; whether it was kept. */
  savePlayVersion: (
    text: string,
    print: VersionPrint | undefined,
    titleLine: boolean,
    forScript: string | null,
  ) => Promise<boolean>;
  /** Write a name on the Characters page, as Cast's Add to Characters Page does; whether it landed. */
  addToCharactersPage: (name: string) => Promise<boolean>;
  /** A paragraph at the end of one page before the script (by its source); whether it landed. */
  appendToFrontPage: (source: string, markdown: string) => Promise<boolean>;
  patchFrontMatter: (patch: Partial<FrontMatter>, forScript: string | null) => boolean;
  /**
   * The open script's pages before the script as files, in binder order
   * (docs/app/formatting/formats-and-layout.md#FMT-169); undefined while its
   * title page still holds them.
   */
  frontPages: FrontPageSource[] | undefined;
  /** Write the title page's pages as files, `edited` among them with its new words; their ids by kind. */
  materializeFrontMatter: (edited?: {
    kind: string;
    text: string;
  }) => Promise<Record<string, string> | null>;
  /** Take out page keys a script with a folder of pages still holds, kept in Version History first. */
  settleLeftKeys: () => Promise<void>;
  /** A new page in the open script's folder, `at` choosing its place; its id, or null. */
  addFrontPage: (
    name: string,
    text: string,
    at: (existing: FrontPageSource[]) => number,
    /** After the script, in its Back Matter folder, made with its first page. */
    side?: PageSide,
  ) => Promise<string | null>;
  /**
   * Move a page of the open script to the other side of it, `at` choosing its
   * place among that side's pages (docs/app/formatting/formats-and-layout.md#FMT-178).
   * Where it stood, for the way back; null when it did not move.
   */
  movePageToSide: (
    id: string,
    side: PageSide,
    at: (existing: FrontPageSource[]) => number,
  ) => Promise<{ parentId: string | null; index: number } | null>;
  /**
   * Whose pages a binder folder holds and on which side of that script, or
   * null for any other folder (docs/app/formatting/formats-and-layout.md#FMT-174).
   */
  pageFolderOf: (folderId: string) => { scriptId: string; side: PageSide } | null;
  /** Hold a page's file in the store for the page view's editor, opening no pane. */
  holdFrontPage: (id: string) => void;
  /** The play's acts and scenes with their pages, worked out now (docs/app/formatting/formats-and-layout.md#FMT-179). */
  contentsNow: () => string[];
  /** Write one page of the script whole, from what its file holds now; what it held before, when written. */
  rewritePage: (id: string, next: (text: string) => string | null) => Promise<string | null>;
  /** Which scenes each UPPERCASE cue speaks in (derived from the script). */
  castAppearances: () => Map<string, SceneAppearance[]>;
  /** Size of each part, for tiering the cast (derived, never stored). */
  castWeights: Map<string, CharacterWeight>;
  /** Scenes in the play — the denominator for "appears throughout". */
  sceneCount: number;
  /** Where each scene sits in the paginated script, and how long it runs. */
  scenePages: ScenePageMap;
  /** How long the play and each scene run, from the words (layout/running-time.ts). */
  runningTime: PlayRunningTime | null;
  /** The open script has words and no scene line, so its one card is the whole play. */
  wholeScript: boolean;
  /** Speakers kept off the printed cast page despite speaking. */
  castHidden: string[];
  hideFromCast: (name: string) => void;
  unhideFromCast: (name: string) => void;
  /** Paginate the open script for the export dialog's preview — the same call
   * the export itself makes, so what you pick is what you get. Pass a
   * character name to paginate that character's SIDES instead, or an actor's
   * cue names for the sides of every role they play.
   * `anonymous` lays out the copy without the writer's name
   * (docs/app/formatting/formats-and-layout.md#FMT-207). */
  layoutForExport: (
    sidesFor?: string | readonly string[] | null,
    anonymous?: boolean,
  ) => LayoutResult | null;
  /** Omit `pages` for the whole script. `front` names the unnumbered sheets
   * that go before the pages — title, cast, setting — for any export, sides
   * included; omitted, none do. `sidesFor` exports one character's part, or
   * one actor's roles together. `to`
   * saves the file (the default) or prints it: the same bytes either way.
   * `anonymous` leaves the writer's name and contact details out. `type` is
   * the file: a PDF (the default), or a .docx or .odt for a word processor
   * (docs/app/formatting/formats-and-layout.md#FMT-224); printing is always
   * the PDF. */
  exportScript: (opts?: {
    pages?: number[] | null;
    front?: FrontSheet[];
    sidesFor?: string | readonly string[] | null;
    anonymous?: boolean;
    to?: "file" | "print";
    type?: ExportFileType;
  }) => void;
  /** The export screen's .fountain: the open script and its pages as one
   * .fountain, saved where the writer chooses
   * (docs/app/formatting/formats-and-layout.md#FMT-225). */
  exportFountain: () => void;
  /**
   * The words Export .fountain would save, as the play stands in memory: the
   * export screen shows them before anything is written
   * (docs/app/formatting/formats-and-layout.md#FMT-221). Null with no script open.
   */
  fountainText: () => string | null;
  exporting: boolean;
  /** Success message (e.g. "Exported …"); the happy-path toast. */
  notice: string | null;
  dismissNotice: () => void;
  // materials — several can be open at once, one per pane, so
  // everything here is keyed by BINDER ID rather than there being one of each.
  openMaterials: Record<string, OpenMaterial>;
  /** Every page's tags, by binder id, for the binder's tag bar (docs/app/organizing/workspace-model.md#WORK-100). */
  pageTags: PageTags;
  /** `base`: the version the words were written on (MaterialEditor). True when they landed. */
  saveMaterial: (id: string, fullContent: string, base?: string) => Promise<boolean>;
  /** One front-matter field of an open sheet, applied to the sheet as it is when written. */
  setMaterialField: (id: string, key: string, value: string) => Promise<boolean>;
  /** Change a sheet's tags, applied to the tags as they are when written — not as last drawn. */
  editMaterialTags: (id: string, edit: (tags: string[]) => string[]) => Promise<boolean>;
  /** A sheet's unsaved words appeared or went away. */
  setMaterialDirty: (id: string, dirty: boolean) => void;
  /** Each editor hands the store its buffer; the returned function withdraws it. */
  registerMaterialBuffer: (id: string, buffer: MaterialBuffer) => BufferLease<ParkedWords>;
  /** Write one material's pending edits now. */
  flushMaterial: (id: string) => void | Promise<void>;
  /** External changes waiting on a choice; nothing has been overwritten. */
  materialGates: Record<string, MaterialGate>;
  resolveMaterialGate: (id: string, choice: "mine" | "theirs") => void;
  /** Drop one open material's buffer — a pane's tab closing. */
  closeMaterial: (id: string) => void;
  /**
   * A quit is waiting (src/app/quit.ts): land every word that can land, keep
   * the rest where the next launch finds it, and say what could be kept
   * nowhere. Tears nothing down, so a quit that is called off goes on.
   */
  settleForQuit: () => Promise<QuitSettled>;
  confirmSaveState: () => Promise<void>;
  /** Same, for the outline scratchpad's buffer. */
  setOutlineDirty: (dirty: boolean) => void;
  /**
   * The outline scratchpad's prose — "" when the writer hasn't started one.
   * Body only: the front matter is held here and put back on every save
   * (outline-note.ts).
   */
  outlineBody: string;
  /** Where it lives, once it exists — shown so the file is never a mystery. */
  outlineNotePath: string | null;
  /**
   * `base`: the note the words were written on (OutlineNotes). True when they
   * landed — false while the note is still being read, or behind its gate.
   */
  saveOutlineNote: (body: string, base?: string) => Promise<boolean>;
  /** Bumped when the scratchpad must take `outlineBody` whatever it holds. */
  outlineReset: number;
  /** False while the note is being read: the scratchpad is not writable until it is. */
  outlineReady: boolean;
  /** Another version of the note, waiting on the writer's choice. */
  outlineGate: { theirs: string } | null;
  resolveOutlineGate: (choice: "mine" | "theirs") => void;
  registerOutlineBuffer: (buffer: MaterialBuffer) => BufferLease<ParkedWords>;
  // actions
  openFolder: () => void;
  /** Put the plays in the app's own iCloud Drive container (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). */
  openCloudFolder: () => void;
  /** The iCloud container's path, or null when iCloud is unavailable. */
  cloudRoot: string | null;
  /** The Welcome screen's first door, from the capability record. */
  suggestedFolder: "icloud" | "documents" | null;
  /** Put the plays in Documents › Plays, where there is no iCloud container (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). */
  openDocumentsFolder: () => void;
  /** Where the plays live, in one sentence (docs/app/keeping-work/storage-and-file-format.md#STOR-D11). */
  wherePlaysLive: string;
  /**
   * The provider keeping the Plays folder — `icloud`, `dropbox`, `syncthing`,
   * another File Provider's name, or `local` — for diagnostics, never a path.
   */
  playsProvider: string;
  selectItem: (item: BinderItem) => void;
  onEditorReady: (editor: Editor) => void;
  onEditorChange: (doc: Doc) => void;
  onSaveShortcut: () => void;
  loadTheirs: () => void;
  keepMine: () => void;
  dismissError: () => void;
  // binder ops
  reorder: (id: string, toIndex: number) => void;
  renameTo: (id: string, title: string) => void;
  moveTo: (id: string, parentId: string | null, atIndex: number) => void;
  createFolder: (parentId: string | null, title: string, atIndex?: number) => void;
  /** `name`: the binder names it before it is written in (docs/app/preferences-and-help/accessibility.md#A11Y-4). */
  createMaterial: (
    parentId: string | null,
    type: BinderItemType,
    title: string,
    atIndex?: number,
    opts?: { name?: boolean; home?: boolean },
  ) => void;
  createScript: (parentId: string | null, title: string, atIndex?: number) => void;
  /**
   * An imported document added to the open play as a new script or binder
   * document, its source kept under Originals, and opened
   * (docs/app/importing/document-import.md#IMPT-98). False when nothing was
   * filed; the reason is on the error line.
   */
  addImport: (
    kind: "script" | "document",
    title: string,
    content: string,
    keep: KeptFile,
    parentId?: string | null,
  ) => Promise<boolean>;
  /** Copy a file beside itself and open the copy. Files only, never folders. */
  duplicate: (id: string) => void;
  /** Show one binder item in the OS file manager. */
  revealItem: (id: string) => void;
  /** Whether this host HAS a file manager to reveal into (docs/engineering/cross-platform.md#PLAT-D100). */
  canReveal: boolean;
  /**
   * What was just made: App opens it, and the binder shows it. `name`, and the
   * binder opens the row in rename mode first; otherwise its page takes the
   * cursor straight away (docs/app/preferences-and-help/accessibility.md#A11Y-4).
   */
  justCreated: CreatedItem | null;
  consumeCreated: () => void;
  /** Move to Trash. Resolves with the undo the toast offers (docs/app/keeping-work/storage-and-file-format.md#STOR-90). */
  remove: (id: string) => Promise<TrashResult | null>;
  /** Put one thing back from Proscenium’s Trash, from the Plays screen (src/workspace/trash.ts). */
  putBackFromTrash: (entry: TrashEntry) => Promise<PutBackOutcome>;
  /**
   * Move a whole play's folder to the trash, from the Plays screen alone,
   * once the writer has said yes twice (docs/app/organizing/workspace-model.md#WORK-91).
   */
  trashPlay: (play: VaultPlay) => Promise<{ ok: true } | { ok: false; said: string }>;
  /**
   * Rename a play: its folder and play file, and with `title` its title page
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-208). `dir` is the
   * play's folder; the open play is left and opened again under its new name.
   */
  renamePlay: (dir: string, name: string, title: boolean) => Promise<PlayOpResult>;
  /**
   * Copy the open script beside itself under `name`, and open the copy: Save
   * As's Another Script (docs/app/organizing/workspace-model.md#WORK-95).
   */
  duplicateScript: (name: string) => Promise<PlayOpResult>;
  /** Copy a whole play and open the copy (docs/app/keeping-work/storage-and-file-format.md#STOR-197). */
  duplicatePlay: (dir: string, name: string) => Promise<PlayOpResult>;
  /** A new play with a play's setup and none of its writing, opened (docs/app/keeping-work/storage-and-file-format.md#STOR-198). */
  newPlayLike: (dir: string, name: string) => Promise<PlayOpResult>;
  /**
   * The whole play as one .zip, through the save panel
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-199): the open
   * play with no `dir`, or a play of the Plays screen.
   */
  exportPlay: (dir?: string) => void;
  /** Add the play in a .zip to the Plays folder and open it (docs/app/keeping-work/storage-and-file-format.md#STOR-200). */
  addPlayFromZip: (file: File) => Promise<PlayOpResult>;
  /**
   * The title on a play's title page, and whether it is the play's name: what
   * the rename sheet asks about. `dir` is the play's folder.
   */
  titleOfPlay: (dir: string) => Promise<{ title: string | null; isName: boolean }>;
  /** A Save the writer asked for: the status says Proscenium saves as they write. */
  saveNote: boolean;
  /** The play's saved drafts, by binder id (docs/app/keeping-work/storage-and-file-format.md#STOR-203). */
  drafts: Record<string, DraftRecord>;
  /**
   * Keep the open script as it stands on disk as a saved draft named `name`
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-203). `dir` in
   * the answer is the draft's binder id.
   */
  saveDraft: (name: string) => Promise<PlayOpResult>;
  /** The saved draft being read, by binder id, or null (docs/app/keeping-work/storage-and-file-format.md#STOR-205). */
  openDraft: string | null;
  showDraft: (id: string | null) => void;
  /** What the draft sheet shows: the draft, and the script it was saved from as it is now. */
  draftView: (id: string) => Promise<DraftView>;
  /** The script it was saved from takes the draft's words, after a version of what it held. */
  restoreDraft: (id: string) => Promise<boolean>;
  /** A script to work in, holding the draft's words, opened. */
  workingCopy: (id: string, name: string) => Promise<PlayOpResult>;
}

/** A saved draft as its sheet reads it (docs/app/keeping-work/storage-and-file-format.md#STOR-205). */
export interface DraftView {
  name: string;
  /** Its record, or null for a .fountain kept as a file that no draft names. */
  record: DraftRecord | null;
  text: string;
  /** The script it was saved from, as it is now; null when it is gone. */
  from: { id: string; name: string; text: string } | null;
  /** Its bytes are no longer what was saved. */
  changed: boolean;
}

/** What a play's rename, copy or addition came to: the play's folder, or why not. */
export type PlayOpResult = { ok: true; dir: string } | { ok: false; said: string; taken?: boolean };

/**
 * How long an open waiting on a file the vault gave up on waits before it
 * reads again, though the download passes still name the file
 * (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
 */
const CLOUD_RETRY_MS = 5000;

export function useWorkspace(): Workspace {
  const [practicing, setPracticing] = useState(false);
  const practiceRef = useRef(false);
  const returningFromPractice = useRef(false);
  const practiceSessionRef = useRef<string | undefined>(undefined);
  const practiceSourceRef = useRef<PracticeSource | null>(null);
  const practiceRootRef = useRef<string | null>(null);
  const practiceReturnRef = useRef<{
    base: string | null;
    dir: string | null;
    script: string | null;
  } | null>(null);
  /* "picker" until a play has loaded, never "workspace" first: the first
     folder opens (setRoot) a few awaits before its plays are listed, and a
     shell that started in "workspace" drew an empty play for that moment on
     every launch — the flash a writer saw on the way into the last play —
     and counted it as a play opened. */
  const [mode, setMode] = useState<ShellMode>("picker");
  /** The open play's script is on the page, laid out, and at the writer's place (`playSettled`). */
  const [playSettled, setPlaySettled] = useState(false);
  const [vaultRoot, setVaultRoot] = useState<string | null>(null);
  /** Who keeps the Plays folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D11), detected when it opens. */
  const [playsProviders, setPlaysProviders] = useState<string[]>([]);
  const [keepDownloaded, setKeepDownloaded] = useState<"finder" | "explorer" | null>(null);
  const [plays, setPlays] = useState<VaultPlay[]>([]);
  const playsRef = useRef(plays);
  playsRef.current = plays;
  /**
   * Folders inside a Plays folder with no plays that do hold some (docs/app/keeping-work/storage-and-file-format.md#STOR-D12),
   * with the Plays folder they were looked for in. Screen state changes a render
   * apart when a folder opens; tagged, a hint about the last folder can never show
   * under the next one.
   */
  const [playsBelow, setPlaysBelow] = useState<{ root: string; folders: FolderOfPlays[] } | null>(
    null,
  );
  /** The Plays folder the writer kept when the Plays screen pointed below it. */
  const [keptFolder, setKeptFolder] = useState<string | null>(null);
  const [root, setRoot] = useState<string | null>(null);
  const activeRootRef = useRef(root);
  activeRootRef.current = root;
  const [playTitle, setPlayTitle] = useState("");
  const [binder, setBinder] = useState<BinderItem[]>([]);
  /** The play's saved drafts, as its file says them (docs/app/keeping-work/storage-and-file-format.md#STOR-203). */
  const [drafts, setDrafts] = useState<Record<string, DraftRecord>>({});
  /** The saved draft being read, by binder id (docs/app/keeping-work/storage-and-file-format.md#STOR-205). */
  const [openDraft, setOpenDraft] = useState<string | null>(null);
  // Binder entries whose file is gone from disk (docs/app/keeping-work/storage-and-file-format.md#STOR-D9). Surfaced, never
  // removed — this could be a sync still in flight or an un-downloaded iCloud
  // file, and "fixing" it by deleting the entry is how work disappears.
  const [missingItems, setMissingItems] = useState<BinderItem[]>([]);
  // Items the app filed for the writer rather than the writer filing them —
  // shown with a dot until acknowledged. Non-canonical, session-scoped.
  const [newlyFiled, setNewlyFiled] = useState<Set<string>>(() => new Set());
  // Bumped when a material changes on disk. Materials are not in `binder` or
  // `cards`, so nothing else would tell the appearances sync to look again.
  const [materialsTick, setMaterialsTick] = useState(0);
  // The change ledger: what arrived from outside the app.
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  /** Per file, what the change still being recorded left (once read): what the next began from. */
  const recordingRef = useRef(new Map<string, Promise<string | null>>());
  // Scene ordinals a pending change touched, so the board and the outliner can
  // say WHERE something arrived rather than only that something did.
  const [changedScenes, setChangedScenes] = useState<Set<number>>(() => new Set());
  // The newest changes from outside, drawn on the script: off until the
  // writer asks, because they asked to see the play, not the change.
  const [showTracked, setShowTrackedState] = useState(false);
  const [tracked, setTracked] = useState<{
    ids: string[];
    texts: { before: string; after: string };
  } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [rawPlay, setRawPlay] = useState<RawPlayDetails | null>(null);
  const readOnlyRef = useRef(false);
  readOnlyRef.current = readOnly;
  const [scriptTitle, setScriptTitle] = useState("");
  const [scriptPath, setScriptPathState] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  /** Mirrors editorRef for React: a ref alone never re-renders the panes. */
  const [editor, setEditor] = useState<Editor | null>(null);
  const [gate, setGate] = useState(false);
  /** Read inside async callbacks that must not close over a stale `gate`. */
  const gateRef = useRef(false);
  gateRef.current = gate;
  const [conflictCopies, setConflictCopies] = useState<string[]>([]);
  /** Versions pinned because a write could not land (docs/app/keeping-work/storage-and-file-format.md#STOR-D9). */
  const [preserved, setPreserved] = useState<string[]>([]);
  const [error, setErrorState] = useState<string | ShownError | null>(null);
  const setError = useNotedError(setErrorState);
  const [view, setViewState] = useState<ScriptView>("editor");
  const [cards, setCards] = useState<SceneCard[]>([]);
  /** Read inside async callbacks that must not close over a stale `cards`. */
  const cardsRef = useRef<SceneCard[]>([]);
  cardsRef.current = cards;
  const reloadSeqRef = useRef(0);
  // Unlike read cancellation, document ownership lasts through settlement.
  const documentEpochRef = useRef(0);
  const captureSessionScope = useCallback(
    () =>
      captureDocumentScope(
        () => ({
          playId: playIdRef.current,
          generation: documentEpochRef.current,
          changes: changesRef.current,
        }),
        vault,
      ),
    [],
  );
  const materials = useMaterialSessions({
    currentScope: captureSessionScope,
    bufferGeneration: () => workspaceGenRef.current,
    syncBeacon: () => syncBeaconRef.current(),
    captureRecovery: () => {
      void bufferRecoveryRef.current?.captureNow();
    },
    setSheetStatus: (status) => setSheetStatus(status),
    setActiveId: (id) => setActiveId(id),
    setError: (error) => setError(error),
    setPreserved: (update) => setPreserved(update),
    saveLanded: (key) => saveLanded(key),
    keepWritingVersion: (id, content, ext, before) => keepWritingVersion(id, content, ext, before),
    saveRefused: (key, error, subject) => saveRefused(key, error, subject),
    saveSubject: (kind, path) => saveSubject(kind, path),
    refusalFor: (key) => refusedRef.current.get(key),
    forgetRefused: (gone) => forgetRefused(gone),
  });
  const {
    openMaterials,
    materialGates,
    materialUnsaved,
    unsavedTextsOf,
    idForMaterialPath,
    openMaterial,
    saveMaterial,
    setMaterialField,
    editMaterialTags,
    setMaterialDirty,
    resolveMaterialGate,
    registerMaterialBuffer,
    flushMaterial,
    flushAllMaterials,
    closeMaterial,
    materialWrites,
    record: materialRecord,
  } = materials;

  /** Assigned with the beacon below: tell the installer whether anything is unsaved. */
  const syncBeaconRef = useRef<() => void>(() => {});
  /**
   * The one status line is the script's as much as any sheet's. A sheet that
   * saved must not say "Saved" over a script with words still unsaved or a
   * banner still up — that told the writer, and the installer's unsaved-work
   * beacon, that everything was safe.
   */
  const setSheetStatus = useCallback((next: SaveStatus) => {
    if (next === "saved" || next === "idle") {
      if (gateRef.current) next = "conflict";
      else if (sessionRef.current?.dirty) next = "dirty";
    }
    setStatus(next);
  }, []);

  /** `${playId}:${scriptId}` of the open script, for a sheet that edits it (the Title Page). */
  const [openScriptKey, setOpenScriptKey] = useState<string | null>(null);
  const outline = useOutlineSession(binder, {
    currentScope: captureSessionScope,
    bufferGeneration: () => workspaceGenRef.current,
    syncBeacon: () => syncBeaconRef.current(),
    captureRecovery: () => {
      void bufferRecoveryRef.current?.captureNow();
    },
    setSheetStatus: (status) => setSheetStatus(status),
    setError: (error) => setError(error),
    setPreserved: (update) => setPreserved(update),
    saveLanded: (key) => saveLanded(key),
    keepWritingVersion: (id, content, ext, before) => keepWritingVersion(id, content, ext, before),
    saveRefused: (key, error, subject) => saveRefused(key, error, subject),
    saveSubject: (kind, path) => saveSubject(kind, path),
    runBinderOp: (operation) => runBinderOp(operation),
    binderOpNow: (operation) => binderOpNow(operation),
  });
  const {
    outlineBody,
    outlineNotePath,
    outlineLoading,
    outlineReset,
    outlineGate,
    setOutlineDirty,
    saveOutlineNote,
    resolveOutlineGate,
    registerOutlineBuffer,
    outlineNotePathOrHome,
  } = outline;

  /**
   * The app itself just wrote `path` — a revert, a conflict copy kept, an
   * appearances block regenerated. If that file is open in a pane, adopt the
   * bytes and the new hash so the buffer on screen matches disk and the next
   * save lands instead of colliding. A no-op when the file isn't open.
   *
   * This is the same three lines that used to sit at each write site; keyed by
   * id there is one more thing to get right at each of them, so there is one
   * of them now — and it covers the outline note, which a revert used to leave
   * showing the old notes, its first save a false choice.
   */
  const adoptMaterialWrite = useCallback(
    (path: string, content: string, hash: string) => {
      const id = idForMaterialPath(path);
      const m = id ? materials.record(id) : undefined;
      if (id && m) {
        // Never over unsaved words: an editor holding some keeps them, and its
        // next save meets the gate rather than this version being lost under it.
        // A "Keep this one" still waiting was about the version this replaces.
        materials.adopt(id, content, hash);
      }
      outline.adoptWrite(path, content, hash);
    },
    [idForMaterialPath, materials.adopt, outline.adoptWrite],
  );
  // Speakers deliberately kept off the printed cast page (`castHidden`).
  const [castHidden, setCastHidden] = useState<string[]>([]);
  // A just-created binder item: opened for the writer, and either named in place
  // first (create with a default name, then rename in the row — no prompt
  // dialog) or written in straight away (docs/app/preferences-and-help/accessibility.md#A11Y-4).
  const [justCreated, setJustCreated] = useState<CreatedItem | null>(null);
  // Asked once. The UI branches on the capability, never on a platform name.
  const [canReveal, setCanReveal] = useState(false);
  const [suggestedFolder, setSuggestedFolder] = useState<"icloud" | "documents" | null>(null);
  /** The iCloud container, or null where iCloud is unavailable (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). */
  const [cloudRoot, setCloudRoot] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void vault
      .cloudRoot()
      .then((r) => live && setCloudRoot(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    void platform.capabilities().then((c) => {
      if (!live) return;
      setCanReveal(c.canReveal);
      setSuggestedFolder(c.suggestedFolder);
    });
    return () => {
      live = false;
    };
  }, []);
  // Script format (per-play, the play file's settings.format) + page view.
  // The registry is the app's one, shared with Settings and the format
  // designer, so a format saved there reaches the menu and this play at once.
  const registry = useFormatRegistry();
  const [formatId, setFormatId] = useState<string | null>(null);
  const [paginated, setPaginatedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PAGE_VIEW_KEY) !== "0";
    } catch (caught) {
      swallowed(caught);
      return true;
    }
  });
  const [layoutMeta, setLayoutMeta] = useState<LayoutMeta>({});
  const [frontMatter, setFrontMatterState] = useState<FrontMatter>({});
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const playRef = useRef<Loaded<PlayFile> | null>(null);

  /**
   * Where the open script's version prints besides its title page, as the play
   * file keeps it; null when it does not say
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-196).
   */
  const [versionPrint, setVersionPrint] = useState<VersionPrint | null>(null);
  const formatAsRegistered = useMemo(() => registry.resolve(formatId), [registry, formatId]);
  // The play's format with its version in the header or footer the writer
  // chose (docs/app/formatting/formats-and-layout.md#FMT-185): the one spec the
  // page view, the export window and every export lay out with.
  const versionPrintShown = useMemo(
    () => versionPrint ?? defaultVersionPrint(formatAsRegistered.spec),
    [versionPrint, formatAsRegistered],
  );
  // A font installed on the computer, read and measured where the format
  // names one: once it is, or once it is let go of, the spec is a new one, and
  // everything laid out with it is laid out again
  // (docs/app/formatting/formats-and-layout.md#FMT-202).
  const scriptFont = useInstalledFont(formatAsRegistered.spec.type.family);
  const resolvedFormat = useMemo(() => {
    const spec = withVersionPrint(formatAsRegistered.spec, versionPrint, frontMatter.version);
    return { ...formatAsRegistered, spec: scriptFont.version ? { ...spec } : spec };
  }, [formatAsRegistered, versionPrint, frontMatter.version, scriptFont.version]);
  const scriptFontNotice = useMemo(
    () => fontNotice(formatAsRegistered.spec.type.family, scriptFont.state),
    [formatAsRegistered.spec.type.family, scriptFont.state],
  );
  const formatWarnings = useMemo(() => {
    const all = registry.warnings.map((w) => `${w.source}: ${w.message}`);
    if (resolvedFormat.warning) all.push(resolvedFormat.warning);
    return all;
  }, [registry, resolvedFormat]);

  // Cast names for character autocomplete: the binder's `character` items (their
  // titles = the characters/*.md sheet titles). The editor adds the open doc's
  // own cues on top. (a) from the binder; (b) is derived live in the editor.
  const cast = useMemo(() => castFromBinder(binder), [binder]);

  const appearancesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // editor/script refs
  const editorRef = useRef<Editor | null>(null);
  const sessionRef = useRef<DocumentSession | null>(null);
  const scriptPathRef = useRef<string | null>(null);
  const activeScriptIdRef = useRef<string | null>(null);
  const frontMatterRef = useRef<FrontMatter>({});
  /**
   * The open script's page files as last read
   * (docs/app/formatting/formats-and-layout.md#FMT-169), with the script they
   * were read for: a script opened since has none until its own are read.
   */
  const frontPagesRef = useRef<{ key: string | null; pages: FrontPageSource[] | undefined }>({
    key: null,
    pages: undefined,
  });
  /** The open script's pages after it, held the same way. */
  const backPagesRef = useRef<{ key: string | null; pages: FrontPageSource[] }>({
    key: null,
    pages: NO_PAGES,
  });
  const docRef = useRef<Doc | null>(null);

  const loadingRef = useRef(false);
  const flushRef = useRef<() => void>(() => {});
  // Declared here, assigned once reloadFromDisk exists below (flush resolves
  // deferred external changes and may need to reload).
  const reloadFromDiskRef = useRef<() => Promise<void>>(async () => {});
  // Same shape for the binder reconciler: loadWorkspace and the watcher both
  // call it, and neither should re-bind when the binder changes.
  const reconcileNowRef = useRef<() => Promise<void>>(async () => {});
  /*
   * The open folder, asked for from iCloud in passes while it is open
   * (docs/engineering/cross-platform.md#PLAT-69), and what the passes found
   * still coming down. What arrives is looked for where the writer is: the
   * Plays screen's plays, or the open play's files.
   */
  const cloudRef = useRef<CloudDownloader | null>(null);
  const [cloud, setCloud] = useState<CloudState>(CLOUD_IDLE);
  const cloudNowRef = useRef<CloudState>(CLOUD_IDLE);
  cloudNowRef.current = cloud;
  /*
   * An open waiting on its file (docs/app/keeping-work/storage-and-file-format.md#STOR-210):
   * what the card on the desk says. A play's open and a script's each number
   * their own; Cancel ends whichever is waiting.
   */
  const [openingWait, setOpeningWait] = useState<OpeningWait | null>(null);
  const playOpenSeqRef = useRef(0);
  /**
   * Ends the wait of the play open now waiting on its play file: Cancel goes
   * back to the Plays screen at once, while the read is still out. A PC's read
   * of a file OneDrive keeps online waits for as long as the download takes.
   */
  const playOpenCancelRef = useRef<(() => void) | null>(null);
  /**
   * Until a file the vault gave up on is down: once the download passes no
   * longer name it, or after a few seconds where they name nothing (an iPad's
   * count files, they never name one), so the read is tried again. Resolves
   * early when `live` stops holding: the writer cancelled, or went elsewhere.
   */
  const untilDown = useCallback(
    (path: string, live: () => boolean) =>
      new Promise<void>((resolve) => {
        cloudRef.current?.nudge();
        const began = Date.now();
        const look = () => {
          const waited = Date.now() - began;
          const named = cloudNowRef.current.pending.includes(path);
          if (!live() || waited >= CLOUD_RETRY_MS || (!named && waited >= CLOUD_FAST_MS))
            return resolve();
          window.setTimeout(look, 250);
        };
        window.setTimeout(look, 250);
      }),
    [],
  );
  const lookForPlaysRef = useRef<() => void>(() => {});
  const rescanRef = useRef<(() => void) | null>(null);
  // The play file read and taken up whole, as a change of it from outside is;
  // assigned once takePlayFromDisk exists below.
  const takePlayFromDiskRef = useRef<(playPath: string) => Promise<void>>(async () => {});
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The rest of a play's rename, once the play is open (renameTo's, below). */
  const followRenameRef = useRef<(id: string | null, name: string) => Promise<void>>(
    async () => {},
  );
  /** A look at the Plays folder again, for a play that came or went (handleExternalChange). */
  const playsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The Plays screen's looks at the folder, numbered as they begin, and the
   * newest one shown: a look that answers after a newer one was shown read
   * the folder before it, and does not put back what that one replaced.
   */
  const playsLooksRef = useRef({ begun: 0, shown: 0 });
  /**
   * A row's status or logline the writer changed, from the press until its
   * write is done: a look that read the play file before the write keeps the
   * writer's change on its row (docs/app/organizing/workspace-model.md#WORK-105).
   * A PC's watcher once heard the app's own last write, looked, and put the
   * status before back on the row while the next pick was being written.
   */
  const rowEditsRef = useRef(new Map<string, { status?: string; logline?: string }>());
  /** The Plays folder's plays for the Plays screen, or null when a newer look was shown first. */
  const lookAtPlays = useCallback(async (): Promise<VaultPlay[] | null> => {
    const looks = playsLooksRef.current;
    const look = ++looks.begun;
    const found = await discoverPlays();
    if (look < looks.shown) return null;
    looks.shown = look;
    const edits = rowEditsRef.current;
    return found.map((p) => {
      const edit = edits.get(p.dir);
      return edit ? { ...p, ...edit } : p;
    });
  }, []);
  // The ledger, and the script writer, read from callbacks that must not
  // re-bind every time an entry lands.
  const ledgerRef = useRef<LedgerEntry[]>([]);
  const changesRef = useRef<ChangesStore | null>(null);
  const applyScriptTextRef = useRef<(text: string) => Promise<boolean>>(async () => false);
  const autosaveRef = useRef<AutosaveScheduler | null>(null);
  if (!autosaveRef.current) {
    autosaveRef.current = new AutosaveScheduler(DEFAULT_AUTOSAVE, () => flushRef.current());
  }
  // Version cadence (docs/app/keeping-work/storage-and-file-format.md#STOR-115): bucketed
  // save snapshots, and one when the saves go quiet — of a script, a sheet or outline notes.
  // One keeper for the app's life: each held version carries the play it was written in.
  const writingVersionsRef = useRef<WritingVersions | null>(null);
  if (!writingVersionsRef.current)
    writingVersionsRef.current = new WritingVersions((playId, id, content, ext) =>
      versions.snapshot(playId, id, "save", content, ext).catch(() => null),
    );
  const keepWritingVersion = useCallback(
    (id: string, content: string, ext: string, before?: string) => {
      const playId = playIdRef.current;
      if (playId) writingVersionsRef.current?.landed(playId, id, content, ext, before);
    },
    [],
  );
  /** What the open script's file holds, as far as this window knows: a save's `before`. */
  const scriptOnDiskRef = useRef<string | null>(null);
  // Recovery snapshots (docs/app/keeping-work/storage-and-file-format.md#STOR-D10, docs/app/keeping-work/storage-and-file-format.md#STOR-D13): the open script's unsaved words, in
  // app data every few seconds while autosave has not landed them.
  const recoveryRef = useRef<RecoverySnapshots | null>(null);
  if (!recoveryRef.current) recoveryRef.current = new RecoverySnapshots(recovery);
  const [recoveryOffer, setRecoveryOffer] = useState<RecoveryOffer | null>(null);
  const recoveryOfferRef = useRef<RecoveryOffer | null>(null);
  const recoveryQueueRef = useRef<RecoveryOffer[]>([]);
  const recoveryCheckRef = useRef(0);
  recoveryOfferRef.current = recoveryOffer;
  // The open play: its file's name inside the folder, and its id, which is how
  // Versions and Changes are addressed in app data (docs/app/keeping-work/storage-and-file-format.md#STOR-D10).
  const playPathRef = useRef<string | null>(null);
  const playIdRef = useRef<string | null>(null);
  const bufferRecoveryRef = useRef<BufferRecovery | null>(null);
  if (!bufferRecoveryRef.current)
    bufferRecoveryRef.current = new BufferRecovery(recovery, () => {
      const playId = playIdRef.current;
      if (!playId) return [];
      const copies: RecoveryBuffer[] = [];
      copies.push(
        ...materials.recoveryCopies((id) => findById(playRef.current?.data.binder ?? [], id)?.path),
      );
      copies.push(...outline.recoveryCopies());
      return copies;
    });
  useEffect(() => {
    const copies = bufferRecoveryRef.current!;
    copies.start();
    return () => {
      void copies.stop();
    };
  }, []);
  /** The play's own directory name, for the ‹ back path and the Plays screen. */
  const playDirRef = useRef<string | null>(null);
  // The Plays folder root persists while a play from it is open.
  const vaultRootRef = useRef<string | null>(null);
  // Opening a play or a Plays folder, one at a time (one-at-a-time.ts).
  const lineRef = useRef<Line | null>(null);
  if (!lineRef.current) lineRef.current = oneAtATime();
  const line = lineRef.current;
  /**
   * Every write of the open script's file, one at a time: autosave, a board
   * move, a restore, Keep this. Each reads the hash it expects when its turn
   * comes and records what landed before the next begins. Two that overlapped
   * used to collide with each other — the second one's expectation named the
   * file before the first landed — which stopped autosave for good with no
   * banner to say so.
   */
  const scriptWritesRef = useRef<Line | null>(null);
  if (!scriptWritesRef.current) scriptWritesRef.current = oneAtATime();
  const scriptWrites = scriptWritesRef.current;

  /**
   * Saves the disk refused, by the file they were for (`script:<id>`,
   * `sheet:<id>`, `outline`), and why (save-failure.ts).
   *
   * The writer is told once. Autosave tries again at every pause in the typing,
   * and a script locked in Finder used to raise the OS's words in a new toast
   * each time. A retry refused the same way now says nothing new, and the
   * status line says "Not saved" for as long as it lasts. A different reason is
   * news, and so is the save that lands at last.
   */
  const refusedRef = useRef(new Map<string, { refusal: SaveRefusal; subject: SaveSubject }>());
  const [refusedSaves, setRefusedSaves] = useState(0);
  /** Whose words a save carries, from their file's path inside the play. */
  const saveSubject = useCallback((kind: SaveSubject["kind"], path: string): SaveSubject => {
    const dirs = path.split("/").slice(0, -1);
    const play = playDirRef.current ?? "";
    return {
      kind,
      name: titleFromFileName(path),
      folder: dirs.pop() ?? play.slice(play.lastIndexOf("/") + 1),
    };
  }, []);
  const saveRefused = useCallback((key: string, e: VaultWriteError, subject: SaveSubject) => {
    const refusal = saveRefusal(e);
    const before = refusedRef.current.get(key);
    refusedRef.current.set(key, { refusal, subject });
    setRefusedSaves(refusedRef.current.size);
    if (before?.refusal !== refusal) setError(saveProblem(refusal, subject));
  }, []);
  const saveLanded = useCallback((key: string) => {
    const refused = refusedRef.current.get(key);
    if (!refused) return;
    refusedRef.current.delete(key);
    setRefusedSaves(refusedRef.current.size);
    setNotice(`“${refused.subject.name}” is saved.`);
  }, []);
  /** Nothing waits to save under these keys any more: their words were kept, or went with their play. */
  const forgetRefused = useCallback((gone: (key: string) => boolean) => {
    for (const key of [...refusedRef.current.keys()]) if (gone(key)) refusedRef.current.delete(key);
    setRefusedSaves(refusedRef.current.size);
  }, []);
  /**
   * A change the writer asked for — a card moved, a version put back — that a
   * refused write stopped, in their words. Anything else, as it was said.
   */
  const changeRefused = useCallback(
    (e: unknown, kind: SaveSubject["kind"], path: string | null): string | SaveProblem =>
      e instanceof VaultWriteError && path
        ? saveProblem(saveRefusal(e), saveSubject(kind, path), "change")
        : String(e),
    [saveSubject],
  );

  // Caret memory (see caret-memory.ts): coalesced so arrow keys don't each
  // write to localStorage.
  const caretPendingRef = useRef<{ path: string; pos: number } | null>(null);
  const caretTimerRef = useRef<number | null>(null);
  /** The place each script was left at this session, by play and script (script-place.ts). */
  const scriptPlacesRef = useRef(new Map<string, ScriptPlace>());

  // --- editor / autosave (unit F) ---
  const loadDocIntoEditor = useCallback((doc: Doc) => {
    loadingRef.current = true;
    // Newlines ⇄ lineBreak nodes across the editor boundary (bridge.ts): the
    // model keeps literal newlines, the editor can't hold a trailing one.
    //
    // Loading is NOT an edit (docs/app/writing/editor-ux.md#EDIT-D118: the stack resets on
    // reload/reopen, and you cannot undo across one). The editor outlives a
    // script switch, so without these two the swap is just another transaction:
    // ⌘Z pressed on a freshly opened play undid the load and left the empty
    // document the editor was created with, which autosave then wrote to the
    // `.fountain`. `addToHistory: false` keeps the load off the stack;
    // `resetHistory` keeps the PREVIOUS script's steps from being replayed
    // against the document that just replaced it.
    editorRef.current
      ?.chain()
      .setMeta("addToHistory", false)
      .setContent(toEditorDoc(ensureNonEmpty(doc)))
      .run();
    editorRef.current?.commands.resetHistory();
    loadingRef.current = false;
    docRef.current = editorRef.current ? fromEditorDoc(editorRef.current.getJSON() as Doc) : doc;
  }, []);

  /**
   * Put the writer back where they were in this script (caret-memory.ts).
   *
   * Only from `loadFromDisk` — an open, or a reload after an external change.
   * Not from the other `loadDocIntoEditor` callers: they re-sync the editor after
   * a scene move or clear it on teardown, and moving the caret there would yank
   * the writer somewhere they didn't ask to go.
   *
   * Focus is taken only if nothing else holds it. On a fresh open that means the
   * writer can just start typing; during a reload while they are mid-sentence in
   * a background write it means their focus is left alone.
   *
   * `back` is a script opened in place of another of the play's
   * (docs/app/organizing/workspace-model.md#WORK-99): the place the writer left
   * it at this session, view and caret, or "top" for one with no place yet,
   * which opens at its top unless a caret is remembered from before.
   */
  const restoreCaret = useCallback((path: string, settled?: () => void, back?: ComingBack) => {
    const editor = editorRef.current;
    // Every retained attempt has a Practice Play.fountain. Its remembered
    // cursor belongs to that play, not to the shared filename.
    const key =
      practiceRef.current && vaultRootRef.current === practiceRootRef.current && playIdRef.current
        ? `practice:${playIdRef.current}/${path}`
        : path;
    // A place held for a script that has changed since is not that place.
    const held =
      editor && back && back !== "top" && back.size === editor.state.doc.content.size ? back : null;
    const pos = held ? held.caret : editor ? recallCaret(key, editor.state.doc.content.size) : null;
    const toTop = back !== undefined && !held && pos === null;
    const generation = workspaceGenRef.current;
    const loadedDoc = editor?.state.doc;
    let selection = editor?.state.selection;
    const place = (moveCaret: boolean) => {
      if (pos === null && !toTop) return;
      const live = editorRef.current;
      if (
        !live ||
        live !== editor ||
        generation !== workspaceGenRef.current ||
        scriptPathRef.current !== path ||
        live.state.doc !== loadedDoc ||
        !selection ||
        !live.state.selection.eq(selection)
      )
        return;
      try {
        if (pos === null) {
          scriptToTop(live.view);
          return;
        }
        if (moveCaret) {
          live.chain().setTextSelection(pos).setMeta("addToHistory", false).run();
          selection = live.state.selection;
        }
        // Focus is taken only while nothing else holds it — checked NOW, not when
        // the restore was scheduled, so a writer who has since clicked into the
        // binder or a sheet keeps their cursor. Attempted in both passes because the
        // editor pane can still be `hidden` on the first one, and focusing inside
        // a hidden subtree does nothing.
        const active = document.activeElement;
        if (!live.view.hasFocus() && (!active || active === document.body)) {
          // A held view may stand away from the caret, which the editor's own
          // focus would scroll back to a frame later: the view's focus does not.
          if (held) live.view.focus();
          else live.commands.focus();
        }
        if (held) restoreScriptPlace(live.view, held);
        else scrollPosIntoView(live.view, pos, { center: true });
      } catch (caught) {
        swallowed(caught);
        /* a position the document no longer has: leave the writer at the top */
      }
    };
    // Asserted twice. Opening a play settles over several renders, and App's
    // per-view scroll memory sends a surface it has no memory of back to 0 — so
    // the first scroll can land before that and be undone by it. The second pass
    // is a no-op when the caret is already on screen (scrollPosIntoView bails
    // when the position is comfortably in view), so it only heals the race.
    //
    // The second pass also waits for the page layout: a relayout that lands
    // after it moves every line below the first page break, the caret's with
    // them. Then the script is where the writer left it, and says so
    // (`settled`, which launch waits on before it shows the play).
    if (pos !== null || toTop) setTimeout(() => place(true), 0);
    setTimeout(() => {
      if (scriptPathRef.current !== path) return;
      const finish = () => {
        place(false);
        settled?.();
      };
      const live = editorRef.current;
      if (live) whenLaidOut(live, finish);
      else finish();
    }, CARET_SETTLE_MS);
  }, []);

  /**
   * Put a script's text, already read, into the editor. Synchronous on
   * purpose: the callers check that nothing changed while the read was out,
   * and that check only holds if nothing is awaited between it and this.
   */
  const applyLoaded = useCallback(
    (path: string, content: string, back?: ComingBack) => {
      scriptOnDiskRef.current = content;
      // What the writer is about to look at becomes the review baseline, so a
      // later change from outside can be diffed and undone.
      void changesRef.current?.writeBaseline(path, content);
      const parsed = parse(content);
      const fm = withBackOf(
        withPagesOf(
          parsed.frontMatter,
          pagesOf(frontPagesRef.current, playIdRef.current, activeScriptIdRef.current),
        ),
        backOf(backPagesRef.current, playIdRef.current, activeScriptIdRef.current),
      );
      frontMatterRef.current = fm;
      setFrontMatterState(fm);
      setLayoutMeta({
        frontMatter: fm,
        title: fm.title ?? "",
        author: fm.authors?.join(", ") ?? "",
      });
      loadDocIntoEditor(parsed.doc);
      restoreCaret(path, () => setPlaySettled(true), back);
    },
    [loadDocIntoEditor, restoreCaret],
  );

  /**
   * Take up a version of the play file this page wrote, as what it holds and
   * shows, or read the file again when that version may not be the newest
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-D9).
   *
   * A write's answer comes back after its bytes are on disk: the vault makes
   * them durable first. In that moment another writer can replace the file,
   * and the watcher's report of their version can be heard and taken up
   * before this answer. Taken up blindly, the answer put the page back on its
   * own older version: the binder showed it, the disk kept theirs, and no
   * further event came to say so. So a written version is taken up only while
   * the page holds the version it replaced (`over`), or that version itself;
   * holding any other, the page took up a newer one meanwhile, and the disk is
   * read again to say which is the file now.
   *
   * `ownsBinder` is a binder op's: its binder is the one to show. Any other
   * commit that wrote over a version it did not start from was rebased onto
   * another writer's, which is taken up whole, as the watcher would take it:
   * its binder shown, the open script and sheets following their rows.
   */
  const takeWritten = useCallback(
    (
      base: Loaded<PlayFile> | null,
      written: { data: PlayFile; hash: string; over: string },
      ownsBinder = false,
    ): boolean => {
      const held = playRef.current?.hash;
      const newest = held === written.over || held === written.hash;
      const rebased = !ownsBinder && written.over !== base?.hash;
      if (!newest || rebased) {
        const playPath = playPathRef.current;
        if (playPath) void takePlayFromDiskRef.current(playPath);
        return false;
      }
      playRef.current = { data: written.data, hash: written.hash };
      if (ownsBinder) {
        setBinder(written.data.binder);
        setDrafts(written.data.drafts ?? {});
      }
      return true;
    },
    [],
  );

  // For the callbacks below that bind once; takeWritten never changes.
  const takeWrittenRef = useRef(takeWritten);

  /**
   * Reconcile the play file's card records against the parsed doc, and write
   * only if something the FILE owns actually changed (docs/app/keeping-work/storage-and-file-format.md#STOR-D6).
   *
   * Runs on open, on external reloads, and after every flush so the Board and
   * Outline panes live-update at autosave cadence. The three derived fields the
   * pre-1.0 sidecar cached — act, heading, synopsis — are recomputed here and
   * held in `cards`; they never reach disk, which is what stops retyping a
   * scene heading from rewriting a synced JSON file on every keystroke.
   */
  const refreshCards = useCallback(async (doc: Doc) => {
    const scriptId = activeScriptIdRef.current;
    const playPath = playPathRef.current;
    const playId = playIdRef.current;
    if (!scriptId || !playPath) return;
    // What a commit brings back belongs to the play it was made in, and its
    // cards to the script. One that returns after the writer has moved on must
    // not put the last script's cards on this one's board — acting on those
    // wrote them into this script's records.
    const samePlay = () => playIdRef.current === playId && playPathRef.current === playPath;
    const sameScript = () => samePlay() && activeScriptIdRef.current === scriptId;

    const run = (play: PlayFile | null) =>
      reconcileCards({ doc, prior: play ? scriptDataFor(play, scriptId) : null });

    const base = playRef.current;
    const { data, cards: next, changed } = run(base?.data ?? null);
    setCards(next);
    if (!changed || readOnlyRef.current) return;

    try {
      // Replayable against a fresh base: a stale hash means someone else wrote
      // the play file, so the retry re-reconciles onto THEIR copy rather than
      // re-asserting ours (which used to spawn a conflict sibling per tick).
      const committed = await commitPlay(
        playPath,
        base,
        (prior) =>
          prior
            ? withScriptData(prior, scriptId, run(prior).data)
            : withScriptData(base!.data, scriptId, data),
        new Date().toISOString(),
      );
      if (!samePlay()) return;
      if (committed.status === "ok") {
        if (takeWrittenRef.current(base, committed) && sameScript())
          setCards(run(committed.data).cards);
        return;
      }
      // A play from a newer app is left exactly as it is (docs/app/keeping-work/storage-and-file-format.md#STOR-D14).
      if (committed.status === "read-only") {
        setReadOnly(true);
        return;
      }
      // Contended: adopt disk truth so the next tick starts from a hash that
      // can actually succeed. Never keep the expectation that just failed.
      if (committed.data) void takePlayFromDiskRef.current(playPath);
    } catch (caught) {
      swallowed(caught);
      /* best-effort (docs/app/keeping-work/storage-and-file-format.md#STOR-107) — never blocks opening */
    }
  }, []);

  // Flushes are strictly serialized: a debounce flush racing a blur/⌘S/quit
  // flush would read a stale `expected` hash and collide WITH OUR OWN prior
  // write (self-conflict siblings + a bogus dirty-gate, seen on a real vault).
  // One flush in flight; latecomers coalesce into one follow-up that reads a
  // fresh expected hash after the first completes.
  const flushInFlightRef = useRef(false);
  const flushQueuedRef = useRef(false);
  /** Whoever is waiting for the flush in flight, and the pass queued behind it, to finish. */
  const flushWaitersRef = useRef<(() => void)[]>([]);
  /** The session whose last write threw, so leaving it does not retry forever. */
  const writeFailedRef = useRef<DocumentSession | null>(null);
  /**
   * Resolves once the open script's buffer has been written — or, when a
   * write is already out, once that write and one more pass behind it have
   * landed. A caller that is about to replace the buffer can rely on that;
   * `flushRef` callers need not wait.
   */
  const flush = useCallback(async (): Promise<void> => {
    // A play from a newer Proscenium is not written to (docs/app/keeping-work/storage-and-file-format.md#STOR-D14; one
    // once said read-only and still saved) — the editor is not editable then, and this is the second lock.
    if (readOnlyRef.current) return;
    if (flushInFlightRef.current) {
      flushQueuedRef.current = true;
      return new Promise<void>((resolve) => flushWaitersRef.current.push(resolve));
    }
    flushInFlightRef.current = true;
    try {
      do {
        flushQueuedRef.current = false;
        const session = sessionRef.current;
        const path = scriptPathRef.current;
        let doc = docRef.current;
        const sid = activeScriptIdRef.current;
        const playId = playIdRef.current;
        if (!session || !path || !doc || !session.canAutosave) break;
        // Everything below happens to THIS script. The refs are not read again
        // after the write: by the time it lands they may name another one, and
        // a write that finished late once reconciled one script's scenes into
        // another script's cards.
        const stillOpen = () => sessionRef.current === session;
        setStatus("saving");
        try {
          let content = serialize({ frontMatter: frontMatterRef.current, doc });
          const onDiskBefore = scriptOnDiskRef.current ?? undefined;
          // Events arriving from here until onSaved are deferred, not decided
          // (a watcher event can outrun the write's promise, and our own bytes are not an edit from outside).
          let carried = session.beginWrite();
          if (writeFailedRef.current === session) writeFailedRef.current = null;
          const outcome = await scriptWrites(async () => {
            // A write ahead in the line — a card moved, a version put back —
            // may have changed the page since these bytes were taken. They would
            // have gone over that change; the page as it is now goes instead.
            const now = docRef.current;
            if (stillOpen() && now && now !== doc) {
              doc = now;
              content = serialize({ frontMatter: frontMatterRef.current, doc });
              carried = session.editCount;
            }
            const out = await vault.write(path, content, session.expectedForWrite);
            session.onSaved(out, carried);
            return out;
          });
          if (outcome.status === "ok") {
            saveLanded(`script:${sid ?? path}`);
            // The snapshot guarded words that are on disk now. If the writer
            // typed while this write was out, the session is still dirty and
            // the next tick snapshots what is left.
            if (!session.dirty && sid && playId) {
              void recoveryRef.current?.saved({ playId, scriptId: sid });
            }
            // Bucketed version of exactly what landed (docs/app/keeping-work/storage-and-file-format.md#STOR-D10).
            if (sid && playId)
              writingVersionsRef.current?.landed(playId, sid, content, "fountain", onDiskBefore);
            if (stillOpen()) scriptOnDiskRef.current = content;
            if (!stillOpen()) continue;
            if (session.dirty) {
              // Typed mid-write: those keystrokes are not in what landed.
              setStatus("dirty");
              autosaveRef.current?.schedule();
            } else {
              setStatus("saved");
            }
            // Keep the card records reconciled with every save (docs/app/keeping-work/storage-and-file-format.md#STOR-D6) —
            // Board/Outline panes live-update at autosave cadence.
            void refreshCards(doc);
          } else {
            /*
             * The file changed under us and NOTHING was written (docs/app/keeping-work/storage-and-file-format.md#STOR-D9).
             *
             * Our bytes would have gone to `<name>.proscenium-conflict-<ts>`
             * beside the play before 1.0. They go to a PINNED VERSION instead:
             * docs/app/keeping-work/storage-and-file-format.md#STOR-105 still holds — both sides survive, theirs on disk and ours in
             * Versions — and the play folder stays the writer's (docs/app/keeping-work/storage-and-file-format.md#STOR-111). The
             * banner is how they choose.
             */
            const pinned = stillOpen()
              ? await snapshotBufferRef.current("collision")
              : sid && playId
                ? await versions.snapshot(playId, sid, "collision", content).catch(() => null)
                : null;
            if (pinned) setPreserved((p) => [...p, pinned]);
            if (stillOpen()) {
              void recoveryRef.current?.writeNow();
              setGate(true);
              setStatus("conflict");
            }
          }
        } catch (e) {
          session.abortWrite(); // never leak the in-flight count
          writeFailedRef.current = session;
          // The disk refused: said once, in the writer's words (save-failure.ts).
          // The words stay in the buffer and the recovery snapshot, and the next
          // pause in the typing tries again.
          if (!(e instanceof VaultWriteError)) setError(raisedError(e, "E-SAVE"));
          else if (stillOpen())
            saveRefused(`script:${sid ?? path}`, e, saveSubject("script", path));
          else setError(saveProblem(saveRefusal(e), saveSubject("script", path)));
          if (stillOpen()) {
            void recoveryRef.current?.writeNow();
            setStatus("idle");
          }
        }
      } while (flushQueuedRef.current);

      // Writes have settled: decide anything the watcher sent while they were
      // in flight. Echoes of what we just wrote fall out as "unchanged"; a
      // genuine external edit that landed mid-write still gates (docs/app/keeping-work/storage-and-file-format.md#STOR-104).
      const session = sessionRef.current;
      const deferred = session?.drainDeferred();
      if (deferred) {
        if (deferred.kind === "reload") void reloadFromDiskRef.current();
        else if (deferred.kind === "dirty-gate") {
          setGate(true);
          setStatus("conflict");
        }
      }
    } finally {
      flushInFlightRef.current = false;
      for (const resolve of flushWaitersRef.current.splice(0)) resolve();
    }
  }, [refreshCards, saveLanded, saveRefused, saveSubject]);
  flushRef.current = () => void flush();

  /**
   * Best-effort version of the CURRENT buffer — always taken before anything
   * replaces the buffer or the file (reload, keep, restore), and on a
   * collision, where it is the only surviving copy of what we could not write.
   *
   * Content comes from the session, not the disk, because before an external
   * reload only the buffer still holds "ours". Identical content dedups
   * ring-side, so calling it liberally costs nothing. Returns the version's
   * name, or null. Never blocks or throws.
   */
  const snapshotBuffer = useCallback(async (reason: string): Promise<string | null> => {
    const sid = activeScriptIdRef.current;
    const playId = playIdRef.current;
    const doc = docRef.current;
    if (!sid || !playId || !doc) return null;
    try {
      const content = serialize({ frontMatter: frontMatterRef.current, doc });
      return await versions.snapshot(playId, sid, reason, content);
    } catch (caught) {
      swallowed(caught);
      return null;
    }
  }, []);
  /** So `flush`, declared above, can pin a version without depending on it. */
  const snapshotBufferRef = useRef(snapshotBuffer);
  snapshotBufferRef.current = snapshotBuffer;

  /** The open script's text while it holds words that are not on disk; else null. */
  const captureUnsaved = useCallback((): string | null => {
    const session = sessionRef.current;
    const doc = docRef.current;
    if (!session?.dirty || !doc) return null;
    return serialize({ frontMatter: frontMatterRef.current, doc });
  }, []);

  /**
   * Land the open script's unsaved words on disk, as far as autosave may: write
   * what is dirty, wait out a write already in flight, and write again what was
   * typed while it was out. Stops at a banner or a write that failed — the words
   * are then still unsaved, and it is the caller's to say what happens to them.
   */
  const landOpenScript = useCallback(async () => {
    // Bounded: someone typing through every pass still ends up pinned below.
    for (let pass = 0; pass < 4; pass++) {
      autosaveRef.current?.cancel();
      const session = sessionRef.current;
      if (!session) return;
      const busy = flushInFlightRef.current;
      if (!busy && (!session.canAutosave || writeFailedRef.current === session)) return;
      await flush();
      if (!busy && writeFailedRef.current === session) return;
    }
  }, [flush]);

  /**
   * Put the open script's unsaved words somewhere safe before anything replaces
   * its buffer (docs/app/keeping-work/storage-and-file-format.md#STOR-104): onto disk when autosave may write, into a pinned version
   * when a banner is holding the file or the disk refused the write. Leaving the
   * play always did this; switching to another script did not, so words typed
   * in the moment before clicking a second script in the binder went with the
   * buffer.
   *
   * Not `safe` when the words are in neither place — they could not be kept in
   * Versions, or the writer was still typing after several tries — and then
   * they have just been written to the recovery snapshot, as a last resort. The
   * caller says what that means for what it was about to do.
   *
   * **The caller replaces the buffer before it awaits anything else.** A
   * keystroke can only land between awaits; that is what keeps "safe" true at
   * the moment of the swap.
   */
  const settleOpenScript = useCallback(async (): Promise<Settled> => {
    // A comment still being typed is part of what is left: settled first, so
    // it is in the write below (docs/app/writing/comments.md#COMM-76).
    if (editorRef.current) settleOpenComments(editorRef.current);
    await landOpenScript();
    const session = sessionRef.current;
    const sid = activeScriptIdRef.current;
    const playId = playIdRef.current;
    if (!session || !docRef.current || !session.dirty) return { safe: true, message: null };
    const failed = writeFailedRef.current === session;
    const item = sid ? findById(playRef.current?.data.binder ?? [], sid) : null;
    const title = item ? titleOf(item) : "The script";
    // Behind a banner, or refused by the disk: nothing more can be written to
    // the file, so the words go into a pinned version — surviving without
    // touching the file a banner is protecting (docs/app/keeping-work/storage-and-file-format.md#STOR-105). Taken again if the writer
    // typed while it was being kept.
    let kept: string | null = null;
    let keptText: string | null = null;
    for (let pass = 0; pass < 5 && sessionRef.current === session; pass++) {
      const text = captureUnsaved();
      if (text === null || text === keptText) break;
      const name = await snapshotBuffer("collision");
      if (name === null) {
        kept = null;
        break;
      }
      kept = name;
      keptText = text;
    }
    // Safe only if what is in the buffer NOW is what was kept: a keystroke
    // during the last pin is in no version yet.
    const now = sessionRef.current === session ? captureUnsaved() : keptText;
    if (kept !== null && sid && playId && (now === null || now === keptText)) {
      // In Versions now, so the recovery snapshot has nothing left to guard.
      void recoveryRef.current?.saved({ playId, scriptId: sid });
      setPreserved((p) => [...p, kept]);
      if (!failed) return { safe: true, message: "Unsaved edits were kept in Version History." };
      const keptWhy = `“${title}” couldn't be saved, so its unsaved words were kept in Version History.`;
      // Its refusal said the words were here and would save: say why they went.
      const refused = refusedRef.current.get(`script:${sid}`);
      if (!refused) return { safe: true, message: keptWhy };
      const cause = saveProblem(refused.refusal, refused.subject);
      return { safe: true, message: { title: keptWhy, detail: cause.title, code: cause.code } };
    }
    const recovered = (await recoveryRef.current?.writeNow()) === true;
    return { safe: false, title, why: kept !== null ? "still-changing" : "not-kept", recovered };
  }, [landOpenScript, snapshotBuffer, captureUnsaved]);

  /**
   * Look for a recovery snapshot left by a run that stopped before a flush
   * could land it, and act on the policy (recovery-policy.ts): delete one the
   * file already agrees with; otherwise keep its words in Version History, pinned, and
   * offer them when they are newer than the file. Nothing is applied here.
   *
   * Every abandoned owner is independent of the new editor's recovery file.
   * All eligible copies are offered in order, with pinned versions behind them.
   */
  const checkRecovery = useCallback(async (playId: string, item: BinderItem, fileText: string) => {
    if (!item.path) return;
    const scriptId = item.id;
    const check = ++recoveryCheckRef.current;
    const gen = workspaceGenRef.current;
    try {
      const files = await recovery.list(playId, scriptId);
      const offers = await reviewRecoveryFiles(files, {
        fileModifiedMs: await modifiedMsOf(item.path),
        sameContent: (text) => sameScriptText(text, fileText, canonicalFountain),
        keep: (text) => versions.snapshot(playId, scriptId, "recovery", text),
        remove: (owner) => recovery.remove(playId, scriptId, owner),
      });
      if (
        activeScriptIdRef.current !== scriptId ||
        gen !== workspaceGenRef.current ||
        check !== recoveryCheckRef.current
      )
        return;
      const queue = offers.map((offer) => ({ ...offer, playId, scriptId, title: titleOf(item) }));
      recoveryQueueRef.current = queue;
      setRecoveryOffer(queue.shift() ?? null);
    } catch (caught) {
      swallowed(caught);
      /* Every old owner stays intact; new typing has its own recovery file. */
    }
  }, []);

  /*
   * An open is a read, then a swap. Only the LATEST open may swap: one whose
   * read comes back after the writer has asked for something else — another
   * script, the script already open, another play — is dropped.
   *
   * Nothing points at the new script until its words are in hand. The refs
   * used to move before the read, so for as long as the read was out (a script
   * still downloading from iCloud) the path named one script while the buffer
   * and session were another's — and an autosave in that window wrote the old
   * script's words into the new script's file.
   */
  const openSeqRef = useRef(0);
  const openPendingRef = useRef(false);
  /**
   * True while a workspace is being torn down, and bumped when that is done:
   * an open begun in a workspace that has since gone must never swap into
   * whatever replaced it (a vault scoped to the Plays folder, where a script's
   * relative path would write a stray file at its root).
   */
  const closingRef = useRef(false);
  const workspaceGenRef = useRef(0);
  /**
   * What the last quit left to say about the play just opened (quit-note.ts),
   * held while its script opens: a script that opens retires whatever was said
   * before it, and on the first try this went with it, unseen, and its note
   * with it. Said once, and only then is the note removed.
   */
  const quitNoteRef = useRef<{ playId: string; message: string | SaveProblem } | null>(null);
  const sayQuitNote = useCallback(() => {
    const note = quitNoteRef.current;
    if (!note || note.playId !== playIdRef.current) return;
    quitNoteRef.current = null;
    setError(note.message);
    void playStore.remove(note.playId, KEPT_AT_QUIT).catch(() => {});
  }, []);
  /** So an open can hand a missed outside change to the one judge of it, declared below. */
  const handleExternalChangeRef = useRef<(e: { relPath: string; hash: string | null }) => void>(
    () => {},
  );

  const openScript = useCallback(
    async (item: BinderItem) => {
      if (!item.path || closingRef.current) return;
      const seq = ++openSeqRef.current;
      const gen = workspaceGenRef.current;
      const latest = () => seq === openSeqRef.current && gen === workspaceGenRef.current;
      // Asking for the script that is already open cancels an open still reading.
      if (item.id === activeScriptIdRef.current) {
        openPendingRef.current = false;
        setOpeningWait((w) => (w?.kind === "script" ? null : w));
        return;
      }
      openPendingRef.current = true;
      // The card on the desk, should the read take more than a moment
      // (docs/app/keeping-work/storage-and-file-format.md#STOR-210). Beside a
      // script already open it covers nothing: what is typed there while the
      // read is out is kept (settled below), so the writer keeps writing.
      const path = item.path;
      setOpeningWait({
        seq,
        kind: "script",
        title: titleOf(item),
        path,
        stuck: false,
        aside: activeScriptIdRef.current !== null,
      });
      const done = () => setOpeningWait((w) => (w?.kind === "script" && w.seq === seq ? null : w));

      let loaded: { hash: string; content: string };
      for (;;) {
        try {
          loaded = await vault.read(path);
          break;
        } catch (e) {
          if (!latest()) return done();
          // Still in the cloud: the read waited as long as it may. Nothing is
          // wrong with the script, so nothing is red: the card says it is still
          // coming, and the open reads again once it is down, for as long as
          // the writer waits (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
          if (isStillDownloading(e)) {
            setOpeningWait((w) =>
              w?.kind === "script" && w.seq === seq ? { ...w, stuck: true } : w,
            );
            await untilDown(path, latest);
            if (!latest()) return done();
            continue;
          }
          // A read can fail for a reason that is not "the file is broken" (docs/engineering/cross-platform.md#PLAT-D103).
          // Nothing points at this script yet, so the one open is still whole;
          // tell the writer, because the alternative is a blank page and silence.
          openPendingRef.current = false;
          done();
          setError(raisedError(e, "E-SCRIPT-OPEN"));
          setPlaySettled(true);
          return;
        }
      }
      done();
      if (!latest()) return;
      // The script being left keeps its words before its buffer is replaced —
      // settled after the read, so what was typed while it was out is kept too.
      const settled = await settleOpenScript();
      if (!latest()) return;
      openPendingRef.current = false;
      if (!settled.safe) {
        // Its words are only in this buffer and a snapshot; replacing the buffer
        // would leave the snapshot alone holding them. Stay.
        setError(
          settled.why === "still-changing"
            ? `“${settled.title}” was still changing, so it stays open for now.`
            : `“${settled.title}” couldn't be saved or kept in Version History, so it stays open. Copy anything you need before switching.`,
        );
        return;
      }
      // Where the script is NOW. It may have been renamed or moved while its
      // open was out — a rename keeps the bytes, so what was read still holds —
      // or it may have left the binder, in which case it is not opened at all.
      const current = findById(playRef.current?.data.binder ?? [], item.id);
      if (!current?.path) return;
      const vaultPath = current.path;

      // The swap. Nothing is awaited from here until the session is in place.
      // The script left keeps the place the writer left it at, view and caret,
      // for the way back; the one opened takes up its own
      // (docs/app/organizing/workspace-model.md#WORK-99).
      const leftId = activeScriptIdRef.current;
      const leftView = editorRef.current?.isDestroyed === false ? editorRef.current.view : null;
      const left = leftId && leftView ? takeScriptPlace(leftView) : null;
      if (left) scriptPlacesRef.current.set(`${playIdRef.current}:${leftId}`, left);
      const backKey = `${playIdRef.current}:${current.id}`;
      const back = scriptPlacesRef.current.get(backKey) ?? "top";
      scriptPlacesRef.current.delete(backKey);
      writingVersionsRef.current?.reset(current.id); // first save of a session snapshots
      scriptPathRef.current = vaultPath;
      setScriptPathState(vaultPath);
      activeScriptIdRef.current = current.id;
      applyLoaded(vaultPath, loaded.content, back);
      const session = new DocumentSession(vaultPath, loaded.hash);
      sessionRef.current = session;
      writeFailedRef.current = null;
      // The script left behind has nothing waiting to save: settling it above
      // landed its words or kept them in Version History, and said which.
      forgetRefused((key) => key.startsWith("script:"));
      setOpenScriptKey(`${playIdRef.current}:${current.id}`);
      // The play opens on this script next time (script-memory.ts).
      if (playIdRef.current) rememberScript(playIdRef.current, current.id);
      // Recovery snapshots follow the open script. An offer belongs to the
      // script it was made for; its words are in Version History whatever happens.
      setRecoveryOffer((o) => (o?.scriptId === current.id ? o : null));
      const playId = playIdRef.current;
      if (playId) {
        recoveryRef.current?.attach(
          { playId, scriptId: current.id, path: vaultPath },
          captureUnsaved,
        );
        void checkRecovery(playId, current, loaded.content);
      }
      // A change from outside that landed between the read and the swap went by
      // as "not the open script". Look once more, and let the one judge of an
      // outside change decide (docs/app/keeping-work/storage-and-file-format.md#STOR-104): a clean buffer reloads, a dirty one gates.
      void vault.read(vaultPath).then(
        (again) => {
          if (sessionRef.current === session && again.hash !== loaded.hash) {
            handleExternalChangeRef.current({ relPath: vaultPath, hash: again.hash });
          }
        },
        () => {
          /* gone or unreadable now: the watcher and the next write will say */
        },
      );
      const name = titleOf(current);
      setScriptTitle(name);
      // Header {title} falls back to the script's filename when the fountain
      // title page doesn't set one.
      setLayoutMeta((m) => (m.title ? m : { ...m, title: name }));
      setActiveId(current.id);
      setGate(false);
      setStatus("saved");
      // An open that succeeds retires the previous failure. Without this, the
      // "still downloading" notice from a failed attempt keeps hanging over a
      // script that has since opened perfectly — a stale alarm about work that
      // is demonstrably fine. What settling the last script had to say stays.
      setError(settled.message);
      // What the last quit kept of this play is not a failure to retire.
      sayQuitNote();
      // Card records come from the play file, which is already loaded — there
      // is no per-script sidecar to read any more (docs/app/keeping-work/storage-and-file-format.md#STOR-D5). Last, because
      // it awaits: everything above belongs to the swap.
      if (docRef.current) await refreshCards(docRef.current);
    },
    [
      applyLoaded,
      refreshCards,
      settleOpenScript,
      captureUnsaved,
      checkRecovery,
      forgetRefused,
      sayQuitNote,
      untilDown,
    ],
  );

  /**
   * Cancel on the card: the open waiting on its file ends, and the writer is
   * where they were (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
   * A script's open is simply no longer the latest; a play's goes back to the
   * Plays screen, which its open had left.
   */
  const openingWaitRef = useRef<OpeningWait | null>(null);
  openingWaitRef.current = openingWait;
  const cancelOpening = useCallback(() => {
    const w = openingWaitRef.current;
    if (w?.kind === "script") {
      openSeqRef.current++;
      openPendingRef.current = false;
      // The binder goes back to the script still open: the one asked for was
      // selected at the click, and never opened.
      if (activeScriptIdRef.current) setActiveId(activeScriptIdRef.current);
      // What a launch waits on before it shows the play (settings/launch.ts).
      setPlaySettled(true);
    }
    if (w?.kind === "play") {
      playOpenSeqRef.current++;
      playOpenCancelRef.current?.();
    }
    setOpeningWait(null);
  }, []);

  const selectItem = useCallback(
    (item: BinderItem) => {
      // A script kept as a file no editor writes, a saved draft, is read in a
      // sheet of its own (docs/app/keeping-work/storage-and-file-format.md#STOR-206),
      // and never becomes what a pane shows: a pane would take it for a page.
      if (isKeptScript(item)) {
        setOpenDraft(item.id);
        return;
      }
      setActiveId(item.id);
      if (item.type === "script") {
        // The open script again is a no-op — unless another is still reading,
        // when it is how the writer takes that click back.
        if (item.id !== activeScriptIdRef.current || openPendingRef.current) void openScript(item);
      } else if (item.type === "outline") {
        // The scratchpad's home is the Outline surface, not the generic material
        // editor. Going there rather than opening a second editor on the same
        // file also means there is only ever one live buffer for it.
        setViewState("outliner");
      } else if (item.type !== "folder") {
        void openMaterial(item);
      }
    },
    [openScript, openMaterial],
  );

  /*
   * Neither of these closes an open material any more.
   *
   * They both used to, because there was one frame and one buffer: showing the
   * script MEANT the sheet was gone. With a pane tree a sheet can be open
   * beside the script, and closing it because the writer clicked "Board" would
   * throw away a buffer that is still on screen in another pane — and with it
   * that buffer's hash, which is what makes its next save safe. A material's
   * lifetime now belongs to its TAB: the pane calls closeMaterial(id).
   */
  const setView = useCallback((v: ScriptView) => {
    if (activeScriptIdRef.current) setActiveId(activeScriptIdRef.current);
    setViewState(v);
  }, []);

  // Jump from a board/outline card to its scene in the script (a card is a
  // handle on the page, not a dead tile).
  const openScene = useCallback(
    (ordinal: number) => {
      const editor = editorRef.current;
      if (!editor) return;
      setView("editor");
      // The scene's first line by the one rule the caret and the inspector
      // read (scene-starts.ts): a play with no scene line is one scene, and
      // its one card opens it at its top. A copy of the rule here that knew
      // only the first two kinds opened nothing for such a play.
      const target = sceneStarts(editor.state.doc)[ordinal];
      if (target === undefined) return;
      const pos = target + 1;
      // A key or click before the deferred focus below is the writer moving on
      // (⌃⇥ out, ← in the rail): the scene is still selected and scrolled to,
      // but focus stays where they put it. A throttled timer runs late enough
      // for that to happen.
      let movedOn = false;
      const onInput = () => {
        movedOn = true;
      };
      window.addEventListener("keydown", onInput, true);
      window.addEventListener("pointerdown", onInput, true);
      // Defer until the editor pane is un-hidden so the scroll can measure.
      setTimeout(() => {
        window.removeEventListener("keydown", onInput, true);
        window.removeEventListener("pointerdown", onInput, true);
        // Focus at once, not through TipTap's `focus` command: that focuses in
        // yet another animation frame, by when a key pressed in the rail could
        // have been taken back into the script.
        if (!movedOn) editor.view.focus();
        editor.commands.setTextSelection(pos);
        // Explicitly, because ProseMirror's own `scrollIntoView()` moves nothing
        // in this layout — which is why clicking a card used to switch to the
        // script and then leave the writer at whatever they were last reading
        // instead of at the scene. See editor/scroll-to.ts.
        scrollPosIntoView(editor.view, pos, { center: true });
      }, 0);
    },
    [setView],
  );

  /**
   * Open the find bar. Routed through here rather than left to the
   * editor's own ⌘F because find has to work from anywhere — reading the board,
   * editing a sheet — and because a document search belongs on the Script
   * surface, so it switches there first. The editor pane must be un-hidden
   * before the bar can focus its field, hence the same deferral openScene uses.
   */
  /**
   * Go to a comment (docs/app/writing/comments.md#COMM-D5) — what clicking a row in the feed
   * means. Same shape as openScene: switch to the Script surface first, then
   * defer, because the pane has to be un-hidden before a scroll can measure.
   */
  const openComment = useCallback(
    (pos: number, fromWords = false) => {
      const editor = editorRef.current;
      if (!editor) return;
      setView("editor");
      setTimeout(() => {
        if (!editor.state.doc.nodeAt(pos)) return; // resolved out from under us
        // Never the note's own position: page view hides it, so it has no
        // coordinates to scroll to (commentJumpTarget).
        const target = commentJumpTarget(editor.state, pos) ?? pos;
        // A double-click on a comment's words is a click, which comes here, and
        // then a selection of the word (docs/app/writing/comments.md#COMM-57). This runs a
        // task after the click, so the word may be selected already: the script
        // still shows the comment, and leaves the selection where the writer
        // made it. Read from the selection's range, not its anchor: WebKit
        // anchors a whole paragraph's word on the paragraph, not on its text,
        // and a test of the anchor's parent looked one element too high.
        const picked = fromWords ? window.getSelection() : null;
        const around =
          picked && picked.rangeCount > 0 && !picked.isCollapsed
            ? picked.getRangeAt(0).commonAncestorContainer
            : null;
        const selecting = !!(around instanceof Element ? around : around?.parentElement)?.closest(
          ".commentsfeed",
        );
        // Focused now, not through the editor's own focus command, which
        // focuses on the next frame: a frame that came after the second press
        // of a double-click took the selection back out of the feed. Behind a
        // locked screen frames are seconds apart, which is where it showed.
        if (!selecting) {
          editor.view.focus();
          editor.commands.setTextSelection(target);
        }
        scrollPosIntoView(editor.view, target, { center: true });
        editor.commands.focusComment(pos);
      }, 0);
    },
    [setView],
  );

  const openFind = useCallback(
    (replace = false) => {
      const editor = editorRef.current;
      if (!editor) return;
      // The script in front, drawn at once (this also closes an open material
      // and re-selects the script), and its find bar opened in the same turn
      // as the tap or key that asked. An iPad brings up the screen's keyboard
      // only for a field focused while it is still handling the tap: opened a
      // moment later, as it was, the bar had the caret in its field and no
      // keyboard to type with (docs/engineering/cross-platform.md#PLAT-71).
      flushSync(() => setView("editor"));
      flushSync(() => editor.commands.openFind(replace));
    },
    [setView],
  );

  /**
   * The script as it stands right now, in the same canonical Fountain a snapshot
   * holds — so comparing a version against "now" includes edits the autosave
   * has not written yet, which is what a writer means by "now".
   */
  const currentScriptText = useCallback((): string => {
    const doc = docRef.current;
    if (!doc) return "";
    return serialize({ frontMatter: frontMatterRef.current, doc });
  }, []);

  const historyDocs = useCallback(async (): Promise<HistoryDoc[]> => {
    const playId = playIdRef.current;
    if (!playId) return [];
    const items = flatten(playRef.current?.data.binder ?? []).filter(
      (it) =>
        it.type === "script" ||
        it.type === "character" ||
        it.type === "document" ||
        it.type === "outline",
    );
    const lists = await Promise.all(
      items.map((it) => versions.list(playId, it.id).catch((): VersionEntry[] => [])),
    );
    return items
      .map(
        (it, i): HistoryDoc => ({
          id: it.id,
          title: titleOf(it),
          path: it.path,
          kind: it.type === "script" ? "script" : it.type === "outline" ? "outline" : "sheet",
          versions: lists[i]!,
        }),
      )
      .filter((doc) => doc.versions.length > 0);
  }, []);

  const activeScriptId = useCallback(() => activeScriptIdRef.current, []);

  const readHistoryVersion = useCallback(async (docId: string, name: string) => {
    const playId = playIdRef.current;
    if (!playId) throw new Error("no play open");
    return versions.read(playId, docId, name);
  }, []);

  // --- leave the open workspace safely ---
  // Flush (or preserve) any unsaved edits BEFORE the vault reopens at a different
  // root — a write issued after the switch would resolve against the wrong tree.
  // Then reset every per-workspace surface back to blank.
  //
  // Resolves false, and clears nothing, when words could be kept nowhere: not
  // saved, not in Version History, not in a recovery copy. The
  // script switch and the quit already refuse in that state; leaving used to
  // clear the buffers and say so afterwards, when the words were gone.
  const teardownWorkspace = useCallback(
    async (requireSaved = false): Promise<boolean> => {
      // A script still reading belongs to the workspace that is going: it must
      // not swap itself in afterwards, pointed at a vault that has moved on — and
      // no new open may start while this settles.
      closingRef.current = true;
      workspaceGenRef.current += 1;
      openSeqRef.current += 1;
      openPendingRef.current = false;
      // Leaving cannot be refused the way a script switch is, so words that could
      // be kept nowhere else are in the recovery snapshot now, and the message
      // says so. Open sheets and the outline scratchpad come first: what they
      // hold lands, or is kept in Version History — leaving used to drop both.
      let transition: WorkspaceSettlement;
      try {
        transition = await settleWorkspaceDocuments({
          materials: materials.settle,
          outline: {
            hasUnsaved: outline.hasUnsaved,
            settle: outline.keepOutlineInLine,
            path: outlineNotePathOrHome,
          },
          script: settleOpenScript,
        });
      } finally {
        workspaceGenRef.current += 1;
        closingRef.current = false;
      }
      const { script: settled, lostSheets, unsavedKeys, held } = transition;
      if (held.length) {
        setError(
          `What was typed couldn't be saved or kept anywhere, so the play stays open: ${held.map((t) => `“${t}”`).join(", ")} still ${held.length === 1 ? "holds" : "hold"} it. Copy anything you need, then try again.`,
        );
        return false;
      }
      // A portable copy must contain the latest words, not just an older file with
      // newer words preserved in app data (docs/app/keeping-work/storage-and-file-format.md#STOR-171).
      if (
        requireSaved &&
        (gateRef.current || sessionRef.current?.dirty || materials.unsafe() || outline.unsafe())
      )
        return false;
      await bufferRecoveryRef.current?.captureNow();
      await bufferRecoveryRef.current?.detach();
      recoveryRef.current?.detach();
      recoveryQueueRef.current = [];
      setRecoveryOffer(null);
      documentEpochRef.current += 1;
      setPlaySettled(false);
      sessionRef.current = null;
      scriptPathRef.current = null;
      setScriptPathState(null);
      activeScriptIdRef.current = null;
      setOpenScriptKey(null);
      playRef.current = null;
      playPathRef.current = null;
      playIdRef.current = null;
      playDirRef.current = null;
      changesRef.current = null;
      frontMatterRef.current = {};
      docRef.current = null;
      materials.reset();
      outline.reset();
      setCastHidden([]);
      setVersionPrint(null);
      for (const t of [reconcileTimerRef, appearancesTimerRef]) {
        if (t.current) clearTimeout(t.current);
        t.current = null;
      }
      setLedger([]);
      setMissingItems([]);
      setNewlyFiled(new Set());
      setFormatId(null);
      setLayoutMeta({});
      setFrontMatterState({});
      frontPagesRef.current = { key: null, pages: undefined };
      backPagesRef.current = { key: null, pages: NO_PAGES };
      loadDocIntoEditor({ type: "doc", content: [] });
      setBinder([]);
      setDrafts({});
      setOpenDraft(null);
      setCards([]);
      setActiveId(null);
      setScriptTitle("");
      setPlayTitle("");
      setViewState("editor");
      setGate(false);
      setStatus("idle");
      // Sheets whose saves the disk refused, and whose words went into Versions
      // just now rather than being lost: their toast said "in this window".
      const keptAway = [...refusedRef.current]
        .filter(([key]) => unsavedKeys.has(key))
        .map(([, refused]) => refused)
        .filter(
          ({ subject }) =>
            !lostSheets.includes(subject.kind === "outline" ? "Outline notes" : subject.name),
        );
      forgetRefused(() => true);
      if (!settled.safe) {
        setError(
          `“${settled.title}” couldn't be kept in Version History. If Proscenium could write a recovery copy, it offers the words when the script next opens.`,
        );
      } else if (settled.message) setError(settled.message);
      else if (keptAway.length) {
        const cause = saveProblem(keptAway[0].refusal, keptAway[0].subject);
        setError({
          title: `What was typed in ${keptAway.map(({ subject }) => `“${subject.name}”`).join(", ")} is kept in Version History, because it couldn't be saved.`,
          detail: cause.title,
          code: cause.code,
        });
      }
      return true;
    },
    [
      settleOpenScript,
      loadDocIntoEditor,
      materials.settle,
      outline.hasUnsaved,
      outline.keepOutlineInLine,
      outlineNotePathOrHome,
      forgetRefused,
    ],
  );

  // --- quitting (docs/app/keeping-work/storage-and-file-format.md#STOR-D13, src/app/quit.ts) ---
  /**
   * What a quit waits on. Everything that can land lands, as it does when the
   * writer leaves the play. What cannot is kept where the next launch finds it:
   * the script's words in its recovery snapshot, which the script offers back
   * when it opens (or a pinned version, when the snapshot cannot be written);
   * a document's and the outline notes' in pinned versions, which the play says
   * when it opens, from the note `leave` writes. Resolves with whatever could
   * be kept nowhere, and why.
   *
   * Unlike leaving the play it tears nothing down: a quit that is called off
   * goes on from here, with every word where it was. In line, so a play being
   * left or opened finishes first — its words are that one's to keep.
   */
  const settleForQuit = useCallback(
    (): Promise<QuitSettled> =>
      line(async () => {
        const playId = playIdRef.current;
        const kept: KeptAtQuit[] = [];
        const lost: string[] = [];
        let problem: SaveProblem | null = null;
        /** Words that did not land: kept in Version History, or kept nowhere, and why, when the disk said. */
        const account = (key: string, subject: SaveSubject, inVersions: boolean) => {
          const refused = refusedRef.current.get(key);
          if (inVersions) {
            kept.push({ ...(refused?.subject ?? subject), refusal: refused?.refusal ?? null });
            return;
          }
          lost.push((refused?.subject ?? subject).name);
          if (!problem && refused)
            problem = saveProblem(refused.refusal, refused.subject, "quitting");
        };

        const documents = await settleQuitDocuments({
          materials: materials.settle,
          outline: {
            hasUnsaved: outline.hasUnsaved,
            settle: outline.keepOutlineInLine,
            path: outlineNotePathOrHome,
          },
        });
        for (const document of documents) {
          const subject: SaveSubject = document.path
            ? saveSubject(document.kind, document.path)
            : { kind: document.kind, name: document.title, folder: "" };
          account(document.key, subject, document.inVersions);
        }

        // The script: landed as autosave may, then the recovery snapshot.
        await landOpenScript();
        const sid = activeScriptIdRef.current;
        const path = scriptPathRef.current;
        if (captureUnsaved() !== null && sid && path) {
          let inSnapshot = false;
          // Again if words arrived while it was written: what quits is what is on the page.
          for (let pass = 0; pass < 3; pass++) {
            const words = captureUnsaved();
            if (words === null || !(await recoveryRef.current?.writeNow())) break;
            if (captureUnsaved() === words) {
              inSnapshot = true;
              break;
            }
          }
          if (!inSnapshot && captureUnsaved() !== null) {
            const pinned = await snapshotBuffer("collision");
            if (pinned !== null) setPreserved((p) => [...p, pinned]);
            account(`script:${sid}`, saveSubject("script", path), pinned !== null);
          }
        }
        await recoveryRef.current?.settle();

        return {
          lost,
          problem,
          leave: async () => {
            if (!playId || kept.length === 0) return;
            await playStore.write(playId, KEPT_AT_QUIT, encodeKeptAtQuit(kept)).catch(() => {});
          },
        };
      }),
    [
      line,
      materials.settle,
      outline.hasUnsaved,
      outline.keepOutlineInLine,
      outlineNotePathOrHome,
      saveSubject,
      landOpenScript,
      captureUnsaved,
      snapshotBuffer,
    ],
  );

  // --- read the already-open play ---
  /**
   * Populate the binder from the play file and open the first script. The
   * caller has already `vault.open()`ed the play's own folder, so every path
   * below is relative to the play.
   */
  const loadPlay = useCallback(
    async (
      dir: string,
      file: string,
      loaded: Loaded<PlayFile>,
      focusScript: string | null = null,
    ) => {
      const play = loaded.data;
      const opts = play.settings?.autosave ?? DEFAULT_AUTOSAVE;
      autosaveRef.current = new AutosaveScheduler(opts, () => flushRef.current());

      playRef.current = loaded;
      playPathRef.current = file;
      playIdRef.current = play.id;
      playDirRef.current = dir;
      // Versions and Changes are addressed by play id in app data (docs/app/keeping-work/storage-and-file-format.md#STOR-D10).
      const changes = openChanges(play.id);
      changesRef.current = changes;
      // A new play: what the last one's quiet saves held is kept now, under its own id.
      writingVersionsRef.current?.flush();
      // Words the last quit kept in Version History because they could not be saved:
      // said the first time the play is open again, once its script has opened
      // (quit-note.ts, `sayQuitNote`). A note nobody can read is removed.
      quitNoteRef.current = null;
      void playStore.read(play.id, KEPT_AT_QUIT).then(
        (raw) => {
          if (raw === null || playIdRef.current !== play.id) return;
          const message = keptAtQuitMessage(decodeKeptAtQuit(raw));
          if (!message) {
            void playStore.remove(play.id, KEPT_AT_QUIT).catch(() => {});
            return;
          }
          quitNoteRef.current = { playId: play.id, message };
          if (!openPendingRef.current) sayQuitNote();
        },
        () => {},
      );

      setFormatId(play.settings?.format ?? null);
      // The play's name is its folder's name (docs/app/keeping-work/storage-and-file-format.md#STOR-D4) — never a field in the file.
      setPlayTitle(dir);
      setBinder(play.binder);
      setDrafts(play.drafts ?? {});
      // A play file newer than this app understands opens READ-ONLY and is
      // never rewritten (docs/app/keeping-work/storage-and-file-format.md#STOR-D14).
      setReadOnly(isReadOnly(play.schemaVersion));
      setMode("workspace");

      // The script that was in front when the play was last open, or the first
      // (script-memory.ts). A script opened from Finder comes to the front instead.
      const inFront = scriptToOpen(play.binder, recallScript(play.id));
      const wanted = focusScript ? findByPath(play.binder, focusScript) : null;
      if (wanted?.type === "script") selectItem(wanted);
      else if (inFront) selectItem(inFront);
      else {
        setError("This play has no script yet.");
        setPlaySettled(true);
      }
      // File anything that landed while the app was closed — another tool's
      // work, another device's, the writer's own. Deliberately after the script
      // opens so the first paint is not waiting on a directory walk.
      void reconcileNowRef.current().then(() => {
        // A script opened from Finder that the binder did not list yet has just
        // been filed; now it can come to the front.
        if (!focusScript || wanted || playDirRef.current !== dir) return;
        const filed = findByPath(playRef.current?.data.binder ?? [], focusScript);
        if (filed?.type === "script") selectItem(filed);
      });
      void changes.readLedger().then((entries) => {
        if (changesRef.current === changes) setLedger(entries);
      });
      // Several `.proscenium` files in one folder is a sync duplicate (docs/app/keeping-work/storage-and-file-format.md#STOR-D5).
      // The one named for the folder is the play; the rest are surfaced, never
      // merged and never removed.
      void allPlayFiles().then((all) => {
        const others = all.filter((n) => n !== file);
        if (others.length) setConflictCopies((c) => [...c, ...others]);
      });
    },
    [selectItem, sayQuitNote],
  );

  // --- open the Plays folder ---
  /**
   * The chosen folder is always the Plays folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D2). Its children
   * that hold a `.proscenium` file are the plays; everything else in it is
   * ignored and never shown, and the app writes nothing at the root.
   *
   * There is no longer a second shape to detect. A folder that IS one play was
   * a pre-1.0 layout, and nothing reads that any more (docs/app/keeping-work/storage-and-file-format.md#STOR-D14).
   *
   * Throws on failure so callers choose how to surface it (openFolder shows an
   * error; the startup-restore silently falls back to the welcome screen).
   */
  /**
   * The folder just opened, asked for from iCloud for as long as it is the one
   * open (docs/engineering/cross-platform.md#PLAT-69): the Plays folder, whose
   * plays are looked for again as they arrive, or a play, whose open files are
   * checked for changes from outside. A folder iCloud Drive does not keep is
   * asked once and never again.
   */
  const followCloud = useCallback((plays: boolean) => {
    cloudRef.current?.stop();
    // Until the first pass answers, a folder that lists empty may be one
    // still in iCloud: nothing is offered into it meanwhile.
    setCloud(CLOUD_LOOKING);
    const generation = workspaceGenRef.current;
    const live = () => generation === workspaceGenRef.current;
    const follower = cloudDownloader({
      ask: vault.downloadCloud,
      arrived: () => {
        if (!live()) return;
        if (plays) lookForPlaysRef.current();
        else rescanRef.current?.();
      },
      changed: (state) => {
        if (live()) setCloud(state);
      },
      live,
    });
    cloudRef.current = follower;
    follower.nudge();
  }, []);
  useEffect(() => () => cloudRef.current?.stop(), []);

  const openAny = useCallback(
    async (picked: string) => {
      if (!(await teardownWorkspace())) return false;
      const opened = await vault.open(picked);
      setRoot(opened.root);
      setConflictCopies(opened.conflicts);
      setPreserved([]);
      vaultRootRef.current = opened.root;
      setVaultRoot(opened.root);
      // iCloud is asked for the folder at once, while its plays are looked
      // for: a play iCloud has not brought down comes down meanwhile.
      followCloud(true);
      // Listed before it is remembered: a folder the app can open but not read
      // (the App Sandbox, before a grant) must not become the folder the next
      // launch reopens — nor cost the one it replaced its bookmark.
      const found = await discoverPlays();
      if (
        practiceRef.current &&
        opened.root !== practiceRootRef.current &&
        !returningFromPractice.current
      ) {
        practiceRef.current = false;
        setPracticing(false);
        practiceReturnRef.current = null;
      }
      // Remember this folder so the next launch reopens it (best-effort).
      // Native retains any durable-access problem for its retry/reauthorise UI.
      if (!practiceRef.current) void settings.setLastVault(opened.root).catch(() => {});
      // Who keeps it, for the one sentence (docs/app/keeping-work/storage-and-file-format.md#STOR-D11).
      void vault
        .folderFacts(opened.root)
        .then((f) => {
          if (vaultRootRef.current !== opened.root) return;
          setPlaysProviders(f.providers);
          setKeepDownloaded(f.keepDownloaded ?? null);
        })
        .catch(() => {
          setPlaysProviders([]);
          setKeepDownloaded(null);
        });
      setPlays(found);
      setMode("picker");
      if (found.length > 0) {
        setPlaysBelow({ root: opened.root, folders: [] });
      } else {
        // A folder with no plays may be the one above the Plays folder
        // (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). Nothing waits for the look inside it: a listing can be
        // slow (a folder still coming down from iCloud), and neither the screen
        // nor the next open may wait on it. The screen offers no first play
        // until the answer is in. An answer that lands after the vault moved
        // on (any teardown between) is dropped.
        const generation = workspaceGenRef.current;
        void discoverPlaysBelow().then((folders) => {
          if (generation === workspaceGenRef.current) {
            setPlaysBelow({ root: opened.root, folders });
          }
        });
      }
      return true;
    },
    [teardownWorkspace, followCloud],
  );

  /**
   * Enter one play: reopen the vault AT the play's folder, so every path the
   * rest of the app handles is play-relative and needs no prefix.
   *
   * Deliberately does NOT touch lastVault — launch always lands back on the
   * Plays screen.
   */
  const enterPlay = useCallback(
    async (play: VaultPlay, focusScript: string | null = null) => {
      const base = vaultRootRef.current;
      if (!base) return;
      const seq = ++playOpenSeqRef.current;
      const live = () => seq === playOpenSeqRef.current;
      const done = () => setOpeningWait((w) => (w?.kind === "play" && w.seq === seq ? null : w));
      try {
        if (!(await teardownWorkspace())) return;
        const opened = await vault.open(joinPath(base, play.dir), play.id);
        setRoot(opened.root);
        setConflictCopies(opened.conflicts);
        setPreserved([]);
        followCloud(false);

        // The file may have been renamed in Finder since the scan. Discovery is
        // by extension, so a mismatch never hides a play; the app adopts the
        // name it finds and renames it to match the folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D4).
        let file = (await resolvePlayFile(play.dir)) ?? play.file;
        // The card on the desk, should the read take more than a moment
        // (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
        setOpeningWait({
          seq,
          kind: "play",
          title: play.title,
          path: file,
          stuck: false,
          aside: false,
        });
        // A read the writer cancels is not waited for: it ends in the vault
        // whenever its file comes, and nothing takes it up.
        const cancelled = new Promise<null>((resolve) => {
          playOpenCancelRef.current = () => resolve(null);
        });
        const readUnlessCancelled = () => Promise.race([readPlayFile(file), cancelled]);
        let read = await readUnlessCancelled();
        // Still in the cloud: said, and read again once it is down, for as
        // long as the writer waits. Cancel goes back to the Plays screen.
        while (read?.status === "unreadable" && isStillDownloading(read.message) && live()) {
          setOpeningWait((w) => (w?.kind === "play" && w.seq === seq ? { ...w, stuck: true } : w));
          await untilDown(file, live);
          if (live()) read = await readUnlessCancelled();
        }
        if (live()) playOpenCancelRef.current = null;
        done();
        if (!live() || !read) {
          await openAny(base);
          return;
        }
        let loaded = read;
        if (loaded.status !== "valid" && loaded.status !== "unsupported") {
          // Keep the original bytes protected and visible; the Plays folder
          // remains the active scope while this raw-file sheet is open.
          await openAny(base);
          setRawPlay({
            play: { ...play, file },
            text: "raw" in loaded ? loaded.raw : null,
            message:
              loaded.status === "malformed"
                ? loaded.message
                : loaded.status === "absent"
                  ? "This play's details are no longer in its folder."
                  : "This play's details could not be read. Try again when the folder is available.",
          });
          return;
        }
        setRawPlay(null);
        if (opened.moves?.length) {
          if (loaded.status !== "valid")
            throw new Error(
              "This play needs a newer Proscenium to finish its file move. Its move record has been kept.",
            );
          const recovered = await recoverBinderMoves(file, loaded, opened.moves);
          loaded = { ...loaded, ...recovered };
        }
        const wanted = playFileName(play.dir);
        if (file !== wanted && !(await vault.exists(wanted))) {
          try {
            await vault.rename(file, wanted);
            file = wanted;
          } catch (caught) {
            swallowed(caught);
            /* keep the name we found; the play still opens */
          }
        }
        if (practiceRef.current && base === practiceRootRef.current) {
          // Legacy practice can also be opened from its normal Plays picker.
          practiceSourceRef.current =
            !practiceSessionRef.current || play.dir === "Practice Play"
              ? { session: practiceSessionRef.current, dir: play.dir }
              : null;
        }
        await loadPlay(play.dir, file, loaded, focusScript);
        // A rename's last step: the script named as the play was takes its
        // name now, by the binder's own rename (docs/app/keeping-work/storage-and-file-format.md#STOR-208).
        // Queued, not awaited: a binder op waits its turn in line, and an open
        // made from inside a turn (a rename's own) would wait on itself.
        if (loaded.status === "valid" && typeof loaded.data.renamedFrom === "string") {
          const follow = scriptToFollow(loaded.data, play.dir);
          void followRenameRef.current(follow?.id ?? null, play.dir);
        }
      } catch (e) {
        done();
        // Opening changed the native root before reading/recovering metadata.
        // Return it to the Plays folder before the writer can select again.
        await openAny(base).catch(() => {});
        setError(raisedError(e, "E-PLAY-OPEN"));
      }
    },
    [teardownWorkspace, loadPlay, openAny, followCloud, untilDown],
  );

  const backToVault = useCallback(async () => {
    const base = vaultRootRef.current;
    if (!base) return;
    try {
      await openAny(base); // teardown inside flushes the open buffer first
    } catch (e) {
      setError(raisedError(e, "E-FOLDER-OPEN"));
    }
  }, [openAny]);

  // Scaffold a new play into the open vault and drop straight into it.
  /**
   * Why `path` cannot be the Plays folder, in a sentence, or null (docs/app/keeping-work/storage-and-file-format.md#STOR-D2).
   * `nesting` also refuses a folder inside the Plays folder already open, when
   * that folder holds plays — for a choice made with the panel, not for a
   * play's own folder named from Finder. Facts that cannot be read never block
   * the writer.
   */
  const refusalFor = useCallback(async (path: string, nesting: boolean) => {
    try {
      const facts = await vault.folderFacts(path);
      const open = vaultRootRef.current;
      return playsFolderRefusal(
        facts,
        nesting && open ? { path: open, plays: playsRef.current.length } : null,
      );
    } catch (caught) {
      swallowed(caught);
      return null;
    }
  }, []);

  /** Whether the app can list `path` without a grant from the panel first. */
  const canListFolder = useCallback(async (path: string): Promise<boolean> => {
    try {
      return (await vault.folderFacts(path)).listable;
    } catch (caught) {
      swallowed(caught);
      return true;
    }
  }, []);

  const createPlay = useCallback(
    async (
      title: string,
      script?: string,
      keep?: KeptFile,
      shape?: PlayShape,
    ): Promise<boolean> => {
      const base = vaultRootRef.current;
      if (!base) return false;
      let published: string | null = null;
      try {
        // A new play belongs in the Plays folder. With a play open the vault is
        // scoped to THAT play, and scaffolding there would put a play inside a
        // play (docs/app/keeping-work/storage-and-file-format.md#STOR-D2) — which is exactly where a file opened from Finder would
        // have landed. Come back out to the Plays folder first.
        if (playDirRef.current !== null && !(await openAny(base))) return false;
        /* A play started FROM a script (a .fountain the writer already has, or
           the sample) hands its text to the scaffolder, which stays the single
           place a play's shape is decided (play-shape.ts). */
        const { dir } = await scaffoldPlayInVault(
          title,
          new Date().toISOString(),
          script,
          // Settings › Formats: the format new plays start in (T3b).
          settingsStore.getSnapshot().defaultFormat ?? undefined,
          // Settings › General: the first status in the list, or none (docs/app/preferences-and-help/settings.md#SET-7).
          settingsStore.getSnapshot().playStatuses[0] ?? null,
          keep,
          shape,
        );
        published = dir;
        // The scaffold saves an import's original before its discovery signal.
        const refreshed = await discoverPlays();
        setPlays(refreshed);
        const created = refreshed.find((p) => samePath(p.dir, dir));
        if (!created) {
          setError(`“${dir}” was made, but it isn't showing on the Plays screen yet.`);
          return true;
        }
        await enterPlay(created);
        if (playDirRef.current !== dir) {
          setError(
            `“${dir}” was created in your Plays folder but could not be opened. Open it from the Plays screen; importing again would create another copy.`,
          );
          // Creation succeeded. Do not leave a retryable import after publication.
        }
        return true;
      } catch (e) {
        setError(
          published
            ? `“${published}” was created but could not be opened. Open it from your Plays folder rather than importing it again. ${String(e)}`
            : raisedError(e, "E-PLAY-CREATE"),
        );
        return published !== null;
      }
    },
    [enterPlay, openAny],
  );

  /**
   * Open one play of the Plays folder by its folder's name — the Finder route
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-D5) — with `script` (play-relative) in front when one was opened.
   */
  const openPlayByDir = useCallback(
    async (dirName: string, script: string | null, inFolder?: string): Promise<boolean> => {
      const base = vaultRootRef.current;
      if (!base) return false;
      // Asked for while another Plays folder was open, and run after a switch:
      // a play of the same name in this folder is a different play.
      if (inFolder !== undefined && !samePath(base, inFolder)) {
        setError(`“${dirName}” is in a folder that isn't your Plays folder now.`);
        return false;
      }
      const bringForward = () => {
        if (!script) return true;
        const item = findByPath(playRef.current?.data.binder ?? [], script);
        if (item?.type === "script") {
          selectItem(item);
          return true;
        }
        return false;
      };
      // Already the open play: bring the script forward, reopen nothing.
      if (playDirRef.current !== null && samePath(playDirRef.current, dirName)) {
        if (!bringForward()) void reconcileNowRef.current().then(bringForward);
        return true;
      }
      try {
        if (playDirRef.current !== null) await openAny(base);
        const found = (await discoverPlays()).find((p) => samePath(p.dir, dirName));
        if (!found) {
          setError(`“${dirName}” isn't in your Plays folder any more.`);
          return false;
        }
        await enterPlay(found, script);
        return true;
      } catch (e) {
        setError(raisedError(e, "E-PLAY-OPEN"));
        return false;
      }
    },
    [openAny, enterPlay, selectItem],
  );

  /**
   * Make `path` the Plays folder, for a play opened from somewhere else, or for
   * the folder the Plays screen points to below a Plays folder with no plays. By
   * path when the app can reach it; otherwise — under the App Sandbox a folder
   * is readable only once the writer has picked it — through the folder panel,
   * opened on that folder, so the grant is one click. Nothing is moved.
   */
  const adoptPlaysFolder = useCallback(
    async (path: string): Promise<boolean> => {
      // Refused the same way a panel choice is (docs/app/keeping-work/storage-and-file-format.md#STOR-D2), except for being
      // nested in the Plays folder already open: the writer named this play.
      const refusal = await refusalFor(path, false);
      if (refusal) {
        setError(refusal);
        return false;
      }
      // Under the App Sandbox a folder the writer has not picked cannot be
      // read, so the panel comes first — before anything open is closed, so a
      // Cancel leaves the writer exactly where they were.
      if (await canListFolder(path)) {
        try {
          await openAny(path);
          return true;
        } catch (caught) {
          swallowed(caught);
          /* readable a moment ago; the panel is the way in now */
        }
      }
      try {
        const picked = await vault.pickFolder(path);
        if (!picked) return false;
        const again = await refusalFor(picked, false);
        if (again) {
          setError(again);
          return false;
        }
        await openAny(picked);
        return true;
      } catch (e) {
        setError(raisedError(e, "E-FOLDER-OPEN"));
        return false;
      }
    },
    [openAny, refusalFor, canListFolder],
  );

  /**
   * The Plays screen's answer when the Plays folder looks chosen one level too
   * high (docs/app/keeping-work/storage-and-file-format.md#STOR-D12): `dir`, a folder inside it, becomes the Plays folder.
   * Refused and granted as a folder named from Finder is. Being inside the
   * Plays folder open now is never a reason to refuse it here; moving down into
   * that folder is the whole point.
   *
   * `from` is the Plays folder the question was asked about, as the screen
   * showed it. A second click that waited its turn behind the first finds
   * another folder open, and does nothing. Resolves to whether it opened.
   */
  const openFolderBelow = useCallback(
    async (from: string | null, dir: string): Promise<boolean> => {
      if (!from || vaultRootRef.current === null || !samePath(vaultRootRef.current, from)) {
        return false;
      }
      return adoptPlaysFolder(joinPath(from, dir));
    },
    [adoptPlaysFolder],
  );

  // Edit a play's dashboard metadata from the picker (status / logline).
  // Optimistic: patch the in-memory row immediately, then persist + re-scan.
  const updatePlay = useCallback(
    async (dir: string, patch: { status?: string; logline?: string }) => {
      const edits = rowEditsRef.current;
      const edit = { ...edits.get(dir), ...patch };
      edits.set(dir, edit);
      // Kept on the row until its write is done, unless a later change of
      // the same row has taken its place by then.
      const done = () => {
        if (edits.get(dir) === edit) edits.delete(dir);
      };
      setPlays((ps) => ps.map((p) => (p.dir === dir ? { ...p, ...patch } : p)));
      try {
        const file = plays.find((p) => p.dir === dir)?.file ?? playFileName(dir);
        const ok = await updatePlayMeta(dir, file, patch, new Date().toISOString());
        done();
        if (ok) {
          const found = await lookAtPlays();
          if (found) setPlays(found);
        } else setError("Couldn't save the change — the play changed on disk.");
      } catch (e) {
        done();
        setError(raisedError(e, "E-PLAY-SETTINGS"));
      }
    },
    [plays, lookAtPlays],
  );

  const openFolder = useCallback(async () => {
    try {
      // Where there is no folder picker (mobile — plugins-workspace#933), the
      // app's own Documents directory is the Plays folder: "On My iPad", the
      // one location that needs no grant. Branching on the capability rather
      // than the platform keeps this honest as the picker plugin lands — this
      // line stops being special the day canPickFolder turns true on mobile.
      const { canPickFolder, pickerShowsMessage } = await platform.capabilities();
      if (!canPickFolder) {
        await openAny(await vault.defaultRoot());
        return;
      }
      // A folder that cannot be the Plays folder brings the panel straight
      // back with the reason as its message (docs/app/keeping-work/storage-and-file-format.md#STOR-D2), until the writer
      // picks one that can, or cancels. Bounded, so a panel that stopped
      // asking could never spin. A picker with nowhere to show the reason
      // (iOS) is not brought back unexplained: the reason is said instead.
      let message: string | undefined;
      for (let attempt = 0; attempt < 8; attempt++) {
        const picked = await vault.pickFolder(undefined, message);
        if (!picked) return;
        const refusal = await refusalFor(picked, true);
        if (!refusal) {
          await openAny(picked);
          return;
        }
        message = refusal;
        if (!pickerShowsMessage) break;
      }
      if (message) setError(message);
    } catch (e) {
      setError(raisedError(e, "E-FOLDER-OPEN"));
    }
  }, [openAny, refusalFor]);

  /**
   * Put the plays in the app's own iCloud Drive container — the recommended
   * answer to the welcome screen's one question (docs/app/keeping-work/storage-and-file-format.md#STOR-D12).
   *
   * It needs no folder panel and no bookmark, because it is ours.
   */
  const openCloudFolder = useCallback(async () => {
    try {
      const root = await vault.cloudRoot();
      if (!root) {
        setError("iCloud Drive isn't available. Choose a folder instead.");
        return;
      }
      await openAny(root);
    } catch (e) {
      setError(raisedError(e, "E-FOLDER-OPEN"));
    }
  }, [openAny]);

  /**
   * Put the plays in Documents › Plays — the first answer to the Welcome
   * screen's question where there is no iCloud container
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-D12). Rust makes the
   * folder and grants it as a folder the writer chose.
   */
  const openDocumentsFolder = useCallback(async () => {
    try {
      await openAny(await vault.documentsRoot());
    } catch (e) {
      setError(raisedError(e, "E-FOLDER-OPEN"));
    }
  }, [openAny]);

  /**
   * Where the plays live, in one sentence (docs/app/keeping-work/storage-and-file-format.md#STOR-D11).
   *
   * The last clause is the one that must exist — a writer whose plays are on
   * this Mac alone should never find that out from a backup they didn't have.
   * Everything before it is a should, and detection beyond "is it in iCloud"
   * can follow real usage.
   */
  const wherePlaysLive = useMemo(
    () => (vaultRoot ? wherePlaysLiveSentence(playsProviders) : ""),
    [vaultRoot, playsProviders],
  );

  /**
   * What the Plays screen asks before it offers a first play (docs/app/keeping-work/storage-and-file-format.md#STOR-D12).
   * Null while the folders inside have not been looked into for THIS Plays
   * folder, which is also when the screen offers nothing.
   */
  const foldersBelow = vaultRoot && playsBelow?.root === vaultRoot ? playsBelow.folders : null;
  const playsFolderHint = useMemo(
    () => (foldersBelow && keptFolder !== vaultRoot ? hintFor(plays.length, foldersBelow) : null),
    [foldersBelow, keptFolder, vaultRoot, plays.length],
  );

  // On launch, reopen the last folder — a plays vault lands on the picker, a
  // standalone workspace opens directly. A stale/unreadable path makes
  // vault.open reject → we stay on the empty state. Runs once (the ref guard
  // also covers React.StrictMode's double-mount in dev).
  const bootstrappedRef = useRef(false);
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void (async () => {
      try {
        // reopenLastVault, not getLastVault: on iOS the durable thing is the
        // security-scoped bookmark, not the path, so re-granting access happens
        // inside this call (and a bookmark iOS renewed gets re-persisted there).
        const last = await settings.reopenLastVault();
        if (last) await line(() => openAny(last));
      } catch (caught) {
        swallowed(caught);
        /* last folder gone — remain on the empty overlay */
      } finally {
        // Files opened from Finder wait for this: where a play goes depends on
        // which Plays folder is open.
        setBooted(true);
      }
    })();
  }, [openAny]);

  const onEditorReady = useCallback((editor: Editor) => {
    editorRef.current = editor;
    setEditor(editor);
    // Keep a note of where the caret is, so reopening the play lands there
    // instead of on the title page. Held in a ref and written on a timer: this
    // fires on every arrow key, and localStorage is not for per-keystroke work.
    editor.on("selectionUpdate", () => {
      if (loadingRef.current) return; // the load's own selection, not the writer's
      const path = scriptPathRef.current;
      if (!path) return;
      const key =
        practiceRef.current && vaultRootRef.current === practiceRootRef.current && playIdRef.current
          ? `practice:${playIdRef.current}/${path}`
          : path;
      caretPendingRef.current = { path: key, pos: editor.state.selection.from };
      if (caretTimerRef.current !== null) return;
      caretTimerRef.current = window.setTimeout(() => {
        caretTimerRef.current = null;
        const pending = caretPendingRef.current;
        if (pending) rememberCaret(pending.path, pending.pos);
      }, CARET_SAVE_MS);
    });
  }, []);
  const onEditorChange = useCallback((doc: Doc) => {
    // Ignore the editor's initial mount update and edits with no script open.
    if (loadingRef.current || !sessionRef.current) return;
    docRef.current = doc;
    sessionRef.current.markDirty();
    setStatus("dirty");
    autosaveRef.current?.schedule();
    recoveryRef.current?.dirty();
  }, []);
  /* Said until the next word the writer types, or a save that did not land. */
  const [saveNote, setSaveNote] = useState(false);
  useEffect(() => {
    if (status === "dirty" || status === "conflict" || status === "unsaved") setSaveNote(false);
  }, [status]);
  const onSaveShortcut = useCallback(() => {
    // An explicit save also retries a refused write after its timer has fired.
    // The ordinary flush still owns conflict and read-only checks.
    autosaveRef.current?.cancel();
    flushRef.current();
    // The status answers the question a Save asks: it was saved, and Save is
    // never needed (docs/app/keeping-work/storage-and-file-format.md#STOR-201).
    setSaveNote(true);
  }, []);

  const reloadFromDisk = useCallback(async () => {
    const path = scriptPathRef.current;
    const session = sessionRef.current;
    const sid = activeScriptIdRef.current;
    const playId = playIdRef.current;
    if (!path || !session) return;
    // Two reloads for two quick changes from outside can finish out of order;
    // only the latest asked-for one may land, or the older read would win.
    const seq = ++reloadSeqRef.current;
    const stillOpen = () => sessionRef.current === session && seq === reloadSeqRef.current;
    /*
     * The buffer is about to be replaced by the on-disk state; preserve ours as
     * a version first (dedup makes this free when nothing was unsaved).
     *
     * The reason distinguishes the two cases, and the ring's pruning depends on
     * it: a reload of a CLEAN buffer risks nothing, so `pre-reload` is prunable.
     * A reload the writer chose at a banner is giving up unsaved words, and
     * `pre-reload-at-banner` is pinned forever (docs/app/keeping-work/storage-and-file-format.md#STOR-D10).
     */
    const atBanner = gateRef.current;
    const reason = atBanner ? "pre-reload-at-banner" : "pre-reload";
    let edits = session.editCount;
    let kept = await snapshotBuffer(reason);
    let fresh: { content: string; hash: string };
    try {
      fresh = await vault.read(path);
    } catch (e) {
      if (stillOpen()) setError(raisedError(e, "E-VAULT-READ"));
      return;
    }
    if (!stillOpen()) return;
    if (session.editCount !== edits) {
      if (!atBanner) {
        // Typed while the file was being read. Those are unsaved edits now, and
        // a change from outside never reloads over unsaved edits (docs/app/keeping-work/storage-and-file-format.md#STOR-104).
        const decision = session.onExternalChange(fresh.hash);
        if (decision.kind === "dirty-gate") {
          setGate(true);
          setStatus("conflict");
        }
        return;
      }
      // The writer chose the other version at the banner; what they typed
      // since goes into Versions with the rest. Still typing: leave it all be.
      edits = session.editCount;
      kept = await snapshotBuffer(reason);
      if (!stillOpen() || session.editCount !== edits) return;
    }
    const unsaved = session.dirty;
    if (unsaved && kept === null && sid) {
      // Not in Version History. Retire this recovery owner after keeping these words;
      // continued typing gets a new file and cannot overwrite the only copy.
      const recovered = (await recoveryRef.current?.writeNow()) === true;
      if (!stillOpen() || session.editCount !== edits) return;
      if (!recovered) {
        // Kept nowhere: the buffer is the only copy, and it stays rather than being
        // replaced by the file on disk. The banner stays with it.
        setError(
          "The unsaved words couldn't be kept in Version History or as a recovery copy, so they stay in the editor. Copy anything you need, then choose again.",
        );
        return;
      }
      recoveryRef.current?.keepAndContinue();
    }
    applyLoaded(path, fresh.content);
    session.confirmReloaded(fresh.hash);
    // The buffer is the file now, and what it held is the version above.
    if (sid && playId && (kept !== null || !unsaved)) {
      void recoveryRef.current?.saved({ playId, scriptId: sid });
    }
    autosaveRef.current?.cancel();
    setGate(false);
    setStatus("saved");
    if (docRef.current) await refreshCards(docRef.current); // re-reconcile cards
  }, [applyLoaded, refreshCards, snapshotBuffer]);

  reloadFromDiskRef.current = reloadFromDisk;

  const loadTheirs = useCallback(() => {
    void reloadFromDisk();
  }, [reloadFromDisk]);

  const keepMine = useCallback(async () => {
    const session = sessionRef.current;
    const path = scriptPathRef.current;
    const playId = playIdRef.current;
    const sid = activeScriptIdRef.current;
    if (!session || !path || !docRef.current) return;
    const stillOpen = () => sessionRef.current === session;
    try {
      /*
       * Pin a version of THEIRS before ours replaces it (docs/app/keeping-work/storage-and-file-format.md#STOR-105).
       *
       * The bytes come from disk, not the session — theirs is what is on disk,
       * and it is about to stop being. The pre-1.0 code copied it to a conflict
       * sibling beside the play; a pinned version keeps the same guarantee
       * somewhere the writer can actually use, and leaves the folder theirs.
       */
      if (!playId || !sid) return;
      let expected: string;
      let theirs: { content: string; hash: string } | null = null;
      try {
        theirs = await vault.read(path);
      } catch (caught) {
        swallowed(caught);
        // Gone, or there and unreadable here — bytes that are not text, or a
        // download that has not finished. Only gone is safe to write over: the
        // folder listing counts a file whose bytes are still in iCloud.
        if (await isListed(path)) {
          setError(
            "The other version can't be read here, so it was left in place. Your words are still in this window.",
          );
          return;
        }
      }
      if (theirs) {
        try {
          const pinned = await versions.snapshot(playId, sid, "pre-keep", theirs.content);
          setPreserved((p) => [...p, pinned]);
        } catch (caught) {
          swallowed(caught);
          // Ours would replace the only copy of theirs. Both stay as they are.
          setError(
            "The other version couldn't be kept in Version History, so nothing was replaced.",
          );
          return;
        }
        // Replace exactly what was just kept. If the file changes again
        // first, the write below collides rather than losing that too.
        expected = theirs.hash;
      } else {
        // Nothing there: write only where nothing still is.
        expected = NO_FILE_YET;
      }
      if (!stillOpen() || !docRef.current) return;
      // Taken now, not before the awaits above: words typed while theirs was
      // being kept belong in what replaces it.
      const content = serialize({ frontMatter: frontMatterRef.current, doc: docRef.current });
      const carried = session.editCount;
      const outcome = await scriptWrites(async () => {
        const out = await vault.write(path, content, expected);
        if (out.status === "ok") session.confirmPromoted(out.hash, carried);
        return out;
      });
      if (outcome.status === "ok") {
        if (!session.dirty && playId && sid) {
          void recoveryRef.current?.saved({ playId, scriptId: sid });
        }
        saveLanded(`script:${sid}`);
        if (!stillOpen()) return;
        setGate(false);
        if (session.dirty) {
          setStatus("dirty");
          autosaveRef.current?.schedule();
        } else setStatus("saved");
      } else {
        // It changed again after theirs was kept. The banner stays up, and is
        // about that newest version now.
        session.onExternalChange(outcome.hash);
        if (stillOpen()) setStatus("conflict");
      }
    } catch (e) {
      setError(changeRefused(e, "script", path));
    }
  }, [saveLanded, changeRefused]);

  // --- corkboard / outliner ---
  const setCard = useCallback(async (sceneId: string, partial: Partial<Card>) => {
    const base = playRef.current;
    const playPath = playPathRef.current;
    const scriptId = activeScriptIdRef.current;
    const playId = playIdRef.current;
    if (!base || !playPath || !scriptId) return;
    try {
      /*
       * Card metadata lives in the play file and never touches the `.fountain`
       * (docs/app/keeping-work/storage-and-file-format.md#STOR-D6: Fountain has nowhere to put a colour). The patch is
       * re-applied to whatever base wins, so an outside card edit landing
       * mid-write merges instead of colliding.
       */
      const committed = await commitPlay(
        playPath,
        base,
        (prior) => {
          const from = prior ?? base.data;
          const data = scriptDataFor(from, scriptId);
          return withScriptData(from, scriptId, {
            ...data,
            scenes: data.scenes.map((s) =>
              s.id === sceneId ? { ...s, card: { ...s.card, ...partial } } : s,
            ),
          });
        },
        new Date().toISOString(),
      );
      // Landed after the writer left the play, or the script: the record is
      // written, and nothing here belongs on screen any more.
      if (playIdRef.current !== playId) return;
      if (committed.status === "ok") {
        takeWrittenRef.current(base, committed);
        // Re-derive the view models: the stored records changed, and act,
        // heading and synopsis come from the doc, not the file.
        const doc = docRef.current;
        if (doc && activeScriptIdRef.current === scriptId) {
          setCards(reconcileCards({ doc, prior: scriptDataFor(committed.data, scriptId) }).cards);
        }
      } else setError("This play changed on disk — reopen it to see the change.");
    } catch (e) {
      setError(raisedError(e, "E-SAVE"));
    }
  }, []);

  /**
   * Put a script typed on meanwhile onto the page, replacing only what differs
   * from the page, so the caret stays where the writer is typing (a scene moved
   * elsewhere in the play leaves it alone). A transaction, not a load: it is an
   * edit, and autosave saves it.
   */
  const rebaseEditor = useCallback((doc: Doc) => {
    const ed = editorRef.current;
    if (!ed) return;
    // A comment's range is named on the page and not in the script. Named here
    // as the page names it, a range nothing changed is no difference.
    const ranges = liveRangeIds(ed.getJSON() as Doc);
    const next = ed.schema.nodeFromJSON(toEditorDoc(ensureNonEmpty(doc), ranges));
    const cur = ed.state.doc;
    const start = cur.content.findDiffStart(next.content);
    if (start === null || start === undefined) return;
    const end = cur.content.findDiffEnd(next.content);
    if (!end) return;
    let { a, b } = end;
    const overlap = start - Math.min(a, b);
    if (overlap > 0) {
      a += overlap;
      b += overlap;
    }
    const tr = ed.state.tr.replace(start, a, next.slice(start, b));
    tr.setMeta("addToHistory", false);
    ed.view.dispatch(tr);
  }, []);

  /**
   * Write a change the board or Versions made to the open script — a card
   * moved, a synopsis set, a scene added, a whole script put back — and show it
   * once it has landed, so a refused write changes nothing.
   *
   * The writer can type while it is out, and those words are not in what
   * landed. The change used to be loaded over them when it landed, and they
   * were gone, while an autosave queued behind it wrote the page from before the
   * change over the change. Now:
   * - `redo` makes the same change on the page as it stands, and the page
   *   takes only the difference, so autosave saves the typing on top of the
   *   change. `redo` returns null when the page's scenes are no longer the ones
   *   the change named: the typing stays, the change is not made, the writer
   *   is told.
   * - Without `redo` (a whole script put back), the page is kept in Version History
   *   first, then replaced.
   */
  const writeScriptDoc = useCallback(
    async (newDoc: Doc, redo?: (page: Doc) => Doc | null): Promise<string | null> => {
      const path = scriptPathRef.current;
      const session = sessionRef.current;
      const sid = activeScriptIdRef.current;
      const playId = playIdRef.current;
      // No session means no script is open, and a write without one would go
      // out unguarded.
      if (!path || !session) return null;
      const content = serialize({ frontMatter: frontMatterRef.current, doc: newDoc });
      // Same in-flight bracket as the autosave flush: a board move or an
      // applied restore is still OUR write, and its echo must not gate. The
      // edit count says whether anything was typed while it was out.
      const carried = session.beginWrite();
      // The page is brought up to date inside this turn of the line: a save
      // queued behind it must not go out while the page still lacks the change.
      return scriptWrites(async () => {
        let out;
        try {
          out = await vault.write(path, content, session.expectedForWrite);
        } catch (e) {
          session.abortWrite();
          throw e;
        }
        session.onSaved(out, carried);
        if (out.status === "ok") {
          if (!session.dirty && sid && playId)
            void recoveryRef.current?.saved({ playId, scriptId: sid });
          // It carried the buffer's words, so a refused autosave has landed too.
          if (writeFailedRef.current === session) writeFailedRef.current = null;
          saveLanded(`script:${sid ?? path}`);
        }
        // The writer moved to another script while this was out. What landed is
        // this script's; nothing after this may touch the editor, which is
        // showing the other one now.
        if (sessionRef.current !== session) return null;
        // Decide anything the watcher sent mid-write: echoes of this write
        // resolve as "unchanged", a real external edit still surfaces.
        const deferred = session.drainDeferred();
        if (deferred?.kind === "dirty-gate" || deferred?.kind === "reload") {
          setGate(true);
          setStatus("conflict");
        }
        if (out.status !== "ok") {
          setError("The script changed on disk — reload before editing the board.");
          return null;
        }
        if (session.editCount === carried) {
          loadDocIntoEditor(newDoc); // keep the editor in sync, without marking dirty
          return out.hash;
        }
        // Typed while the change was out: those words are on the page only.
        const page = docRef.current;
        if (redo) {
          const rebased = page ? redo(page) : null;
          if (!rebased) {
            // The page keeps the typing; saving it undoes the change on disk.
            setError(
              "The scenes changed while that change was being saved, so it wasn't made. Make it again.",
            );
            autosaveRef.current?.schedule();
            return null;
          }
          rebaseEditor(rebased);
          return out.hash;
        }
        // A whole script put back over words typed meanwhile: they are kept in
        // Versions before the page is replaced, and kept again if more arrive
        // while that is being done.
        let pinned: string | null = null;
        for (let tries = 0; tries < 5; tries++) {
          const edits = session.editCount;
          pinned = await snapshotBufferRef.current("collision");
          if (sessionRef.current !== session) return null;
          if (!pinned || session.editCount === edits) break;
          const kept = pinned;
          setPreserved((p) => [...p, kept]);
          pinned = null;
        }
        if (!pinned) {
          setError(
            "What was typed while the script was being replaced couldn't be kept in Version History, so it stays on the page.",
          );
          autosaveRef.current?.schedule();
          return null;
        }
        const kept = pinned;
        setPreserved((p) => [...p, kept]);
        loadDocIntoEditor(newDoc);
        // The page is what landed now; with a choice up, the choice decides.
        if (session.canAutosave) session.confirmReloaded(out.hash);
        setStatus(session.dirty ? "dirty" : "saved");
        return out.hash;
      });
    },
    [loadDocIntoEditor, saveLanded, rebaseEditor],
  );

  const reorderScene = useCallback(
    async (from: number, to: number) => {
      const doc = docRef.current;
      const base = playRef.current;
      const playPath = playPathRef.current;
      const scriptId = activeScriptIdRef.current;
      const playId = playIdRef.current;
      if (!doc || !base || !playPath || !scriptId) return;
      const newDoc = moveSceneInDoc(doc, from, to);
      if (newDoc === doc) return;
      const scriptPath = scriptPathRef.current;
      let scriptMoved = false;
      try {
        const redo = (page: Doc) =>
          sameSceneOutline(doc, page) ? moveSceneInDoc(page, from, to) : null;
        if ((await writeScriptDoc(newDoc, redo)) === null) return;
        scriptMoved = true;
        // App-driven move: carry cards + refresh anchors directly, so the next
        // load-reconcile is a no-op rather than having to infer the move.
        const moved = reorderSceneCards(cardsRef.current, from, to, newDoc);
        setCards(moved);
        const committed = await commitPlay(
          playPath,
          base,
          (prior) => {
            const from_ = prior ?? base.data;
            const data = scriptDataFor(from_, scriptId);
            return withScriptData(from_, scriptId, {
              ...data,
              scenes: moved.map(toRecord),
            });
          },
          new Date().toISOString(),
        );
        if (committed.status === "ok" && playIdRef.current === playId) {
          takeWritten(base, committed);
        }
        // Words typed while the move was out are on the page, not yet on disk.
        if (activeScriptIdRef.current === scriptId)
          setStatus(sessionRef.current?.dirty ? "dirty" : "saved");
      } catch (e) {
        // Refused before the script moved: nothing changed, in the writer's words.
        setError(scriptMoved ? raisedError(e, "E-BINDER") : changeRefused(e, "script", scriptPath));
      }
    },
    [writeScriptDoc, changeRefused, takeWritten],
  );

  const editSynopsis = useCallback(
    async (ordinal: number, text: string) => {
      const doc = docRef.current;
      if (!doc) return;
      const newDoc = setSceneSynopsis(doc, ordinal, text);
      const scriptPath = scriptPathRef.current;
      try {
        const redo = (page: Doc) =>
          sameSceneOutline(doc, page) ? setSceneSynopsis(page, ordinal, text) : null;
        const fountainHash = await writeScriptDoc(newDoc, redo);
        if (fountainHash === null) return;
        // The page, which may hold words typed while the change was out.
        await refreshCards(docRef.current ?? newDoc);
        setStatus(sessionRef.current?.dirty ? "dirty" : "saved");
      } catch (e) {
        setError(changeRefused(e, "script", scriptPath));
      }
    },
    [writeScriptDoc, refreshCards, changeRefused],
  );

  /**
   * Add a scene from the board. It goes through `writeScriptDoc` and then the
   * ordinary card refresh, exactly like a synopsis edit — the card that
   * appears is reconciled from the script, not invented beside it, so the board
   * stays a lens on the file even when the gesture started on the board.
   */
  const addScene = useCallback(
    async (title?: string) => {
      const doc = docRef.current;
      if (!doc) return;
      const newDoc = addSceneToDoc(doc, title);
      const scriptPath = scriptPathRef.current;
      try {
        const fountainHash = await writeScriptDoc(newDoc, (page) => addSceneToDoc(page, title));
        if (fountainHash === null) return;
        await refreshCards(docRef.current ?? newDoc);
        setStatus(sessionRef.current?.dirty ? "dirty" : "saved");
      } catch (e) {
        setError(changeRefused(e, "script", scriptPath));
      }
    },
    [writeScriptDoc, refreshCards, changeRefused],
  );

  // --- binder ops (unit G) ---
  /** A binder op, run now. Only from inside the line — everything else calls `runBinderOp`. */
  const binderOpNow = useCallback(
    async (
      fn: (ctx: BinderContext) => Promise<ApplyResult>,
      affects: { id: string; deletes?: boolean } | null = null,
    ): Promise<ApplyResult | undefined> => {
      const base = playRef.current;
      const playPath = playPathRef.current;
      if (!base || !playPath || readOnlyRef.current) return undefined;
      // An op on the open script, or on a folder it is in, moves or removes the
      // file its buffer writes to. Pending words land first — awaited, because a
      // write that lands after a rename recreates the old name with the new
      // words. A delete takes the buffer with it, so words that cannot land go
      // into Versions first, and without that nothing is deleted.
      const openId = activeScriptIdRef.current;
      if (affects && openId && holdsItem(base.data.binder, affects.id, openId)) {
        if (affects.deletes) {
          const settled = await settleOpenScript();
          if (!settled.safe) {
            setError(
              settled.why === "still-changing"
                ? `“${settled.title}” was still changing, so nothing was moved to ${theTrash()}.`
                : `“${settled.title}” couldn't be saved or kept in Version History, so nothing was moved to ${theTrash()}.`,
            );
            return undefined;
          }
          if (settled.message) setError(settled.message);
        } else {
          await landOpenScript();
          if (sessionRef.current?.canAutosave) autosaveRef.current?.schedule();
        }
      }
      const ctx: BinderContext = { playPath, play: base.data, hash: base.hash };
      // Any open document about to be renamed or relocated must finish writing
      // FIRST. Its buffer is keyed by a path; a write still in flight when the
      // rename lands would arrive at a path that no longer exists, and would be
      // refused — costing the writer a banner over a rename they just made.
      await flushAllMaterials();

      const res = await fn(ctx);
      if (res.ok) {
        takeWritten(base, { data: res.play, hash: res.hash, over: res.over }, true);

        /**
         * Follow every OPEN MATERIAL to wherever the op put it.
         *
         * This used to be done for the script alone, and the omission was
         * quietly destructive: a material's buffer remembers the path it was
         * read from, so renaming or re-filing a sheet that was open in a pane
         * left the buffer pointing at a path that no longer existed. The next
         * autosave then RECREATED the old filename with the new text — the
         * writer ended up with a ghost file under the old name and a file
         * under the new name that never received a single edit they made after
         * the rename. Re-pointing the buffer (and the item behind the page
         * header, so its title is the file's real name) is the whole fix.
         */
        materials.applyBinder(res.play.binder, true);

        // If the open script moved/renamed, follow its new path + title.
        const openId = activeScriptIdRef.current;
        if (openId) {
          const moved = findById(res.play.binder, openId);
          if (moved) setScriptTitle(titleOf(moved));
          if (moved?.path) {
            const newVaultPath = moved.path;
            if (newVaultPath !== scriptPathRef.current && sessionRef.current) {
              // The same session follows the file: a rename changes no bytes, so
              // its hash still holds — and so do its unsaved edits, which a
              // fresh session used to mark clean.
              scriptPathRef.current = newVaultPath;
              setScriptPathState(newVaultPath);
              recoveryRef.current?.moved(newVaultPath);
            }
          } else if (!moved) {
            // open script was deleted — reset the editor + board surfaces
            recoveryRef.current?.detach();
            setRecoveryOffer(null);
            scriptPathRef.current = null;
            setScriptPathState(null);
            activeScriptIdRef.current = null;
            setOpenScriptKey(null);
            sessionRef.current = null;
            loadDocIntoEditor({ type: "doc", content: [] });
            setCards([]);
            setScriptTitle("");
            setStatus("idle");
          }
        }
      } else if (res.blocked) {
        readOnlyRef.current = true;
        setReadOnly(true);
        autosaveRef.current?.cancel();
        setError(
          res.message
            ? raisedError(res.message, "E-BINDER")
            : "A file move needs recovery. Reopen the play before writing.",
        );
      } else if (res.reason === "collision") {
        setError("This play changed on disk — reopen it to continue.");
      } else
        setError(res.message ? raisedError(res.message, "E-BINDER") : "binder operation failed");
      return res;
    },
    [
      loadDocIntoEditor,
      flushAllMaterials,
      landOpenScript,
      settleOpenScript,
      unsavedTextsOf,
      materials.applyBinder,
      takeWritten,
    ],
  );

  /**
   * A binder op, in the same line as opening a play or a Plays folder. It can
   * wait on a slow write before it moves anything, and leaving the play used to
   * go ahead meanwhile: the op then ran its play-relative paths against the
   * Plays folder, and wrote a play file at its root. In line, leaving waits for
   * the op; and an op asked for in one play is done in that play or not at all.
   */
  const runBinderOp = useCallback(
    (
      fn: (ctx: BinderContext) => Promise<ApplyResult>,
      affects: { id: string; deletes?: boolean } | null = null,
    ): Promise<ApplyResult | undefined> => {
      const playId = playIdRef.current;
      return line(() =>
        playId !== null && playIdRef.current === playId
          ? binderOpNow(fn, affects)
          : Promise.resolve(undefined),
      );
    },
    [binderOpNow, line],
  );

  const reorder = useCallback(
    (id: string, toIndex: number) => void runBinderOp((c) => reorderItem(c, id, toIndex)),
    [runBinderOp],
  );
  /**
   * Make the binder agree with the folder (docs/app/keeping-work/storage-and-file-format.md#STOR-D8).
   *
   * **The binder is the folder.** A file that arrived while the app was closed
   * — another tool's, another device's, the writer's own in Finder — is filed
   * at the end of the folder it sits in, and a directory that appeared becomes
   * a binder folder. Nothing is moved, renamed, or rewritten: the file stays
   * exactly where whoever made it put it.
   *
   * Removals are asymmetric on purpose. A script whose file is gone KEEPS its
   * row — it carries cards and a version ring, and a script vanishing is
   * exactly when the app should speak up rather than tidy up. A document or
   * reference whose file is gone loses its row, and the removal is listed under
   * Changes so the writer can see it happened.
   *
   * Guarded against re-entry because the commit itself changes `binder`, which
   * is what triggers the caller.
   */
  const reconcileRunRef = useRef<Promise<void> | null>(null);
  const reconcileAgainRef = useRef(false);
  const reconcilePass = useCallback(async () => {
    if (!playRef.current || readOnlyRef.current) return;
    try {
      const before = playRef.current.data.binder;
      const planned = await reconcileBinder(before);
      setMissingItems(planned.missing);
      if (
        planned.added.length === 0 &&
        planned.removed.length === 0 &&
        planned.updated.length === 0
      )
        return;

      let filed: string[] = [];
      const res = await runBinderOp(async (ctx) => {
        /*
         * The plan was made against the binder as the walk began. A binder op
         * that landed while the disk was walked — the outline note being made,
         * a sheet renamed — is not in it, and committing it would undo that op:
         * the new note came back as a newly found file with another id, the
         * scratchpad took that for a different note, read it over the page and
         * lost what had been typed since. Walked again, from the binder as it
         * is, in this turn, where nothing else can land.
         */
        let plan = planned;
        if (ctx.play.binder !== before) {
          plan = await reconcileBinder(ctx.play.binder);
          setMissingItems(plan.missing);
          if (plan.added.length === 0 && plan.removed.length === 0 && plan.updated.length === 0) {
            return { ok: true, play: ctx.play, hash: ctx.hash, over: ctx.hash };
          }
        }
        filed = plan.added;
        return commitBinder(ctx, plan.binder);
      });
      // A stale hash means the play file moved under us; the next pass rebuilds
      // the plan on top of what is really there.
      if (!res?.ok) return;
      if (filed.length) {
        setNewlyFiled((prev) => new Set([...prev, ...filed]));
      }
    } catch (caught) {
      swallowed(caught);
      /* the next pass tries again; the binder keeps what it had (docs/app/keeping-work/storage-and-file-format.md#STOR-107) */
    }
  }, [runBinderOp]);
  /**
   * One walk at a time. Asked for while one is running, it runs once more
   * after it — a file that landed after the walk began is not missed — and the
   * promise resolves when that is done, so "file it, then bring it forward"
   * waits for the filing instead of finding nothing.
   */
  const reconcileNow = useCallback((): Promise<void> => {
    if (reconcileRunRef.current) {
      reconcileAgainRef.current = true;
      return reconcileRunRef.current;
    }
    const run = (async () => {
      try {
        do {
          reconcileAgainRef.current = false;
          await reconcilePass();
        } while (reconcileAgainRef.current);
      } finally {
        reconcileRunRef.current = null;
      }
    })();
    reconcileRunRef.current = run;
    return run;
  }, [reconcilePass]);
  reconcileNowRef.current = reconcileNow;

  ledgerRef.current = ledger;

  const acknowledgeFiled = useCallback(() => setNewlyFiled(new Set()), []);

  /** The ledger's entries for these ids, oldest first. */
  const entriesOf = useCallback(
    (ids: readonly string[]) =>
      ids
        .map((id) => ledgerRef.current.find((e) => e.id === id))
        .filter((e): e is LedgerEntry => !!e)
        .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts) || a.id.localeCompare(b.id)),
    [],
  );

  /**
   * What a run of changes to one file did: the text before the first, and the
   * text the last left (bursts.ts) — the change as itself, not all that came
   * to the file since it.
   */
  const changeDiff = useCallback(
    async (ids: readonly string[]): Promise<{ before: string; after: string } | null> => {
      const entries = entriesOf(ids);
      const changes = changesRef.current;
      const gen = workspaceGenRef.current;
      const last = entries[entries.length - 1];
      if (!last || !changes) return null;
      const all = ledgerRef.current
        .filter((e) => samePath(e.path, last.path))
        .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts) || a.id.localeCompare(b.id));
      const next = all[all.findIndex((e) => e.id === last.id) + 1] ?? null;
      const read = await burstTexts(
        entries,
        { before: changes.readBefore, after: changes.readAfter },
        next,
        async () => {
          try {
            return (await vault.read(last.path)).content;
          } catch (caught) {
            swallowed(caught);
            return null;
          }
        },
      );
      return gen === workspaceGenRef.current ? read : null;
    },
    [entriesOf],
  );

  /** The file still reads as the last of these changes left it. */
  const canRevert = useCallback(
    async (ids: readonly string[]): Promise<boolean> => {
      const entries = entriesOf(ids);
      const last = entries[entries.length - 1];
      if (!last || !entries.every((e) => e.revertable && e.status !== "reverted")) return false;
      try {
        return (await vault.read(last.path)).hash === last.afterHash;
      } catch (caught) {
        swallowed(caught);
        return false;
      }
    },
    [entriesOf],
  );

  /**
   * One provider conflict copy, beside the file it is a copy of (docs/app/keeping-work/storage-and-file-format.md#STOR-D11).
   * Null when either cannot be read.
   */
  const loadOther = useCallback(
    async (path: string): Promise<{ theirs: string; ours: string } | null> => {
      const original = conflictOriginal(path.slice(path.lastIndexOf("/") + 1));
      if (!original) return null;
      const dir = path.slice(0, path.lastIndexOf("/") + 1);
      try {
        const theirs = (await vault.read(path)).content;
        const ours = (await vault.read(dir + original)).content;
        return { theirs, ours };
      } catch (caught) {
        swallowed(caught);
        return null;
      }
    },
    [],
  );

  /**
   * Promote a conflict copy over the file it is a copy of, then trash the copy.
   *
   * Through the ordinary guarded writers: the replaced text becomes a pinned
   * version first, so choosing this is as reversible as everything else.
   */
  const keepOther = useCallback(
    async (path: string): Promise<boolean> => {
      const original = conflictOriginal(path.slice(path.lastIndexOf("/") + 1));
      if (!original) return false;
      const dir = path.slice(0, path.lastIndexOf("/") + 1);
      const target = dir + original;
      try {
        const theirs = (await vault.read(path)).content;
        if (target === scriptPathRef.current) {
          // The open script: same path a restore takes, so the buffer, the
          // cards and the version ring all stay consistent.
          if (!(await applyScriptTextRef.current(theirs))) return false;
        } else {
          const current = await vault.read(target);
          const playId = playIdRef.current;
          // Kept under the file's own row — it used to go into the open
          // script's Versions, or nowhere — and without that nothing is replaced.
          const owner = findByPath(playRef.current?.data.binder ?? [], target);
          try {
            if (!playId || !owner) throw new Error("no row");
            const pinned = await versions.snapshot(
              playId,
              owner.id,
              "pre-keep",
              current.content,
              target.endsWith(".fountain") ? "fountain" : "md",
            );
            setPreserved((p) => [...p, pinned]);
          } catch (caught) {
            swallowed(caught);
            setError(
              "The version there now couldn't be kept in Version History, so nothing was replaced.",
            );
            return false;
          }
          const out = await vault.write(target, theirs, current.hash);
          if (out.status !== "ok") {
            setError("That file changed again just now — try once more.");
            return false;
          }
          adoptMaterialWrite(target, theirs, out.hash);
        }
        await vault.trash(path);
        setConflictCopies((c) => c.filter((p) => p !== path));
        setNotice(`Kept that version of ${original}.`);
        return true;
      } catch (e) {
        setError(changeRefused(e, "document", target));
        return false;
      }
    },
    [adoptMaterialWrite, changeRefused],
  );

  /** Move a conflict copy to the OS trash — recoverable, and the writer's call. */
  const trashOther = useCallback(async (path: string): Promise<boolean> => {
    try {
      await vault.trash(path);
      setConflictCopies((c) => c.filter((p) => p !== path));
      return true;
    } catch (e) {
      setError(raisedError(e, "E-BINDER"));
      return false;
    }
  }, []);

  /**
   * Mark changes, in the ledger and in the list at once: the list does not
   * wait for the write, and the badge goes as the writer looks.
   */
  const markChanges = useCallback((ids: readonly string[], status: "kept") => {
    const changes = changesRef.current;
    if (!changes || !ids.length) return;
    const wanted = new Set(ids);
    setLedger((prev) => {
      let moved = false;
      const next = prev.map((e) => {
        if (!wanted.has(e.id)) return e;
        const marked = markEntry(e, status);
        if (marked !== e) moved = true;
        return marked;
      });
      return moved ? next : prev;
    });
    void changes.markEntries(ids, status);
  }, []);

  /** Seen: a change stays in the play and in the list, and stops asking for attention. */
  const markSeen = useCallback(
    (ids: readonly string[]) => {
      const unseen = ids.filter(
        (id) => ledgerRef.current.find((e) => e.id === id)?.status === "pending",
      );
      markChanges(unseen, "kept");
    },
    [markChanges],
  );

  const trackedRef = useRef(tracked);
  trackedRef.current = tracked;
  /**
   * Draw the newest changes on the script, or put them away. Drawn is seen
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-183): put away, the
   * script stops offering them, and Changes' Show in Script draws them again.
   */
  const setShowTracked = useCallback(
    (on: boolean) => {
      setShowTrackedState(on);
      if (on) markChanges(trackedRef.current?.ids ?? [], "kept");
    },
    [markChanges],
  );

  /**
   * Put a change back.
   *
   * Routes through the app's own guarded writers — never a raw write — so the
   * version ring, the card reconcile and the conflict floor all
   * stay intact for an undo exactly as they do for an edit. The pre-change
   * bytes become the new baseline, so reverting does not itself register as a
   * change to review.
   */
  const revertChange = useCallback(
    (ids: readonly string[]): Promise<boolean> => {
      const changes = changesRef.current;
      const gen = workspaceGenRef.current;
      const run = entriesOf(ids);
      // What the first found, against what the last left.
      const first = run[0];
      const entry = run[run.length - 1];
      if (!first || !entry || !changes) return Promise.resolve(false);
      // Navigation waits for this operation, and material saves cannot race its
      // pin-and-write interval. Both the store and the selected entry are ours.
      return line(() =>
        materialWrites(async () => {
          if (gen !== workspaceGenRef.current) return false;
          const owner = findByPath(playRef.current?.data.binder ?? [], entry.path);
          if (!owner) return false;
          const before = await changes.readBefore(first.id);
          if (before === null) return false;
          const session = owner.id === activeScriptIdRef.current ? sessionRef.current : null;
          const stillReviewed = () =>
            gen === workspaceGenRef.current &&
            (session
              ? sessionRef.current === session && !session.dirty
              : unsavedTextsOf(owner.id).length === 0) &&
            (owner.id !== outline.record()?.id || !outline.hasUnsaved());
          try {
            const result = await revertReviewedFile({
              afterHash: entry.afterHash,
              before,
              read: () => vault.read(owner.path),
              pin: async (content) => {
                const pinned = await versions.snapshot(
                  changes.playId,
                  owner.id,
                  "pre-keep",
                  content,
                  owner.type === "script" ? "fountain" : "md",
                );
                setPreserved((p) => [...p, pinned]);
              },
              stillReviewed,
              write: async (content, expected) => {
                if (session) {
                  if (session.expectedForWrite !== expected) return false;
                  return applyScriptTextRef.current(content);
                }
                const out = await vault.write(owner.path, content, expected);
                if (out.status !== "ok") return false;
                adoptMaterialWrite(owner.path, content, out.hash);
                return true;
              },
            });
            if (result !== "saved") {
              setError(
                result === "unpreserved"
                  ? "The version there now couldn't be kept in Version History, so nothing was replaced."
                  : "That file changed since this entry was recorded. Review its latest words before putting it back.",
              );
              return false;
            }
          } catch (e) {
            setError(changeRefused(e, "document", entry.path));
            return false;
          }
          await changes.writeBaseline(entry.path, before);
          const reverted = new Set(run.map((e) => e.id));
          await changes.markEntries([...reverted], "reverted");
          if (gen === workspaceGenRef.current) {
            setLedger((prev) =>
              prev.map((e) => (reverted.has(e.id) ? { ...e, status: "reverted" } : e)),
            );
          }
          return true;
        }),
      );
    },
    [line, materialWrites, unsavedTextsOf, adoptMaterialWrite, changeRefused, entriesOf],
  );

  const renameTo = useCallback(
    (id: string, title: string) => void runBinderOp((c) => renameItem(c, id, title), { id }),
    [runBinderOp],
  );
  followRenameRef.current = async (id: string | null, name: string) => {
    await runBinderOp((c) => followPlayRename(c, id, name), id ? { id } : null);
  };
  const moveTo = useCallback(
    (id: string, parentId: string | null, atIndex: number) =>
      void runBinderOp((c) => moveItem(c, id, parentId, atIndex), { id }),
    [runBinderOp],
  );
  const createFolder = useCallback(
    (parentId: string | null, title: string, atIndex?: number) => {
      void (async () => {
        const res = await runBinderOp((c) => newFolder(c, parentId, title, atIndex));
        if (res?.ok && res.createdId) setJustCreated({ id: res.createdId, name: true });
      })();
    },
    [runBinderOp],
  );
  /**
   * Make a material and OPEN it. Creating a note and being left looking at the
   * binder was the step that made "new note" feel like filing rather than
   * writing — the file existed and the cursor was nowhere near it. A document,
   * or a sheet the Cast names, is written in at once; a character made in the
   * binder is named there first (`name`).
   */
  const createMaterial = useCallback(
    (
      parentId: string | null,
      type: BinderItemType,
      title: string,
      atIndex?: number,
      opts?: { name?: boolean; home?: boolean },
    ) => {
      void (async () => {
        const res = await runBinderOp((c) =>
          newMaterial(c, parentId, type, title, atIndex, { home: opts?.home }),
        );
        if (res?.ok && res.createdId) {
          const item = findById(res.play.binder, res.createdId);
          if (item) selectItem(item);
          setJustCreated({ id: res.createdId, name: opts?.name ?? false });
        }
      })();
    },
    [runBinderOp, selectItem],
  );
  const createScript = useCallback(
    (parentId: string | null, title: string, atIndex?: number) => {
      void (async () => {
        const res = await runBinderOp((c) => newScript(c, parentId, title, atIndex));
        // Open the new script and drop it into rename mode so the writer can
        // name it, then start typing: the binder hands the cursor to the page
        // when the name is done (docs/app/preferences-and-help/accessibility.md#A11Y-4).
        if (res?.ok && res.createdId) {
          const item = findById(res.play.binder, res.createdId);
          if (item) selectItem(item);
          setJustCreated({ id: res.createdId, name: true });
        }
      })();
    },
    [runBinderOp, selectItem],
  );
  const addImport = useCallback(
    async (
      kind: "script" | "document",
      title: string,
      content: string,
      keep: KeptFile,
      parentId: string | null = null,
    ): Promise<boolean> => {
      try {
        const res = await runBinderOp((c) =>
          importIntoPlay(c, kind, title, content, keep, parentId),
        );
        // A refusal is already on the error line (binderOpNow); an op dropped,
        // because the play is read-only or another opened meanwhile, is not.
        if (!res)
          setError(
            "binder operation failed: the play is read-only or was closed, so nothing was added.",
          );
        if (!res?.ok || !res.createdId) return false;
        const item = findById(res.play.binder, res.createdId);
        if (item) selectItem(item);
        // Opened on its page with its name already set, as New leaves a page.
        setJustCreated({ id: res.createdId, name: false });
        return true;
      } catch (e) {
        setError(raisedError(e instanceof Error ? e.message : e, "E-BINDER"));
        return false;
      }
    },
    [runBinderOp, selectItem],
  );
  /**
   * Show one binder row's file in the OS file manager. A no-op where the host
   * has none (browser dev, mobile) — the binder hides the affordance off
   * `capabilities.canReveal` rather than testing the platform.
   */
  const revealItem = useCallback((id: string) => {
    const item = findById(playRef.current?.data.binder ?? [], id);
    if (!item?.path) return;
    void vault.reveal(item.path).catch((e) => setError(raisedError(e, "E-REVEAL")));
  }, []);

  /** Copy a file beside itself, then open the copy — you duplicated it to work on it. */
  const duplicate = useCallback(
    (id: string) => {
      void (async () => {
        // The copy is made from disk, so what is on screen lands there first.
        const res = await runBinderOp((c) => duplicateItem(c, id), { id });
        if (res?.ok && res.createdId) {
          const item = findById(res.play.binder, res.createdId);
          if (item) selectItem(item);
        }
      })();
    },
    [runBinderOp, selectItem],
  );
  const duplicateScript = useCallback(
    async (name: string): Promise<PlayOpResult> => {
      const id = activeScriptIdRef.current;
      if (!id) return { ok: false, said: "Open a script first." };
      // The copy is made from disk, so what is on screen lands there first.
      const res = await runBinderOp((c) => duplicateItem(c, id, name), { id });
      if (!res?.ok || !res.createdId)
        return {
          ok: false,
          said: (res && !res.ok && res.message) || "The script could not be copied. Try again.",
        };
      const item = findById(res.play.binder, res.createdId);
      if (item) selectItem(item);
      return { ok: true, dir: item?.path ?? "" };
    },
    [runBinderOp, selectItem],
  );
  /**
   * Move to Trash — and hand back the way out (docs/app/keeping-work/storage-and-file-format.md#STOR-90).
   *
   * Finder's rule is that a recoverable action is not confirmed, so the binder
   * no longer raises a `confirm()`; it trashes and shows an undo toast. But
   * "recoverable" here meant "the writer can go and find it in the Finder's
   * Trash", which is not the same as Undo, so the undo is real: the bytes are
   * read BEFORE the trash and written back on demand, together with only the
   * removed row. Later binder edits and card notes stay where they are.
   *
   * A folder trashes a whole subtree. One that holds only documents, as a
   * script's folder of pages does, is read the same way and put back whole:
   * its files where they were, its row and theirs with the ids they had, so
   * a script's claim on its pages holds again. Any other folder (a script in
   * it, a file that is not words, or more than a writer's folder of notes
   * holds) is not read into memory to be un-deleted: it gets the toast
   * without an Undo, which says where it went instead of pretending.
   */
  const remove = useCallback(
    (id: string): Promise<TrashResult | null> => {
      const playId = playIdRef.current;
      // In line, like every binder op: reading the bytes for Undo and moving the
      // file to the Trash both belong to the play that was open when it was asked.
      return line(async (): Promise<TrashResult | null> => {
        const loaded = playRef.current;
        if (!loaded || playId === null || playIdRef.current !== playId) return null;
        const item = findById(loaded.data.binder, id);
        if (!item) return null;
        const removedLocation = locateBinderItem(loaded.data.binder, id)!;
        const removedItem: BinderItem = structuredClone(item);
        // The card records of every script going with it: pruned from the play
        // file by the delete, and put back by Undo with the row.
        const scriptsBefore: Record<string, ScriptData> = {};
        const collect = (it: BinderItem) => {
          if (it.type === "script" && loaded.data.scripts?.[it.id]) {
            scriptsBefore[it.id] = JSON.parse(JSON.stringify(loaded.data.scripts[it.id]));
          }
          for (const child of it.children ?? []) collect(child);
        };
        collect(item);

        // The open script's words, and any open sheet's, land before the bytes
        // are read for Undo, or Undo would bring back the file without them.
        const openId = activeScriptIdRef.current;
        if (openId && holdsItem(loaded.data.binder, id, openId)) await landOpenScript();
        await flushAllMaterials();

        const saved: { path: string; content: string }[] = [];
        let wholeFolder = false;
        if (item.type !== "folder") {
          try {
            if (await vault.exists(item.path)) {
              saved.push({ path: item.path, content: (await vault.read(item.path)).content });
            }
          } catch (caught) {
            swallowed(caught);
            /* unreadable is not fatal — it only costs this file its undo */
          }
        } else {
          const files = flatten([item]).filter((row) => row.type !== "folder");
          wholeFolder =
            files.length <= UNDO_FOLDER_FILES &&
            files.every((row) => row.type !== "script" && /\.md$/i.test(row.path));
          if (wholeFolder) {
            try {
              for (const row of files)
                if (await vault.exists(row.path))
                  saved.push({ path: row.path, content: (await vault.read(row.path)).content });
            } catch (caught) {
              swallowed(caught);
              // One of them could not be read: none is put back by halves.
              wholeFolder = false;
              saved.length = 0;
            }
          }
        }

        const res = await binderOpNow((c) => deleteItem(c, id), { id, deletes: true });
        if (!res?.ok) return null;

        const canUndo = item.type === "folder" ? wholeFolder : saved.length > 0;
        return {
          title: titleOf(item) || "This file",
          undo: canUndo
            ? () =>
                line(async () => {
                  if (playIdRef.current !== playId) {
                    setError(`“${titleOf(item)}” is in a play that isn't open any more.`);
                    return;
                  }
                  // A folder goes back whole or not at all. If anything
                  // stands where it or one of its files stood (a folder of
                  // pages made again since by Add Page, a file a sync
                  // brought), nothing is written: half a folder put back
                  // beside its namesake is worse than the whole one in the
                  // Trash, where it still is.
                  if (item.type === "folder") {
                    try {
                      for (const path of [item.path, ...saved.map((f) => f.path)])
                        if (await vault.exists(path)) {
                          setError(
                            `“${titleOf(item)}” was not put back: something is there now. It is still in ${theTrash()}.`,
                          );
                          return;
                        }
                    } catch (e) {
                      setError(raisedError(e, "E-BINDER"));
                      return;
                    }
                  }
                  for (const f of saved) {
                    try {
                      // Back where it was, and never over something that has
                      // arrived there since.
                      await vault.create(f.path, f.content);
                    } catch (e) {
                      setError(raisedError(e, "E-BINDER"));
                      return;
                    }
                  }
                  await binderOpNow(async (c) =>
                    restoreBinderItem(
                      c,
                      removedItem,
                      removedLocation.parentId,
                      removedLocation.index,
                      scriptsBefore,
                    ),
                  );
                })
            : null,
        };
      });
    },
    [binderOpNow, landOpenScript, flushAllMaterials, line],
  );
  const consumeCreated = useCallback(() => setJustCreated(null), []);

  /**
   * Put one thing back from Proscenium’s Trash, in line with every open and
   * binder op, from the Plays screen alone, whose folder every play is in.
   * The plays are listed afresh first, so one renamed since is found by its
   * id, and again after, so what came back is listed.
   */
  const putBackFromTrash = useCallback(
    (entry: TrashEntry): Promise<PutBackOutcome> =>
      line(async (): Promise<PutBackOutcome> => {
        const root = vaultRootRef.current;
        const onPlays = () => vaultRootRef.current === root && playDirRef.current === null;
        if (!root || !onPlays())
          return { ok: false, said: "Proscenium’s Trash puts things back from the Plays screen." };
        // Practice's own folder of plays is not where a play's things go back.
        if (practiceRef.current && (entry.ring.kind === "play" || entry.ring.kind === "plays"))
          return {
            ok: false,
            said: "Return to your own plays to put this back. It stays in Proscenium’s Trash.",
          };
        const out = await putBackEntry(entry, await discoverPlays(), new Date().toISOString());
        if (out.ok && onPlays()) setPlays(await discoverPlays());
        return out;
      }),
    [line],
  );

  /**
   * A whole play to the trash (docs/app/organizing/workspace-model.md#WORK-91),
   * in line with every open and binder op, from the Plays screen alone: no
   * play is open there, so nothing is writing into the folder that goes. Its
   * folder is named afresh first, so a play renamed in Finder since the list
   * was read is the one that goes, or none is. The list is read again after,
   * whatever happened.
   */
  const trashPlay = useCallback(
    (play: VaultPlay): Promise<{ ok: true } | { ok: false; said: string }> =>
      line(async () => {
        const root = vaultRootRef.current;
        const onPlays = () => vaultRootRef.current === root && playDirRef.current === null;
        if (!root || !onPlays())
          return {
            ok: false as const,
            said: "A play is moved to the trash from the Plays screen.",
          };
        if (practiceRef.current)
          return { ok: false as const, said: "Return to your own plays to move one to the trash." };
        const now = (await discoverPlays()).find((p) => p.id === play.id);
        if (!now) {
          if (onPlays()) setPlays(await discoverPlays());
          return { ok: false as const, said: `“${play.title}” is no longer in the Plays folder.` };
        }
        try {
          await vault.trash(now.dir, playNote(now));
          return { ok: true as const };
        } catch (e) {
          return { ok: false as const, said: String(e).replace(/^Error:\s*/, "") };
        } finally {
          // A list that cannot be read again keeps the one it had.
          const found = await discoverPlays().catch(() => null);
          if (found && onPlays()) setPlays(found);
        }
      }),
    [line],
  );

  /**
   * Leave the open play for its Plays folder with every word of it on disk,
   * as a copy or a rename needs (docs/app/keeping-work/storage-and-file-format.md#STOR-171):
   * false, with the play still open and nothing changed, when a word is not
   * there yet. With no play open, true.
   */
  const leaveWithEveryWord = useCallback(async (): Promise<boolean> => {
    const base = vaultRootRef.current;
    if (!base) return false;
    if (playDirRef.current === null) return true;
    if (!(await teardownWorkspace(true))) return false;
    return openAny(base);
  }, [teardownWorkspace, openAny]);

  /**
   * One change to a whole play (docs/app/keeping-work/storage-and-file-format.md#STOR-208
   * to docs/app/keeping-work/storage-and-file-format.md#STOR-200), in line
   * with every open and binder op: leave the play when it is the one open,
   * make the change at the Plays folder, read the list again, then open what
   * came of it when `open` says so, or the play as it was when the change did
   * not happen.
   */
  const playChange = useCallback(
    (
      dir: string | null,
      change: (nowIso: string) => Promise<string>,
      open: (wasOpen: boolean) => boolean,
    ): Promise<PlayOpResult> =>
      line(async (): Promise<PlayOpResult> => {
        const base = vaultRootRef.current;
        if (!base) return { ok: false, said: "Choose where your plays live first." };
        if (practiceRef.current) return { ok: false, said: "Return to your own plays first." };
        const wasOpen =
          dir !== null && playDirRef.current !== null && samePath(playDirRef.current, dir);
        if (!(await leaveWithEveryWord()))
          return {
            ok: false,
            said: "Some of this play's words aren't saved yet, so nothing was changed. Answer what the play says about them, then try again.",
          };
        let made: string | null = null;
        let failed: PlayOpResult | null = null;
        try {
          made = await change(new Date().toISOString());
        } catch (e) {
          failed = {
            ok: false,
            said: String(e).replace(/^Error:\s*/, ""),
            ...(e instanceof PlayNameTaken ? { taken: true } : {}),
          };
        }
        const found = await discoverPlays().catch(() => null);
        if (found && vaultRootRef.current === base && playDirRef.current === null) setPlays(found);
        const next = made !== null ? (open(wasOpen) ? made : null) : wasOpen ? dir : null;
        const play = next !== null ? found?.find((p) => samePath(p.dir, next)) : undefined;
        if (play) await enterPlay(play);
        return failed ?? { ok: true, dir: made! };
      }),
    [line, leaveWithEveryWord, enterPlay],
  );

  const renamePlay = useCallback(
    (dir: string, name: string, title: boolean) =>
      playChange(
        dir,
        async (now) => {
          const to = await renamePlayIn(dir, name, { title }, now);
          if (vaultRootRef.current) carryPlayMemory(vaultRootRef.current, dir, to, true);
          return to;
        },
        (wasOpen) => wasOpen,
      ),
    [playChange],
  );
  const duplicatePlay = useCallback(
    (dir: string, name: string) =>
      playChange(
        dir,
        async (now) => {
          const to = await duplicatePlayIn(dir, name, now);
          if (vaultRootRef.current) carryPlayMemory(vaultRootRef.current, dir, to, false);
          return to;
        },
        () => true,
      ),
    [playChange],
  );
  const newPlayLike = useCallback(
    (dir: string, name: string) =>
      playChange(
        dir,
        (now) => newPlayLikeIn(dir, name, now, settingsStore.getSnapshot().playStatuses[0] ?? null),
        () => true,
      ),
    [playChange],
  );
  const addPlayFromZip = useCallback(
    async (file: File): Promise<PlayOpResult> => {
      let zipped: Awaited<ReturnType<typeof readZippedPlay>>;
      try {
        zipped = await readZippedPlay(new Uint8Array(await file.arrayBuffer()));
      } catch (e) {
        return { ok: false, said: String(e).replace(/^Error:\s*/, "") };
      }
      if (!zipped)
        return {
          ok: false,
          said: `“${file.name}” holds no play. A play's .zip holds the play's folder, with its .proscenium file in it.`,
        };
      const play = zipped;
      return playChange(
        null,
        async () => addZippedPlay(play, new Set((await discoverPlays()).map((p) => p.id))),
        () => true,
      );
    },
    [playChange],
  );
  const exportPlay = useCallback(
    async (dir?: string) => {
      const open = playDirRef.current;
      const folder = dir ?? open;
      if (!folder) {
        setError("No play is open to export.");
        return;
      }
      const inside = open !== null && samePath(open, folder);
      if (open !== null && !inside) {
        setError("A play is exported from inside it, or from the Plays screen.");
        return;
      }
      setExporting(true);
      try {
        if (inside) {
          // The .zip holds what is on disk, so every word goes there first.
          autosaveRef.current?.cancel();
          await flush();
          await flushAllMaterials();
          await outline.flush();
          if (
            gateRef.current ||
            sessionRef.current?.dirty ||
            materials.unsafe() ||
            outline.unsafe()
          ) {
            setError(
              "Some of this play's words aren't saved yet, so it was not exported. Answer what the play says about them, then try again.",
            );
            return;
          }
        }
        const bytes = await playZip(
          inside ? "" : folder,
          inside ? (playDirRef.current ?? folder) : folder,
        );
        const saved = await exporter.saveFile(`${folder}.zip`, bytes, "zip");
        if (saved) setNotice(`Exported ${saved}`);
      } catch (e) {
        setError(`The play could not be exported. ${String(e).replace(/^Error:\s*/, "")}`);
      } finally {
        setExporting(false);
      }
    },
    [flush, flushAllMaterials, outline.flush, outline.unsafe, materials.unsafe],
  );
  const titleOfPlay = useCallback(
    async (dir: string): Promise<{ title: string | null; isName: boolean }> => {
      const open = playDirRef.current;
      if (open !== null)
        return samePath(open, dir) && playPathRef.current
          ? titleFacts("", playPathRef.current, dir)
          : { title: null, isName: false };
      const play = (await discoverPlays()).find((p) => samePath(p.dir, dir));
      return play ? titleFacts(play.dir, play.file, dir) : { title: null, isName: false };
    },
    [],
  );

  const versionsOf = useCallback(
    (id: string): VersionsTarget | null =>
      id === "outline" || id === outline.record()?.id
        ? outline.versionsOf(id)
        : materials.versionsOf(id),
    [outline.record, outline.versionsOf, materials.versionsOf],
  );

  // --- script format, page view, export (docs/app/formatting/formats-and-layout.md#SCHEMA-D100) ---
  const [, refreshLanguage] = useState(0);
  const savePlayLanguage = useCallback(async (value: string, forScript: string | null) => {
    const language = canonicalLanguage(value);
    const base = playRef.current;
    const playPath = playPathRef.current;
    const generation = workspaceGenRef.current;
    const scriptId = activeScriptIdRef.current;
    const sameScript = () =>
      generation === workspaceGenRef.current &&
      scriptId === activeScriptIdRef.current &&
      forScript === `${playIdRef.current}:${scriptId}`;
    if (!language || !base || !playPath || !sameScript()) return false;
    if (language === canonicalLanguage(base.data.settings.language ?? DEFAULT_PLAY_LANGUAGE))
      return true;
    if (readOnlyRef.current) return false;
    try {
      const committed = await commitPlay(
        playPath,
        base,
        (prior) => {
          const from = prior ?? base.data;
          return { ...from, settings: { ...from.settings, language } };
        },
        new Date().toISOString(),
      );
      if (!sameScript()) return false;
      if (committed.status !== "ok") return false;
      takeWrittenRef.current(base, committed);
      refreshLanguage((revision) => revision + 1);
      return true;
    } catch (caught) {
      swallowed(caught);
      return false;
    }
  }, []);

  const setFormat = useCallback(async (id: string) => {
    setFormatId(id); // re-render immediately; persistence follows
    const base = playRef.current;
    const playPath = playPathRef.current;
    const playId = playIdRef.current;
    if (!base || !playPath) return;
    try {
      const committed = await commitPlay(
        playPath,
        base,
        (prior) => {
          const from = prior ?? base.data;
          return { ...from, settings: { ...from.settings, format: id } };
        },
        new Date().toISOString(),
      );
      if (playIdRef.current !== playId) return;
      if (committed.status === "ok") {
        takeWrittenRef.current(base, committed);
      } else {
        setError("This play changed on disk — the format choice wasn't saved.");
      }
    } catch (e) {
      setError(raisedError(e, "E-PLAY-SETTINGS"));
    }
  }, []);

  // Title-page fields (fountain title keys are canonical; autosave writes them).
  const saveFrontMatter = useCallback(
    (fm: FrontMatter, forScript?: string | null): boolean => {
      const openKey =
        playIdRef.current && activeScriptIdRef.current
          ? `${playIdRef.current}:${activeScriptIdRef.current}`
          : null;
      if (forScript !== undefined && forScript !== openKey) {
        // Filled in for one script, saved while another is open: its title,
        // author and contact are not this one's.
        setError("Another script opened before the title page was saved, so nothing was changed.");
        return false;
      }
      fm = withBackOf(
        withPagesOf(
          fm,
          pagesOf(frontPagesRef.current, playIdRef.current, activeScriptIdRef.current),
        ),
        backOf(backPagesRef.current, playIdRef.current, activeScriptIdRef.current),
      );
      frontMatterRef.current = fm;
      setFrontMatterState(fm);
      setLayoutMeta({
        frontMatter: fm,
        title: fm.title ?? scriptTitle,
        author: fm.authors?.join(", ") ?? "",
      });
      if (sessionRef.current) {
        sessionRef.current.markDirty();
        setStatus("dirty");
        autosaveRef.current?.schedule();
        recoveryRef.current?.dirty();
      }
      return true;
    },
    [scriptTitle],
  );

  const patchFrontMatter = useCallback(
    (patch: Partial<FrontMatter>, forScript: string | null) =>
      saveFrontMatter({ ...frontMatterRef.current, ...patch }, forScript),
    [saveFrontMatter],
  );

  // --- pages before the script, kept as files (docs/app/formatting/formats-and-layout.md#FMT-169) ---
  /** The open script's key, as `openScriptKey` names it. */
  const openKeyNow = useCallback(
    () =>
      playIdRef.current && activeScriptIdRef.current
        ? `${playIdRef.current}:${activeScriptIdRef.current}`
        : null,
    [],
  );
  /** Pages read for one script: installed in its front matter if it is still the one open. */
  const setFrontPages = useCallback(
    (key: string | null, pages: FrontPageSource[] | undefined) => {
      frontPagesRef.current = { key, pages };
      if (key !== openKeyNow()) return;
      const fm = withPagesOf(frontMatterRef.current, pages);
      if (fm === frontMatterRef.current) return;
      frontMatterRef.current = fm;
      setFrontMatterState(fm);
      setLayoutMeta((m) => ({ ...m, frontMatter: fm }));
    },
    [openKeyNow],
  );
  const [frontPages, setFrontPagesState] = useState<FrontPageSource[] | undefined>(undefined);
  /** Bumped when a page's file changed on disk from outside: the folder is read again. */
  const [pagesHeard, setPagesHeard] = useState(0);
  // The folder is read whenever the binder or the open script changes: a page
  // added, renamed, moved, put back or taken away is a change of the binder,
  // and the order of its rows is the order of the pages.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the binder, the script and a change heard are the causes
  useEffect(() => {
    const key = openKeyNow();
    const items = frontPageItems(binder, playRef.current?.data ?? null, activeScriptIdRef.current);
    if (!items) {
      setFrontPages(key, undefined);
      setFrontPagesState(undefined);
      return;
    }
    let stale = false;
    const generation = workspaceGenRef.current;
    // A page an editor holds is read as the store knows it once the files are in.
    void readPageSources(
      items,
      (id) => materials.record(id),
      (path) => vault.read(path),
    ).then((pages) => {
      if (stale || generation !== workspaceGenRef.current || key !== openKeyNow()) return;
      setFrontPages(key, pages);
      setFrontPagesState(pages);
    });
    return () => {
      stale = true;
    };
  }, [binder, openScriptKey, pagesHeard]);
  // A page's save landing, here or in a pane, is its new words on the page view.
  useEffect(() => {
    const held = frontPagesRef.current;
    if (!held.pages || held.key !== openKeyNow()) return;
    let changed = false;
    const pages = held.pages.map((page) => {
      const open = openMaterials[page.id];
      if (!open || open.content === page.text) return page;
      changed = true;
      return { ...page, text: open.content };
    });
    if (!changed) return;
    setFrontPages(held.key, pages);
    setFrontPagesState(pages);
  }, [openMaterials, openKeyNow, setFrontPages]);
  const pagesHeardRef = useRef(() => setPagesHeard((n) => n + 1));

  // --- the play's tags, for the binder (docs/app/organizing/workspace-model.md#WORK-100) ---
  /**
   * Each page's tags as last read, by play and path, so a binder change (a
   * row dragged, a page added) reads only the pages it has not read: a tag
   * lives in its page's front matter, and the binder holds only paths.
   */
  const tagCacheRef = useRef(new Map<string, readonly string[]>());
  /** Paths heard to change from outside since the last read: read again. */
  const tagsHeardRef = useRef(new Set<string>());
  const [tagsHeard, setTagsHeard] = useState(0);
  const [tagsRead, setTagsRead] = useState<PageTags>(NO_TAGS);
  const taggable = useMemo(() => taggableItems(binder), [binder]);
  // The open pages as they are when a read lands, which may be later than it began.
  const openNowRef = useRef(openMaterials);
  openNowRef.current = openMaterials;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pages, and a change heard, are the causes
  useEffect(() => {
    const playId = playRef.current?.data.id ?? "";
    if (!taggable.length) {
      setTagsRead(NO_TAGS);
      return;
    }
    let stale = false;
    const generation = workspaceGenRef.current;
    const heard = tagsHeardRef.current;
    tagsHeardRef.current = new Set();
    const cache = tagCacheRef.current;
    void Promise.all(
      taggable.map(async (item) => {
        const key = `${playId}\n${pathKey(item.path)}`;
        // A page an editor holds is read as the store knows it.
        const held = materials.record(item.id);
        if (held) return [item.id, tagsOfContent(held.content)] as const;
        const known = cache.get(key);
        if (known && !heard.has(pathKey(item.path))) return [item.id, known] as const;
        try {
          const tags = tagsOfContent((await vault.read(item.path)).content);
          cache.set(key, tags);
          return [item.id, tags] as const;
        } catch (caught) {
          // Not readable yet (still coming down, or moved away and not yet
          // back): no tags for now, and nothing kept, so the next read of the
          // binder reads it again. Kept as none, a page moved out and back
          // came back without its tags whenever its file was heard gone
          // before it was heard returned.
          swallowed(caught);
          cache.delete(key);
          return [item.id, [] as readonly string[]] as const;
        }
      }),
    ).then((pairs) => {
      if (stale || generation !== workspaceGenRef.current) return;
      const read = new Map(pairs.filter(([, tags]) => tags.length > 0));
      setTagsRead(withOpenTags(read, openNowRef.current));
    });
    return () => {
      stale = true;
    };
  }, [taggable, tagsHeard]);
  const tagsHeardNowRef = useRef((path: string) => {
    tagsHeardRef.current.add(pathKey(path));
    setTagsHeard((n) => n + 1);
  });
  /**
   * A file heard to change that no row holds now (a page on its way back
   * from a move, say): what was read of it before is no longer what it says,
   * so the row that takes the path again reads it afresh.
   */
  const tagsForgetRef = useRef((path: string) => {
    const at = `\n${pathKey(path)}`;
    for (const key of tagCacheRef.current.keys())
      if (key.endsWith(at)) tagCacheRef.current.delete(key);
  });
  // An open page's tags as its store holds them now: Edit Tags writes there,
  // and the chip comes and goes with the page's own, and stays right once the
  // page is closed.
  useEffect(() => {
    const playId = playRef.current?.data.id ?? "";
    for (const open of Object.values(openMaterials))
      tagCacheRef.current.set(`${playId}\n${pathKey(open.item.path)}`, tagsOfContent(open.content));
    setTagsRead((was) => withOpenTags(was, openMaterials));
  }, [openMaterials]);
  const pageTags = tagsRead;

  // --- pages after the script (docs/app/formatting/formats-and-layout.md#FMT-174) ---
  /** Pages read for one script's Back Matter folder: installed if it is still the one open. */
  const setBackPages = useCallback(
    (key: string | null, pages: FrontPageSource[]) => {
      backPagesRef.current = { key, pages };
      if (key !== openKeyNow()) return;
      const fm = withBackOf(frontMatterRef.current, pages);
      if (fm === frontMatterRef.current) return;
      frontMatterRef.current = fm;
      setFrontMatterState(fm);
      setLayoutMeta((m) => ({ ...m, frontMatter: fm }));
    },
    [openKeyNow],
  );
  // Read as the pages before the script are: whenever the binder or the open
  // script changes, or a page's file is heard to change from outside.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the binder, the script and a change heard are the causes
  useEffect(() => {
    const key = openKeyNow();
    const items = backPageItems(binder, playRef.current?.data ?? null, activeScriptIdRef.current);
    if (!items.length) {
      setBackPages(key, NO_PAGES);
      return;
    }
    let stale = false;
    const generation = workspaceGenRef.current;
    // A page an editor holds is read as the store knows it once the files are in.
    void readPageSources(
      items,
      (id) => materials.record(id),
      (path) => vault.read(path),
    ).then((pages) => {
      if (stale || generation !== workspaceGenRef.current || key !== openKeyNow()) return;
      setBackPages(key, pages);
    });
    return () => {
      stale = true;
    };
  }, [binder, openScriptKey, pagesHeard]);
  useEffect(() => {
    const held = backPagesRef.current;
    if (!held.pages.length || held.key !== openKeyNow()) return;
    let changed = false;
    const pages = held.pages.map((page) => {
      const open = openMaterials[page.id];
      if (!open || open.content === page.text) return page;
      changed = true;
      return { ...page, text: open.content };
    });
    if (changed) setBackPages(held.key, pages);
  }, [openMaterials, openKeyNow, setBackPages]);

  /**
   * The first edit of a page a script's title page still prints: every such
   * page is written as a file in a folder of its own, and only then do the
   * keys leave the script (docs/app/formatting/formats-and-layout.md#FMT-169).
   * In an order that cannot lose a word: the
   * script is kept in Version History as it is; each file is created, never written
   * over; the folder and the script's claim on it are one write of the play
   * file; the script is written without the keys last, by its own autosave.
   * `edited` is the page whose words start it, with those words in its file.
   * Resolves to the new pages' binder ids by the kind each was, or null when
   * nothing was written.
   */
  const materializingRef = useRef<Promise<Record<string, string> | null> | null>(null);
  const materializeFrontMatter = useCallback(
    (edited?: { kind: string; text: string }): Promise<Record<string, string> | null> => {
      if (materializingRef.current) return materializingRef.current;
      const run = (async (): Promise<Record<string, string> | null> => {
        const key = openKeyNow();
        const scriptId = activeScriptIdRef.current;
        if (!key || !scriptId || readOnlyRef.current) return null;
        if (frontFolderId(playRef.current?.data ?? null, scriptId) !== undefined) return null;
        const files = legacyPageFiles(frontMatterRef.current).map((file) =>
          file.kind === edited?.kind ? { ...file, text: edited.text } : file,
        );
        if (edited && !files.some((file) => file.kind === edited.kind)) return null;
        if ((await snapshotBuffer("pre-apply")) === null) {
          setError(
            "The script couldn't be kept in Version History first, so its pages were left in its title page.",
          );
          return null;
        }
        if (openKeyNow() !== key) return null;
        let made: string[] = [];
        const res = await runBinderOp(async (c) => {
          const out = await makeFrontMatterFolder(
            c,
            scriptId,
            files.map(({ name, text }) => ({ name, text })),
          );
          if (out.ok) made = out.pageIds ?? [];
          return out;
        });
        if (!res?.ok || made.length !== files.length || openKeyNow() !== key) return null;
        const ids: Record<string, string> = {};
        files.forEach((file, i) => {
          ids[file.kind] = made[i]!;
        });
        const items = frontPageItems(res.play.binder, res.play, scriptId) ?? [];
        const pages = items.map((item) =>
          frontPageSource(item, files[made.indexOf(item.id)]?.text ?? ""),
        );
        setFrontPages(key, pages);
        setFrontPagesState(pages);
        saveFrontMatter(withoutPageKeys(frontMatterRef.current), key);
        return ids;
      })().finally(() => {
        materializingRef.current = null;
      });
      materializingRef.current = run;
      return run;
    },
    [openKeyNow, setFrontPages, snapshotBuffer, runBinderOp, saveFrontMatter],
  );

  /**
   * Keys a script whose pages are files should not hold any more (written by
   * a copy of the app from before, or left by a write that failed): kept in
   * Versions, then taken out, as the first edit of a page would have.
   */
  const settleLeftKeys = useCallback(async () => {
    const key = openKeyNow();
    if (!key || readOnlyRef.current || !hasPageKeys(frontMatterRef.current)) return;
    if (frontFolderId(playRef.current?.data ?? null, activeScriptIdRef.current) === undefined)
      return;
    if ((await snapshotBuffer("pre-apply")) === null || openKeyNow() !== key) return;
    saveFrontMatter(withoutPageKeys(frontMatterRef.current), key);
  }, [openKeyNow, snapshotBuffer, saveFrontMatter]);

  /**
   * A page from a scaffold, made in the open script's folder where `at` says
   * among its pages. A script with no folder gets one, its title page's pages
   * written there first. Resolves to the new page's binder id, or null.
   */
  const addFrontPage = useCallback(
    async (
      name: string,
      text: string,
      at: (existing: FrontPageSource[]) => number,
      side: PageSide = "front",
    ): Promise<string | null> => {
      const key = openKeyNow();
      const scriptId = activeScriptIdRef.current;
      if (!key || !scriptId || readOnlyRef.current) return null;
      if (side === "back") {
        // After the script: a folder of its own, made with its first page.
        const folder = backFolderId(playRef.current?.data ?? null, scriptId);
        const there = folder && findById(playRef.current?.data.binder ?? [], folder);
        if (!there) {
          let made: string | null = null;
          const res = await runBinderOp(async (c) => {
            const out = await makeFrontMatterFolder(c, scriptId, [{ name, text }], "back");
            if (out.ok) made = out.pageIds?.[0] ?? null;
            return out;
          });
          if (!res?.ok || openKeyNow() !== key) return null;
          return made;
        }
        const existing = backOf(backPagesRef.current, playIdRef.current, scriptId);
        const res = await runBinderOp((c) =>
          newPageFile(c, folder, name, text, Math.max(0, Math.min(existing.length, at(existing)))),
        );
        return res?.ok && res.createdId ? res.createdId : null;
      }
      // No folder of pages: none was ever made, or the one the script named
      // has gone to the Trash (and with it the pages). A play whose title
      // page still holds its pages writes them as files first; any other
      // gets a folder made with this page in it, and the script's claim on it.
      const claimed = frontFolderId(playRef.current?.data ?? null, scriptId);
      const gone = claimed !== undefined && !findById(playRef.current?.data.binder ?? [], claimed);
      if (claimed === undefined || gone) {
        if (!gone && legacyPageFiles(frontMatterRef.current).length) {
          if (!(await materializeFrontMatter())) return null;
        } else {
          let made: string | null = null;
          const res = await runBinderOp(async (c) => {
            const out = await makeFrontMatterFolder(c, scriptId, [{ name, text }]);
            if (out.ok) made = out.pageIds?.[0] ?? null;
            return out;
          });
          if (!res?.ok || openKeyNow() !== key) return null;
          return made;
        }
      }
      const folder = frontFolderId(playRef.current?.data ?? null, scriptId);
      if (!folder || openKeyNow() !== key) return null;
      const existing = pagesOf(frontPagesRef.current, playIdRef.current, scriptId) ?? [];
      const res = await runBinderOp((c) =>
        newPageFile(c, folder, name, text, Math.max(0, Math.min(existing.length, at(existing)))),
      );
      return res?.ok && res.createdId ? res.createdId : null;
    },
    [openKeyNow, materializeFrontMatter, runBinderOp, saveFrontMatter],
  );

  /**
   * A page of the open script moved to the other side of it
   * (docs/app/formatting/formats-and-layout.md#FMT-178): into that side's
   * folder, where `at` says among its pages. Its file moves with its row, as
   * a row dragged there does. A side with no folder gets one first, as a page
   * added there would: an empty one, named as the script's, or, for a play
   * whose title page still holds its pages, the folder those are written
   * into. Resolves to where the page stood, or null when it did not move.
   */
  const movePageToSide = useCallback(
    async (
      id: string,
      side: PageSide,
      at: (existing: FrontPageSource[]) => number,
    ): Promise<{ parentId: string | null; index: number } | null> => {
      const key = openKeyNow();
      const scriptId = activeScriptIdRef.current;
      if (!key || !scriptId || readOnlyRef.current) return null;
      const stood = locateBinderItem(playRef.current?.data.binder ?? [], id);
      if (!stood) return null;
      const folderNow = () => {
        const folder = pageFolderId(playRef.current?.data ?? null, scriptId, side);
        return folder && findById(playRef.current?.data.binder ?? [], folder) ? folder : null;
      };
      let folder = folderNow();
      if (!folder) {
        const unclaimed = frontFolderId(playRef.current?.data ?? null, scriptId) === undefined;
        if (side === "front" && unclaimed && legacyPageFiles(frontMatterRef.current).length) {
          if (!(await materializeFrontMatter())) return null;
        } else {
          const res = await runBinderOp((c) => makeFrontMatterFolder(c, scriptId, [], side));
          if (!res?.ok) return null;
        }
        folder = folderNow();
        if (!folder || openKeyNow() !== key) return null;
      }
      if (stood.parentId === folder) return null;
      const existing =
        side === "back"
          ? backOf(backPagesRef.current, playIdRef.current, scriptId)
          : (pagesOf(frontPagesRef.current, playIdRef.current, scriptId) ?? []);
      const into = folder;
      const index = Math.max(0, Math.min(existing.length, at(existing)));
      const res = await runBinderOp((c) => moveItem(c, id, into, index), { id });
      return res?.ok ? { parentId: stood.parentId, index: stood.index } : null;
    },
    [openKeyNow, materializeFrontMatter, runBinderOp],
  );

  const pageFolderNow = useCallback(
    (folderId: string) => pageFolderOf(playRef.current?.data ?? null, folderId),
    [],
  );

  /** A page's file in the store without opening it in a pane: the page view's editor writes it. */
  const holdFrontPage = useCallback(
    (id: string) => {
      const item = findById(playRef.current?.data.binder ?? [], id);
      if (item) void openMaterial(item, { quiet: true });
    },
    [openMaterial],
  );

  // --- cast & characters ---
  // Where each character speaks (derived from the open doc + scene cards).
  const castAppearances = useCallback(() => computeAppearances(docRef.current, cards), [cards]);
  /** Everyone with a line, in the order they first speak, as they are cued: what a page's cast lists. */
  const speakersNow = useCallback((): string[] => {
    const weights = computeWeights(docRef.current);
    return speakersListed(
      [...computeAppearances(docRef.current, cards).keys()]
        .map((name) => name.trim().toUpperCase())
        .filter((name) => (weights.get(name)?.cues ?? 0) > 0),
    );
  }, [cards]);
  // How big each part is, for tiering the Cast surface. Recomputed with the
  // cards (i.e. after every successful save), never stored.
  const castWeights = useMemo(
    () => computeWeights(docRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards],
  );
  // How long each scene runs, from the same paginator the editor and the PDF
  // use — so the board, the page view and the export can never disagree about
  // where a scene sits. Recomputed with the cards (after each save), like the
  // weights above; never stored (storage rule 3).
  /**
   * The play's acts and scenes with the page each starts on, for a page that
   * lists them (docs/app/formatting/formats-and-layout.md#FMT-179). Worked out
   * only while a page does, and with the script's cards, as its page numbers
   * are: after a save, never at a keystroke.
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: the cards change with the script the ref holds
  const listed = useMemo(() => {
    const pages = [...(frontMatter.pages ?? []), ...(frontMatter.backPages ?? [])];
    const out: Pick<FrontMatter, "contents" | "contentsPlainActs" | "cast"> = {};
    // The contents, and the same with no page beside an act for a page set so
    // (docs/app/formatting/formats-and-layout.md#FMT-184): one pagination gives both.
    if (listsContents(pages)) {
      const both = contentsBothFor(docRef.current, resolvedFormat.spec, layoutMeta);
      out.contents = both.lines;
      out.contentsPlainActs = both.plainActs;
    }
    // Everyone who speaks, in the order they first speak, for a page that
    // lists them (docs/app/formatting/formats-and-layout.md#FMT-183).
    if (listsCast(pages)) out.cast = speakersNow();
    return Object.keys(out).length ? out : undefined;
  }, [cards, resolvedFormat.spec, layoutMeta, frontMatter.pages, frontMatter.backPages]);
  const listedRef = useRef(listed);
  listedRef.current = listed;
  /** The front matter and the layout's reading of it, as whoever lays the pages out takes them. */
  const frontMatterShown = useMemo(
    () => (listed ? { ...frontMatter, ...listed } : frontMatter),
    [frontMatter, listed],
  );
  const layoutMetaShown = useMemo(
    () =>
      listed && layoutMeta.frontMatter
        ? { ...layoutMeta, frontMatter: { ...layoutMeta.frontMatter, ...listed } }
        : layoutMeta,
    [layoutMeta, listed],
  );
  /** The same, worked out now: what Add Page pictures a Contents page with. */
  const contentsNow = useCallback(
    () => contentsFor(docRef.current, resolvedFormat.spec, layoutMeta),
    [resolvedFormat.spec, layoutMeta],
  );
  const scenePages = useMemo(
    () => scenePageMap(docRef.current, resolvedFormat.spec, layoutMetaShown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, resolvedFormat.spec, layoutMetaShown],
  );
  // How long it runs, from the words: the same parse, never the pages.
  const runningTime = useMemo(
    () => playRunningTime(docRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards],
  );
  // Whether the one card is the whole script, which no scene line divides
  // (docs/app/organizing/workspace-model.md#WORK-93): read from the parse the
  // cards were made from, when they were, so the two cannot disagree.
  const wholeScriptNow = useMemo(
    () => wholeScript(docRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards],
  );

  // Keep the hidden set in step with whatever the play file currently says —
  // open, reconcile, or an external edit — without threading it through every
  // load site.
  useEffect(() => {
    const scriptId = activeScriptIdRef.current;
    const play = playRef.current?.data;
    const next = (scriptId && play ? scriptDataFor(play, scriptId).castHidden : null) ?? [];
    setCastHidden((prev) =>
      prev.length === next.length && prev.every((n, i) => n === next[i]) ? prev : next,
    );
    const print =
      (scriptId && play ? (scriptDataFor(play, scriptId).versionPrint as VersionPrint) : null) ??
      null;
    setVersionPrint((prev) => (JSON.stringify(prev) === JSON.stringify(print) ? prev : print));
  }, [cards]);

  /**
   * Rewrite the open script's entry in the play file, replayed against
   * whatever base wins — the same guarded pattern as a card edit, so an
   * outside write landing mid-flight merges rather than colliding. Resolves to
   * the entry as written, or null when nothing was, or the script changed.
   */
  const patchScriptData = useCallback(
    async (change: (data: ScriptData) => ScriptData): Promise<ScriptData | null> => {
      const base = playRef.current;
      const playPath = playPathRef.current;
      const scriptId = activeScriptIdRef.current;
      const playId = playIdRef.current;
      if (!base || !playPath || !scriptId) return null;
      try {
        const committed = await commitPlay(
          playPath,
          base,
          (prior) => {
            const from = prior ?? base.data;
            return withScriptData(from, scriptId, change(scriptDataFor(from, scriptId)));
          },
          new Date().toISOString(),
        );
        if (playIdRef.current !== playId) return null;
        if (committed.status === "ok") {
          takeWrittenRef.current(base, committed);
          return activeScriptIdRef.current === scriptId
            ? scriptDataFor(committed.data, scriptId)
            : null;
        }
        setError("This play changed on disk — reopen it to see the change.");
      } catch (e) {
        setError(raisedError(e, "E-SAVE"));
      }
      return null;
    },
    [],
  );

  /** Rewrite the play file's hidden-speaker set. */
  const patchCastHidden = useCallback(
    async (change: (hidden: string[]) => string[]) => {
      const data = await patchScriptData((d) => ({ ...d, castHidden: change(d.castHidden ?? []) }));
      if (data) setCastHidden(data.castHidden ?? []);
    },
    [patchScriptData],
  );

  /**
   * The names the writer kept in their own case from Capitalize Character
   * Names in Directions…, for the open script, as the play file has them now
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-194).
   */
  const castKeptNow = useCallback((): KeptName[] => {
    const scriptId = activeScriptIdRef.current;
    const play = playRef.current?.data;
    return (scriptId && play ? scriptDataFor(play, scriptId).castKept : null) ?? [];
  }, []);
  /** The command's new list, written whole; empty, the key goes. */
  const saveCastKept = useCallback(
    async (entries: KeptName[]) => {
      await patchScriptData((d) => {
        const { castKept: _, ...rest } = d;
        return entries.length ? { ...rest, castKept: entries } : rest;
      });
    },
    [patchScriptData],
  );

  /**
   * Take a speaker off the printed cast page for good. Canonical in the play file
   * because the script can't say it — the Fountain file only knows that VOICE
   * speaks, not that you don't want VOICE listed. Without this, auto-add would
   * undo the removal on the next save.
   */
  const hideFromCast = useCallback(
    (name: string) => {
      const key = name.trim().toUpperCase();
      if (!key) return;
      void patchCastHidden((hidden) => (hidden.includes(key) ? hidden : [...hidden, key].sort()));
    },
    [patchCastHidden],
  );

  /** Let a hidden speaker be auto-added again (the writer changed their mind). */
  const unhideFromCast = useCallback(
    (name: string) => {
      const key = name.trim().toUpperCase();
      void patchCastHidden((hidden) => hidden.filter((n) => n !== key));
    },
    [patchCastHidden],
  );

  /**
   * The printed Characters page, and the cast list with it where the page
   * shows one (docs/app/formatting/formats-and-layout.md#FMT-166). A speaker
   * whose line the writer took off the page is taken off the cast list for
   * good, as Cast's remove does, or auto-add would put them back on the page
   * at the next save; one put back on the page is let back.
   */
  /**
   * A paragraph written at the end of one page before the script, above its
   * foot if it has one, through the store every page is written through. A
   * page its title page still prints (`legacy:` and its kind) is written as a
   * file first, with the rest. Whether the words landed.
   */
  const appendToFrontPage = useCallback(
    async (source: string, markdown: string): Promise<boolean> => {
      const key = openKeyNow();
      if (!key || readOnlyRef.current) return false;
      let id = source;
      if (source.startsWith("legacy:")) {
        const ids = await materializeFrontMatter();
        const made = ids?.[source.slice("legacy:".length)];
        if (!made) return false;
        id = made;
      }
      const item = findById(playRef.current?.data.binder ?? [], id);
      if (!item) return false;
      await openMaterial(item, { quiet: true });
      const held = materials.record(id);
      if (!held || openKeyNow() !== key) return false;
      const { header, body } = splitFrontMatter(held.content);
      const lines = body.replace(/\s+$/, "").split("\n");
      const foot = lines.findIndex((l) => l.trim() === FOOT_MARK);
      const next =
        foot < 0
          ? `${lines.join("\n")}\n\n${markdown}\n`
          : [...lines.slice(0, foot), "", markdown, "", ...lines.slice(foot)].join("\n");
      return saveMaterial(id, withFrontMatter(header, next), held.content);
    },
    [openKeyNow, materializeFrontMatter, openMaterial, materials, saveMaterial],
  );

  /**
   * One page of the script written whole, from what its file holds now
   * (docs/app/formatting/formats-and-layout.md#FMT-178): `next` is given the
   * file as the store holds it and answers the file it should be, or null to
   * leave it. Through the store every page is written through, against the
   * version it was read on. What the file held before, when it was written.
   */
  const rewritePage = useCallback(
    async (id: string, next: (text: string) => string | null): Promise<string | null> => {
      const key = openKeyNow();
      if (!key || readOnlyRef.current) return null;
      const item = findById(playRef.current?.data.binder ?? [], id);
      if (!item) return null;
      await openMaterial(item, { quiet: true });
      const held = materials.record(id);
      if (!held || openKeyNow() !== key) return null;
      const text = next(held.content);
      if (text === null || text === held.content) return null;
      return (await saveMaterial(id, text, held.content)) ? held.content : null;
    },
    [openKeyNow, openMaterial, materials, saveMaterial],
  );

  /**
   * Draft Label… (docs/app/formatting/formats-and-layout.md#FMT-185): the
   * version written to the script's title page as `Version:`, where else it
   * prints to the play file when the writer chose (`print`; undefined leaves
   * it as it is), and, with `titleLine`, a line for it on a title page that is
   * a file and shows none. Whether the version was kept.
   */
  const savePlayVersion = useCallback(
    async (
      text: string,
      print: VersionPrint | undefined,
      titleLine: boolean,
      forScript: string | null,
    ): Promise<boolean> => {
      if (readOnlyRef.current || forScript !== openKeyNow()) return false;
      const version = detailValue("version", text);
      if (version !== frontMatterRef.current.version) {
        if (!saveFrontMatter({ ...frontMatterRef.current, version }, forScript)) return false;
      }
      if (print) {
        const data = await patchScriptData((d) => ({ ...d, versionPrint: print }));
        if (!data) return false;
        setVersionPrint((data.versionPrint as VersionPrint) ?? null);
      }
      if (titleLine && version) {
        const page = titlePageOf(
          pagesOf(frontPagesRef.current, playIdRef.current, activeScriptIdRef.current),
        );
        if (page) await rewritePage(page.id, withVersionLine);
      }
      return true;
    },
    [openKeyNow, saveFrontMatter, patchScriptData, rewritePage],
  );

  /**
   * A name written on the page that names most of the cast, as a paragraph of
   * its own (docs/app/formatting/formats-and-layout.md#FMT-170): the one thing
   * Cast writes on a page, and only when the writer asks. With no page that
   * names anyone, a Characters page is made for it. A script whose pages are
   * still its title page's has them written as files first.
   */
  const addToCharactersPage = useCallback(
    async (name: string): Promise<boolean> => {
      const key = openKeyNow();
      const scriptId = activeScriptIdRef.current;
      const upper = name.trim().toUpperCase();
      if (!key || !scriptId || !upper || readOnlyRef.current) return false;
      if (
        frontFolderId(playRef.current?.data ?? null, scriptId) === undefined &&
        legacyPageFiles(frontMatterRef.current).length &&
        !(await materializeFrontMatter())
      )
        return false;
      const pages = pagesOf(frontPagesRef.current, playIdRef.current, scriptId) ?? [];
      const speakers = [...castWeights.keys()];
      const best = pages
        .map((page) => ({
          page,
          score:
            speakers.filter((speaker) => namedOnPage(speaker, page.text, true)).length +
            (/character|cast/i.test(page.name) ? 0.5 : 0),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)[0]?.page;
      if (!best) {
        const text = writePageFile(
          { layout: "top" },
          `<!-- proscenium:align=center -->\n\n## CHARACTERS\n\n**${upper}**\n`,
        );
        // After the title page and any page set a third of the way down.
        const id = await addFrontPage("Characters", text, (existing) => {
          const at = existing.findIndex((page) => readPageFile(page.text).layout === "top");
          return at < 0 ? existing.length : at;
        });
        return id !== null;
      }
      // In bold where the page's names are, and on a page that names no one
      // yet, as the Characters template writes a name: a page a play starts
      // with holds its heading alone (docs/app/formatting/formats-and-layout.md#FMT-183).
      const named = openingParagraphs(readPageFile(best.text).body).some(
        (p) => !p.heading && p.text.trim(),
      );
      const line = !named || /\*\*[^*\n]+\*\*/.test(best.text) ? `**${upper}**` : upper;
      const ok = await appendToFrontPage(best.id, line);
      if (ok) announce(`${upper} is on the ${best.name} page.`);
      return ok;
    },
    [openKeyNow, materializeFrontMatter, castWeights, addFrontPage, appendToFrontPage],
  );

  const setPaginated = useCallback((on: boolean) => {
    setPaginatedState(on);
    try {
      localStorage.setItem(PAGE_VIEW_KEY, on ? "1" : "0");
    } catch (caught) {
      swallowed(caught);
      /* chrome preference only — losing it is harmless */
    }
  }, []);

  // Apply a full replacement script: parse it, adopt its front matter, and
  // write through the same guarded path the corkboard uses — the editor stays
  // in sync and the conflict floor holds.
  const applyScriptText = useCallback(
    async (content: string, forSession?: DocumentSession): Promise<boolean> => {
      const session = sessionRef.current;
      const scriptPath = scriptPathRef.current;
      if (!scriptPath || !session) return false;
      // Asked for while another script was open: those words are not this one's.
      if (forSession && forSession !== session) {
        setError("Another script opened before that could be put back, so nothing was replaced.");
        return false;
      }
      try {
        // Whatever the buffer held before the replacement is one pull-back away
        // — or nothing is replaced.
        const kept = await snapshotBuffer("pre-apply");
        if (kept === null) {
          setError(
            "What the script holds now couldn't be kept in Version History, so nothing was replaced.",
          );
          return false;
        }
        // Meant for the script that was open when it was asked for.
        if (sessionRef.current !== session) return false;
        const parsed = parse(content);
        const fm = withBackOf(
          withPagesOf(
            parsed.frontMatter,
            pagesOf(frontPagesRef.current, playIdRef.current, activeScriptIdRef.current),
          ),
          backOf(backPagesRef.current, playIdRef.current, activeScriptIdRef.current),
        );
        frontMatterRef.current = fm;
        setFrontMatterState(fm);
        setLayoutMeta((m) => ({
          frontMatter: fm,
          title: fm.title ?? m.title ?? "",
          author: fm.authors?.join(", ") ?? "",
        }));
        const hash = await writeScriptDoc(parsed.doc);
        if (hash === null) return false;
        await refreshCards(docRef.current ?? parsed.doc);
        setStatus(sessionRef.current?.dirty ? "dirty" : "saved");
        return true;
      } catch (e) {
        setError(changeRefused(e, "script", scriptPath));
        return false;
      }
    },
    [writeScriptDoc, refreshCards, snapshotBuffer, changeRefused],
  );
  // Held in a ref so the revert can reuse the SAME guarded write path without
  // re-binding whenever the script changes.
  applyScriptTextRef.current = applyScriptText;

  /**
   * Take the offered words back (docs/app/keeping-work/storage-and-file-format.md#STOR-D10): the writer chose it. Through the
   * same guarded path as a restore, so what the buffer holds now becomes a
   * version first and the conflict floor still stands between these words and
   * a file that changed.
   */
  const recoverOffer = useCallback(async (): Promise<boolean> => {
    const offer = recoveryOfferRef.current;
    if (
      !offer ||
      activeScriptIdRef.current !== offer.scriptId ||
      playIdRef.current !== offer.playId
    )
      return false;
    const ok = await applyScriptText(offer.words);
    if (!ok) return false;
    const playId = playIdRef.current;
    if (offer.versionName === null && playId) {
      // The snapshot was these words' only home, and they are in the script now.
      await recovery.remove(offer.playId, offer.scriptId, offer.owner).catch(() => {});
    }
    if (recoveryOfferRef.current?.owner !== offer.owner) return true;
    setRecoveryOffer(recoveryQueueRef.current.shift() ?? null);
    setNotice("The unsaved changes are back in the script.");
    return true;
  }, [applyScriptText]);

  /** Decline the offered words. They were kept in Version History before being offered. */
  const discardOffer = useCallback(async () => {
    const offer = recoveryOfferRef.current;
    if (!offer) return;
    const playId = playIdRef.current;
    if (offer.versionName === null && playId) {
      try {
        await versions.snapshot(offer.playId, offer.scriptId, "recovery", offer.words);
        await recovery.remove(offer.playId, offer.scriptId, offer.owner);
      } catch (caught) {
        swallowed(caught);
        // Nowhere else to keep them: the offer stays up rather than let them go.
        setError(
          "Those changes couldn't be kept in Version History, so they're still being offered.",
        );
        return;
      }
    }
    if (recoveryOfferRef.current?.owner !== offer.owner) return;
    setRecoveryOffer(recoveryQueueRef.current.shift() ?? null);
    setNotice("Discarded — the changes are kept in Version History if you want them back.");
  }, []);

  // --- Versions (docs/app/keeping-work/storage-and-file-format.md#STOR-D10) ---
  const listVersions = useCallback(async (): Promise<VersionEntry[]> => {
    const sid = activeScriptIdRef.current;
    const playId = playIdRef.current;
    return sid && playId ? versions.list(playId, sid) : [];
  }, []);

  const readVersion = useCallback(async (name: string): Promise<string> => {
    const sid = activeScriptIdRef.current;
    const playId = playIdRef.current;
    if (!sid || !playId) throw new Error("no script open");
    return versions.read(playId, sid, name);
  }, []);

  /**
   * Pull back an earlier state: the current buffer becomes a version first
   * (`pre-restore`), then the version's content replaces the script through the
   * same guarded path every other write uses — the conflict floor holds and the
   * cards re-reconcile. Restoring is itself undoable from Version History.
   */
  const restoreVersion = useCallback(
    async (name: string): Promise<boolean> => {
      const sid = activeScriptIdRef.current;
      const playId = playIdRef.current;
      const session = sessionRef.current;
      if (!sid || !playId || !session) return false;
      try {
        await snapshotBuffer("pre-restore");
        const content = await versions.read(playId, sid, name);
        // The version belongs to the script it was chosen from. If the writer
        // has moved to another script meanwhile, it is not written anywhere.
        const ok = await applyScriptText(content, session);
        if (ok) setNotice("Version restored — the replaced state is one pull-back away.");
        return ok;
      } catch (e) {
        setError(raisedError(e, "E-VERSIONS"));
        return false;
      }
    },
    [applyScriptText, snapshotBuffer],
  );

  const saveDraft = useCallback(
    async (name: string): Promise<PlayOpResult> => {
      const id = activeScriptIdRef.current;
      const path = scriptPathRef.current;
      if (!id || !path) return { ok: false, said: "Open a script first." };
      if (readOnlyRef.current)
        return { ok: false, said: "This play is open read-only, so no draft can be saved in it." };
      // The draft is what is on disk, so every word goes there first.
      autosaveRef.current?.cancel();
      await flush();
      if (gateRef.current || sessionRef.current?.dirty)
        return {
          ok: false,
          said: "Some of this script's words aren't saved yet, so no draft was made. Answer what the script says about them, then try again.",
        };
      let read: { content: string; hash: string };
      try {
        read = await vault.read(path);
      } catch (e) {
        return {
          ok: false,
          said: `The script could not be read, so no draft was made. ${String(e)}`,
        };
      }
      const res = await runBinderOp((c) =>
        saveDraftItem(c, id, name, read.content, read.hash, new Date().toISOString()),
      );
      if (!res?.ok || !res.createdId)
        return {
          ok: false,
          said: (res && !res.ok && res.message) || "The draft could not be saved. Try again.",
        };
      return { ok: true, dir: res.createdId };
    },
    [flush, runBinderOp],
  );

  const draftView = useCallback(
    async (id: string): Promise<DraftView> => {
      const play = playRef.current?.data;
      const item = play ? findById(play.binder, id) : null;
      if (!play || !item) throw new Error("The draft is no longer in the binder.");
      const record = play.drafts?.[id] ?? null;
      const read = await vault.read(item.path);
      const source = record ? findById(play.binder, record.of) : null;
      let from: DraftView["from"] = null;
      if (source?.type === "script") {
        const text =
          source.id === activeScriptIdRef.current
            ? currentScriptText()
            : await vault
                .read(source.path)
                .then((r) => r.content)
                .catch(() => null);
        if (text !== null) from = { id: source.id, name: titleOf(source), text };
      }
      return {
        name: titleOf(item),
        record,
        text: read.content,
        from,
        changed: record !== null && record.sha256 !== read.hash,
      };
    },
    [currentScriptText],
  );

  /**
   * The script a draft was saved from takes the draft's words: opened first
   * when it is not in front, what it holds kept as a version (`pre-restore`),
   * then written through the same guarded path as a version's restore, so it
   * is undone from Version History (docs/app/keeping-work/storage-and-file-format.md#STOR-205).
   */
  const restoreDraft = useCallback(
    async (id: string): Promise<boolean> => {
      const play = playRef.current?.data;
      const item = play ? findById(play.binder, id) : null;
      const record = play?.drafts?.[id];
      const source = play && record ? findById(play.binder, record.of) : null;
      if (!item || !source || source.type !== "script") return false;
      try {
        const { content } = await vault.read(item.path);
        if (activeScriptIdRef.current !== source.id) await openScript(source);
        const session = sessionRef.current;
        if (activeScriptIdRef.current !== source.id || !session) return false;
        setActiveId(source.id);
        await snapshotBuffer("pre-restore");
        const ok = await applyScriptText(content, session);
        if (ok)
          setNotice(
            `“${titleOf(source)}” holds the draft “${titleOf(item)}” now. What it held is in Version History.`,
          );
        return ok;
      } catch (e) {
        setError(raisedError(e, "E-VERSIONS"));
        return false;
      }
    },
    [openScript, applyScriptText, snapshotBuffer],
  );

  const workingCopy = useCallback(
    async (id: string, name: string): Promise<PlayOpResult> => {
      const res = await runBinderOp((c) => workingCopyItem(c, id, name));
      if (!res?.ok || !res.createdId)
        return {
          ok: false,
          said: (res && !res.ok && res.message) || "The copy could not be made. Try again.",
        };
      const made = findById(res.play.binder, res.createdId);
      if (made) selectItem(made);
      return { ok: true, dir: res.createdId };
    },
    [runBinderOp, selectItem],
  );

  const historyTarget = useCallback(
    (docId: string): Pick<VersionsTarget, "current" | "restore"> | null => {
      if (docId === activeScriptIdRef.current)
        return {
          current: currentScriptText,
          // Checked when pressed, not when drawn: another script may be in
          // the editor by then, and this version is not one of its own.
          restore: async (name) =>
            activeScriptIdRef.current === docId ? restoreVersion(name) : false,
        };
      return versionsOf(docId);
    },
    [versionsOf, currentScriptText, restoreVersion],
  );

  /**
   * The play as pages, for the export dialog to show before anything is
   * written. Deliberately the same paginator call `exportScriptPdf` makes
   * rather than a cached result — the buffer may have moved since the last
   * save, and a preview that lags the script would be worse than none.
   */
  const layoutForExport = useCallback(
    (sidesFor?: string | readonly string[] | null, anonymous?: boolean): LayoutResult | null => {
      const doc = docRef.current;
      if (!doc || !scriptPathRef.current) return null;
      const source = sidesFor && sidesNames(sidesFor).length ? sidesDoc(doc, sidesFor) : doc;
      return paginateDoc(
        source,
        resolvedFormat.spec,
        anonymous ? anonymousMeta(layoutMetaShown, scriptTitle) : layoutMetaShown,
      );
    },
    [resolvedFormat, layoutMetaShown, scriptTitle],
  );

  /**
   * The front matter with each page as the store holds it now, not as the
   * page view last drew it, and the contents a page of it lists, as the
   * layout was given them.
   */
  const frontMatterHeld = useCallback((): FrontMatter => {
    const listed = listedRef.current;
    const fm = listed ? { ...frontMatterRef.current, ...listed } : frontMatterRef.current;
    if (!fm.pages && !fm.backPages) return fm;
    const asHeld = (page: FrontPageSource) => {
      const held = materialRecord(page.id);
      return held ? { ...page, text: held.content } : page;
    };
    return {
      ...fm,
      ...(fm.pages ? { pages: fm.pages.map(asHeld) } : {}),
      ...(fm.backPages ? { backPages: fm.backPages.map(asHeld) } : {}),
    };
  }, [materialRecord]);

  /**
   * The front matter as an export takes it: words still on their way from a
   * page's editor sent to its file first, then as the store holds it.
   */
  const frontMatterNow = useCallback(async (): Promise<FrontMatter> => {
    await flushAllMaterials();
    return frontMatterHeld();
  }, [flushAllMaterials, frontMatterHeld]);

  /** The .fountain an export would write, from what is in memory now. */
  const fountainText = useCallback((): string | null => {
    const doc = docRef.current;
    if (!doc || !scriptPathRef.current) return null;
    const fm = frontMatterHeld();
    return fountainWithPages(
      { frontMatter: withoutPageKeys(fm), doc },
      frontPageList(fm),
      backPageList(fm),
    );
  }, [frontMatterHeld]);

  const exportScript = useCallback(
    async (opts?: {
      pages?: number[] | null;
      front?: FrontSheet[];
      sidesFor?: string | readonly string[] | null;
      anonymous?: boolean;
      to?: "file" | "print";
      type?: ExportFileType;
    }) => {
      const doc = docRef.current;
      const scriptPath = scriptPathRef.current;
      const language = playRef.current?.data.settings.language ?? DEFAULT_PLAY_LANGUAGE;
      let exportFrontMatter = frontMatterRef.current;
      const printing = opts?.to === "print";
      // Printing is the PDF's; a .docx or .odt is only ever saved.
      const type: ExportFileType = printing ? "pdf" : (opts?.type ?? "pdf");
      if (!doc || !scriptPath) {
        setError(printing ? "No script open to print." : "No script open to export.");
        return;
      }
      setExporting(true);
      try {
        autosaveRef.current?.flushNow(); // the file reflects what's on disk
        exportFrontMatter = await frontMatterNow();
        const exportMeta = { ...layoutMeta, frontMatter: exportFrontMatter };
        const pages = opts?.pages ?? null;
        const sidesFor = opts?.sidesFor ? sidesNames(opts.sidesFor) : [];
        // The file name says what the file is — a sides export or an excerpt
        // can never be mistaken for (or overwrite) the full script beside it.
        // A print job carries the same name into the queue.
        const anonymous = !!opts?.anonymous;
        const name = exportBaseName(scriptFileBase(scriptPath), { sidesFor, pages, anonymous });
        const args = {
          doc: sidesFor.length ? sidesDoc(doc, sidesFor) : doc,
          spec: resolvedFormat.spec,
          meta: anonymous ? anonymousMeta(exportMeta, scriptTitle) : exportMeta,
          language,
          // Any export can carry the title, cast and setting sheets — sides
          // too, for an audition packet. None go unless they were asked for.
          frontMatter: anonymous
            ? anonymousFrontMatter(exportFrontMatter, layoutMeta.title || scriptTitle)
            : exportFrontMatter,
          frontSheets: opts?.front ?? [],
          pages,
        };
        if (type !== "pdf") {
          // Lazy-loaded like the PDF path, so none of it is in the editor's startup.
          const { exportScriptDocument } = await import("../wordproc");
          const saved = await exportScriptDocument(type, {
            ...args,
            suggestedName: `${name}.${type}`,
          });
          // No report event: counting these would add one to the closed list
          // (docs/app/formatting/formats-and-layout.md#FMT-D109).
          if (saved) setNotice(`Exported ${saved}`);
          return;
        }
        // Lazy-loaded so pdf-lib stays out of the editor's startup path.
        const { exportScriptPdf, printScriptPdf } = await import("../pdf");
        if (printing) {
          await printScriptPdf({ ...args, jobTitle: name });
          return;
        }
        const saved = await exportScriptPdf({ ...args, suggestedName: `${name}.pdf` });
        if (saved) {
          setNotice(`Exported ${saved}`);
          // An anonymous fact, sent only if reports are on (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D3).
          pdfExported(
            sidesFor.length ? "sides" : pages ? "range" : "whole",
            resolvedFormat.spec.id,
          );
        }
      } catch (e) {
        setError(
          printing
            ? `Printing failed: ${String(e)}`
            : type === "docx"
              ? `.docx export failed: ${String(e)}`
              : type === "odt"
                ? `.odt export failed: ${String(e)}`
                : type === "rtf"
                  ? `.rtf export failed: ${String(e)}`
                  : `PDF export failed: ${String(e)}`,
        );
      } finally {
        setExporting(false);
      }
    },
    [resolvedFormat, layoutMeta, scriptTitle, frontMatterNow],
  );

  /**
   * The open script as one Fountain file with its pages before the script in
   * it, for any Fountain app (docs/app/formatting/formats-and-layout.md#FMT-225).
   * Its title page is the script's as it is written once its pages are files:
   * pages still in the title page's keys go out as pages, not as those keys too.
   * No report event, as for a .docx or .odt.
   */
  const exportFountain = useCallback(async () => {
    const doc = docRef.current;
    const scriptPath = scriptPathRef.current;
    if (!doc || !scriptPath) {
      setError("No script open to export.");
      return;
    }
    setExporting(true);
    try {
      autosaveRef.current?.flushNow(); // the file reflects what's on disk
      const fm = await frontMatterNow();
      const text = fountainWithPages(
        { frontMatter: withoutPageKeys(fm), doc },
        frontPageList(fm),
        backPageList(fm),
      );
      const name = `${baseName(scriptPath).replace(/\.fountain$/, "")}.fountain`;
      const saved = await exporter.saveFile(name, new TextEncoder().encode(text), "fountain");
      if (saved) setNotice(`Exported ${saved}`);
    } catch (e) {
      setError(`Fountain export failed: ${String(e)}`);
    } finally {
      setExporting(false);
    }
  }, [frontMatterNow]);

  // --- watcher listeners (unit C/F) ---
  //
  // Subscribing is async, so cleanup can run before the unsubscribe function
  // exists; a handle that arrives after teardown must unsubscribe itself.
  // Without that, every re-run of this effect (it depends on reloadFromDisk,
  // which changes with the open script) left the previous listener attached —
  // so each external change ran the whole handler, and its play-file read, once
  // per leaked listener. It compounds: the more the app writes, the slower
  // every subsequent write gets.
  /**
   * The Plays folder looked at again, once a burst of a sync client's files
   * has settled, and its plays listed, while the Plays screen is up.
   */
  const lookForPlaysSoon = useCallback(() => {
    if (playsTimerRef.current) clearTimeout(playsTimerRef.current);
    const root = vaultRootRef.current;
    // Still on the Plays screen, and the vault still open at the Plays folder:
    // a play being opened has the vault at its own folder before it is the
    // play open, and a look then listed that folder, found no plays in it and
    // left "No plays here yet" under the open, for as long as its file took
    // to come down from the cloud (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
    const onPlaysFolder = () =>
      playDirRef.current === null &&
      vaultRootRef.current === root &&
      !!root &&
      !!activeRootRef.current &&
      samePath(activeRootRef.current, root);
    playsTimerRef.current = setTimeout(() => {
      playsTimerRef.current = null;
      if (!onPlaysFolder()) return;
      void lookAtPlays()
        .then((found) => {
          if (found && onPlaysFolder()) setPlays(found);
        })
        .catch(() => {
          /* unreadable for now: the next change, or the next look, lists them */
        });
    }, PLAYS_SETTLE_MS);
  }, [lookAtPlays]);
  lookForPlaysRef.current = lookForPlaysSoon;

  /**
   * The PLAY FILE read and taken up whole: its binder shown, the open script's
   * cards and cast, and the open script and sheets following their rows. A
   * change of it from outside comes here, and so does a version of the page's
   * own that may not be the newest (takeWritten).
   */
  const takePlayFromDisk = useCallback(
    async (playPath: string): Promise<void> => {
      const seen = playRef.current;
      const fresh = await readPlayFile(playPath);
      if (playPathRef.current !== playPath) return;
      // A version was taken up while this read was out: one of this page's own
      // writes, answered. Which of the two is newer only the disk can say, so it
      // is read again (takeWritten has the other half of this).
      if (playRef.current !== seen) return takePlayFromDiskRef.current(playPath);
      if (fresh.status !== "valid" && fresh.status !== "unsupported") {
        readOnlyRef.current = true;
        setReadOnly(true);
        setError(
          "This play's details changed and could not be read. Reopen the play to review the original file.",
        );
        return;
      }
      if (fresh.hash === playRef.current?.hash) return; // our own echo
      readOnlyRef.current = fresh.status === "unsupported";
      setReadOnly(readOnlyRef.current);
      playRef.current = fresh;
      setBinder(fresh.data.binder);
      setDrafts(fresh.data.drafts ?? {});
      const scriptId = activeScriptIdRef.current;
      const doc = docRef.current;
      if (scriptId && doc) {
        setCards(reconcileCards({ doc, prior: scriptDataFor(fresh.data, scriptId) }).cards);
        setCastHidden(scriptDataFor(fresh.data, scriptId).castHidden ?? []);
        setVersionPrint((scriptDataFor(fresh.data, scriptId).versionPrint as VersionPrint) ?? null);
      }
      // Renamed or moved somewhere else — another Mac, the iPad. The open
      // script and every open sheet follow their rows, as they do after a
      // rename made here; left at the old path, the next autosave recreated
      // the old file with the new words.
      const moved = scriptId ? findById(fresh.data.binder, scriptId) : null;
      if (moved?.path && moved.path !== scriptPathRef.current && sessionRef.current) {
        scriptPathRef.current = moved.path;
        setScriptPathState(moved.path);
        setScriptTitle(titleOf(moved));
        recoveryRef.current?.moved(moved.path);
      }
      materials.applyBinder(fresh.data.binder, false);
    },
    [materials.applyBinder],
  );
  takePlayFromDiskRef.current = takePlayFromDisk;

  // Extracted so the foreground rescan (below) can feed it too. There must be
  // exactly ONE place that judges "the file changed under us" — docs/app/keeping-work/storage-and-file-format.md#STOR-104 is not
  // something to re-implement per platform.
  const handleExternalChange = useCallback(
    (e: { root?: string; relPath: string; hash: string | null; revalidated?: boolean }) => {
      if (e.root && (!activeRootRef.current || !samePath(e.root, activeRootRef.current))) return;
      // On the Plays screen, a play that comes or goes is listed with nothing
      // pressed: a sync client brings a play down from another device a file at
      // a time, often after the app has opened, and the folder is what lists
      // the plays (docs/app/keeping-work/storage-and-file-format.md#STOR-21).
      if (playDirRef.current === null && /^[^/]+\/[^/]+\.proscenium$/i.test(e.relPath))
        lookForPlaysSoon();
      const session = sessionRef.current;
      const changes = changesRef.current;
      const gen = workspaceGenRef.current;
      const knownPaths = [
        playPathRef.current,
        scriptPathRef.current,
        outline.record()?.path,
        ...materials.paths(),
        ...flatten(playRef.current?.data.binder ?? []).map((item) => item.path),
      ].filter((path): path is string => typeof path === "string");
      const eventPath = matchingPath(e.relPath, new Set(knownPaths)) ?? e.relPath;
      // A page of the open script changed: the page view reads its folder again.
      if (
        frontPageItems(
          playRef.current?.data.binder ?? [],
          playRef.current?.data ?? null,
          activeScriptIdRef.current,
        )?.some((item) => pathKey(item.path) === pathKey(eventPath)) ||
        backPageItems(
          playRef.current?.data.binder ?? [],
          playRef.current?.data ?? null,
          activeScriptIdRef.current,
        ).some((item) => pathKey(item.path) === pathKey(eventPath))
      )
        pagesHeardRef.current();
      // A page's file changed: its tags are read again for the binder, and
      // one no row holds yet is read afresh once a row takes its path.
      if (
        taggableItems(playRef.current?.data.binder ?? []).some(
          (item) => pathKey(item.path) === pathKey(eventPath),
        )
      )
        tagsHeardNowRef.current(eventPath);
      else tagsForgetRef.current(eventPath);
      // The bytes may be unchanged during an external case/NFC rename. Still
      // reconcile so every open buffer follows the disk's actual spelling.
      if (e.relPath !== eventPath && affectsBinder(e.relPath)) {
        if (reconcileTimerRef.current) clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = setTimeout(
          () => void reconcileNowRef.current(),
          RECONCILE_DEBOUNCE_MS,
        );
      }

      /**
       * The review floor. Runs for EVERY external
       * change to a play file, before any of the branches below decide what to
       * do about it — that ordering is the point: the ledger observes, it never
       * gates, and nothing downstream can opt out of being observed.
       *
       * It deliberately does not block. The file has already changed by the
       * time we hear; what the writer gets is a record of what they had and a
       * one-click way back. An event whose bytes match what the writer last saw
       * — a start-up scan, a return to the app — records nothing (record.ts).
       */
      if (changes && e.hash !== null && isReviewable(e.relPath)) {
        // When it was heard, not when its read came back: every version kept
        // in reaction to it is stamped later, so the two have one order
        // (review/timeline.ts counts on it).
        const heardIso = new Date().toISOString();
        // What the writer last saw, read as the change is heard: the reload it
        // sets off below writes the new text as the baseline (applyLoaded), and
        // a read after the file's would race that write and could lose.
        const heard = changes.readBaseline(e.relPath);
        heard.catch(() => {}); // answered, or failed, in the record below
        // A change heard while the one before it to this file is still being
        // recorded began from what that one left, which that record has not
        // made the baseline yet. Read against the baseline, it carried the
        // change before it, and the two read as apart, not as one burst
        // (docs/app/keeping-work/storage-and-file-format.md#STOR-184).
        const key = `${changes.playId}\n${pathKey(e.relPath)}`;
        const prior = recordingRef.current.get(key);
        const before = prior ? prior.then((left) => left ?? heard) : heard;
        before.catch(() => {});
        // The bytes this event was about are gone already: what replaced
        // them is told by its own event, or is a save of the app's, whose
        // baseline it writes itself. Recorded against a baseline its own
        // save had not yet moved, a save of the app's read as a change
        // from outside.
        const fresh = vault.read(e.relPath).then((f) => (f.hash === e.hash ? f : null));
        const left = fresh.then(
          (f) => f?.content ?? null,
          () => null,
        );
        recordingRef.current.set(key, left);
        void (async () => {
          try {
            const read = await fresh;
            if (!read) return;
            const entry = await recordExternalChange(changes, {
              path: e.relPath,
              after: read.content,
              afterHash: read.hash,
              nowIso: heardIso,
              before,
            });
            if (entry && gen === workspaceGenRef.current) setLedger((prev) => [...prev, entry]);
          } catch (caught) {
            swallowed(caught);
            /* unreadable right now: nothing to record, and nothing is gated */
          } finally {
            if (recordingRef.current.get(key) === left) recordingRef.current.delete(key);
          }
        })();
      }
      /*
       * The PLAY FILE has other legitimate writers — another tool setting card
       * fields, a sync, another device. Adopt their version at once.
       *
       * That keeps the board live, and (the part that was missing before) keeps
       * our expected hash honest: ignoring these left the app asserting a stale
       * hash on every autosave tick, colliding forever.
       */
      const playPath = playPathRef.current;
      if (playPath && eventPath === playPath) {
        void takePlayFromDisk(playPath);
        return;
      }
      // Each document session applies its own dirty-buffer and hash checks.
      if (materials.onExternal(eventPath, e.hash)) return;
      if (outline.onExternal(eventPath, e.hash)) return;

      if (!session || eventPath !== scriptPathRef.current) {
        // It may be a material that appeared, moved, or vanished — a character
        // sheet arriving is exactly this event. Debounced, because a tool
        // writing several files produces several events for one intention.
        if (affectsBinder(e.relPath)) {
          if (reconcileTimerRef.current) clearTimeout(reconcileTimerRef.current);
          reconcileTimerRef.current = setTimeout(
            () => void reconcileNowRef.current(),
            RECONCILE_DEBOUNCE_MS,
          );
          // A material changed under us, which the appearances sync also cares
          // about: anything that ADDS `## Appearances` to an existing sheet
          // changes neither the script nor the binder, so without this the
          // section it just asked for would stay empty until the next edit to
          // the play.
          setMaterialsTick((n) => n + 1);
        }
        return;
      }
      if (e.hash === null) {
        // The open script's file went away: deleted, or — as a sync delivers a
        // rename — gone from here a moment before the play file says where to.
        // There is nothing to reload, and the buffer keeps every word (docs/app/keeping-work/storage-and-file-format.md#STOR-104). The
        // binder walk says what happened; a rename's play file re-points us.
        const decision = session.onExternalChange(null);
        if (decision.kind === "dirty-gate") {
          setGate(true);
          setStatus("conflict");
          void recoveryRef.current?.writeNow();
        }
        if (reconcileTimerRef.current) clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = setTimeout(
          () => void reconcileNowRef.current(),
          RECONCILE_DEBOUNCE_MS,
        );
        return;
      }
      const decision = session.onExternalChange(e.hash, { revalidated: e.revalidated });
      if (decision.kind === "reload") void reloadFromDisk();
      else if (decision.kind === "dirty-gate") {
        setGate(true);
        setStatus("conflict");
      }
    },
    [reloadFromDisk, takePlayFromDisk, materials.onExternal, outline.onExternal, lookForPlaysSoon],
  );
  handleExternalChangeRef.current = handleExternalChange;

  useEffect(() => {
    let dead = false;
    const offs: (() => void)[] = [];
    const track = (p: Promise<() => void>) => {
      void p
        .then((off) => {
          if (dead) off();
          else offs.push(off);
        })
        .catch((e: unknown) => {
          // Changes made outside may go unseen, so the writer is told. Said once; the
          // hash check on every save still stands.
          if (!dead)
            setError(`Proscenium couldn't watch the folder for changes made outside: ${String(e)}`);
        });
    };
    track(onExternalChange(handleExternalChange));
    track(
      onConflictCopy((e) => {
        if (e.root && e.root !== activeRootRef.current) return;
        setConflictCopies((c) => (c.includes(e.relPath) ? c : [...c, e.relPath]));
      }),
    );
    return () => {
      dead = true;
      for (const off of offs) off();
    };
  }, [handleExternalChange]);

  /**
   * The app's own writes are what the writer has, so each one moves its file's
   * Changes baseline, whichever part of the app made it (own-writes.ts). The
   * store is the play the write was sent to, which is the folder it landed in.
   */
  useEffect(
    () =>
      onOwnWrite(({ playId, rel, content }) => {
        if (isReviewable(rel)) void openChanges(playId).writeBaseline(rel, content);
      }),
    [],
  );

  /**
   * Revalidate every displayed file on foreground and watcher recovery. A
   * desktop watcher improves freshness; it cannot replace this check, because a watcher can fail or drop events.
   * Every hash goes through the same dirty-buffer policy as a normal event.
   */
  useEffect(() => {
    let cancelled = false;
    let running = false;
    let again = false;
    const rescan = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          const generation = workspaceGenRef.current;
          const paths = [
            scriptPathRef.current,
            playPathRef.current,
            outline.record()?.path,
            ...materials.paths(),
          ].filter((path): path is string => !!path);
          await revalidateFiles(
            paths,
            vault.read,
            handleExternalChange,
            () => !cancelled && workspaceGenRef.current === generation,
            writeState,
          );
          if (!cancelled && workspaceGenRef.current === generation) void reconcileNowRef.current();
        } while (again && !cancelled);
      } finally {
        running = false;
      }
    };
    const onForeground = () => {
      if (document.visibilityState !== "visible") return;
      // Back on the Plays screen: what came down meanwhile is listed too.
      if (playDirRef.current === null) lookForPlaysSoon();
      void rescan();
      // And iCloud is asked at once for what changed on other devices meanwhile.
      cloudRef.current?.nudge();
    };
    // What came down from iCloud is checked as a change from outside is.
    rescanRef.current = () => void rescan();
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    let off: (() => void) | undefined;
    void watcherHealth
      .onState((health) => {
        if (health.root === activeRootRef.current) void rescan();
      })
      .then((stop) => {
        if (cancelled) stop();
        else off = stop;
      });
    return () => {
      cancelled = true;
      rescanRef.current = null;
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
      off?.();
    };
  }, [handleExternalChange, lookForPlaysSoon]);

  /**
   * Which scenes carry a mark, and the newest changes from outside the script
   * can draw on itself
   * (docs/app/keeping-work/storage-and-file-format.md#STOR-185).
   *
   * Derived from the ledger for the OPEN script only — a change to a
   * character sheet has no scene to point at. Recomputed when the ledger moves,
   * never stored: this is a view of the ledger, not a second copy of it. Each
   * is ONE comparison: the scenes from before the first change the writer has
   * not seen, the redline across the newest burst. Laid one over another,
   * forty changes drew the same cut line forty times.
   */
  useEffect(() => {
    const path = scriptPath;
    const changes = changesRef.current;
    if (!path || !changes) {
      setChangedScenes((prev) => (prev.size === 0 ? prev : new Set()));
      setTracked(null);
      return;
    }
    const list = changesTo(ledger, path, samePath);
    const unseen = list.filter((e) => e.status === "pending");
    const texts: ChangeTexts = { before: changes.readBefore, after: changes.readAfter };
    let dead = false;
    void (async () => {
      let scenes = new Set<number>();
      let next: { ids: string[]; texts: { before: string; after: string } } | null = null;
      const current = async () => {
        try {
          return (await vault.read(path)).content;
        } catch (caught) {
          swallowed(caught);
          return null;
        }
      };
      try {
        const first = unseen[0];
        const before = first ? await texts.before(first.id) : null;
        const now = before === null ? null : await current();
        if (before !== null && now !== null) scenes = touchedScenes(before, now);
        const burst = await newestBurst(list, texts);
        const read = burst.length ? await burstTexts(burst, texts, null, current) : null;
        // Offered only when it has something to draw: a change to the title
        // page alone changes no element of the script.
        if (read && scriptRedline(read.before, read.after).changes > 0)
          next = { ids: burst.map((e) => e.id), texts: read };
      } catch (caught) {
        swallowed(caught);
        /* a script we cannot read carries no marks */
      }
      if (dead) return;
      setChangedScenes((prev) =>
        prev.size === scenes.size && [...scenes].every((s) => prev.has(s)) ? prev : scenes,
      );
      setTracked((prev) =>
        prev &&
        next &&
        prev.ids.join() === next.ids.join() &&
        prev.texts.before === next.texts.before &&
        prev.texts.after === next.texts.after
          ? prev
          : next,
      );
    })();
    return () => {
      dead = true;
    };
  }, [ledger, scriptPath]);

  /*
   * Whether each change to a file began from what the one before it left: read
   * once per pair, since neither text ever changes, and again for a new play.
   */
  const [ledgerJoins, setLedgerJoins] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const joinsRef = useRef<{ store: ChangesStore | null; known: Map<string, boolean> }>({
    store: null,
    known: new Map(),
  });
  useEffect(() => {
    const changes = changesRef.current;
    if (!changes) return;
    if (joinsRef.current.store !== changes) {
      joinsRef.current = { store: changes, known: new Map() };
      setLedgerJoins(new Map());
    }
    const known = joinsRef.current.known;
    const sorted = [...ledger].sort(
      (a, b) => Date.parse(a.ts) - Date.parse(b.ts) || a.id.localeCompare(b.id),
    );
    const pairs: [LedgerEntry, LedgerEntry][] = [];
    const lastOf = new Map<string, LedgerEntry>();
    for (const e of sorted) {
      const prev = [...lastOf.entries()].find(([path]) => samePath(path, e.path))?.[1];
      if (prev && !known.has(joinKey(prev.id, e.id))) pairs.push([prev, e]);
      for (const path of lastOf.keys()) if (samePath(path, e.path)) lastOf.delete(path);
      lastOf.set(e.path, e);
    }
    if (!pairs.length) return;
    let dead = false;
    void Promise.all(
      pairs.map(async ([prev, next]) => {
        const [left, began] = await Promise.all([
          changes.readAfter(prev.id),
          changes.readBefore(next.id),
        ]);
        // Kept before after-texts were: nothing to say, and Changes falls back.
        if (left !== null && began !== null) known.set(joinKey(prev.id, next.id), left === began);
      }),
    ).then(() => {
      if (!dead && joinsRef.current.known === known) setLedgerJoins(new Map(known));
    });
    return () => {
      dead = true;
    };
  }, [ledger]);

  // While it is on, a change that joins the burst it draws is drawn, and so seen.
  useEffect(() => {
    if (showTracked && tracked) markChanges(tracked.ids, "kept");
  }, [showTracked, tracked, markChanges]);

  // Another script in front, or nothing left to draw: the redline is put away.
  useEffect(() => {
    setShowTrackedState(false);
  }, [scriptPath]);
  useEffect(() => {
    if (!tracked) setShowTrackedState(false);
  }, [tracked]);

  /**
   * Keep each character sheet's `## Appearances` current.
   *
   * Keyed on `cards` — which moves after every successful save — plus the
   * binder, so adding a sheet fills it in without touching the script. The sync
   * is a no-op when nothing moved (it compares before writing), so the common
   * case costs one read per sheet and no file events.
   */
  const appearanceInputsRef = useRef({ binder, cards });
  appearanceInputsRef.current = { binder, cards };
  useEffect(() => {
    if (!root || mode !== "workspace" || readOnly) return;
    // THROTTLE, not a debounce — see the note on scheduleThrottled. `binder`
    // and `cards` both move while the app is working (an autofile pass files
    // several materials, each a new binder), and a debounce would have its
    // timer reset out from under it every time and never fire at all.
    scheduleThrottled(appearancesTimerRef, APPEARANCES_DEBOUNCE_MS, () => {
      const { binder: b, cards: c } = appearanceInputsRef.current;
      const appearances = computeAppearances(docRef.current, c);
      void syncAppearances({
        binder: b,
        appearances,
        // Adopt a sheet we have open, so the buffer on screen matches disk
        // without waiting for a watcher — browser dev and iOS have none.
        onWrote: (path, content, hash) => adoptMaterialWrite(path, content, hash),
        // Not a sheet with words of the writer's own not yet saved: rewriting
        // it under them is how those words were lost. It syncs once they land.
        skip: (path) => {
          const id = idForMaterialPath(path);
          return id !== null && (materialUnsaved(id) || materials.hasGate(id));
        },
      });
    });
  }, [root, mode, readOnly, binder, cards, materialsTick]);

  // Flush on blur/quit (docs/app/keeping-work/storage-and-file-format.md#STOR-D10), and as the page is hidden or put away,
  // as the documents do (MaterialEditor.tsx): a system that suspends an app
  // the writer leaves may end it there without a word, and what autosave's
  // wait had not written would go with it. And back in the window, saves the
  // disk refused try again: the writer was most likely in Finder unlocking the
  // file, or making room, as the toast asked — "it will save once" is kept
  // without waiting for the next keystroke.
  useEffect(() => {
    const onBlur = () => autosaveRef.current?.flushNow();
    const onHidden = () => {
      if (document.visibilityState === "hidden") onBlur();
    };
    const onFocus = () => {
      for (const key of refusedRef.current.keys()) {
        if (key.startsWith("script:")) flushRef.current();
        else if (key === "outline") void outline.flush();
        else void materials.flushMaterial(key.slice("sheet:".length));
      }
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("beforeunload", onBlur);
    window.addEventListener("pagehide", onBlur);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("beforeunload", onBlur);
      window.removeEventListener("pagehide", onBlur);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);

  // Unsaved-work beacon for the installer: "unsafe to replace the
  // app" while words exist anywhere the disk does not have them — the script
  // (dirty, mid-write, behind its banner), any open sheet, the outline
  // scratchpad. It used to read the one status line, which a sheet that had
  // just saved set to "Saved" over a script still unsaved. Sent on change only.
  const beaconRef = useRef<boolean | null>(null);
  const confirmSaveState = async (force = true) => {
    const unsafe =
      // The forced acknowledgement follows settleForQuit. React may still
      // display its earlier "Saving" render; the live buffer refs decide it.
      (!force && (status === "dirty" || status === "saving" || status === "conflict")) ||
      !!sessionRef.current?.dirty ||
      gateRef.current ||
      materials.unsafe() ||
      outline.unsafe();
    if (!force && unsafe === beaconRef.current) return;
    beaconRef.current = unsafe;
    await settings.setBufferState(unsafe);
  };
  syncBeaconRef.current = () => {
    void confirmSaveState(false).catch(() => {});
  };
  useEffect(() => syncBeaconRef.current(), [status, gate, materialGates, outlineGate]);

  /** These transitions join the existing queue; a failed settlement never opens another root. */
  const openPractice = async (session?: string, create = false) => {
    const practiceRoot = session
      ? await tutorials.session(session, create)
      : await tutorials.root();
    const before = {
      root: practiceRootRef.current,
      session: practiceSessionRef.current,
      source: practiceSourceRef.current,
      practicing: practiceRef.current,
      returning: practiceReturnRef.current,
    };
    if (!practiceRef.current)
      practiceReturnRef.current = {
        base: vaultRootRef.current,
        dir: playDirRef.current,
        script: scriptPathRef.current,
      };
    practiceRootRef.current = practiceRoot;
    practiceSessionRef.current = session;
    practiceRef.current = true;
    setPracticing(true);
    const rollback = () => {
      practiceRootRef.current = before.root;
      practiceSessionRef.current = before.session;
      practiceSourceRef.current = before.source;
      practiceRef.current = before.practicing;
      setPracticing(before.practicing);
      practiceReturnRef.current = before.returning;
    };
    try {
      if (!(await openAny(practiceRoot))) {
        rollback();
        return false;
      }
      if (vaultRootRef.current !== practiceRoot)
        throw new Error("The practice folder could not be opened.");
      practiceSourceRef.current = null;
      return true;
    } catch (e) {
      if (vaultRootRef.current !== practiceRoot) rollback();
      throw e;
    }
  };
  const startPractice = async (
    _title: string,
    script: string,
    resumeDir?: string,
    resumedSession?: string,
  ) => {
    const session = resumeDir ? resumedSession : ulid();
    if (!(await openPractice(session, !resumeDir))) return null;
    const dir = resumeDir ?? "Practice Play";
    if (!resumeDir)
      await scaffoldPlayAt(dir, dir, new Date().toISOString(), script, "stage-us-modern", null);
    const found = await discoverPlays();
    setPlays(found);
    const play = found.find((p) => p.dir === dir);
    if (!play)
      throw new Error(
        "This practice could not be opened. Earlier files have not been changed; check Saved Practice.",
      );
    await enterPlay(play);
    if (playIdRef.current !== play.id) return null;
    practiceSourceRef.current = { session, dir };
    return { id: play.id, dir: play.dir, session };
  };
  const keepPractice = async (title: string) => {
    const source = practiceSourceRef.current;
    const base = practiceReturnRef.current?.base;
    const manifest = playPathRef.current;
    if (!practiceRef.current || !source || !base || !manifest || readOnlyRef.current)
      throw new Error("Open a practice and choose a Plays folder before keeping a copy.");
    if (!(await teardownWorkspace(true)))
      throw new Error(
        "Save or resolve the pending edits before keeping a copy. Your practice stays here.",
      );
    let copy: { dir: string; base: string } | null = null;
    let failure: unknown;
    try {
      const captured = await copyPractice.capture(manifest);
      await vault.open(base);
      copy = { dir: await copyPractice.install(source, title, captured), base };
    } catch (e) {
      failure = e;
    }
    // The original stays the active practice. Opening the verified copy is a
    // separate choice; failed or partial copies never consume the original.
    try {
      const opened = await startPractice("Practice Play", "", source.dir, source.session);
      if (!opened)
        throw new Error(
          "The original practice could not be reopened. It remains in Saved Practice.",
        );
    } catch (e) {
      throw new Error(
        [failure, copy ? "The copy is in your Plays folder." : null, String(e)]
          .filter(Boolean)
          .join(" "),
      );
    }
    if (failure) throw failure;
    if (!copy) throw new Error("The copy was not completed. The original practice is kept.");
    return copy;
  };
  const stopPractice = async () => {
    const prior = practiceReturnRef.current;
    if (!practiceRef.current) return true;
    if (prior?.base) {
      returningFromPractice.current = true;
      try {
        if (!(await openAny(prior.base))) return false;
        if (prior.dir) {
          const play = (await discoverPlays()).find((p) => p.dir === prior.dir);
          if (play) await enterPlay(play, prior.script);
          else setNotice("Your previous play is no longer available. Choose a play from the list.");
        }
      } finally {
        returningFromPractice.current = false;
      }
    } else {
      if (!(await teardownWorkspace())) return false;
      setRoot(null);
      setVaultRoot(null);
      vaultRootRef.current = null;
      setPlays([]);
    }
    practiceRef.current = false;
    setPracticing(false);
    practiceReturnRef.current = null;
    return true;
  };

  return {
    practicing,
    startPractice: (title, script, dir, session) =>
      line(() => startPractice(title, script, dir, session)),
    keepPractice: (title) => line(() => keepPractice(title)),
    canKeepPractice: practicing && !!practiceSourceRef.current && !!practiceReturnRef.current?.base,
    openPracticeCopy: (copy) =>
      line(async () => {
        if (!(await stopPractice())) return false;
        return openPlayByDir(copy.dir, null, copy.base);
      }),
    stopPractice: () => line(stopPractice),
    isPractice: (id) =>
      practiceRef.current &&
      playIdRef.current === id &&
      vaultRootRef.current === practiceRootRef.current,
    browsePractice: () => line(() => openPractice()),
    mode,
    vaultRoot,
    plays,
    // Everything that closes what is open and reopens the vault somewhere else
    // waits its turn (one-at-a-time.ts).
    enterPlay: (play) => line(() => enterPlay(play)),
    playSettled,
    backToVault: () => void line(() => backToVault()),
    createPlay: (title, script, keep, shape) =>
      void line(() => createPlay(title, script, keep, shape)),
    createPlayFrom: (title, script, keep, shape) =>
      line(() => createPlay(title, script, keep, shape)),
    openPlayByDir: (dirName, script, inFolder) =>
      line(() => openPlayByDir(dirName, script, inFolder)),
    adoptPlaysFolder: (path) => line(() => adoptPlaysFolder(path)),
    playsFolderHint,
    // The folder the question on screen is about, from this render: the ref
    // moves to the next folder a moment before the screen does.
    openFolderBelow: (dir) => line(() => openFolderBelow(playsFolderHint ? vaultRoot : null, dir)),
    keepPlaysFolder: () => {
      if (playsFolderHint && vaultRoot) setKeptFolder(vaultRoot);
    },
    lookingBelow: vaultRoot !== null && foldersBelow === null,
    cloudDownload: cloud,
    openingWait,
    cancelOpening,
    keepDownloaded,
    // The service that keeps the Plays folder, by name; an iPad's folder in
    // iCloud Drive before its facts have come.
    cloudWhere: providerName(playsProviders[0] ?? "icloud"),
    booted,
    updatePlay: (dir, patch) => void updatePlay(dir, patch),
    root,
    playId: mode === "workspace" ? playIdRef.current : null,
    playTitle,
    binder,
    ledger,
    changedScenes,
    showTracked,
    setShowTracked,
    trackedRedline: showTracked ? (tracked?.texts ?? null) : null,
    trackedIds: tracked?.ids ?? NO_IDS,
    ledgerJoins,
    hasTrackedChanges:
      showTracked ||
      (!!tracked &&
        tracked.ids.some((id) => ledger.find((e) => e.id === id)?.status === "pending")),
    changeDiff,
    markSeen,
    revertChange,
    canRevert,
    missingItems,
    newlyFiled,
    acknowledgeFiled,
    cast,
    activeId,
    readOnly,
    rawPlay,
    closeRawPlay: () => setRawPlay(null),
    retryRawPlay: () => {
      if (!rawPlay) return;
      const play = rawPlay.play;
      setRawPlay(null);
      void line(() => enterPlay(play));
    },
    revealRawPlay: () => {
      if (rawPlay)
        void vault
          .reveal(rawPlay.play.dir + "/" + rawPlay.play.file)
          .catch((e) => setError(raisedError(e, "E-REVEAL")));
    },
    conflictCopies,
    loadOther,
    keepOther,
    trashOther,
    preserved,
    error,
    scriptTitle,
    scriptPath,
    // While the disk refuses a save, "Saved" or "Editing…" would say the words
    // are on their way as usual. A banner, or a retry in flight, says more.
    status: refusedSaves > 0 && status !== "conflict" && status !== "saving" ? "unsaved" : status,
    gate,
    editable: !!scriptPathRef.current && !!root && !readOnly,
    recoveryOffer,
    recoverOffer,
    discardOffer: () => void discardOffer(),
    versionsOf,
    historyDocs,
    activeScriptId,
    readHistoryVersion,
    historyTarget,
    outlineNoteId: outlineNotePath ? (outline.record()?.id ?? null) : null,
    listVersions,
    readVersion,
    restoreVersion,
    currentScriptText,
    view,
    cards,
    setView,
    openScene,
    openComment,
    editor,
    openFind,
    setCard: (sceneId, partial) => void setCard(sceneId, partial),
    reorderScene: (from, to) => void reorderScene(from, to),
    editSynopsis: (ordinal, text) => void editSynopsis(ordinal, text),
    addScene: (title) => void addScene(title),
    format: resolvedFormat.spec,
    formats: registry.list(),
    setFormat: (id) => void setFormat(id),
    playLanguage: playRef.current?.data.settings.language ?? DEFAULT_PLAY_LANGUAGE,
    savePlayLanguage,
    formatWarnings,
    fontNotice: scriptFontNotice,
    paginated,
    setPaginated,
    layoutMeta: layoutMetaShown,
    frontMatter: frontMatterShown,
    contentsNow,
    saveFrontMatter,
    openScriptKey,
    addToCharactersPage,
    appendToFrontPage,
    castKeptNow,
    saveCastKept,
    versionPrint: versionPrintShown,
    savePlayVersion,
    patchFrontMatter,
    frontPages,
    materializeFrontMatter,
    settleLeftKeys,
    addFrontPage,
    movePageToSide,
    pageFolderOf: pageFolderNow,
    holdFrontPage,
    rewritePage,
    castAppearances,
    castWeights,
    scenePages,
    runningTime,
    sceneCount: cards.length,
    wholeScript: wholeScriptNow,
    castHidden,
    hideFromCast,
    unhideFromCast,
    layoutForExport,
    exportScript: (opts) => void exportScript(opts),
    exportFountain: () => void exportFountain(),
    fountainText,
    exporting,
    notice,
    dismissNotice: () => setNotice(null),
    openMaterials,
    pageTags,
    saveMaterial,
    setMaterialField,
    editMaterialTags,
    setMaterialDirty,
    registerMaterialBuffer,
    flushMaterial,
    materialGates,
    resolveMaterialGate: (id, choice) => void resolveMaterialGate(id, choice),
    closeMaterial,
    settleForQuit,
    confirmSaveState,
    outlineBody,
    outlineNotePath,
    saveOutlineNote,
    outlineReset,
    outlineReady: !outlineLoading,
    outlineGate,
    resolveOutlineGate: (choice) => void resolveOutlineGate(choice),
    registerOutlineBuffer,
    setOutlineDirty,
    openFolder: () => void line(() => openFolder()),
    openCloudFolder: () => void line(() => openCloudFolder()),
    cloudRoot,
    suggestedFolder,
    openDocumentsFolder: () => void line(() => openDocumentsFolder()),
    wherePlaysLive,
    playsProvider: providerKind(playsProviders),
    selectItem,
    onEditorReady,
    onEditorChange,
    onSaveShortcut,
    loadTheirs,
    keepMine: () => void keepMine(),
    dismissError: () => setError(null),
    reorder,
    renameTo,
    moveTo,
    createFolder,
    createMaterial,
    createScript,
    addImport,
    duplicate,
    revealItem,
    canReveal,
    justCreated,
    consumeCreated,
    remove,
    putBackFromTrash,
    trashPlay,
    renamePlay,
    duplicateScript,
    duplicatePlay,
    newPlayLike,
    exportPlay: (dir?: string) => void exportPlay(dir),
    addPlayFromZip,
    titleOfPlay,
    saveNote,
    drafts,
    saveDraft,
    openDraft,
    showDraft: setOpenDraft,
    draftView,
    restoreDraft,
    workingCopy,
  };
}

/**
 * The workspace's error setter, noting each error where it is raised, so its
 * report carries the stack there rather than the toast's
 * (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8). Stable as the
 * setter it wraps; biome.jsonc names it so.
 */
function useNotedError(
  set: Dispatch<SetStateAction<string | ShownError | null>>,
): Dispatch<SetStateAction<string | ShownError | null>> {
  return useCallback(
    (next: SetStateAction<string | ShownError | null>) => {
      if (typeof next !== "function") {
        if (next) noteRaised(typeof next === "string" ? next : next.title);
        set(next);
        return;
      }
      // Noting twice is harmless: a note already made is kept.
      set((prev) => {
        const shown = next(prev);
        if (shown) noteRaised(typeof shown === "string" ? shown : shown.title);
        return shown;
      });
    },
    [set],
  );
}
