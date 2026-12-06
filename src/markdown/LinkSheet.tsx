// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Link, from a document's bar or ⌘K (docs/app/organizing/workspace-model.md#WORK-101).
 *
 * One sheet adds a link and changes one: the address, and, with no words
 * chosen, the words to show, which are the address when left empty. On a
 * link it opens holding the link's address, all of it chosen, and offers
 * Remove Link. The page keeps its caret while the sheet is up, and has it
 * back as the sheet closes, whichever way it closes.
 *
 * It was the web view's own prompt: a box of the engine's, outside the app's
 * sheets, their keys and their look, which pressed the bar's button again to
 * take a link away rather than offering to change it.
 */
import type { Editor } from "@tiptap/core";
import { useEffect, useId, useRef, useState } from "react";
import { announce, Button, Sheet } from "../ui";
import { AS_TYPED } from "../ui/as-typed";
import { linkAddress } from "./link";

export function LinkSheet({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const id = useId();
  // What the sheet is for, read once as it opens.
  const [opened] = useState(() => {
    const href = editor.getAttributes("link").href;
    return {
      href: typeof href === "string" && editor.isActive("link") ? href : "",
      chosen: !editor.state.selection.empty,
    };
  });
  const editing = opened.href !== "";
  const [address, setAddress] = useState(opened.href);
  const [words, setWords] = useState("");
  const [said, setSaid] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const asksWords = !editing && !opened.chosen;
  const typed = linkAddress(address);

  useEffect(() => {
    field.current?.select();
  }, []);

  // The page has its caret back however the sheet closes.
  const close = () => {
    onClose();
    editor.view.focus();
  };

  const submit = () => {
    if (!typed) return;
    if ("refused" in typed) {
      setSaid(typed.refused);
      field.current?.focus();
      return;
    }
    const { href } = typed;
    editor.view.focus();
    if (editing) editor.chain().extendMarkRange("link").setLink({ href }).run();
    else if (opened.chosen) editor.chain().setLink({ href }).run();
    else
      editor
        .chain()
        .insertContent({
          type: "text",
          text: words.trim() || address.trim(),
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    announce(editing ? "Link changed" : "Link added");
    onClose();
  };

  const remove = () => {
    editor.view.focus();
    editor.chain().extendMarkRange("link").unsetLink().run();
    announce("Link removed");
    onClose();
  };

  return (
    <Sheet
      title={editing ? "Edit Link" : "Add Link"}
      onClose={close}
      onDefault={submit}
      footer={
        <>
          {editing && (
            <Button treatment="destructive" onClick={remove}>
              Remove Link
            </Button>
          )}
          <span className="sheet__spacer" />
          <Button onClick={close}>Cancel</Button>
          <Button treatment="primary" disabled={!typed} onClick={submit}>
            {editing ? "Change Link" : "Add Link"}
          </Button>
        </>
      }
    >
      <div className="playname">
        <label className="playname__label" htmlFor={`${id}-address`}>
          Address
        </label>
        <input
          {...AS_TYPED}
          ref={field}
          id={`${id}-address`}
          className="field playname__field"
          value={address}
          inputMode="url"
          placeholder="A web page or an email address"
          aria-invalid={said ? true : undefined}
          aria-describedby={`${id}-said`}
          onChange={(event) => {
            setAddress(event.target.value);
            setSaid("");
          }}
        />
        <p className={`playname__said${said ? " is-error" : ""}`} id={`${id}-said`}>
          {said}
        </p>
        {asksWords && (
          <>
            <label className="playname__label" htmlFor={`${id}-words`}>
              Words to show
            </label>
            <input
              {...AS_TYPED}
              id={`${id}-words`}
              className="field playname__field"
              value={words}
              placeholder="The address"
              onChange={(event) => setWords(event.target.value)}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
