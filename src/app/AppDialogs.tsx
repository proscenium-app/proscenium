// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { frontPageList, namesOnPages } from "../layout";
import { keepDownloadedHint } from "../workspace/cloud-words";
import type { Dispatch, SetStateAction } from "react";
import type { Doc } from "../fountain/model";
import { Alert } from "../ui";
import { CastNamesSheet } from "./CastNamesSheet";
import { ExportDialog, type ExportRequest } from "./ExportDialog";
import { ShortcutsOverlay } from "./ShortcutsOverlay";
import { WhatsNew } from "../whats-new/WhatsNew";
import { GoToScene } from "./GoToScene";
import { FolderAccessNotice } from "./FolderAccessNotice";
import { RawPlaySheet } from "./RawPlaySheet";
import { SettingsSheet, openSettings, type useSettingsSheet } from "./settings";
import { openPlay } from "./settings/launch";
import { FormatDesigner } from "./formats/FormatDesigner";
import {
  editScriptFormat,
  openFormatDesigner,
  type useFormatDesignerRequest,
} from "./formats/open";
import { OpenFileSheet } from "./OpenFileSheet";
import type { useFinderOpens } from "./useFinderOpens";
import { quitHoldWords, type useQuitGate } from "./quit";
import { RecoveryPanel } from "./RecoveryPanel";
import type { Workspace } from "./useWorkspace";

interface Props {
  ws: Pick<
    Workspace,
    | "frontMatter"
    | "cast"
    | "castKeptNow"
    | "saveCastKept"
    | "openScriptKey"
    | "saveFrontMatter"
    | "cards"
    | "scenePages"
    | "runningTime"
    | "openScene"
    | "openFolder"
    | "rawPlay"
    | "closeRawPlay"
    | "retryRawPlay"
    | "revealRawPlay"
    | "vaultRoot"
    | "root"
    | "wherePlaysLive"
    | "keepDownloaded"
    | "canReveal"
    | "plays"
    | "format"
    | "fontNotice"
    | "mode"
    | "scriptTitle"
    | "playTitle"
    | "editor"
    | "layoutMeta"
    | "setFormat"
    | "recoveryOffer"
    | "currentScriptText"
    | "recoverOffer"
    | "discardOffer"
    | "castWeights"
    | "playLanguage"
    | "exporting"
    | "savePlayLanguage"
    | "exportScript"
    | "exportFountain"
    | "fountainText"
    | "layoutForExport"
    | "scriptPath"
    | "practicing"
    | "enterPlay"
  >;
  /** The launch screen has gone (What's New waits for it). */
  launchSettled: boolean;
  /** The first page before the script, where its bar offers Text Box (What's New's Show Me). */
  openFirstPage: () => void;
  /** The open play as one .zip, from the export screen's Play (docs/app/keeping-work/storage-and-file-format.md#STOR-199). */
  exportPlay: () => void;
  showCastNames: boolean;
  setShowCastNames: Dispatch<SetStateAction<boolean>>;
  showExport: ExportRequest | null;
  setShowExport: Dispatch<SetStateAction<ExportRequest | null>>;
  showShortcuts: boolean;
  setShowShortcuts: Dispatch<SetStateAction<boolean>>;
  showGoToScene: boolean;
  setShowGoToScene: Dispatch<SetStateAction<boolean>>;
  settingsSheet: ReturnType<typeof useSettingsSheet>;
  designer: ReturnType<typeof useFormatDesignerRequest>;
  finderOpens: ReturnType<typeof useFinderOpens>;
  quitGate: ReturnType<typeof useQuitGate>;
  showRecovery: boolean;
  setShowRecovery: Dispatch<SetStateAction<boolean>>;
}

export function AppDialogs({
  ws,
  showCastNames,
  setShowCastNames,
  showExport,
  setShowExport,
  exportPlay,
  showShortcuts,
  setShowShortcuts,
  showGoToScene,
  setShowGoToScene,
  settingsSheet,
  designer,
  finderOpens,
  quitGate,
  showRecovery,
  setShowRecovery,
  launchSettled,
  openFirstPage,
}: Props) {
  const inPlay = ws.mode === "workspace" && !!ws.scriptTitle;
  return (
    <>
      {showCastNames && (
        <CastNamesSheet
          editor={ws.editor}
          names={[...ws.cast, ...namesOnPages(frontPageList(ws.frontMatter), ws.cast)]}
          language={ws.playLanguage}
          kept={ws.castKeptNow()}
          onKept={(entries) => void ws.saveCastKept(entries)}
          onClose={() => setShowCastNames(false)}
        />
      )}
      {showExport && (
        <ExportDialog
          ws={ws}
          request={showExport}
          initialSidesFor={showExport.sidesFor}
          action={showExport.action ?? "export"}
          onExportPlay={exportPlay}
          onClose={() => setShowExport(null)}
        />
      )}
      {showShortcuts && <ShortcutsOverlay onClose={() => setShowShortcuts(false)} />}
      {showGoToScene && (
        <GoToScene
          cards={ws.cards}
          scenePages={ws.scenePages}
          onPick={(ord) => {
            setShowGoToScene(false);
            ws.openScene(ord);
          }}
          onClose={() => setShowGoToScene(false)}
        />
      )}
      <WhatsNew
        settled={launchSettled}
        where={inPlay ? "play" : ws.mode === "picker" && ws.root ? "plays" : "other"}
        practicing={ws.practicing}
        openRecentPlay={async () => {
          // The play the writer worked in last: the one most recently changed.
          const play = [...ws.plays].sort((a, b) =>
            (b.modified ?? "").localeCompare(a.modified ?? ""),
          )[0];
          if (!play) return false;
          await ws.enterPlay(play);
          return true;
        }}
        actions={{
          openExport: () => setShowExport({ sidesFor: null }),
          openSettings: (section) => settingsSheet.setSection(section),
          openFormatEditor: () => editScriptFormat(inPlay ? ws.format.id : null),
          openFrontPage: openFirstPage,
        }}
        closePlaces={() => {
          setShowExport(null);
          settingsSheet.close();
        }}
      />
      <FolderAccessNotice chooseFolder={ws.openFolder} />
      {ws.rawPlay && (
        <RawPlaySheet
          details={ws.rawPlay}
          onClose={ws.closeRawPlay}
          onRetry={ws.retryRawPlay}
          onReveal={ws.canReveal ? ws.revealRawPlay : undefined}
        />
      )}
      {settingsSheet.section && (
        <SettingsSheet
          section={settingsSheet.section}
          onSection={settingsSheet.setSection}
          onClose={settingsSheet.close}
          playsFolder={ws.vaultRoot ?? ws.root}
          wherePlaysLive={ws.wherePlaysLive}
          keepDownloaded={keepDownloadedHint(ws.keepDownloaded)}
          canReveal={ws.canReveal}
          onChangePlaysFolder={() => {
            settingsSheet.close();
            ws.openFolder();
          }}
          onShowShortcuts={() => {
            settingsSheet.close();
            setShowShortcuts(true);
          }}
          // The open play's format as it stands now: discovery read the play
          // files before this session's Use for This Play could change one.
          plays={ws.plays.map((p) =>
            p === openPlay(ws.root, ws.vaultRoot, ws.plays) ? { ...p, format: ws.format.id } : p,
          )}
          onOpenDesigner={(request) => {
            settingsSheet.close();
            openFormatDesigner(request);
          }}
        />
      )}
      {designer.request && (
        <FormatDesigner
          request={designer.request}
          play={
            ws.mode === "workspace" && ws.scriptTitle
              ? {
                  title: ws.playTitle || ws.scriptTitle,
                  getDoc: () => (ws.editor?.getJSON() as Doc | undefined) ?? null,
                  meta: ws.layoutMeta,
                  formatId: ws.format.id,
                  onUseFormat: ws.setFormat,
                }
              : null
          }
          onClose={() => {
            const back = designer.request?.returnTo;
            designer.close();
            if (back === "settings") openSettings("formats");
          }}
        />
      )}
      {finderOpens.request && (
        <OpenFileSheet request={finderOpens.request} onAnswer={finderOpens.answer} />
      )}
      {quitGate.hold && (
        /* A quit that would lose words is called off, and asks. ⏎ is Don't
           Quit: nothing brings back what Quit Anyway loses. */
        <Alert
          {...quitHoldWords(quitGate.hold)}
          confirmLabel="Quit Anyway"
          cancelLabel="Don't Quit"
          destructive
          cancelIsDefault
          onConfirm={quitGate.quitAnyway}
          onCancel={quitGate.dontQuit}
        />
      )}
      {showRecovery && ws.recoveryOffer && (
        <RecoveryPanel
          offer={ws.recoveryOffer}
          currentScriptText={ws.currentScriptText}
          onRecover={ws.recoverOffer}
          onDiscard={ws.discardOffer}
          onClose={() => setShowRecovery(false)}
        />
      )}
    </>
  );
}
