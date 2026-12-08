// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * An open waiting on its file (docs/app/keeping-work/storage-and-file-format.md#STOR-210).
 *
 * A play or a script the system sent to iCloud Drive or OneDrive to save space
 * comes back when it is read, and the read waits while it does: about a second
 * on a good connection, as long as it takes on a poor one, and not at all
 * offline. The open used to say nothing while it waited, then show a red
 * error that it "has not finished downloading", and never try again.
 *
 * So an open that takes longer than a moment says what it is waiting for, in
 * place of what it is opening: the play's or script's name, and that it is
 * coming down from the cloud when the download passes name its file. A wait
 * that runs long says what a computer offline means. One the vault gave up on
 * says the file is still in the cloud and keeps trying, and opens it the
 * moment it arrives. Cancel is there throughout, and leaves the writer where
 * they were. Where the writer can keep their plays on this computer, the card
 * says how (docs/app/keeping-work/storage-and-file-format.md#STOR-212).
 *
 * A wait is not an error: nothing is wrong with the play. Nothing here is red,
 * and nothing is reported.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppMarkIcon, Button } from "../ui";
import { useAnnouncedStatus } from "../ui/use-announced-status";
import { systemWords } from "../ui/system-words";

/** An open waiting on its file. */
export interface OpeningWait {
  /** Which open: a later one never shares a card. */
  seq: number;
  /** What is opening: a play, from the Plays screen, or a script within one. */
  kind: "play" | "script";
  /** Its title as the writer knows it. */
  title: string;
  /** Its file, folder-relative, as the download passes name files. */
  path: string;
  /** The vault gave up on a read: the file is still in the cloud, and the open waits for it. */
  stuck: boolean;
  /**
   * A script is open under the card, and stays the writer's while the one
   * asked for comes down: the card stands aside and covers nothing.
   */
  aside: boolean;
}

/** How long an open waits before it says so: a quick one never shows the card. */
export const OPENING_SHOWN_MS = 500;
/** How long a download runs before the card says what a computer offline means. */
export const OPENING_SLOW_MS = 10_000;

/** What the card says, by how far the wait has got. */
export function cloudWaitWords(
  wait: Pick<OpeningWait, "title" | "stuck">,
  coming: boolean,
  slow: boolean,
  where: string,
  machine: string,
): { what: string; more: string | null } {
  const name = `“${wait.title}”`;
  if (wait.stuck)
    return {
      what: `${name} is still in ${where}.`,
      more: `It opens as soon as it’s on this ${machine}. If this ${machine} is offline, that’s once it’s back online.`,
    };
  if (coming)
    return {
      what: `Downloading ${name} from ${where}…`,
      more: slow
        ? `Still downloading. If this ${machine} is offline, it opens once it’s back online.`
        : null,
    };
  return { what: `Opening ${name}…`, more: null };
}

/**
 * The card itself: on the desk in place of what is opening, or on the launch
 * screen when a launch's play is the one waiting.
 */
export function CloudWaitCard({
  wait,
  coming,
  where,
  keep,
  onCancel,
}: {
  wait: OpeningWait;
  /** The download passes name its file as still in the cloud. */
  coming: boolean;
  /** The sync service's name: "iCloud Drive", "OneDrive". */
  where: string;
  /** How to keep every play on this computer, where there is a way. */
  keep: string | null;
  onCancel: () => void;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const late = window.setTimeout(() => setSlow(true), OPENING_SLOW_MS);
    return () => window.clearTimeout(late);
  }, [wait.seq]);
  const { what, more } = cloudWaitWords(wait, coming, slow, where, systemWords().machine);
  // Nothing focuses the card, so what it says is said.
  useAnnouncedStatus(more ? `${what} ${more}` : what);
  const hint = (wait.stuck || slow) && keep ? keep : null;
  return (
    <div
      className="cloud-wait__card"
      data-stage={wait.stuck ? "stuck" : coming ? "coming" : "opening"}
    >
      <span className="empty-card__icon">
        <AppMarkIcon size={48} />
      </span>
      <p className="cloud-wait__what">{what}</p>
      {!wait.stuck && (
        <div
          className="cloud-wait__bar"
          role="progressbar"
          aria-label={coming ? `Downloading from ${where}` : "Opening"}
        />
      )}
      {more && <p className="cloud-wait__more">{more}</p>}
      {hint && <p className="cloud-wait__hint">{hint}</p>}
      <Button size="small" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

/**
 * The card on the desk, over what is opening, once the open has taken longer
 * than a moment; beside a script the writer has open, at the foot of the
 * panes, covering nothing.
 */
export function CloudWait(props: Parameters<typeof CloudWaitCard>[0]) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(false);
    const late = window.setTimeout(() => setShown(true), OPENING_SHOWN_MS);
    return () => window.clearTimeout(late);
  }, [props.wait.seq]);
  // Stuck is shown at once: the open has already waited as long as it may.
  const visible = shown || props.wait.stuck;
  const aside = props.wait.aside;
  // What the card covers is out of reach while it does: the keyboard cannot
  // land in a pane nobody can see, nor a screen reader read it. What is drawn
  // under it meanwhile is covered too: a play's open changes the screen under
  // its card while it waits. `inert` does both in a browser; `aria-hidden`
  // says the second to whatever reads the tree without honouring `inert`.
  // Beside a script open it covers nothing, and the script stays in reach.
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = card.current;
    const under = own?.parentElement;
    if (!visible || aside || !own || !under) return;
    const covered = new Map<HTMLElement, string | null>();
    const cover = () => {
      for (const el of under.children) {
        if (el === own || !(el instanceof HTMLElement) || el.inert) continue;
        covered.set(el, el.getAttribute("aria-hidden"));
        el.inert = true;
        el.setAttribute("aria-hidden", "true");
      }
    };
    cover();
    const drawn = new MutationObserver(cover);
    drawn.observe(under, { childList: true });
    return () => {
      drawn.disconnect();
      for (const [el, hidden] of covered) {
        el.inert = false;
        if (hidden === null) el.removeAttribute("aria-hidden");
        else el.setAttribute("aria-hidden", hidden);
      }
    };
  }, [visible, aside]);
  if (!visible) return null;
  return (
    <div className={aside ? "cloud-wait cloud-wait--aside" : "cloud-wait"} ref={card}>
      <CloudWaitCard {...props} />
    </div>
  );
}
