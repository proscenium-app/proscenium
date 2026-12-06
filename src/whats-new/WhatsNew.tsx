// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What's New in a minor release (docs/app/preferences-and-help/tutorials.md#TUT-13
 * to docs/app/preferences-and-help/tutorials.md#TUT-17).
 *
 * A short sheet: three to five lines, each with a Show Me that opens the place
 * and points at the control with the tutorials' card and ring, saying one
 * sentence there. Guidance at the control, never a page of text to read
 * (docs/app/preferences-and-help/tutorials.md#TUT-8). All Release Notes opens
 * the notes Settings › Updates links to, so no new address is reached.
 *
 * It comes up by itself once, on the first launch of a new minor version
 * (model.ts), over the Plays screen or the play as it opens, and never over
 * writing: once a key has gone into a field this launch, it waits for the next
 * one. Help › What's New in Proscenium opens it again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, CloseIcon, IconButton, Sheet, anyLayerOpen, announce } from "../ui";
import { portalHost } from "../ui/portal-host";
import { settings as settingsIpc, updates } from "../storage/ipc";
import { updateSettings, useSettings } from "../ui/settings-store";
import { placeCard, type Box } from "../tutorial/place";
import { RELEASE_ENTRIES, atLaunch, newestEntry, type WhatsNewItem } from "./model";
import { PLACES, type PlaceActions } from "./places";

let opener: (() => void) | null = null;

/** Help › What's New in Proscenium: the newest entry this build carries. */
export function openWhatsNew(): void {
  opener?.();
}

/** The version this copy runs, asked once. */
let version: Promise<string> | null = null;
const versionNow = () =>
  (version ??= settingsIpc.appInfo().then(
    (i) => i.version,
    () => {
      version = null;
      return "";
    },
  ));

interface Props {
  /** The launch screen has gone. */
  settled: boolean;
  /** Where the app is: the Plays screen, a play, or neither (the welcome). */
  where: "plays" | "play" | "other";
  /** A lesson is running: What's New never comes up over one. */
  practicing: boolean;
  /** Opens the writer's most recent play, for a place that needs one. False when there is none. */
  openRecentPlay: () => Promise<boolean>;
  actions: PlaceActions;
  /** Closes Export and Settings if open: neither holds anything a writer would lose. */
  closePlaces: () => void;
}

interface Pointing {
  minor: string;
  item: WhatsNewItem;
  /** Pointing at the place's fallback instead. */
  fallback: boolean;
}

export function WhatsNew({
  settled,
  where,
  practicing,
  openRecentPlay,
  actions,
  closePlaces,
}: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [pointing, setPointing] = useState<Pointing | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const typed = useRef(false);
  const prefs = useSettings();

  // Help's item, and the menu bar's.
  useEffect(() => {
    opener = () =>
      void versionNow().then((v) => {
        const minor = newestEntry(v);
        if (!minor) return;
        setPointing(null);
        setOpen(minor);
      });
    return () => {
      opener = null;
    };
  }, []);

  // At launch, once: what is due, and what to record so it holds next time.
  useEffect(() => {
    let live = true;
    void Promise.all([settingsIpc.appInfo(), settingsIpc.get()]).then(
      ([info, s]) => {
        if (!live) return;
        const d = atLaunch({
          version: info.version,
          previous: info.previousVersion ?? null,
          seen: s.whatsNewSeen,
        });
        if (d.record) updateSettings({ whatsNewSeen: d.record });
        setDue(d.due);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  // A key into a field before it came up: the writer is working, so it waits.
  useEffect(() => {
    if (!due) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)
      )
        typed.current = true;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [due]);

  // Up once the launch has settled on the Plays screen or a play, with nothing else up.
  const ready = settled && !practicing && where !== "other";
  useEffect(() => {
    if (!due || !ready) return;
    const timer = window.setInterval(() => {
      if (typed.current) {
        window.clearInterval(timer);
        return;
      }
      if (anyLayerOpen() || document.querySelector(".tutorial-cue")) return;
      window.clearInterval(timer);
      updateSettings({ whatsNewSeen: due });
      setDue(null);
      setOpen(due);
    }, 250);
    return () => window.clearInterval(timer);
  }, [due, ready]);

  const showMe = useCallback(
    async (minor: string, item: WhatsNewItem) => {
      setOpen(null);
      closePlaces();
      const place = PLACES[item.place];
      if (place.fallback && place.hiddenBy?.(prefs)) {
        place.fallback.open(actions);
        setPointing({ minor, item, fallback: true });
        return;
      }
      if (place.needsPlay && where !== "play" && !(await openRecentPlay())) {
        announce("Open a play to see this.");
        return;
      }
      place.open?.(actions);
      setPointing({ minor, item, fallback: false });
    },
    [actions, closePlaces, openRecentPlay, prefs, where],
  );

  const items = open ? (RELEASE_ENTRIES[open] ?? []) : [];
  return (
    <>
      {open && (
        <Sheet
          title={`What’s New in Proscenium ${open}`}
          width={560}
          onClose={() => setOpen(null)}
          footer={
            <>
              {/* The notes Settings › Updates opens, in the writer's browser:
                  the address is Rust's (telemetry/allowlist.rs). */}
              <button
                type="button"
                role="link"
                className="settings__link"
                onClick={() => void updates.openReleaseNotes()}
              >
                All Release Notes
              </button>
              <span className="sheet__spacer" />
              <Button treatment="primary" onClick={() => setOpen(null)}>
                Done
              </Button>
            </>
          }
        >
          {/* WebKit takes a list's role away when its markers are hidden, so
            VoiceOver read these five as a group; the role says it again. */}
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops a ul's list role under list-style: none */}
          <ul className="whatsnew" data-tutorial="whats-new" role="list">
            {items.map((item) => (
              <li key={item.place} className="whatsnew__item">
                <span className="whatsnew__line">
                  <strong>{item.lead}</strong> {item.rest}
                </span>
                <Button
                  size="small"
                  aria-label={`Show Me: ${item.lead}`}
                  onClick={() => void showMe(open, item)}
                >
                  Show Me
                </Button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {pointing && (
        <Pointer
          pointing={pointing}
          inPlay={where === "play"}
          onMissing={() => {
            const fallback = PLACES[pointing.item.place].fallback;
            if (!fallback || pointing.fallback) return false;
            closePlaces();
            fallback.open(actions);
            setPointing({ ...pointing, fallback: true });
            return true;
          }}
          onBack={() => {
            setPointing(null);
            closePlaces();
            setOpen(pointing.minor);
          }}
          onDone={() => setPointing(null)}
        />
      )}
    </>
  );
}

/** How long a control may take to appear (a sheet opening, a play loading) before its fallback. */
const FIND_WITHIN_MS = 3000;

const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** The control on screen now: shown, and not behind something inert. */
function find(id: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tutorial="${id}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && !el.closest("[inert], [aria-hidden='true']")) return el;
  }
  return null;
}

/**
 * The card at the control, with the ring around it: the tutorials' own
 * (CueCard.tsx, place.ts), beside its target and never over it. It never
 * takes focus by itself; ⎋ inside it closes it.
 */
function Pointer({
  pointing,
  inPlay,
  onMissing,
  onBack,
  onDone,
}: {
  pointing: Pointing;
  /** A play is open, so a missing control is not for want of one. */
  inPlay: boolean;
  /** The control did not appear: true when a fallback was opened instead. */
  onMissing: () => boolean;
  onBack: () => void;
  onDone: () => void;
}) {
  const card = useRef<HTMLElement | null>(null);
  const ring = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement>(() => portalHost());
  const [lost, setLost] = useState(false);
  const latest = useRef({ pointing, onMissing });
  latest.current = { pointing, onMissing };
  const place = PLACES[pointing.item.place];
  const target = pointing.fallback && place.fallback ? place.fallback.target : place.target;
  const say = pointing.fallback && place.fallback ? place.fallback.say : pointing.item.say;

  useEffect(() => {
    const started = performance.now();
    let scrolled = false;
    let frame = 0;
    setLost(false);
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = find(target);
      // Inside the sheet the control is in, so it is read there and stays above it.
      const inSheet = el
        ?.closest<HTMLElement>(".modal-scrim")
        ?.querySelector<HTMLElement>("[data-modal-portal]");
      const want = inSheet ?? (anyLayerOpen() ? portalHost() : document.body);
      setHost((h) => (h === want ? h : want));
      const c = card.current,
        r = ring.current;
      if (!c || !r) return;
      if (!el) {
        if (performance.now() - started > FIND_WITHIN_MS) {
          cancelAnimationFrame(frame);
          if (!latest.current.onMissing()) setLost(true);
        }
        r.style.display = "none";
        return;
      }
      if (!scrolled) {
        scrolled = true;
        const b = el.getBoundingClientRect();
        if (b.top < 0 || b.bottom > window.innerHeight)
          el.scrollIntoView({ block: "center", inline: "nearest" });
        return;
      }
      const box = boxOf(el.getBoundingClientRect());
      const bounds = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      const at = placeCard(box, { width: c.offsetWidth, height: c.offsetHeight }, bounds);
      c.style.left = `${Math.round(at.left)}px`;
      c.style.top = `${Math.round(at.top)}px`;
      c.dataset.side = at.side ?? "none";
      if (at.arrow !== null) c.style.setProperty("--arrow", `${Math.round(at.arrow)}px`);
      r.style.display = "block";
      r.style.left = `${box.left - 3}px`;
      r.style.top = `${box.top - 3}px`;
      r.style.width = `${box.width + 6}px`;
      r.style.height = `${box.height + 6}px`;
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [target]);

  // A card that cannot find its control floats in the middle and says so.
  useEffect(() => {
    const c = card.current;
    if (!lost || !c) return;
    const at = placeCard(
      null,
      { width: c.offsetWidth, height: c.offsetHeight },
      { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight },
    );
    c.style.left = `${Math.round(at.left)}px`;
    c.style.top = `${Math.round(at.top)}px`;
    c.dataset.side = "none";
  }, [lost]);

  return createPortal(
    <>
      <div ref={ring} className="tutorial-ring" aria-hidden="true" />
      <aside
        ref={card}
        className="tutorial-cue tutorial-cue--do whatsnew-cue"
        aria-label={`What’s New: ${pointing.item.lead}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone();
          }
        }}
      >
        <div className="tutorial-cue__head">
          <span className="tutorial-cue__practice">New in {pointing.minor}</span>
          <span className="tutorial-cue__spacer" />
          <IconButton size="mini" label="Close" onClick={onDone}>
            <CloseIcon size={10} />
          </IconButton>
        </div>
        <p className="tutorial-cue__say" role="status">
          {lost
            ? `${pointing.item.lead} isn’t on screen here.${inPlay ? "" : " Open a play and try again."}`
            : say}
        </p>
        <div className="tutorial-cue__actions">
          <Button size="small" onClick={onBack}>
            Back to What’s New
          </Button>
          <span className="tutorial-cue__spacer" />
          <Button size="small" treatment="primary" onClick={onDone}>
            Done
          </Button>
        </div>
        <span className="tutorial-cue__arrow" aria-hidden="true" />
      </aside>
    </>,
    host,
  );
}
