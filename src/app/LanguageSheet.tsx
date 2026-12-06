// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Play Language… (docs/app/formatting/formats-and-layout.md#FMT-31): one
 * language for the play, and what it decides, said in a writer's words. It is
 * laid out as Draft Label… is, a label beside each control on the form grid,
 * inside the sheet's inset. It used to set its label and hint straight on the
 * sheet's body with a class nothing styled, so both ran to the sheet's left
 * edge.
 */
import { useRef, useState } from "react";
import { Button, PopupButton, Sheet } from "../ui";
import { useAnnouncedStatus } from "../ui/use-announced-status";
import { canonicalLanguage, languageUses } from "../workspace/language";
import { AS_TYPED } from "../ui/as-typed";
import { swallowed } from "../diagnostics/report";

export function LanguageSheet({
  language,
  onSave,
  onClose,
}: {
  language: string;
  onSave: (value: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(language);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const code = canonicalLanguage(value);
  const uses = code ? languageUses(code) : null;
  const problem = error ?? (uses ? null : "Enter a language code, such as en-GB or fr.");
  useAnnouncedStatus(
    problem ?? (uses ? `For this play only. ${uses.spelling} ${uses.speech} ${uses.pdf}` : null),
  );
  const save = async () => {
    if (!code || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await onSave(code)) onClose();
      else
        setError(
          "The language could not be saved. Check that this play is still open and writable, then try again.",
        );
    } catch (caught) {
      swallowed(caught);
      setError("The language could not be saved. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const preset = value === "en-US" || value === "en-GB" ? value : "other";
  return (
    <Sheet
      title="Play Language"
      width={440}
      onClose={onClose}
      onDefault={() => void save()}
      footer={
        <>
          <span className="sheet__spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button treatment="primary" disabled={!code || busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <div className="languagesheet formgrid">
        <span className="formgrid__label">Language</span>
        <PopupButton
          label="Language"
          value={preset}
          disabled={busy}
          options={[
            { value: "en-US", label: "English (US)" },
            { value: "en-GB", label: "English (UK)" },
            { value: "other", label: "Another Language" },
          ]}
          onChange={(next) => {
            setValue(next === "other" ? "" : next);
            setError(null);
          }}
        />
        {preset === "other" && (
          <>
            <label className="formgrid__label" htmlFor="play-language-code">
              Code
            </label>
            <input
              {...AS_TYPED}
              id="play-language-code"
              className="field"
              aria-label="Language code"
              aria-describedby="play-language-help"
              aria-invalid={!code}
              placeholder="fr, de, en-AU"
              value={value}
              disabled={busy}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
            />
          </>
        )}
        <div className="languagesheet__help" id="play-language-help">
          {problem || !uses ? (
            <p className="sheet__hint">{problem}</p>
          ) : (
            <>
              <p className="sheet__hint">For this play only:</p>
              <ul className="sheet__hint languagesheet__uses">
                <li>{uses.spelling}</li>
                <li>{uses.speech}</li>
                <li>{uses.pdf}</li>
              </ul>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}
