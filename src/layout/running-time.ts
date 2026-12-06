// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How long a play runs, estimated from its words, never from its pages.
 *
 * A page is not a minute: the same speech fills more lines with the name above
 * it than beside it, so any page rule changes with the format. Words do not.
 * The estimate reads the script itself and nothing else, the same way every
 * time: speech at a speaking pace, a short gap where the speaker changes,
 * pauses by what they say, stage directions by how much action they describe,
 * lyrics slower than speech, and a change between scenes. Each part carries a
 * brisk and a measured figure, so the result is a range, never a point.
 *
 * Derived, never stored: like the page map, it is recomputed from the parse.
 */
import type { BlockNode, Doc } from "../fountain/model";
import { textContent } from "../fountain/inline";
import { extractScenes } from "../fountain/scenes";

/** Seconds: a brisk run, the middle, and a measured run. */
export interface Span {
  low: number;
  mid: number;
  high: number;
}

export interface RunningTime extends Span {
  /** Words spoken in speeches (cues, parentheticals and notes are not). */
  spokenWords: number;
  /** Speeches: one per cue. */
  speeches: number;
  /** Words sung (lyric lines). */
  sungWords: number;
  /** Stage directions counted as action. */
  directions: number;
  /** Pauses, beats and silences, in directions and parentheticals. */
  pauses: number;
  /** Directions that say how long they take, counted as that. */
  timed: number;
  /** Changes between scenes, and blackouts within them. */
  changes: number;
  /** Each part's own range, for the account of how the total was reached. */
  parts: {
    speech: Span;
    gaps: Span;
    sung: Span;
    directions: Span;
    pauses: Span;
    timed: number;
    changes: Span;
  };
}

/** Words a minute, brisk to measured. */
export const SPEECH_WPM = { low: 165, mid: 150, high: 135 } as const;
/** Sung lyrics run slower than speech; a song really runs as long as its music. */
export const SUNG_WPM = { low: 110, mid: 100, high: 90 } as const;
/** Seconds between one speech and the next. */
export const GAP_S = { low: 0.2, mid: 0.3, high: 0.4 } as const;
/** A change between scenes: a blackout, a light change, a reset. */
export const CHANGE_S = { low: 5, mid: 10, high: 15 } as const;
/**
 * Action takes about as long to play as its direction takes to read aloud:
 * at the speaking pace, at least a second and at most fifteen a direction.
 */
export const ACTION = { floor: 1, cap: 15, low: 0.75, high: 1.25 } as const;
/** A beat, a pause, a long pause or a silence, in seconds. */
export const PAUSE_S = { beat: 1, pause: 2, long: 4, low: 0.75, high: 1.25 } as const;

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

const ZERO: Span = { low: 0, mid: 0, high: 0 };
const add = (a: Span, b: Span): Span => ({
  low: a.low + b.low,
  mid: a.mid + b.mid,
  high: a.high + b.high,
});
const atPace = (words: number, wpm: Readonly<Span>): Span => ({
  low: (words / wpm.low) * 60,
  mid: (words / wpm.mid) * 60,
  high: (words / wpm.high) * 60,
});

const NUMBER: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

/**
 * A direction that says how long it takes: "(The dance lasts two minutes.)",
 * "Thirty seconds of silence." Story time is not stage time, so "ten minutes
 * later" and "an hour ago" are not read as one.
 */
export function statedSeconds(text: string): number | null {
  const found =
    /\b(half a|\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-five|forty|fifty|sixty|ninety)\s*(seconds?|secs?|minutes?|mins?)\b(?!\s+(?:later|earlier|ago|before|after|pass|passes|go by|have passed))/i.exec(
      text,
    );
  if (!found) return null;
  const said = found[1].toLowerCase();
  const n = said === "half a" ? 0.5 : (NUMBER[said] ?? Number(said));
  if (!Number.isFinite(n) || n <= 0) return null;
  return /^m/i.test(found[2]) ? n * 60 : n;
}

/** What a pause says it is, in seconds at the middle pace, or 0. */
export function pauseSeconds(text: string): number {
  const t = text.toLowerCase();
  if (/\b(long pause|long silence|long beat|silence)\b/.test(t)) return PAUSE_S.long;
  if (/\b(pause|a moment)\b/.test(t)) return PAUSE_S.pause;
  if (/\bbeats?\b/.test(t)) return PAUSE_S.beat;
  return 0;
}

const pauseSpan = (s: number): Span => ({ low: s * PAUSE_S.low, mid: s, high: s * PAUSE_S.high });

/** A direction that is only a pause: "Pause.", "A long silence.", "(beat)". */
function onlyAPause(text: string, words: number): boolean {
  return words <= 4 && pauseSeconds(text) > 0;
}

/** The running time of blocks `from` to `to` of a script. */
export function runningTimeOf(
  blocks: readonly BlockNode[],
  from = 0,
  to = blocks.length,
): RunningTime {
  let speech = ZERO;
  let gaps = ZERO;
  let sung = ZERO;
  let directions = ZERO;
  let pauses = ZERO;
  let changesSpan = ZERO;
  let timedSeconds = 0;
  let spokenWords = 0;
  let speeches = 0;
  let sungWords = 0;
  let directionCount = 0;
  let pauseCount = 0;
  let timed = 0;
  let changes = 0;
  // A change is counted once something plays after it, so a blackout before a
  // scene line is one change, and a last blackout is none.
  let played = false;
  let changing = false;
  // Two speeches side by side are spoken at once: the longer one counts.
  let lastSpeechWords = 0;
  let dual = false;

  const play = () => {
    if (changing && played) {
      changes++;
      changesSpan = add(changesSpan, CHANGE_S);
    }
    changing = false;
    played = true;
  };

  for (let i = from; i < to; i++) {
    const block = blocks[i];
    const text = textContent(block.content);
    switch (block.type) {
      case "scene":
      case "sceneHeading":
      case "transition":
        if (played) changing = true;
        break;
      case "character":
        speeches++;
        if (speeches > 1) gaps = add(gaps, GAP_S);
        dual = block.attrs?.dual === true;
        if (!dual) lastSpeechWords = 0;
        break;
      case "dialogue": {
        const words = countWords(text);
        if (!words) break;
        play();
        if (dual) {
          // The second of a pair: only what outlasts the first adds time.
          const over = Math.max(0, words - lastSpeechWords);
          spokenWords += words;
          speech = add(speech, atPace(over, SPEECH_WPM));
          lastSpeechWords = Math.max(lastSpeechWords, words);
        } else {
          spokenWords += words;
          speech = add(speech, atPace(words, SPEECH_WPM));
          lastSpeechWords += words;
        }
        break;
      }
      case "lyric": {
        const words = countWords(text);
        if (!words) break;
        play();
        sungWords += words;
        sung = add(sung, atPace(words, SUNG_WPM));
        break;
      }
      case "parenthetical": {
        const p = pauseSeconds(text);
        if (p) {
          pauseCount++;
          pauses = add(pauses, pauseSpan(p));
        }
        break;
      }
      case "action": {
        const words = countWords(text);
        if (!words) break;
        play();
        const stated = statedSeconds(text);
        if (stated !== null) {
          timed++;
          timedSeconds += stated;
          break;
        }
        const p = pauseSeconds(text);
        if (p) {
          pauseCount++;
          pauses = add(pauses, pauseSpan(p));
          if (onlyAPause(text, words)) break;
        }
        directionCount++;
        const s = Math.min(ACTION.cap, Math.max(ACTION.floor, (words / SPEECH_WPM.mid) * 60));
        directions = add(directions, { low: s * ACTION.low, mid: s, high: s * ACTION.high });
        break;
      }
      default:
        break;
    }
  }

  const fixed: Span = { low: timedSeconds, mid: timedSeconds, high: timedSeconds };
  const total = [speech, gaps, sung, directions, pauses, changesSpan, fixed].reduce(add, ZERO);
  return {
    ...total,
    spokenWords,
    speeches,
    sungWords,
    directions: directionCount,
    pauses: pauseCount,
    timed,
    changes,
    parts: { speech, gaps, sung, directions, pauses, timed: timedSeconds, changes: changesSpan },
  };
}

export interface PlayRunningTime {
  play: RunningTime;
  /** By scene ordinal, matching the cards and the page map. */
  scenes: RunningTime[];
}

/** The whole play's running time, and each scene's. */
export function playRunningTime(doc: Doc | null): PlayRunningTime | null {
  if (!doc || doc.content.length === 0) return null;
  const play = runningTimeOf(doc.content);
  if (play.mid <= 0) return null;
  const scenes = extractScenes(doc).map((s) =>
    runningTimeOf(doc.content, s.range.from, s.range.to),
  );
  return { play, scenes };
}

function roundTo(minutes: number, step: number): number {
  return Math.round(minutes / step) * step;
}

function clock(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/**
 * "about 9–11 min", "about 3 min", "under a minute", "about 1 hr 35 min –
 * 1 hr 50 min". Long plays round to five minutes: nobody times an evening to
 * the minute.
 */
export function minutesLabel(t: Span): string {
  if (t.high < 45) return "under a minute";
  const step = t.mid >= 30 * 60 ? 5 : 1;
  const lo = Math.max(1, roundTo(t.low / 60, step));
  const hi = Math.max(lo, roundTo(t.high / 60, step));
  if (lo === hi) return `about ${clock(lo)}`;
  if (hi < 60) return `about ${lo}–${hi} min`;
  return `about ${clock(lo)} – ${clock(hi)}`;
}

/**
 * One part of the account, without "about": "4–5 min", "40 s". A part under a
 * minute is given in seconds, so the small parts still say how small.
 */
export function partLabel(t: Span): string {
  if (t.high < 60) {
    const s = Math.max(1, Math.round(t.mid / 5) * 5 || Math.round(t.mid));
    return `${s} s`;
  }
  const lo = Math.max(1, Math.round(t.low / 60));
  const hi = Math.max(lo, Math.round(t.high / 60));
  return lo === hi ? `${lo} min` : `${lo}–${hi} min`;
}

/** The same, for a screen reader: "about 9 to 11 minutes". */
export function minutesSpoken(t: Span): string {
  return minutesLabel(t)
    .replace(/(\d)–(\d)/, "$1 to $2")
    .replace(" – ", " to ")
    .replace(/\bmin\b/g, "minutes")
    .replace(/\bhr\b/g, "hours")
    .replace(/\b1 minutes\b/g, "1 minute")
    .replace(/\b1 hours\b/g, "1 hour");
}
