// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The designer's fields. Every one has a visible label and, where it measures
 * something, a visible unit that is also part of its name — "Left, inches" —
 * so VoiceOver says what a number means and Voice Control can find it by the
 * words on screen (docs/app/preferences-and-help/accessibility.md#UI-D108).
 *
 * A field's problem is spoken from a region that exists before there is a
 * problem: a live region that mounts already full is not read by WebKit.
 *
 * On a built-in format a field takes what is typed, and leaving it, or ⏎,
 * offers a copy with the change (`onLockedCommit`,
 * docs/app/formatting/formats-and-layout.md#FMT-213): a value is whole only
 * once the writer stops typing it, so a copy named for "1" on the way to 11
 * would be named for the wrong thing.
 */
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { HEADER_TOKENS, type HeaderToken } from "../../format";
import { Menu, useMenu } from "../../ui";

export interface Locked {
  /** A built-in format: a change to it makes a copy. */
  locked: boolean;
  /** A field left, or ⏎ pressed in it, while locked: the change is whole. */
  onLockedCommit: () => void;
}

/** Leaving a field on a built-in, or ⏎ in it, offers the copy. */
function commitProps(props: Locked) {
  return {
    onBlur: () => {
      // Not when the window itself is left: the writer is still typing.
      if (props.locked && document.hasFocus()) props.onLockedCommit();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (props.locked && e.key === "Enter" && !e.nativeEvent.isComposing) props.onLockedCommit();
    },
  };
}

function Problem({ id, error }: { id: string; error: string | undefined }) {
  return (
    <p id={id} className="dfield__error" aria-live="polite">
      {error ?? ""}
    </p>
  );
}

export function TextField(
  props: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
    hint?: ReactNode;
    wide?: boolean;
    autoFocus?: boolean;
    inputRef?: React.Ref<HTMLInputElement>;
  } & Locked,
) {
  const errId = `${props.id}-error`;
  return (
    <div className={`dfield${props.wide ? " dfield--wide" : ""}`}>
      <label className="dfield__label" htmlFor={props.id}>
        {props.label}
      </label>
      <input
        id={props.id}
        ref={props.inputRef}
        className={`field dfield__input${props.error ? " is-invalid" : ""}`}
        value={props.value}
        autoFocus={props.autoFocus}
        spellCheck={false}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={errId}
        {...commitProps(props)}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.hint && <p className="dfield__hint">{props.hint}</p>}
      <Problem id={errId} error={props.error} />
    </div>
  );
}

const UNIT_WORDS: Record<string, string> = {
  in: "inches",
  pt: "points",
  lines: "lines",
  "×": "times the type size",
};

export function NumberField(
  props: {
    id: string;
    label: string;
    unit: "in" | "pt" | "lines" | "×";
    value: string;
    onChange: (value: string) => void;
    error?: string;
    disabled?: boolean;
    /** Said in the field while it is empty — "Full" for a width that has no cap. */
    placeholder?: string;
    /** The field's `data-tutorial` id, for the guide to point at. */
    tutorial?: string;
  } & Locked,
) {
  const errId = `${props.id}-error`;
  return (
    <div className="dfield">
      <label className="dfield__label" htmlFor={props.id}>
        {props.label}
        <span className="sr-only">, {UNIT_WORDS[props.unit]}</span>
      </label>
      <span className="dfield__number">
        <input
          id={props.id}
          className={`field dfield__input dfield__input--number${props.error ? " is-invalid" : ""}`}
          value={props.value}
          placeholder={props.placeholder}
          data-tutorial={props.tutorial}
          inputMode="decimal"
          disabled={props.disabled}
          spellCheck={false}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={errId}
          {...commitProps(props)}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <span className="dfield__unit" aria-hidden="true">
          {props.unit}
        </span>
      </span>
      <Problem id={errId} error={props.error} />
    </div>
  );
}

const TOKEN_LABELS: Record<HeaderToken, string> = {
  page: "Page Number",
  actNumber: "Act Number",
  actRoman: "Act Number in Roman",
  sceneNumber: "Scene Number",
  title: "Title",
  author: "Author",
  draftDate: "Draft Date",
  version: "Draft Label",
  act: "Act as Written",
  scene: "Scene as Written",
};

/**
 * Act-scene-page numbering whole, the way a writer asks for it
 * (docs/app/formatting/formats-and-layout.md#FMT-139). Each part is still an
 * ordinary token in the slot, so it can be edited like any other text.
 */
const ACT_SCENE_PAGE = [
  { example: "II-3-67", act: "Roman act", template: "{actRoman}-{sceneNumber}-{page}" },
  { example: "2-3-67", act: "Numbered act", template: "{actNumber}-{sceneNumber}-{page}" },
] as const;

/**
 * One header or footer slot: text, and the tokens offered from a menu rather
 * than typed from memory. A token goes in at the caret, and the caret lands
 * after it.
 */
export function SlotField(
  props: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
  } & Locked,
) {
  const input = useRef<HTMLInputElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const menu = useMenu();
  const errId = `${props.id}-error`;

  const insert = (text: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? props.value.length;
    const end = el?.selectionEnd ?? at;
    props.onChange(props.value.slice(0, at) + text + props.value.slice(end));
    // A token from the menu is a whole change.
    if (props.locked) props.onLockedCommit();
    // After the menu has handed focus back to Insert: a task, not a frame —
    // a frame never comes in a window that is not being painted.
    setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    }, 0);
  };

  return (
    <div className="dfield">
      <label className="dfield__label" htmlFor={props.id}>
        {props.label}
      </label>
      <span className="dfield__slot">
        <input
          id={props.id}
          ref={input}
          className={`field dfield__input${props.error ? " is-invalid" : ""}`}
          value={props.value}
          spellCheck={false}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={errId}
          {...commitProps(props)}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <button
          ref={trigger}
          type="button"
          className="btn btn--small"
          aria-haspopup="menu"
          aria-expanded={menu.open}
          aria-label={`Insert into ${props.label}`}
          onClick={() => menu.openFrom(trigger.current, "end")}
        >
          Insert
        </button>
      </span>
      {menu.anchor && (
        <Menu
          anchor={menu.anchor}
          onClose={menu.close}
          label={`Insert into ${props.label}`}
          width={280}
          entries={[
            ...HEADER_TOKENS.map((token) => ({
              label: TOKEN_LABELS[token],
              hint: `{${token}}`,
              onSelect: () => insert(`{${token}}`),
            })),
            { kind: "section" as const, label: "Act, scene and page" },
            ...ACT_SCENE_PAGE.map(({ example, act, template }) => ({
              label: example,
              hint: act,
              onSelect: () => insert(template),
            })),
          ]}
        />
      )}
      <Problem id={errId} error={props.error} />
    </div>
  );
}
