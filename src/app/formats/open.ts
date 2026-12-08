// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Opening the format designer, from wherever a writer asks: the menu bar's
 * File › Edit Script Format…, the script-name menu's item of the same name,
 * and Settings › Formats (New Format, Edit, Duplicate, a problem import). A
 * plain function, like `openSettings`, so none needs a callback threaded down
 * to it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FORMAT_ID, type FormatSpec } from "../../format";
import { settingsStore } from "../../ui/settings-store";

export type DesignerRequest = (
  | { kind: "edit"; formatId: string }
  | { kind: "duplicate"; formatId: string }
  | { kind: "new" }
  /** A valid format from a file whose id is taken: opened unsaved, to be named. */
  | { kind: "imported"; spec: FormatSpec }
) & {
  /** Where closing the designer goes back to. */
  returnTo?: "settings";
};

let show: ((request: DesignerRequest) => void) | null = null;
let saver: (() => boolean) | null = null;
let closer: (() => void) | null = null;

/**
 * Close the designer as its own Close does: a change not yet saved is asked
 * about first, never dropped. The guide closes it when a lesson moves on from
 * it, or stops.
 */
export function closeFormatDesigner(): void {
  closer?.();
}

/** The designer registers its Close while it is open. */
export function useDesignerCloseHandler(close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const handler = () => latest.current();
    closer = handler;
    return () => {
      if (closer === handler) closer = null;
    };
  }, []);
}

export function openFormatDesigner(request: DesignerRequest): void {
  show?.(request);
}

/**
 * Edit Script Format…, from File or the script-name menu
 * (docs/app/formatting/formats-and-layout.md#FMT-206): the designer on the
 * open play's format. With no play open, File's item opens the format new
 * plays get, which Settings › Formats sets.
 */
export function editScriptFormat(playFormatId: string | null): void {
  openFormatDesigner({
    kind: "edit",
    formatId: playFormatId ?? settingsStore.getSnapshot().defaultFormat ?? DEFAULT_FORMAT_ID,
  });
}

/**
 * The menu's Save while the designer is up. Where the menu takes ⌘S before
 * the page hears it, an iPad's, the key would otherwise flush the script
 * behind the sheet instead of saving the format in front of it. True when the
 * designer took the save.
 */
export function saveInFormatDesigner(): boolean {
  return saver?.() ?? false;
}

/**
 * The designer is up and takes a Save: the menu's Save may reach it over the
 * designer's own sheet (`menu-over-layers.ts`), where an iPad's menu takes ⌘S
 * before the page hears it.
 */
export function formatDesignerUp(): boolean {
  return saver !== null;
}

/** The designer registers its Save while it is open. */
export function useDesignerSaveHandler(save: () => void, enabled: boolean): void {
  useEffect(() => {
    const handler = () => {
      if (enabled) save();
      return true;
    };
    saver = handler;
    return () => {
      if (saver === handler) saver = null;
    };
  }, [save, enabled]);
}

/** The shell's side: the request being shown, or null. */
export function useFormatDesignerRequest(): { request: DesignerRequest | null; close: () => void } {
  const [request, setRequest] = useState<DesignerRequest | null>(null);
  useEffect(() => {
    show = setRequest;
    return () => {
      if (show === setRequest) show = null;
    };
  }, []);
  const close = useCallback(() => setRequest(null), []);
  return { request, close };
}
