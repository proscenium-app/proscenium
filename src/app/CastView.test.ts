// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Cast's reading of one actor in several roles
 * (docs/app/formatting/formats-and-layout.md#FMT-186): the company grouped by
 * actor from the Characters page, the roles' weight together, the sentence
 * that counts roles and actors, and the export dialog's choice of an actor's
 * sides.
 */
import { describe, expect, it } from "bun:test";
import type { CharacterWeight, SceneAppearance } from "../workspace";
import { actorCaption, castingOf, companyOf, rolesForActors } from "./CastView";
import { sidesChoices } from "./ExportDialog";

const weight = (name: string, lines: number, scenes: number): CharacterWeight => ({
  name,
  cues: lines,
  lines,
  scenes,
  first: 1,
});
const at = (...ordinals: number[]): SceneAppearance[] =>
  ordinals.map((ordinal) => ({ ordinal, label: `Sc ${ordinal}`, speeches: 1 }));

const weights = new Map([
  ["MARA", weight("MARA", 10, 2)],
  ["THE PILOT", weight("THE PILOT", 3, 1)],
  ["A SURVEYOR", weight("A SURVEYOR", 4, 2)],
  ["JONAH", weight("JONAH", 6, 1)],
]);
const appearances = new Map([
  ["MARA", at(1, 2)],
  ["THE PILOT", at(1)],
  ["A SURVEYOR", at(1, 3)],
  ["JONAH", at(2)],
]);
const page = (text: string) => [{ id: "c", name: "Characters", text }];

describe("Cast as actors", () => {
  it("groups an actor's roles, side by side, their lines summed and their scenes counted once", () => {
    const pages = page(
      "## CHARACTERS\n\n**MARA** — a nurse\n\n**THE PILOT / A SURVEYOR / THE CLERK** — one voice\n",
    );
    const actors = castingOf(pages, appearances, weights);
    expect(actors.map((actor) => actor.roles)).toEqual([
      ["MARA"],
      ["THE PILOT", "A SURVEYOR", "THE CLERK"],
      ["JONAH"],
    ]);
    expect(actors[1]).toEqual({
      roles: ["THE PILOT", "A SURVEYOR", "THE CLERK"],
      cues: 7,
      lines: 7,
      scenes: 2,
    });
    // An actor of one role keeps the role's own weight.
    expect(actors[0]).toEqual({ roles: ["MARA"], cues: 10, lines: 10, scenes: 2 });
    // The company is the same names in the same order.
    expect(actors.flatMap((actor) => actor.roles)).toEqual(companyOf(pages, appearances, weights));
    expect(rolesForActors(actors)).toBe("5 roles for 3 actors.");
  });

  it("is an actor a role with no doubling on any page, and says nothing of it", () => {
    const pages = page("## CHARACTERS\n\n**MARA** — a nurse\n\nJONAH — her brother\n");
    const actors = castingOf(pages, appearances, weights);
    expect(actors.every((actor) => actor.roles.length === 1)).toBe(true);
    expect(rolesForActors(actors)).toBeNull();
  });

  it("keeps the slash-joined lead out of the company: no phantom role", () => {
    const company = companyOf(
      page("## CHARACTERS\n\n**THE PILOT / A SURVEYOR** — one voice\n"),
      appearances,
      weights,
    );
    expect(company.some((name) => name.includes("/"))).toBe(false);
    expect(company).toEqual(["THE PILOT", "A SURVEYOR", "MARA", "JONAH"]);
  });

  it("counts in words, and in the singular for one", () => {
    expect(actorCaption(2)).toBe("One actor plays these two");
    expect(actorCaption(3)).toBe("One actor plays these three");
    expect(actorCaption(13)).toBe("One actor plays these 13");
    expect(rolesForActors([{ roles: ["MARA", "JONAH"], cues: 0, lines: 0, scenes: 0 }])).toBe(
      "2 roles for 1 actor.",
    );
  });
});

describe("the export dialog's choice of an actor's sides", () => {
  it("names the actor with slashes, just before the first of their roles, the roles kept", () => {
    const { characters, actors } = sidesChoices(
      ["MARA", "A SURVEYOR", "JONAH", "THE PILOT"],
      [["MARA"], ["THE PILOT", "A SURVEYOR", "THE CLERK"], ["JONAH"]],
    );
    expect(characters).toEqual([
      "MARA",
      "THE PILOT / A SURVEYOR / THE CLERK",
      "A SURVEYOR",
      "JONAH",
      "THE PILOT",
    ]);
    expect(actors.get("THE PILOT / A SURVEYOR / THE CLERK")).toEqual([
      "THE PILOT",
      "A SURVEYOR",
      "THE CLERK",
    ]);
  });

  it("offers nothing more for an actor none of whose roles has lines", () => {
    const { characters, actors } = sidesChoices(["MARA"], [["WREN", "OTTO"]]);
    expect(characters).toEqual(["MARA"]);
    expect(actors.size).toBe(0);
  });
});
