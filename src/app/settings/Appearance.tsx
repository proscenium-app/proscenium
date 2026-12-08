// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Settings › Appearance: interface text size, accent colour, backdrop, page
 * colour, the scene navigation strip and light or dark.
 */
import { accentName, accentSettings, followSystem } from "../../ui/system-words";
import { useRef, type KeyboardEvent } from "react";
import { ACCENTS, BACKDROPS, CheckIcon, Chip, PAGE_COLORS, PopupButton } from "../../ui";
import { Group, Note, SectionBody, SwitchRow } from "./parts";
import { updateSettings, useSettings } from "../../ui/settings-store";
import { useSystemAccent } from "./system-accent";
import { SCENE_STRIP_STYLE_IDS, type SceneStripStyle } from "../../storage/settings-model";

/**
 * Where an arrow, Home or End moves in a radio group of `n`, from `at`; null
 * for any other key. As in every native radio group, an arrow moves AND chooses.
 */
function radioStep(key: string, at: number, n: number): number | null {
  const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (key in step) return (at + step[key] + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

/**
 * The scene navigation strip's choices (docs/app/preferences-and-help/settings.md#SET-49):
 * Off, which is the strip's old switch (`runningTimeStrip`), then the five
 * ways it draws its scenes, no two alike. Each says what it does in the note
 * under the swatches, because a swatch alone cannot say "the scenes before
 * this one".
 */
type StripChoice = "off" | SceneStripStyle;
const STRIP_CHOICES: readonly StripChoice[] = ["off", ...SCENE_STRIP_STYLE_IDS];
const STRIP_NAMES: Record<StripChoice, string> = {
  off: "Off",
  accent: "Accent",
  softer: "Soft accent",
  progress: "Progress",
  quiet: "Quiet",
  colors: "Scene colors",
};
const STRIP_NOTES: Record<StripChoice, string> = {
  off: "The script has no strip at its foot.",
  accent: "Every scene in the accent color.",
  softer: "Every scene in a softer accent color.",
  progress:
    "Scenes you’ve passed in the accent color, the one on screen filling with it as you read, the rest in gray.",
  quiet: "Every scene in gray.",
  colors: "Each scene you’ve given a color in that color, and the rest outlined in gray.",
};
/** The preview's scenes, by length, and which of them is on screen. */
const PREVIEW_SCENES = [3, 2, 3, 2, 2];
const PREVIEW_HERE = 2;
/** The colours Scene colors' preview gives its scenes; cream is none. */
const PREVIEW_HUES = ["sea", "cream", "cream", "moss", "amber"];

function SceneStrip() {
  const { runningTimeStrip, sceneStripStyle, scenePlaceMarker } = useSettings();
  const picked: StripChoice = runningTimeStrip ? sceneStripStyle : "off";
  const at = STRIP_CHOICES.indexOf(picked);
  const swatches = useRef<(HTMLButtonElement | null)[]>([]);
  const choose = (choice: StripChoice) =>
    updateSettings(
      choice === "off"
        ? { runningTimeStrip: false }
        : { runningTimeStrip: true, sceneStripStyle: choice },
    );
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = radioStep(e.key, at, STRIP_CHOICES.length);
    if (to === null) return;
    e.preventDefault();
    choose(STRIP_CHOICES[to]);
    swatches.current[to]?.focus();
  };
  return (
    <Group label="Scene navigation strip">
      <div
        className="settings__strips"
        role="radiogroup"
        aria-label="Scene navigation strip"
        aria-describedby="strip-note"
        onKeyDown={onKeyDown}
      >
        {STRIP_CHOICES.map((choice, i) => {
          const on = choice === picked;
          return (
            <button
              key={choice}
              ref={(el) => {
                swatches.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={STRIP_NAMES[choice]}
              title={STRIP_NAMES[choice]}
              tabIndex={on ? 0 : -1}
              className={`stripswatch${on ? " is-on" : ""}`}
              onClick={() => choose(choice)}
            >
              {/* The strip in small, drawn by the same properties as the real one
                  (stage-format.css), so the two cannot disagree. Off is its
                  ground with nothing on it. In Scene colors a scene with a
                  colour is filled by the strip's own rule for that colour; in
                  Progress the scene on screen is filled partway, as the
                  strip fills it to the writer's place. */}
              <span
                className="stripswatch__art"
                data-strip-style={choice === "off" ? undefined : choice}
                aria-hidden="true"
              >
                {choice !== "off" &&
                  PREVIEW_SCENES.map((pages, scene) => {
                    const hue = choice === "colors" ? PREVIEW_HUES[scene] : "cream";
                    return (
                      <span
                        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                        key={scene}
                        className={`stripswatch__seg${
                          scene === PREVIEW_HERE
                            ? " is-here"
                            : scene < PREVIEW_HERE
                              ? " is-before"
                              : ""
                        }`}
                        style={{ flexGrow: pages }}
                      >
                        {hue !== "cream" && (
                          <span className={`stripswatch__fill rts__seg--${hue}`} />
                        )}
                        {choice === "progress" && scene === PREVIEW_HERE && (
                          <span className="stripswatch__done" />
                        )}
                      </span>
                    );
                  })}
              </span>
            </button>
          );
        })}
      </div>
      <div className="settings__stripname">
        {STRIP_NAMES[picked]}
        {picked === "progress" && <Chip tiny>Default</Chip>}
      </div>
      <Note id="strip-note">
        {STRIP_NOTES[picked]}
        {picked !== "off" &&
          picked !== "colors" &&
          " To see the colors you’ve given scenes, choose Scene colors."}
        {picked !== "off" &&
          " Each scene appears at the bottom of the script, sized by its length in pages: click one to go to that scene."}
      </Note>
      {/* docs/app/preferences-and-help/settings.md#SET-45: the marker lives on
          the strip, so with the strip off it has nothing to sit on. */}
      <SwitchRow
        label="Show your place in the scene"
        on={scenePlaceMarker}
        disabled={!runningTimeStrip}
        onChange={(on) => updateSettings({ scenePlaceMarker: on })}
        note={
          runningTimeStrip
            ? "A line on the strip shows how far through the scene on screen you are."
            : "A line on the strip shows how far through the scene on screen you are. Choose a strip other than Off to use it."
        }
      />
    </Group>
  );
}

export function Appearance() {
  const { accent, backdrop, pageColor, interfaceTextSize, appearance } = useSettings();
  const backdropSwatches = useRef<(HTMLButtonElement | null)[]>([]);
  const backdropAt = Math.max(
    0,
    BACKDROPS.findIndex((b) => b.id === backdrop),
  );
  const onBackdropKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = radioStep(e.key, backdropAt, BACKDROPS.length);
    if (to === null) return;
    e.preventDefault();
    updateSettings({ backdrop: BACKDROPS[to].id });
    backdropSwatches.current[to]?.focus();
  };
  // Follow Mac's swatch is the Mac's own colour, where there is a Mac to ask.
  const macAccent = useSystemAccent();
  const swatches = useRef<(HTMLButtonElement | null)[]>([]);
  /* A system with no accent of its own (an iPad) is not offered one to
     follow, unless it is the accent chosen already, so the writer can leave
     it. Light and dark still follow it. */
  const followable = accentSettings();
  const accents = ACCENTS.filter((a) => a.id !== "system" || followable || a.id === accent);
  const at = Math.max(
    0,
    accents.findIndex((a) => a.id === accent),
  );
  const picked = accents[at];

  /* A radio group is ONE Tab stop with arrows inside it (docs/engineering/design-system.md#UI-D100
     docs/app/preferences-and-help/accessibility.md#UI-D108) — the swatches used to be five Tab stops that arrows did
     nothing in. As in every native radio group, an arrow moves AND chooses:
     trying an accent is the point of the control, and it is undone the same
     way. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = radioStep(e.key, at, accents.length);
    if (to === null) return;
    e.preventDefault();
    updateSettings({ accent: accents[to].id });
    swatches.current[to]?.focus();
  };

  return (
    <SectionBody title="Appearance">
      {/* The pages are left out on purpose: page zoom and print geometry are
          their own (docs/app/preferences-and-help/accessibility.md#UI-D108), so the note says where to go. */}
      <Group label="Text">
        <label className="settings__row">
          <span className="settings__rowlabel">Text size</span>
          <select
            className="field"
            aria-label="Text size"
            aria-describedby="interface-text-note"
            value={interfaceTextSize}
            onChange={(e) => updateSettings({ interfaceTextSize: Number(e.target.value) })}
          >
            {[
              100,
              125,
              150,
              175,
              200,
              ...([100, 125, 150, 175, 200].includes(interfaceTextSize) ? [] : [interfaceTextSize]),
            ]
              .sort((a, b) => a - b)
              .map((size) => (
                <option key={size} value={size}>
                  {size}%
                </option>
              ))}
          </select>
        </label>
        <Note id="interface-text-note">
          Applies to menus, panels and buttons. The pages you write on keep their size; to enlarge
          them, choose View › Zoom In.
        </Note>
      </Group>
      <Group label="Accent color">
        <div
          className="settings__swatches"
          role="radiogroup"
          aria-label="Accent color"
          aria-describedby="accent-note"
          onKeyDown={onKeyDown}
        >
          {accents.map((a, i) => {
            const on = a.id === accent;
            return (
              <button
                key={a.id}
                ref={(el) => {
                  swatches.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={accentName(a)}
                title={accentName(a)}
                tabIndex={on ? 0 : -1}
                className={`accentswatch${on ? " is-on" : ""}`}
                style={{ background: a.id === "system" ? (macAccent ?? a.swatch) : a.swatch }}
                onClick={() => updateSettings({ accent: a.id })}
              >
                {on ? <CheckIcon size={12} /> : null}
              </button>
            );
          })}
        </div>
        <div className="settings__accentname">
          {accentName(picked)}
          {picked.id === "gilt" && <Chip tiny>Default</Chip>}
        </div>
        <Note id="accent-note">
          Used for selections, switches, links and the text cursor.
          {picked.id === "system" &&
            followable &&
            ` ${followSystem()} uses the accent color from ${followable}, adjusted where needed so text stays readable.`}
        </Note>
      </Group>

      <Group label="Backdrop">
        <div
          className="settings__backdrops"
          data-tutorial="backdrop"
          role="radiogroup"
          aria-label="Backdrop"
          aria-describedby="backdrop-note"
          onKeyDown={onBackdropKeyDown}
        >
          {BACKDROPS.map((b, i) => {
            const on = b.id === backdrop;
            return (
              <button
                key={b.id}
                ref={(el) => {
                  backdropSwatches.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={b.name}
                title={b.name}
                tabIndex={on ? 0 : -1}
                className={`backdropswatch${on ? " is-on" : ""}`}
                onClick={() => updateSettings({ backdrop: b.id })}
              >
                {/* A window in small, drawn in the backdrop's own tokens. */}
                <span className="backdropswatch__art" data-backdrop={b.id} aria-hidden="true">
                  <span className="backdropswatch__bar" />
                  <span className="backdropswatch__rail" />
                  <span className="backdropswatch__page" />
                </span>
              </button>
            );
          })}
        </div>
        <div className="settings__backdropname">
          {BACKDROPS[backdropAt].name}
          {BACKDROPS[backdropAt].id === "muslin" && <Chip tiny>Default</Chip>}
        </div>
        <Note id="backdrop-note">The desk around the page, the sidebars and the toolbar.</Note>
      </Group>

      <Group label="Page">
        <div className="settings__row">
          <span className="settings__rowlabel">Page color</span>
          <PopupButton
            label="Page color"
            value={pageColor}
            options={PAGE_COLORS.map((p) => ({ value: p.id, label: p.name }))}
            onChange={(pageColor) => updateSettings({ pageColor })}
          />
        </div>
        <Note>On screen only. An exported PDF has no page color, so it prints on the paper.</Note>
      </Group>

      <SceneStrip />

      <Group label="Light and dark">
        <div className="settings__row">
          <span className="settings__rowlabel">Appearance</span>
          <PopupButton
            label="Appearance"
            value={appearance}
            options={[
              { value: "system", label: followSystem() },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onChange={(appearance) => updateSettings({ appearance })}
          />
        </div>
        <Note>The pages you write on stay light when the rest of the app is dark.</Note>
      </Group>
    </SectionBody>
  );
}
