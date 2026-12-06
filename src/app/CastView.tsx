// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Cast — a real, top-level view (peer to Script / Board / Outline): the
 * company, as the script and the pages before it have it
 * (docs/app/formatting/formats-and-layout.md#FMT-170).
 *
 * It edits no page. The play's front and back matter are written where they
 * print, in the script's page view (docs/app/formatting/formats-and-layout.md#FMT-169);
 * Cast reads them. A speaker who says something in the script is in the
 * company without anyone pressing a button, and each row says which page
 * names them, as a way to that page. One who speaks and is named on no page is offered two things:
 * Add to Characters Page, which writes one paragraph on the page that names
 * most of the cast (the one thing Cast ever writes on a page, and only when
 * asked), or Leave Off, which the play file keeps (`castHidden`) so a list
 * of letters or a voice is never asked about again.
 *
 * An actor who plays several roles is said on the page too
 * (docs/app/formatting/formats-and-layout.md#FMT-186): names joined by
 * slashes on the Characters page. Cast groups those rows under one line, with
 * the roles' weight together and the actor's sides, and says how many roles
 * the company has for how many actors. It writes nothing for it: the page is
 * the one place doubling is said.
 *
 * Three homes, unchanged (storage rule 3):
 *   - what the company reads as → the pages before the script
 *   - deep-dive notes           → the Characters/<Name>.md sheet
 *   - appearances and weight    → derived from the script (read-only)
 * Plus the speakers deliberately kept off the pages, in the play file.
 */
import { useId, useMemo } from "react";
import type { FrontPageSource } from "../fountain";
import { castSheetFor } from "../materials";
import { castOnPages, namedOnPage, namesOnPages } from "../layout";
import {
  type BinderItem,
  type CharacterWeight,
  type SceneAppearance,
  type SceneCard,
} from "../workspace";
import { PresenceGrid } from "./PresenceGrid";
import { Button } from "../ui";

export interface CastViewProps {
  /** The play's pages before and after the script, as the page view draws them: what Cast reads names from. */
  pages: readonly FrontPageSource[];
  /** Show a page where it prints, the caret in it: what a row's page name does. */
  onOpenPage?: (source: string) => void;
  appearances: Map<string, SceneAppearance[]>;
  weights: Map<string, CharacterWeight>;
  /** Scenes in the play — the denominator for "appears throughout". */
  sceneCount: number;
  /** Speakers the writer chose to leave off the pages. */
  hidden: string[];
  binder: BinderItem[];
  onOpenSheet: (item: BinderItem) => void;
  onCreateSheet: (name: string) => void;
  /** Leave a speaker off the pages for good: they are not offered again. */
  onHide: (name: string) => void;
  onUnhide: (name: string) => void;
  /** Write the name on the Characters page, as a paragraph of its own. */
  onAddToPage: (name: string) => void;
  /** Scene records, for the presence grid's columns. */
  cards: SceneCard[];
  /** Jump to a scene from a grid column heading. */
  onOpenScene?: (ordinal: number) => void;
  /** Open the export dialog on this character's sides. */
  onExportSides?: (name: string) => void;
}

/** "12 lines · 3 scenes" — the evidence behind a row's tier, in plain words. */
function weightSummary(
  w: Pick<CharacterWeight, "cues" | "lines" | "scenes"> | undefined,
): string | null {
  if (!w || w.cues === 0) return null;
  const lines = `${w.lines} ${w.lines === 1 ? "line" : "lines"}`;
  const scenes = `${w.scenes} ${w.scenes === 1 ? "scene" : "scenes"}`;
  return `${lines} · ${scenes}`;
}

/**
 * The company in order: the names a page lists, as it lists them, then
 * everyone else who speaks, in the order they first speak.
 */
export function companyOf(
  pages: readonly FrontPageSource[],
  appearances: Map<string, SceneAppearance[]>,
  weights: Map<string, CharacterWeight>,
): string[] {
  const names = namesOnPages(pages, speakersOf(weights));
  const seen = new Set(names);
  for (const name of appearances.keys()) {
    const key = name.trim().toUpperCase();
    if (!key || seen.has(key) || (weights.get(key)?.cues ?? 0) === 0) continue;
    seen.add(key);
    names.push(key);
  }
  return names;
}

/** Everyone the script cues: what keeps a cue written with a slash one name. */
function speakersOf(weights: Map<string, CharacterWeight>): string[] {
  return [...weights.keys()].filter((name) => (weights.get(name)?.cues ?? 0) > 0);
}

/** One actor in the company: the roles they play, and those roles' weight together. */
export interface CastActor {
  roles: string[];
  cues: number;
  lines: number;
  /** The distinct scenes any of the roles speaks in. */
  scenes: number;
}

/**
 * The company as actors (docs/app/formatting/formats-and-layout.md#FMT-186):
 * `companyOf`'s order, an actor whose page entry joins several names holding
 * them all, side by side as the page lists them, and everyone else an actor
 * of one role.
 */
export function castingOf(
  pages: readonly FrontPageSource[],
  appearances: Map<string, SceneAppearance[]>,
  weights: Map<string, CharacterWeight>,
): CastActor[] {
  const entryOf = new Map<string, number>();
  castOnPages(pages, speakersOf(weights)).forEach((entry, i) => {
    if (entry.names.length > 1) for (const name of entry.names) entryOf.set(name, i);
  });
  const groups: { entry: number | undefined; roles: string[] }[] = [];
  for (const name of companyOf(pages, appearances, weights)) {
    const entry = entryOf.get(name);
    const last = groups[groups.length - 1];
    if (entry !== undefined && last?.entry === entry) last.roles.push(name);
    else groups.push({ entry, roles: [name] });
  }
  return groups.map(({ roles }) => {
    const scenes = new Set(
      roles.flatMap((name) => (appearances.get(name) ?? []).map((a) => a.ordinal)),
    );
    return {
      roles,
      cues: roles.reduce((sum, name) => sum + (weights.get(name)?.cues ?? 0), 0),
      lines: roles.reduce((sum, name) => sum + (weights.get(name)?.lines ?? 0), 0),
      scenes: roles.length > 1 ? scenes.size : (weights.get(roles[0] ?? "")?.scenes ?? 0),
    };
  });
}

const COUNT_WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

/** "One actor plays these three": a group's caption, the count in words to twelve. */
export function actorCaption(roles: number): string {
  return `One actor plays these ${COUNT_WORDS[roles] ?? String(roles)}`;
}

/** "THE PILOT, A SURVEYOR and THE CLERK": a group's accessible name, after "One actor: ". */
function listed(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "3 roles for 2 actors." — Cast's sentence when a page doubles, null when none does. */
export function rolesForActors(actors: readonly CastActor[]): string | null {
  if (!actors.some((actor) => actor.roles.length > 1)) return null;
  const roles = actors.reduce((sum, actor) => sum + actor.roles.length, 0);
  const people = actors.length;
  return `${roles} ${roles === 1 ? "role" : "roles"} for ${people} ${people === 1 ? "actor" : "actors"}.`;
}

export function CastView(props: CastViewProps) {
  const castId = useId();
  const actors = useMemo(
    () => castingOf(props.pages, props.appearances, props.weights),
    [props.pages, props.appearances, props.weights],
  );
  const company = useMemo(() => actors.flatMap((actor) => actor.roles), [actors]);
  const doubling = rolesForActors(actors);
  const hidden = useMemo(
    () => new Set(props.hidden.map((name) => name.trim().toUpperCase())),
    [props.hidden],
  );
  const appearanceFor = (name: string): SceneAppearance[] =>
    props.appearances.get(name.trim().toUpperCase()) ?? [];
  /** The first row that offers Add to Characters Page: where the guide points (lesson 4). */
  const speaksAt = (name: string) => (props.weights.get(name)?.cues ?? 0) > 0;
  const firstOffer = company.find(
    (name) => !props.pages.some((page) => namedOnPage(name, page.text, speaksAt(name))),
  );

  /** A role's row: its name, the page that names it, its weight and its ways on. */
  const row = (name: string, i: number) => {
    const headingId = `${castId}-${i}`;
    const weight = props.weights.get(name);
    const appearances = appearanceFor(name);
    const speaks = (weight?.cues ?? 0) > 0;
    const page = props.pages.find((p) => namedOnPage(name, p.text, speaks));
    const named = !!page;
    const leftOff = !named && hidden.has(name);
    // "On the Characters page", and "On the Title Page" for a page named as one.
    const onPage = page
      ? `On the ${page.name}${/\bpage$/i.test(page.name.trim()) ? "" : " page"}`
      : "";
    // Only a sheet in the play's folder of sheets is this character's
    // (docs/app/organizing/workspace-model.md#WORK-84): one filed
    // away with an old draft is not opened as the current one.
    const sheet = castSheetFor(props.binder, name);
    const summary = weightSummary(weight);
    return (
      <div className="castcard" key={name} role="group" aria-labelledby={headingId}>
        <div className="castcard__fields">
          <span className="castcard__name castcard__name--read" id={headingId}>
            {name}
          </span>
          {page && props.onOpenPage ? (
            <button
              type="button"
              className="castcard__onpage castcard__onpage--link"
              data-on-page="yes"
              title="Show this page in the script, where it prints"
              onClick={() => props.onOpenPage?.(page.id)}
            >
              {onPage}
            </button>
          ) : (
            <span className="castcard__onpage" data-on-page={named ? "yes" : "no"}>
              {named ? onPage : leftOff ? "Left off the pages" : "Not on a page"}
            </span>
          )}
        </div>
        <div className="castcard__meta">
          {summary && <span className="castcard__weight">{summary}</span>}
          <span className="castcard__appears">
            {appearances.length
              ? `Appears in ${appearances.map((a) => a.label).join(", ")}`
              : "Not in the script yet"}
          </span>
          {!named && (
            <Button
              size="small"
              data-tutorial={name === firstOffer ? "add-to-page" : undefined}
              onClick={() => {
                if (leftOff) props.onUnhide(name);
                props.onAddToPage(name);
              }}
            >
              Add to Characters Page
            </Button>
          )}
          {!named && !leftOff && speaks && (
            <Button size="small" treatment="borderless" onClick={() => props.onHide(name)}>
              Leave Off
            </Button>
          )}
          {(weight?.lines ?? 0) > 0 && props.onExportSides && (
            <button
              type="button"
              className="castcard__notes"
              title="Export this character's part — speeches with their cue lines"
              onClick={() => props.onExportSides!(name)}
            >
              Sides (PDF) ↗
            </button>
          )}
          {sheet ? (
            <button
              type="button"
              className="castcard__notes"
              onClick={() => props.onOpenSheet(sheet)}
            >
              Open notes ↗
            </button>
          ) : (
            <button
              type="button"
              className="castcard__notes castcard__notes--new"
              onClick={() => props.onCreateSheet(name)}
            >
              Add Notes
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="castview">
      <div className="castview__inner">
        <header className="castview__head">
          <h1 className="castview__title">Cast</h1>
          <p className="castview__sub">
            Who speaks, where, and which page of the play names them. Those pages are written in the
            script’s page view, where they print.
          </p>
          {doubling && <p className="castview__sub">{doubling}</p>}
        </header>
        {company.length === 0 && (
          <p className="castview__empty">
            No characters yet — write a cue in the script and they’ll appear here.
          </p>
        )}

        <section className="castgroup">
          <div className="castview__list">
            {actors.map((actor) => {
              const rows = actor.roles.map((name) => row(name, company.indexOf(name)));
              if (actor.roles.length < 2) return rows;
              const summary = weightSummary(actor);
              const label = actor.roles.join(" / ");
              return (
                <div
                  className="castactor"
                  key={`actor:${label}`}
                  role="group"
                  aria-label={`One actor: ${listed(actor.roles)}`}
                >
                  <div className="castactor__head">
                    <span className="castactor__says">{actorCaption(actor.roles.length)}</span>
                    {summary && <span className="castcard__weight">{summary}</span>}
                    {actor.lines > 0 && props.onExportSides && (
                      <button
                        type="button"
                        className="castcard__notes"
                        title="Export this actor's parts together — every role's speeches with their cue lines"
                        onClick={() => props.onExportSides?.(label)}
                      >
                        Actor’s Sides (PDF) ↗
                      </button>
                    )}
                  </div>
                  {rows}
                </div>
              );
            })}
          </div>
        </section>

        {/* The same company, seen as distribution rather than as a list. */}
        <PresenceGrid
          names={company}
          appearances={props.appearances}
          cards={props.cards}
          onOpenScene={props.onOpenScene}
        />
      </div>
    </div>
  );
}
