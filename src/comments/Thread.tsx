// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * One conversation: a comment and the replies under it, as the margin's card
 * and the feed's row both show it (docs/app/writing/comments.md#COMM-D10).
 *
 * Reading, changing, answering and resolving are the same here wherever the
 * conversation is shown, because this is the only place they are drawn. What a
 * surface adds is where the conversation sits and what a click on it means.
 */
import { onHover } from "../ui/hover";
import { keys } from "../ui/keys";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { Editor } from "@tiptap/core";
import { letEditorGoOnHold } from "../ui/hold-to-select";
import { CheckIcon, PencilIcon, ShowInScriptIcon, TrashIcon } from "../ui/Icons";
import { foldedLabel, foldReplies, runsLong } from "./fold";
import { commentNameInput } from "./model";
import type { CommentThread, PmCommentEntry } from "./plugin";
import type { ThreadEditing } from "./use-thread-editing";

/** Is this thread the one with a field open in it? Its surface leaves its clicks alone. */
export function threadIsBusy(thread: CommentThread, editing: ThreadEditing): boolean {
  return (
    editing.replyingId === thread.root.id ||
    [thread.root, ...thread.replies].some((entry) => entry.id === editing.editingId)
  );
}

/**
 * The field a comment is typed in: a new comment, an answer, or a change to
 * either. A new comment and an answer carry the name they will be signed with
 * (docs/app/writing/comments.md#COMM-52); a change shows the comment as the script
 * holds it, signature and all, so the name is edited there with the words.
 */
function Composer({
  kind,
  editing,
  onSave,
  onCancel,
}: {
  kind: "new" | "reply" | "comment-edit" | "reply-edit";
  editing: ThreadEditing;
  onSave: () => void;
  onCancel: () => void;
}) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const signs = kind === "new" || kind === "reply";
  // The field is as tall as its words, three lines at the least, and never
  // scrolls inside itself (docs/app/writing/comments.md#COMM-75). WebKit moves
  // the page by as much as a field scrolls within: each line the comment
  // wrapped past the third scrolled the script a line, keystroke by
  // keystroke. The card grows instead, and the cards under it make room.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [editing.draft]);
  // A field that opens holding words, a comment to change or one carried over
  // from the other surface (docs/app/writing/comments.md#COMM-79), has the
  // caret at their end, where the writer goes on. It opened at their start,
  // and the words typed next went in front of the ones carried.
  useLayoutEffect(() => {
    const el = field.current;
    if (el?.value) el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const label = {
    new: "New comment",
    reply: "Reply",
    "comment-edit": "Edit comment",
    "reply-edit": "Edit reply",
  }[kind];
  return (
    // The field keeps the keyboard: a menu command meant for the script leaves
    // it where it is (docs/app/writing/comments.md#COMM-78, src/app/menu-actions.ts).
    <div className="cthread__edit" data-keeps-keyboard="">
      {signs && (
        <input
          className="cthread__name"
          aria-label="Your name"
          placeholder="Your name"
          title="Signs your comments and replies. Leave it empty to add them unsigned."
          value={editing.name}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => editing.setName(commentNameInput(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              field.current?.focus();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
        />
      )}
      <textarea
        ref={field}
        className="cthread__field"
        value={editing.draft}
        // The field is opened by the writer's own act, and is where they type next.
        autoFocus
        rows={3}
        placeholder={kind === "reply" ? "Reply…" : "Comment…"}
        aria-label={label}
        onChange={(e) => editing.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSave();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <div className="cthread__editrow">
        <button type="button" className="is-default" onClick={onSave} title={keys("⌘⏎")}>
          {kind === "reply" ? "Reply" : "Save"}
        </button>
        <button type="button" onClick={onCancel} title="Esc">
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * Which of a conversation's comments run past a preview's lines, measured off
 * their words as drawn (fold.ts runsLong). A clamped block still reports its
 * whole height, so the answer is the same whether or not it is clamped now,
 * and the control that opens it stays where it was when it opens.
 */
function useLongWords(bodies: { current: Map<string, HTMLElement> }): Set<string> {
  const [long, setLong] = useState<Set<string>>(() => new Set());
  const measure = useRef(() => {});
  measure.current = () => {
    const next = new Set<string>();
    for (const [id, el] of bodies.current) {
      const style = getComputedStyle(el);
      const line = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 12) * 1.45;
      if (runsLong(el.scrollHeight, line)) next.add(id);
    }
    setLong((prev) =>
      prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next,
    );
  };
  // Each draw: the words, the width or the zoom may have changed with it.
  useLayoutEffect(() => measure.current());
  // A change of width rewraps the words with nothing drawn again here.
  useEffect(() => {
    const observer = new ResizeObserver(() => measure.current());
    for (const el of bodies.current.values()) observer.observe(el);
    return () => observer.disconnect();
  });
  return long;
}

export function ThreadView({
  editor,
  thread,
  editing,
  reading,
  onShow,
  onWordsClick,
}: {
  editor: Editor;
  thread: CommentThread;
  editing: ThreadEditing;
  /**
   * This is the conversation being read: it is drawn whole. One nobody reads
   * is a preview (docs/app/writing/comments.md#COMM-D17).
   */
  reading: boolean;
  /** The feed's own action: show this comment in the script. */
  onShow?: () => void;
  /** A click on a comment's words, where the surface gives one a meaning. */
  onWordsClick?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const { root } = thread;
  const doom = {
    // A pointer's hover marks the anchor; a finger's tap must not, or its
    // click is held back on an iPad (ui/hover.ts).
    ...onHover(
      () => editor.commands.doomComment(root.pos),
      () => editor.commands.doomComment(null),
    ),
    onFocus: () => editor.commands.doomComment(root.pos),
    onBlur: () => editor.commands.doomComment(null),
  };
  // A press on a control is not a press on the card: the card would take the
  // reading focus, and its surface would treat it as a click on the comment.
  const own = { onMouseDown: (e: MouseEvent) => e.stopPropagation() };

  // Read, or with a field open in it, a conversation is drawn whole; else the
  // comment's first lines and its last reply (docs/app/writing/comments.md#COMM-D17).
  const whole = reading || threadIsBusy(thread, editing);
  const fold = foldReplies(thread.replies.length, whole);
  const bodies = useRef(new Map<string, HTMLElement>());
  const long = useLongWords(bodies);
  /** Something is held back, or would be once the conversation is left. */
  const opens = thread.replies.length >= 3 || long.size > 0;
  const toggle = useRef<HTMLButtonElement | null>(null);
  /** "N more replies" was pressed: the keyboard goes on to Show less, which stays. */
  const toToggle = useRef(false);
  useLayoutEffect(() => {
    if (toToggle.current && whole) {
      toToggle.current = false;
      toggle.current?.focus({ preventScroll: true });
    }
  });
  // Reading it is opening it: the card it is on comes level with its words,
  // and the ones around it make way, as a press on the card does. Show less
  // reads nothing, and every conversation is a preview again.
  const open = (on: boolean) => editor.commands.focusComment(on ? root.pos : null);

  const message = (entry: PmCommentEntry, reply: boolean) => {
    const open = editing.editingId === entry.id;
    const fresh = open && editing.isNew;
    return (
      <div
        key={entry.id}
        className={`cthread__msg${reply ? " is-reply" : ""}`}
        data-message-id={entry.id}
      >
        {/* A comment being made has no author yet: the name field says who. */}
        {!fresh && (
          <header className="cthread__head">
            <span className="cthread__author">
              {entry.parsed.author ?? (entry.parsed.todo ? "" : reply ? "Reply" : "Comment")}
            </span>
            {entry.parsed.todo && <span className="comments-chip is-todo">todo</span>}
            {!open && (
              <span className="cthread__actions">
                {!reply && onShow && (
                  <button
                    type="button"
                    {...own}
                    onClick={onShow}
                    title="Show in the script"
                    aria-label="Show comment in the script"
                  >
                    <ShowInScriptIcon size={13} />
                  </button>
                )}
                <button
                  type="button"
                  {...own}
                  onClick={() => editing.beginEdit(entry)}
                  title="Edit"
                  aria-label={reply ? "Edit reply" : "Edit comment"}
                >
                  <PencilIcon size={13} />
                </button>
                {reply ? (
                  <button
                    type="button"
                    {...own}
                    onClick={() => editing.deleteReply(entry)}
                    title="Delete this reply. History keeps it."
                    aria-label="Delete reply"
                  >
                    <TrashIcon size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    {...own}
                    onClick={() => editing.resolve(root.id)}
                    {...doom}
                    title={
                      thread.replies.length
                        ? "Resolve this comment and its replies. History keeps them."
                        : "Resolve. History keeps it."
                    }
                    aria-label="Resolve comment"
                  >
                    <CheckIcon size={13} />
                  </button>
                )}
              </span>
            )}
          </header>
        )}
        {open ? (
          <Composer
            kind={fresh ? "new" : reply ? "reply-edit" : "comment-edit"}
            editing={editing}
            onSave={() => editing.saveEdit(entry.id)}
            onCancel={() => editing.cancelEdit(entry.id)}
          />
        ) : (
          // The words can be selected and copied, which a button's cannot; the
          // keyboard's way to what a click does here is the Show control. A
          // finger held on them lets the script go, so an iPad's long press
          // can select them (src/ui/hold-to-select.ts).
          <p
            ref={(el) => {
              if (el) bodies.current.set(entry.id, el);
              else bodies.current.delete(entry.id);
            }}
            className={`cthread__body${whole ? "" : " is-preview"}`}
            onClick={onWordsClick}
            onPointerDown={letEditorGoOnHold}
          >
            {entry.parsed.body || <em>(empty)</em>}
          </p>
        )}
      </div>
    );
  };

  return (
    <>
      {message(root, false)}
      {fold.folded > 0 && (
        // The replies between the comment and the last one, folded: a press
        // opens the conversation (docs/app/writing/comments.md#COMM-82).
        <button
          type="button"
          className="cthread__more is-folded"
          {...own}
          onClick={() => {
            toToggle.current = true;
            open(true);
          }}
          aria-label={`Show ${foldedLabel(fold.folded)}`}
        >
          {foldedLabel(fold.folded)}
        </button>
      )}
      {fold.shown.map((i) => message(thread.replies[i], true))}
      {opens && (reading || !threadIsBusy(thread, editing)) && (
        // Show more opens a preview, Show less folds it again; the same
        // control, so the keyboard stays on it (docs/app/writing/comments.md#COMM-83).
        <button
          ref={toggle}
          type="button"
          className="cthread__more"
          {...own}
          aria-expanded={whole}
          onClick={() => open(!whole)}
        >
          {whole ? "Show less" : "Show more"}
        </button>
      )}
      {editing.replyingId === root.id ? (
        <div className="cthread__msg is-reply">
          <Composer
            kind="reply"
            editing={editing}
            onSave={() => editing.saveReply(root.id)}
            onCancel={() => editing.cancelReply(root.id)}
          />
        </div>
      ) : (
        // The conversation's next turn waits at its foot, where it will be
        // written, as a closed reply field (docs/app/writing/comments.md#COMM-54).
        // It is a button that opens the field rather than the field itself, so
        // tabbing through the margin opens nothing, and a press opens the name
        // and the words together. Not while another field is open in it.
        !threadIsBusy(thread, editing) && (
          <button
            type="button"
            className="cthread__replybox"
            {...own}
            onClick={() => editing.beginReply(thread)}
            aria-label="Reply to comment"
          >
            Reply…
          </button>
        )
      )}
    </>
  );
}
