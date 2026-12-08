// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The designer's face: one of the faces the app carries, or a font installed
 * on this computer with a carried face to stand in for it elsewhere
 * (docs/app/formatting/formats-and-layout.md#FMT-196,
 * docs/app/formatting/formats-and-layout.md#FMT-199).
 *
 * The Face menu offers the carried faces, each named in itself from the files
 * the page sets, then "On this computer": every family installed but those
 * named like a carried face, each named in itself where the system draws it.
 * A family that cannot set a script is listed, dimmed, with why. Choosing one
 * shows "Elsewhere, set in", the carried face a computer without it sets the
 * script in: Courier Prime for a monospaced font, Times New Roman for any
 * other, until the writer chooses.
 */
import { useMemo } from "react";
import {
  COURIER_PRIME,
  SCRIPT_FACES,
  TIMES_NEW_ROMAN,
  type FaceStyleKey,
  type ScriptFace,
  faceOf,
  installedFamily,
  standInOf,
} from "../../format";
import { PopupButton, type PopupOption } from "../../ui";
import { systemWords } from "../../ui/system-words";
import {
  type FontState,
  fontNotice,
  offeredFonts,
  refusalOf,
  useInstalledFonts,
} from "./installed-fonts";

const INSTALLED = "installed:";

const STYLE_WORDS: Record<FaceStyleKey, string> = {
  regular: "regular",
  bold: "bold",
  italic: "italic",
  boldItalic: "bold italic",
};

/** What the note under the face says. */
export function faceNote(
  family: string,
  font: { name: string | null; state: FontState | null },
): string {
  const face = faceOf({ type: { family } });
  if (!font.name) return face.note;
  const state = font.state ?? { kind: "reading" };
  if (state.kind === "reading") return `Reading ${font.name} from this ${systemWords().machine}…`;
  if (state.kind !== "ready") return fontNotice(family, state)?.long ?? face.note;
  if (!state.nearest.length) return face.note;
  const words = state.nearest.map((style) => STYLE_WORDS[style]);
  const list =
    words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}` : words[0];
  return `${face.note} It has no ${list}: those are set in its nearest style.`;
}

export function FaceField(props: {
  family: string;
  font: { name: string | null; state: FontState | null };
  onFamily: (family: string) => void;
}) {
  const listed = useInstalledFonts();
  const offered = useMemo(() => offeredFonts(listed ?? []), [listed]);
  const named = props.font.name;
  const standIn = standInOf(props.family);
  const value = named
    ? `${INSTALLED}${named.toLowerCase()}`
    : faceOf({ type: { family: props.family } }).id;

  const options: PopupOption<string>[] = SCRIPT_FACES.map((face) => ({
    value: face.id,
    label: <span style={{ fontFamily: face.pageFamily ?? face.family }}>{face.name}</span>,
    text: face.name,
  }));
  // A font the format names that this computer has not: still the format's
  // own, said where it is.
  if (named && !offered.some((family) => family.name.toLowerCase() === named.toLowerCase()))
    options.push({
      value,
      label: named,
      text: named,
      section: `Not on this ${systemWords().machine}`,
    });
  for (const family of offered) {
    const why = refusalOf(family);
    options.push({
      value: `${INSTALLED}${family.name.toLowerCase()}`,
      label: <span style={{ fontFamily: `"${family.name}", var(--font-ui)` }}>{family.name}</span>,
      text: family.name,
      hint: why ?? undefined,
      disabled: why !== null,
      section: "On this computer",
    });
  }

  const choose = (chosen: string) => {
    if (!chosen.startsWith(INSTALLED)) {
      const face = SCRIPT_FACES.find((one) => one.id === chosen);
      if (face) props.onFamily(face.family);
      return;
    }
    const key = chosen.slice(INSTALLED.length);
    const family = offered.find((one) => one.name.toLowerCase() === key);
    if (!family) return;
    const elsewhere = standIn ?? (family.monospace ? COURIER_PRIME : TIMES_NEW_ROMAN);
    props.onFamily(installedFamily(family.name, elsewhere));
  };
  const chooseStandIn = (id: string) => {
    const face: ScriptFace | undefined = SCRIPT_FACES.find((one) => one.id === id);
    if (face && named) props.onFamily(installedFamily(named, face));
  };

  return (
    <>
      <div className="dfield">
        <span className="dfield__label" id="dz-face-label">
          Face
        </span>
        <PopupButton<string>
          label="Face"
          value={value}
          menuWidth={260}
          options={options}
          onChange={choose}
        />
      </div>
      {named && standIn && (
        <div className="dfield">
          <span className="dfield__label" id="dz-standin-label">
            Elsewhere, set in
          </span>
          <PopupButton<string>
            label="Elsewhere, set in"
            value={standIn.id}
            menuWidth={220}
            options={SCRIPT_FACES.map((face) => ({
              value: face.id,
              label: (
                <span style={{ fontFamily: face.pageFamily ?? face.family }}>{face.name}</span>
              ),
              text: face.name,
            }))}
            onChange={chooseStandIn}
          />
        </div>
      )}
      <p className="designer__note" id="dz-face-note">
        {faceNote(props.family, props.font)}
      </p>
    </>
  );
}
