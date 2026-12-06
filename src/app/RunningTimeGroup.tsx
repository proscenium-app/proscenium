// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Scene tab's running time: how long this scene and the whole play run,
 * and, a press away, how that was worked out.
 *
 * The figure is a range because a play has no one length: a brisk run and a
 * measured one differ by minutes. The account says what it counted, so a
 * writer can see why a draft reads long, and says what it cannot know.
 */
import { useEffect, useId, useRef } from "react";
import { minutesLabel, minutesSpoken, partLabel, type RunningTime } from "../layout";
import { SPEECH_WPM } from "../layout/running-time";

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

function accountRows(t: RunningTime): { what: string; count: string; time: string }[] {
  const rows: { what: string; count: string; time: string }[] = [
    { what: "Speech", count: plural(t.spokenWords, "word"), time: partLabel(t.parts.speech) },
  ];
  if (t.speeches > 1)
    rows.push({
      what: "Between speeches",
      count: plural(t.speeches, "speech", "speeches"),
      time: partLabel(t.parts.gaps),
    });
  if (t.sungWords)
    rows.push({ what: "Songs", count: plural(t.sungWords, "word"), time: partLabel(t.parts.sung) });
  if (t.directions)
    rows.push({
      what: "Stage directions",
      count: plural(t.directions, "direction"),
      time: partLabel(t.parts.directions),
    });
  if (t.pauses)
    rows.push({
      what: "Pauses",
      count: plural(t.pauses, "pause"),
      time: partLabel(t.parts.pauses),
    });
  if (t.timed) {
    const s = t.parts.timed;
    rows.push({
      what: "Timed in the script",
      count: plural(t.timed, "direction"),
      time: partLabel({ low: s, mid: s, high: s }),
    });
  }
  if (t.changes)
    rows.push({
      what: "Scene changes",
      count: plural(t.changes, "change"),
      time: partLabel(t.parts.changes),
    });
  return rows;
}

/**
 * One figure, seen as "about 6–9 min" and heard as "about 6 to 9 minutes": a
 * screen reader reads a dash and an abbreviation badly, and a plain span's
 * aria-label is not read at all.
 */
function Figure({ what, time }: { what: string; time: RunningTime }) {
  return (
    <div className="insp__row rtime__row">
      <dt>{what}</dt>
      <dd className="rtime__figure">
        <span aria-hidden="true">{minutesLabel(time)}</span>
        <span className="sr-only">{minutesSpoken(time)}</span>
      </dd>
    </div>
  );
}

export function RunningTimeGroup({
  scene,
  play,
  open,
  onToggle,
  focusNow = false,
  onFocused,
}: {
  /** This scene's, or null when the scene is the whole play. */
  scene: RunningTime | null;
  play: RunningTime;
  open: boolean;
  onToggle: () => void;
  /**
   * Asked once, when the status bar's figure is pressed: the account comes into
   * view, and focus to its switch, so a keyboard lands where the figure is
   * explained rather than back on the status bar. `onFocused` clears the ask,
   * so a later mount (the caret moving to another scene) never takes focus
   * from the script.
   */
  focusNow?: boolean;
  onFocused?: () => void;
}) {
  const accountId = useId();
  const how = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!focusNow) return;
    how.current?.focus({ preventScroll: true });
    how.current?.closest(".rtime")?.scrollIntoView({ block: "nearest" });
    onFocused?.();
  }, [focusNow, onFocused]);
  return (
    <section className="insp__group rtime" aria-label="Running time">
      <div className="seclabel">Running time</div>
      <dl className="rtime__figures">
        {scene && <Figure what="This scene" time={scene} />}
        <Figure what="The play" time={play} />
      </dl>
      <button
        ref={how}
        type="button"
        className="insp__link rtime__how"
        aria-expanded={open}
        aria-controls={accountId}
        onClick={onToggle}
      >
        How it’s worked out
      </button>
      {open && (
        <div id={accountId} className="rtime__account">
          <p className="rtime__lead">
            From the play’s words, never its pages, so every format gives the same time.
          </p>
          <table className="rtime__parts" aria-label="What the play’s running time is made of">
            <tbody>
              {accountRows(play).map((r) => (
                <tr key={r.what}>
                  <th scope="row">{r.what}</th>
                  <td>{r.count}</td>
                  <td className="rtime__time">{r.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="rtime__note">
            A brisk run to a measured one: speech at {SPEECH_WPM.low} to {SPEECH_WPM.high} words a
            minute. A direction that says how long it takes, like “(two minutes)”, counts as that.
            Read it aloud with a timer before you send it.
          </p>
        </div>
      )}
    </section>
  );
}
