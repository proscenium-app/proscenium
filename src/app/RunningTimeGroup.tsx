// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The running time where a writer meets it
 * (docs/app/organizing/workspace-model.md#WORK-110): one quiet row in the
 * Scene tab for the scene the caret is in, and, a press away, a sheet that
 * says how a figure was worked out.
 *
 * The row is the scene's alone. The play's figure is the status bar's, and
 * the two together above the scene's summary were more than a writer looks
 * for while writing. The account is a sheet, never a block in the inspector,
 * so nothing stays open for a writer to close: it is there when asked for and
 * gone when it is done with.
 *
 * The figure is a range because a play has no one length: a brisk run and a
 * measured one differ by minutes. The account says what it counted, so a
 * writer can see why a draft reads long, and says what it cannot know.
 */
import { minutesLabel, minutesSpoken, partLabel, type RunningTime } from "../layout";
import { SPEECH_WPM } from "../layout/running-time";
import { Button, Sheet } from "../ui";

/** Whose figure: the scene the caret is in, or the whole play. */
export type RunningTimeOf = "This scene" | "The play";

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
  // Silences, pauses and beats are one row, and its count names each kind
  // found, so a writer who writes "(beat)" finds it.
  if (t.pauses) {
    const k = t.pauseKinds;
    rows.push({
      what: "Silence, Pauses, Beats",
      count: [
        k.silences && plural(k.silences, "silence"),
        k.pauses && plural(k.pauses, "pause"),
        k.beats && plural(k.beats, "beat"),
      ]
        .filter(Boolean)
        .join(", "),
      time: partLabel(t.parts.pauses),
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
function Figure({ time }: { time: RunningTime }) {
  return (
    <span className="rtime__figure">
      <span aria-hidden="true">{minutesLabel(time)}</span>
      <span className="sr-only">{minutesSpoken(time)}</span>
    </span>
  );
}

/** The Scene tab's row: this scene's running time, and the way to its account. */
export function RunningTimeRow({ time, onOpen }: { time: RunningTime; onOpen: () => void }) {
  return (
    <section className="insp__group rtime">
      <div className="seclabel">Running time</div>
      <div className="insp__row rtime__row">
        <Figure time={time} />
        {/* "Details" alone is a name heard out of place in a list of the
            window's buttons; the name heard begins with what it opens. */}
        <button
          type="button"
          className="insp__link rtime__how"
          aria-label="Running time details"
          onClick={onOpen}
        >
          Details
        </button>
      </div>
    </section>
  );
}

/**
 * How a figure was worked out: the scene's, from the Scene tab, or the play's,
 * from the status bar. A sheet, closed by Done, Esc or a click outside it.
 */
export function RunningTimeSheet({
  of,
  time,
  onClose,
}: {
  of: RunningTimeOf;
  time: RunningTime;
  onClose: () => void;
}) {
  const whose = of === "This scene" ? "this scene’s" : "the play’s";
  return (
    <Sheet
      title="Running Time"
      width={440}
      onClose={onClose}
      onDefault={onClose}
      footer={
        <>
          <span className="sheet__spacer" />
          <Button treatment="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="rtime__sheet">
        <dl className="rtime__figures">
          <div className="rtime__line">
            <dt>{of}</dt>
            <dd>
              <Figure time={time} />
            </dd>
          </div>
        </dl>
        <p className="rtime__lead">
          From the play’s words, never its pages, so every format gives the same time.
        </p>
        <table className="rtime__parts" aria-label={`What ${whose} running time is made of`}>
          <tbody>
            {accountRows(time).map((r) => (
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
          minute. Read it aloud with a timer before you send it.
        </p>
      </div>
    </Sheet>
  );
}
