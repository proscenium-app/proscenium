// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { builtinFormats } from "../format";
import { parse, type Doc } from "../fountain";
import {
  ACTION,
  CHANGE_S,
  GAP_S,
  PAUSE_S,
  SPEECH_WPM,
  SUNG_WPM,
  countWords,
  minutesLabel,
  minutesSpoken,
  partLabel,
  pauseKind,
  pauseSeconds,
  playRunningTime,
  runningTimeOf,
  type Span,
} from "./running-time";
import { scenePageMap } from "./scene-pages";

const doc = (text: string): Doc => parse(text).doc;
const timeOf = (text: string) => runningTimeOf(doc(text).content);
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const span = (low: number, mid: number, high: number): Span => ({ low, mid, high });
const min = (m: number) => m * 60;

describe("countWords", () => {
  it("counts words, keeping contractions and hyphens whole", () => {
    expect(countWords("It’s a well-known place, isn't it?")).toBe(6);
    expect(countWords("Then—nothing. Then... nothing.")).toBe(4);
    expect(countWords("Café, naïve, 1984.")).toBe(3);
    expect(countWords("   ")).toBe(0);
  });
});

describe("the parts of a running time (docs/app/organizing/workspace-model.md#WORK-111)", () => {
  it("speaks a speech's words at 150 a minute, 165 brisk to 135 measured", () => {
    const t = timeOf(`MARA\n${words(150)}\n`);
    expect(t.spokenWords).toBe(150);
    expect(t.speeches).toBe(1);
    expect(t.mid).toBeCloseTo(60, 6);
    expect(t.low).toBeCloseTo((150 / SPEECH_WPM.low) * 60, 6);
    expect(t.high).toBeCloseTo((150 / SPEECH_WPM.high) * 60, 6);
  });

  it("leaves a moment between one speech and the next, never before the first", () => {
    const t = timeOf("MARA\nYes.\n\nJONAH\nNo.\n\nMARA\nYes.\n");
    expect(t.speeches).toBe(3);
    expect(t.parts.gaps.mid).toBeCloseTo(2 * GAP_S.mid, 6);
    expect(t.parts.gaps.low).toBeCloseTo(2 * GAP_S.low, 6);
    expect(t.parts.gaps.high).toBeCloseTo(2 * GAP_S.high, 6);
  });

  it("plays a direction as long as it takes to read aloud, at least a second and at most fifteen", () => {
    const short = timeOf("She sits.\n");
    expect(short.directions).toBe(1);
    expect(short.parts.directions.mid).toBe(ACTION.floor);
    const middling = timeOf(`${words(20)}.\n`);
    expect(middling.parts.directions.mid).toBeCloseTo((20 / SPEECH_WPM.mid) * 60, 6);
    expect(middling.parts.directions.low).toBeCloseTo(
      middling.parts.directions.mid * ACTION.low,
      6,
    );
    expect(middling.parts.directions.high).toBeCloseTo(
      middling.parts.directions.mid * ACTION.high,
      6,
    );
    const long = timeOf(`${words(200)}.\n`);
    expect(long.parts.directions.mid).toBe(ACTION.cap);
  });

  it("times a beat, a pause and a silence, in a direction or a parenthetical", () => {
    expect(pauseSeconds("(beat)")).toBe(PAUSE_S.beat);
    expect(pauseSeconds("Pause.")).toBe(PAUSE_S.pause);
    expect(pauseSeconds("A long pause.")).toBe(PAUSE_S.long);
    expect(pauseSeconds("Silence.")).toBe(PAUSE_S.long);
    expect(pauseSeconds("(to Mara)")).toBe(0);

    // A direction that is only a pause is a pause, not a direction as well.
    const pause = timeOf("Pause.\n");
    expect(pause.pauses).toBe(1);
    expect(pause.directions).toBe(0);
    expect(pause.mid).toBe(PAUSE_S.pause);

    // A pause inside a longer direction is both.
    const both = timeOf("A long pause. She crosses to the window and looks out.\n");
    expect(both.pauses).toBe(1);
    expect(both.directions).toBe(1);

    // A parenthetical times its pause, and anything else in one takes none.
    const spoken = timeOf("MARA\n(beat)\nYes.\n\nJONAH\n(to Mara)\nNo.\n");
    expect(spoken.pauses).toBe(1);
    expect(spoken.parts.pauses.mid).toBe(PAUSE_S.beat);
    expect(spoken.directions).toBe(0);
  });

  it("each pause is counted by what it says it is, and only where it takes time", () => {
    expect(pauseKind("Silence.")).toBe("silence");
    expect(pauseKind("A long silence.")).toBe("silence");
    expect(pauseKind("Pause.")).toBe("pause");
    expect(pauseKind("A long pause.")).toBe("pause");
    expect(pauseKind("She waits a moment.")).toBe("pause");
    expect(pauseKind("(beat)")).toBe("beat");
    expect(pauseKind("A long beat.")).toBe("beat");
    expect(pauseKind("Beats.")).toBe("beat");
    expect(pauseKind("(to Mara)")).toBe(null);
    for (const text of [
      "Silence.",
      "A long pause.",
      "She waits a moment.",
      "A long beat.",
      "(to Mara)",
      "Upbeat music.",
    ])
      expect(pauseKind(text) !== null).toBe(pauseSeconds(text) > 0);

    const all = timeOf(
      "Silence.\n\nMARA\n(beat)\nYes.\n\nJONAH\n(a long beat)\nNo.\n\nPause.\n\nA long silence. She crosses to the door.\n",
    );
    expect(all.pauses).toBe(5);
    expect(all.pauseKinds).toEqual({ silences: 2, pauses: 1, beats: 2 });
  });

  it("sings a lyric's words at 100 a minute", () => {
    const t = timeOf(`MARA\n~${words(50)}\n~${words(50)}\n`);
    expect(t.sungWords).toBe(100);
    expect(t.parts.sung.mid).toBeCloseTo(60, 6);
    expect(t.parts.sung.high).toBeCloseTo((100 / SUNG_WPM.high) * 60, 6);
  });

  it("reads a direction that names a length like any other, by its words", () => {
    // "Two minutes" in a direction is two words of action, not two minutes:
    // one rule for every direction, so "She waits a second" is not cut to a
    // second, and a long sound cue is as long as its direction reads.
    for (const said of [
      "The dance lasts two minutes.",
      "She waits a second. She goes through and closes it behind her.",
      "Ten minutes later. She is still there.",
    ]) {
      const t = timeOf(`${said}\n`);
      const s = Math.min(
        ACTION.cap,
        Math.max(ACTION.floor, (countWords(said) / SPEECH_WPM.mid) * 60),
      );
      expect(t.directions).toBe(1);
      expect(t.mid).toBeCloseTo(s, 6);
    }
  });

  it("changes scene once between scenes, a blackout and a scene line being one change", () => {
    const two = timeOf("## One\n\nMARA\nYes.\n\n## Two\n\nMARA\nNo.\n");
    expect(two.changes).toBe(1);
    expect(two.parts.changes).toEqual(span(CHANGE_S.low, CHANGE_S.mid, CHANGE_S.high));

    const blackout = timeOf("## One\n\nMARA\nYes.\n\n> BLACKOUT.\n\n## Two\n\nMARA\nNo.\n");
    expect(blackout.changes).toBe(1);

    // A blackout within a scene is a change of its own.
    const within = timeOf("MARA\nYes.\n\n> BLACKOUT.\n\nMARA\nNo.\n");
    expect(within.changes).toBe(1);

    // The play's last blackout, and a first scene line, change nothing.
    const ends = timeOf("## One\n\nMARA\nYes.\n\n> BLACKOUT.\n");
    expect(ends.changes).toBe(0);
  });

  it("speaks two speeches side by side at once: only the longer counts", () => {
    const alone = timeOf(`MARA\n${words(30)}\n`);
    const side = timeOf(`MARA\n${words(30)}\n\nJONAH ^\n${words(10)}\n`);
    expect(side.spokenWords).toBe(40);
    expect(side.parts.speech.mid).toBeCloseTo(alone.parts.speech.mid, 6);
    const longer = timeOf(`MARA\n${words(10)}\n\nJONAH ^\n${words(30)}\n`);
    expect(longer.parts.speech.mid).toBeCloseTo(alone.parts.speech.mid, 6);
  });

  it("gives no time to cues, notes, the boneyard, summaries or headings", () => {
    const t = timeOf(
      "# ACT ONE\n\n## The Shelter\n\n= Two strangers wait.\n\nMARA\nYes [[a note of many words here]].\n\n/* the boneyard holds many words that are never played */\n",
    );
    expect(t.spokenWords).toBe(1);
    expect(t.directions).toBe(0);
    expect(t.mid).toBeCloseTo((1 / SPEECH_WPM.mid) * 60, 6);
  });
});

describe("the play and its scenes", () => {
  it("has no running time for a script with no words", () => {
    expect(playRunningTime(null)).toBeNull();
    expect(playRunningTime(doc(""))).toBeNull();
    expect(playRunningTime(doc("## Scene 1\n"))).toBeNull();
  });

  it("gives each scene by the ordinal its card has, and the play its changes between them", () => {
    const t = playRunningTime(
      doc(`## One\n\nMARA\n${words(150)}\n\n## Two\n\nJONAH\n${words(300)}\n`),
    )!;
    expect(t.scenes).toHaveLength(2);
    expect(t.scenes[0].mid).toBeCloseTo(60, 6);
    expect(t.scenes[1].mid).toBeCloseTo(120, 6);
    expect(t.scenes[0].changes + t.scenes[1].changes).toBe(0);
    expect(t.play.mid).toBeCloseTo(60 + 120 + GAP_S.mid + CHANGE_S.mid, 6);
  });

  it("gives a play with no scene line one scene, the whole play", () => {
    const t = playRunningTime(doc(`MARA\n${words(150)}\n`))!;
    expect(t.scenes).toHaveLength(1);
    expect(t.scenes[0].mid).toBeCloseTo(t.play.mid, 6);
  });

  it("is the same in every format, where the pages are not", () => {
    const speech = (i: number) =>
      `${i % 2 ? "MARA" : "JONAH"}\n${words(8 + (i % 5) * 6)}.\n\n${i % 7 ? "" : "She crosses to the window and looks out.\n\n"}`;
    const text = `## One\n\n${Array.from({ length: 120 }, (_, i) => speech(i)).join("")}`;
    const d = doc(text);
    const counts = new Set(builtinFormats().map((spec) => scenePageMap(d, spec).totalPages));
    expect(counts.size).toBeGreaterThan(1);
    // The estimate takes no format at all: one script, one time.
    expect(playRunningTime(d)!.play).toEqual(playRunningTime(doc(text))!.play);
  });
});

describe("how it is written", () => {
  it("writes a range in minutes, or one figure when both ends round alike", () => {
    expect(minutesLabel(span(min(6.2), min(7.4), min(8.7)))).toBe("about 6–9 min");
    expect(minutesLabel(span(min(2.6), min(3), min(3.4)))).toBe("about 3 min");
    expect(minutesLabel(span(min(9.1), min(10), min(10.9)))).toBe("about 9–11 min");
  });

  it("writes a short scene as under a minute, and never 0 min", () => {
    expect(minutesLabel(span(20, 30, 40))).toBe("under a minute");
    expect(minutesLabel(span(25, 40, 50))).toBe("about 1 min");
  });

  it("writes an evening in hours and minutes, to five minutes", () => {
    expect(minutesLabel(span(min(93), min(100), min(112)))).toBe("about 1 hr 35 min – 1 hr 50 min");
    expect(minutesLabel(span(min(41), min(45), min(49)))).toBe("about 40–50 min");
    expect(minutesLabel(span(min(118), min(120), min(122)))).toBe("about 2 hr");
  });

  it("says it in words a screen reader reads well", () => {
    expect(minutesSpoken(span(min(6.2), min(7.4), min(8.7)))).toBe("about 6 to 9 minutes");
    expect(minutesSpoken(span(25, 40, 50))).toBe("about 1 minute");
    expect(minutesSpoken(span(min(11), min(11), min(11)))).toBe("about 11 minutes");
    expect(minutesSpoken(span(20, 30, 40))).toBe("under a minute");
    expect(minutesSpoken(span(min(93), min(100), min(112)))).toBe(
      "about 1 hour 35 minutes to 1 hour 50 minutes",
    );
  });

  it("writes a part of the account without 'about', a small part in seconds", () => {
    expect(partLabel(span(min(4.3), min(4.8), min(5.3)))).toBe("4–5 min");
    expect(partLabel(span(15, 22, 29))).toBe("20 s");
    expect(partLabel(span(1, 2, 3))).toBe("2 s");
    expect(partLabel(span(0.2, 0.3, 0.4))).toBe("1 s");
  });
});
