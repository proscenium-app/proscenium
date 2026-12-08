// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What's New in a minor release (docs/app/preferences-and-help/tutorials.md#TUT-13
 * to docs/app/preferences-and-help/tutorials.md#TUT-18).
 *
 * A short sheet: three to five lines, each with a Show Me that opens the place
 * and points at the control with the tutorials' card and ring, saying one
 * sentence there. Guidance at the control, never a page of text to read
 * (docs/app/preferences-and-help/tutorials.md#TUT-8). All Release Notes opens
 * the notes Settings › Updates links to, so no new address is reached.
 *
 * From the first Show Me the tour has a bar of its own, pinned to the bottom
 * of the window until the writer closes it: which line it is at, the lines
 * before and after, and the way back to the list. The way back used to be a
 * button on the card, and the card goes where its control is, moves when the
 * page scrolls and goes when a sheet closes, so a writer who looked away had
 * to hunt for it. The bar stays put.
 *
 * It comes up by itself once, on the first launch of a new minor version
 * (model.ts), over the Plays screen or the play as it opens, and never over
 * writing: once a key has gone into a field this launch, it waits for the next
 * one. Help › What's New in Proscenium opens it again, at the line the writer
 * closed the tour at.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Button,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  IconButton,
  Sheet,
  anyLayerOpen,
  announce,
} from "../ui";
import { leaveToast } from "../ui/Toast";
import { portalHost } from "../ui/portal-host";
import { settings as settingsIpc, updates } from "../storage/ipc";
import { updateSettings, useSettings } from "../ui/settings-store";
import { overlaps, placeCard, type Box, type Placement } from "../tutorial/place";
import { RELEASE_ENTRIES, atLaunch, newestEntry, type WhatsNewItem } from "./model";
import { PLACES, type PlaceActions } from "./places";
import { helpOpens, step, whereWords, type TourAt } from "./tour";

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

/** The tour at a line: pointing at its control, or at the place's fallback instead. */
interface Tour extends TourAt {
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
  const [tour, setTour] = useState<Tour | null>(null);
  const [due, setDue] = useState<string | null>(null);
  /** The line the writer closed the tour at, this launch: where Help picks it up. */
  const left = useRef<TourAt | null>(null);
  const typed = useRef(false);
  const prefs = useSettings();

  const showMe = useCallback(
    async (minor: string, index: number) => {
      const item = RELEASE_ENTRIES[minor]?.[index];
      if (!item) return;
      setOpen(null);
      closePlaces();
      const place = PLACES[item.place];
      if (place.fallback && place.hiddenBy?.(prefs)) {
        place.fallback.open(actions);
        setTour({ minor, index, fallback: true });
        return;
      }
      if (place.needsPlay && where !== "play" && !(await openRecentPlay())) {
        announce("Open a play to see this.");
        return;
      }
      place.open?.(actions);
      setTour({ minor, index, fallback: false });
    },
    [actions, closePlaces, openRecentPlay, prefs, where],
  );

  // Help's item, and the menu bar's: the list, or the line the tour was closed at.
  const latest = useRef({ tour, showMe, closePlaces });
  latest.current = { tour, showMe, closePlaces };
  useEffect(() => {
    opener = () =>
      void versionNow().then((v) => {
        const minor = newestEntry(v);
        if (!minor) return;
        const { tour: live, showMe: show, closePlaces: close } = latest.current;
        const goes = helpOpens(minor, live, left.current, RELEASE_ENTRIES[minor]?.length ?? 0);
        if ("line" in goes) {
          void show(goes.line.minor, goes.line.index);
          return;
        }
        left.current = null;
        if (live) close();
        setTour(null);
        setOpen(goes.list);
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

  // Each line the tour comes to is said, once the place it opened is up: the
  // live region is the top layer's, so said sooner it would be said into the
  // window behind a sheet that opened in the same moment.
  const tourMinor = tour?.minor;
  const tourIndex = tour?.index;
  useEffect(() => {
    if (tourMinor === undefined || tourIndex === undefined) return;
    const list = RELEASE_ENTRIES[tourMinor] ?? [];
    const item = list[tourIndex];
    if (!item) return;
    const at = { minor: tourMinor, index: tourIndex };
    const frame = requestAnimationFrame(() =>
      announce(`${whereWords(at, list.length, item.lead)} Control-Tab reaches Back to What’s New.`),
    );
    return () => cancelAnimationFrame(frame);
  }, [tourMinor, tourIndex]);

  const items = open ? (RELEASE_ENTRIES[open] ?? []) : [];
  const tourItems = tour ? (RELEASE_ENTRIES[tour.minor] ?? []) : [];
  const tourItem = tour ? tourItems[tour.index] : undefined;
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
            {items.map((item, index) => (
              <li key={item.place} className="whatsnew__item">
                <span className="whatsnew__line">
                  <strong>{item.lead}</strong> {item.rest}
                </span>
                <Button
                  size="small"
                  aria-label={`Show Me: ${item.lead}`}
                  onClick={() => void showMe(open, index)}
                >
                  Show Me
                </Button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {tour && tourItem && (
        <>
          <Pointer
            tour={tour}
            item={tourItem}
            inPlay={where === "play"}
            onMissing={() => {
              const fallback = PLACES[tourItem.place].fallback;
              if (!fallback || tour.fallback) return false;
              closePlaces();
              fallback.open(actions);
              setTour({ ...tour, fallback: true });
              return true;
            }}
          />
          <TourBar
            at={tour}
            count={tourItems.length}
            onStep={(by) => {
              const next = step(tour, by, tourItems.length);
              if (next) void showMe(next.minor, next.index);
            }}
            onBack={() => {
              left.current = null;
              setTour(null);
              closePlaces();
              setOpen(tour.minor);
            }}
            onClose={() => {
              // The place stays open, as the writer may want it.
              left.current = { minor: tour.minor, index: tour.index };
              setTour(null);
            }}
          />
        </>
      )}
    </>
  );
}

/**
 * The tour's bar (docs/app/preferences-and-help/tutorials.md#TUT-18): pinned
 * at the bottom of the window, over every sheet and clear of their buttons,
 * which stand above it while it is up. Nothing but its own Close or Back takes
 * it away. A toolbar to the keyboard: ⌃⇥ (or F6) lands on Back to What's New
 * from anywhere, a sheet included, the arrows move along it, and Tab or ⎋
 * goes back where the key came from.
 */
function TourBar({
  at,
  count,
  onStep,
  onBack,
  onClose,
}: {
  at: TourAt;
  count: number;
  onStep: (by: 1 | -1) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const bar = useRef<HTMLDivElement | null>(null);
  const pressing = useRef(false);

  // The sheets make room for it while it is up (help.css), and it stands on
  // the status bar wherever that is: the status bar grows with the interface
  // text and is gone on the Plays screen, so it is measured, every frame, as the
  // card follows its control.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement;
    const written = { height: "", floor: "" };
    const write = (name: "height" | "floor", value: string) => {
      if (written[name] === value) return;
      written[name] = value;
      root.style.setProperty(`--whatsnew-tour-${name}`, value);
    };
    let frame = 0;
    const measure = () => {
      frame = requestAnimationFrame(measure);
      write("height", `${Math.ceil(el.offsetHeight)}px`);
      const status = document.querySelector<HTMLElement>(".statusbar");
      const top = status?.getBoundingClientRect().top ?? window.innerHeight;
      write("floor", `${Math.max(0, Math.ceil(window.innerHeight - top))}px`);
    };
    root.dataset.whatsnewTour = "";
    measure();
    return () => {
      cancelAnimationFrame(frame);
      delete root.dataset.whatsnewTour;
      root.style.removeProperty("--whatsnew-tour-height");
      root.style.removeProperty("--whatsnew-tour-floor");
    };
  }, []);

  // One stop for Tab: the button last used, Back to What's New to begin with.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    for (const b of el.querySelectorAll<HTMLButtonElement>("button"))
      b.tabIndex = b.hasAttribute("data-outside-stop") ? 0 : -1;
  }, []);

  // A button that ends disabled under the keyboard (Previous at the first
  // line) hands focus along the bar rather than to nowhere.
  const line = at.index;
  useEffect(() => {
    const el = bar.current;
    if (line < 0 || !el || document.activeElement !== document.body || !el.dataset.held) return;
    el.querySelector<HTMLButtonElement>("button[data-outside-stop]")?.focus();
  }, [line]);

  const first = at.index === 0;
  const last = at.index === count - 1;
  return createPortal(
    <div
      ref={bar}
      className="whatsnew-tour"
      role="toolbar"
      aria-label={`What’s New in Proscenium ${at.minor}`}
      data-outside=""
      onPointerDown={() => {
        pressing.current = true;
      }}
      onFocus={(e) => {
        const el = e.currentTarget;
        el.dataset.held = "";
        for (const b of el.querySelectorAll<HTMLButtonElement>("button"))
          b.tabIndex = b === (e.target as Node) ? 0 : -1;
        // Arriving by key, say where the tour is: a press is already looking at it.
        const from = e.relatedTarget;
        if (!pressing.current && !(from instanceof Node && el.contains(from))) {
          const item = RELEASE_ENTRIES[at.minor]?.[at.index];
          if (item) announce(whereWords(at, count, item.lead));
        }
        pressing.current = false;
      }}
      onBlur={(e) => {
        // Focus that went nowhere (a button disabled under it) is still the bar's.
        const to = e.relatedTarget;
        if (to instanceof Node && !e.currentTarget.contains(to))
          delete e.currentTarget.dataset.held;
      }}
      onKeyDown={(e) => {
        const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
        if (keys.includes(e.key)) {
          const along = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
          ];
          const here = along.indexOf(document.activeElement as HTMLButtonElement);
          const to =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? along.length - 1
                : (here + (e.key === "ArrowRight" ? 1 : -1) + along.length) % along.length;
          e.preventDefault();
          along[to]?.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          leaveToast();
        }
      }}
    >
      <span className="whatsnew-tour__where">
        <span className="whatsnew-tour__tag">What’s New</span>
        <span className="whatsnew-tour__count">
          {at.index + 1} of {count}
        </span>
      </span>
      <IconButton size="small" label="Previous" disabled={first} onClick={() => onStep(-1)}>
        <ChevronLeftIcon size={10} />
      </IconButton>
      <IconButton size="small" label="Next" disabled={last} onClick={() => onStep(1)}>
        <ChevronRightIcon size={10} />
      </IconButton>
      <Button size="small" data-outside-stop="" onClick={onBack}>
        Back to What’s New
      </Button>
      <IconButton
        size="small"
        label="Close What’s New"
        onClick={() => {
          leaveToast();
          onClose();
        }}
      >
        <CloseIcon size={10} />
      </IconButton>
    </div>,
    document.body,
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
 * The part of a control the writer can see: its box, cut by the window and by
 * every box around it that clips what it holds (a sheet's body that scrolls, or
 * one squeezed to nothing). Null when none of it shows: a control inside a body
 * with no height is in the page, and nowhere on screen.
 */
function shownBox(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  let left = Math.max(r.left, 0),
    top = Math.max(r.top, 0),
    right = Math.min(r.right, window.innerWidth),
    bottom = Math.min(r.bottom, window.innerHeight);
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX === "visible" && s.overflowY === "visible") continue;
    const b = p.getBoundingClientRect();
    left = Math.max(left, b.left);
    top = Math.max(top, b.top);
    right = Math.min(right, b.right);
    bottom = Math.min(bottom, b.bottom);
  }
  return right - left > 1 && bottom - top > 1
    ? { left, top, width: right - left, height: bottom - top }
    : null;
}

/** The tour's bar, while it is up. */
const tourBarBox = (): Box | null => {
  const r = document.querySelector(".whatsnew-tour")?.getBoundingClientRect();
  return r && r.height > 0 ? boxOf(r) : null;
};
/** The window above the tour's bar, so the bar never covers the card's words. */
function aboveBar(): Box {
  const bar = tourBarBox();
  const height = bar ? Math.min(window.innerHeight, bar.top) : window.innerHeight;
  return { left: 0, top: 0, width: window.innerWidth, height };
}

/**
 * The card at `box`: beside it anywhere in the window off the tour's bar, as
 * above a control in the status bar beside the bar; or, where no side has room
 * off the bar, in the window above it, where it may stand further off.
 */
function placeBeside(box: Box, size: { width: number; height: number }): Placement {
  const bar = tourBarBox();
  const whole = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  if (!bar) return placeCard(box, size, whole);
  const free = placeCard(box, size, whole, undefined, [], undefined, [bar]);
  const at = { left: free.left, top: free.top, ...size };
  return !overlaps(at, box) && !overlaps(at, bar) ? free : placeCard(box, size, aboveBar());
}

/**
 * The card at the control, with the ring around it: the tutorials' own
 * (CueCard.tsx, place.ts), beside its target and never over it. It never
 * takes focus by itself, and holds no buttons: the tour's bar does. Once its
 * control has been found, the card goes while the control is away (a sheet
 * closed, the page scrolled) and comes back with it; only a control never
 * found in the first place falls back, or says so.
 */
function Pointer({
  tour,
  item,
  inPlay,
  onMissing,
}: {
  tour: Tour;
  item: WhatsNewItem;
  /** A play is open, so a missing control is not for want of one. */
  inPlay: boolean;
  /** The control did not appear: true when a fallback was opened instead. */
  onMissing: () => boolean;
}) {
  const card = useRef<HTMLElement | null>(null);
  const ring = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement>(() => portalHost());
  const [lost, setLost] = useState(false);
  const latest = useRef({ onMissing });
  latest.current = { onMissing };
  const place = PLACES[item.place];
  const target = tour.fallback && place.fallback ? place.fallback.target : place.target;
  const say = tour.fallback && place.fallback ? place.fallback.say : item.say;

  useEffect(() => {
    const started = performance.now();
    let scrolled = false;
    let found = false;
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
      // Once, at the start: a control partly scrolled away, or under the bar, is
      // brought to the middle of what scrolls it.
      if (el && !scrolled) {
        scrolled = true;
        const whole = boxOf(el.getBoundingClientRect());
        const shown = shownBox(el);
        const bar = tourBarBox();
        if (!shown || shown.height < whole.height - 1 || (bar && overlaps(whole, bar)))
          el.scrollIntoView({ block: "center", inline: "nearest" });
        return;
      }
      const box = el ? shownBox(el) : null;
      if (!box) {
        r.style.display = "none";
        if (found) {
          c.style.display = "none";
          return;
        }
        if (performance.now() - started > FIND_WITHIN_MS) {
          cancelAnimationFrame(frame);
          if (!latest.current.onMissing()) setLost(true);
        }
        return;
      }
      found = true;
      c.style.removeProperty("display");
      const size = { width: c.offsetWidth, height: c.offsetHeight };
      const at = placeBeside(box, size);
      c.style.left = `${Math.round(at.left)}px`;
      c.style.top = `${Math.round(at.top)}px`;
      c.dataset.side = at.side ?? "none";
      // No side had room: the card stands over part of its control, and over the ring.
      c.toggleAttribute("data-covers", overlaps({ left: at.left, top: at.top, ...size }, box));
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
    const at = placeCard(null, { width: c.offsetWidth, height: c.offsetHeight }, aboveBar());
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
        aria-label={`What’s New: ${item.lead}`}
      >
        <div className="tutorial-cue__head">
          <span className="tutorial-cue__practice">New in {tour.minor}</span>
        </div>
        <p className="tutorial-cue__say" role="status">
          {lost
            ? `${item.lead} isn’t on screen here.${inPlay ? "" : " Open a play and try again."}`
            : say}
        </p>
        <span className="tutorial-cue__arrow" aria-hidden="true" />
      </aside>
    </>,
    host,
  );
}
