// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The formatting bar over a Markdown page.
 *
 * The prose editor could always render bold, headings, lists and tables, and
 * offered no way to apply any of them: the only route in was to know the
 * Markdown shortcut and type it. That is a source editor wearing a page's
 * clothes. A page you type on has a bar.
 *
 * **Every control here round-trips to Markdown and back.** That is the rule
 * this file exists to enforce (docs/app/organizing/workspace-model.md#WORK-102).
 * Underline is here because the file holds it as the HTML any Markdown reader
 * knows, `<u>…</u>`. Strikethrough is not: `~~strike~~` is not part of the
 * dialect src/markdown/doc.ts writes, so it would look applied, then vanish on
 * the next save, which is the worst kind of formatting bug because the writer
 * sees it work. Its extension is switched off in ProseEditor for the same
 * reason, so its keyboard shortcut cannot smuggle it back in.
 *
 * Over a page file (ProseEditor's `pageFile`) the bar also offers alignment,
 * as a word processor's three buttons (align.ts), and Insert Field, the play's
 * details as fields; a field is written as its token, which the file holds as
 * it is. A note has no alignment: Markdown cannot say it. A note has a
 * checklist (checklist.ts) and a link (LinkSheet.tsx) instead, which a page
 * does not print.
 */
import { keys } from "../ui/keys";
import { FormattingIcon } from "../ui/FormattingIcon";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon, Menu, PopupButton, announce, useMenu } from "../ui";
import { afterTap } from "../ui/finger";
import { ALIGNMENTS, alignmentAt, alignmentLocked, setAlignment, type Alignment } from "./align";
import { holdCaretThroughPress } from "./bar-press";
import { linkSheetOpener } from "./link";
import { LinkSheet } from "./LinkSheet";
import { continueNumbering, numberingAt, startNumberingAt } from "./lists";
import { canInsertField, hasPageFields } from "./page-file-nodes";
import { FIELD_LABEL, FIELD_MENU } from "./page-fields";
import { canInsertTextBox, hasTextBoxes, insertTextBox, sheetCells } from "./text-box";

export interface FormatBarProps {
  editor: Editor | null;
  openingPage?: boolean;
}

const ALIGN_ICON: Record<Alignment, "alignLeft" | "alignCenter" | "alignRight"> = {
  left: "alignLeft",
  center: "alignCenter",
  right: "alignRight",
};

const I = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/**
 * A block kind the paragraph menu can switch between. Everything here maps to a
 * line prefix in Markdown, which is why the menu is a menu rather than six
 * buttons — they are mutually exclusive states of one line.
 */
const BLOCKS: {
  label: string;
  /** Class suffix, so the menu row can be drawn AT the size it applies. */
  key: string;
  is: (e: Editor) => boolean;
  set: (e: Editor) => void;
}[] = [
  {
    label: "Body Text",
    key: "body",
    is: (e) => e.isActive("paragraph") && !e.isActive("blockquote"),
    set: (e) => e.chain().focus().setParagraph().run(),
  },
  {
    label: "Heading 1",
    key: "h1",
    is: (e) => e.isActive("heading", { level: 1 }),
    set: (e) => e.chain().focus().setNode("heading", { level: 1 }).run(),
  },
  {
    label: "Heading 2",
    key: "h2",
    is: (e) => e.isActive("heading", { level: 2 }),
    set: (e) => e.chain().focus().setNode("heading", { level: 2 }).run(),
  },
  {
    label: "Heading 3",
    key: "h3",
    is: (e) => e.isActive("heading", { level: 3 }),
    set: (e) => e.chain().focus().setNode("heading", { level: 3 }).run(),
  },
  {
    label: "Quote",
    key: "quote",
    is: (e) => e.isActive("blockquote"),
    set: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  {
    label: "Code Block",
    key: "code",
    is: (e) => e.isActive("codeBlock"),
    set: (e) => e.chain().focus().toggleCodeBlock().run(),
  },
];

/**
 * One of the bar's buttons. Its own component, never one made inside the
 * bar's render: a component made there is a new one each render, so React
 * took down every button and put up new ones on each of the editor's
 * transactions, and on an iPad a tap that met new buttons going up was held
 * back from its click, WebKit taking it for a hover that showed something.
 */
function Btn({
  on,
  disabled,
  title,
  label,
  run,
  tutorial,
  children,
}: {
  on?: boolean;
  disabled?: boolean;
  title: string;
  label: string;
  run: () => void;
  /** What a tour points at (src/tutorial/): `data-tutorial`. */
  tutorial?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`fmt__btn${on ? " is-on" : ""}`}
      title={title}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      data-tutorial={tutorial}
      // The bar must not steal the selection: a button that focuses itself
      // collapses the range you were about to embolden.
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {children}
    </button>
  );
}

/**
 * Insert Field: a pull-down of the play's details, each put at the caret as a
 * field. Like the bar's buttons, a press leaves the caret where it was, so the
 * field goes where the writer was typing; chosen from the keyboard, the menu
 * hands focus back and the field goes to the caret the page kept.
 */
function InsertField({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const menu = useMenu();
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="popupbtn"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        disabled={!canInsertField(editor.state)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => menu.openFrom(ref.current)}
        onKeyDown={(e) => {
          // ↓ and ↑ open a pull-down, as they do a native one.
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            menu.openFrom(ref.current);
          }
        }}
      >
        <span className="popupbtn__label">Insert Field</span>
        <span className="popupbtn__badge" aria-hidden="true">
          <ChevronDownIcon size={9} />
        </span>
      </button>
      {menu.anchor && (
        <Menu
          anchor={menu.anchor}
          label="Insert Field"
          width={190}
          onClose={menu.close}
          entries={FIELD_MENU.map((name) => ({
            id: name,
            label: FIELD_LABEL[name],
            onSelect: () => {
              // Focus at once, not a frame later: a late focus put back the
              // selection it found, over whatever came in the meantime.
              editor.view.focus();
              if (!canInsertField(editor.state)) return;
              editor.commands.insertField(name);
              announce(`${FIELD_LABEL[name]} field inserted`);
            },
          }))}
        />
      )}
    </>
  );
}

export function FormatBar({ editor, openingPage = false }: FormatBarProps) {
  // ProseMirror state changes do not re-render React on their own, so the
  // active states would freeze at whatever they were when the bar mounted —
  // a bar that lies about what the cursor is inside is worse than none.
  const [, bump] = useState(0);
  const [linking, setLinking] = useState(false);
  // ⌘K in the page opens the Link sheet, as the bar's button does (link.ts).
  useEffect(() => {
    if (!editor || openingPage) return;
    return linkSheetOpener(editor, () => setLinking(true));
  }, [editor, openingPage]);
  useEffect(() => {
    if (!editor) return;
    // What the bar shows follows the caret once a finger's tap has had its
    // click: a button put up under the finger (the list's numbering, coming
    // as the caret went into a list) cost an iPad's tap its click
    // (ui/finger.ts).
    const bumpNow = () => bump((n) => n + 1);
    const rerender = () => afterTap(bumpNow);
    editor.on("transaction", rerender);
    editor.on("selectionUpdate", rerender);
    return () => {
      editor.off("transaction", rerender);
      editor.off("selectionUpdate", rerender);
    };
  }, [editor]);

  if (!editor) return null;

  /* Where the numbered list under the caret takes its count from. A list goes
     on from the one above it by itself (lists.ts); this is where the writer
     says otherwise, or says so again. A number of the writer's own is typed:
     `7.` and a space starts a list at 7. */
  const numbering = numberingAt(editor.state);
  const count = numbering?.continues ? "continue" : numbering?.start === 1 ? "one" : "own";
  const run = (command: typeof continueNumbering) => {
    editor.view.focus();
    command(editor.state, editor.view.dispatch);
  };

  const blocks = openingPage ? BLOCKS.slice(0, 4) : BLOCKS;
  const locked = alignmentLocked(editor);
  const alignment = alignmentAt(editor);
  const block = blocks.find((b) => b.is(editor)) ?? BLOCKS[0];

  return (
    <>
      <div
        className="fmt"
        role="toolbar"
        aria-label="Formatting"
        // On an iPad a finger landing here moved the page's caret to the
        // document's start before its click came (bar-press.ts).
        onPointerDownCapture={(e) => holdCaretThroughPress(editor.view, e.nativeEvent)}
      >
        {/* Each style is rendered AT its own size in the menu, so the control
          shows what it does rather than naming it (docs/engineering/design-system.md#UI-D107). */}
        <PopupButton
          className="fmt__block"
          keepsCaret
          label="Paragraph style"
          menuWidth={190}
          value={block.label}
          onChange={(label) => BLOCKS.find((b) => b.label === label)?.set(editor)}
          options={blocks.map((b) => ({
            value: b.label,
            label: <span className={`fmt__blockrow fmt__blockrow--${b.key}`}>{b.label}</span>,
            text: b.label,
          }))}
        />

        <span className="fmt__rule" />

        <Btn
          on={editor.isActive("bold")}
          title={`Bold · ${keys("⌘B")}`}
          label="Bold"
          run={() => editor.chain().focus().toggleBold().run()}
        >
          <FormattingIcon name="bold" />
        </Btn>
        <Btn
          on={editor.isActive("italic")}
          title={`Italic · ${keys("⌘I")}`}
          label="Italic"
          run={() => editor.chain().focus().toggleItalic().run()}
        >
          <FormattingIcon name="italic" />
        </Btn>
        <Btn
          on={editor.isActive("underline")}
          title={`Underline · ${keys("⌘U")}`}
          label="Underline"
          run={() => editor.chain().focus().toggleUnderline().run()}
        >
          <FormattingIcon name="underline" />
        </Btn>
        {!openingPage && (
          <>
            <Btn
              on={editor.isActive("code")}
              title="Inline code"
              label="Inline code"
              run={() => editor.chain().focus().toggleCode().run()}
            >
              <svg viewBox="0 0 16 16" {...I}>
                <path d="M5.8 4.6 2.6 8l3.2 3.4M10.2 4.6 13.4 8l-3.2 3.4" />
              </svg>
            </Btn>
            <Btn
              on={editor.isActive("link")}
              title={`Link… · ${keys("⌘K")}`}
              label="Link"
              run={() => setLinking(true)}
            >
              <svg viewBox="0 0 16 16" {...I}>
                <path d="M6.6 9.4a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.9.9" />
                <path d="M9.4 6.6a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.9-.9" />
              </svg>
            </Btn>
          </>
        )}
        {/* A page's alignment, as a word processor's three buttons: pressed for
          how the line at the caret is set, none for a block at a cell of the
          writer's own, and off in a list, a quotation or a table (align.ts). */}
        {openingPage && (
          <>
            <span className="fmt__rule" />
            {ALIGNMENTS.map((a) => (
              <Btn
                key={a.value}
                on={alignment === a.value}
                disabled={locked}
                title={`${a.label} · ${keys(a.keys)}`}
                label={a.label}
                run={() => setAlignment(editor, a.value)}
              >
                <FormattingIcon name={ALIGN_ICON[a.value]} />
              </Btn>
            ))}
          </>
        )}
        <span className="fmt__rule" />

        <Btn
          on={editor.isActive("bulletList")}
          title="Bulleted list"
          label="Bulleted list"
          run={() => editor.chain().focus().toggleBulletList().run()}
        >
          {/* The same three lines as the numbered list beside it, so the pair
            sits level. */}
          <svg viewBox="0 0 16 16" {...I}>
            <circle cx="3" cy="3.2" r="0.95" fill="currentColor" stroke="none" />
            <circle cx="3" cy="8" r="0.95" fill="currentColor" stroke="none" />
            <circle cx="3" cy="12.8" r="0.95" fill="currentColor" stroke="none" />
            <path d="M6.6 3.2h7M6.6 8h7M6.6 12.8h7" />
          </svg>
        </Btn>
        <Btn
          on={editor.isActive("orderedList")}
          title="Numbered list"
          label="Numbered list"
          run={() => editor.chain().focus().toggleOrderedList().run()}
        >
          {/* Drawn for 15px. The numerals were 1.5 units wide
            under a 1.4 stroke, sat low against their lines, and the 2's base
            ran into the 3's top: at 1x the three were one warped mark. Now
            the lines are 4.8 apart, each numeral is centred on its line, and
            the numerals take a lighter stroke than the lines, so a 1, a 2 and
            a 3 read at 2x and stay three marks at 1x. */}
          <svg viewBox="0 0 16 16" {...I}>
            <path d="M6.6 3.2h7M6.6 8h7M6.6 12.8h7" />
            <path
              strokeWidth={1.05}
              d="M1.79 2.56 2.99 1.6V4.8M1.5 7.3C1.62 6.34 3.9 6.24 3.9 7.46 3.9 8.26 1.86 9.02 1.5 9.6H3.9M1.5 11.2H3.9L2.51 12.61C4.19 12.48 4.19 14.4 2.58 14.4 1.98 14.4 1.55 14.14 1.45 13.7"
            />
          </svg>
        </Btn>
        {/* A document's checklist: `- [ ]` in its file (checklist.ts). The same
          lines as the lists beside it, each with a box for its marker, the
          first ticked. */}
        {!openingPage && (
          <Btn
            on={editor.isActive("taskList")}
            title={`Checklist · ${keys("⌘⇧9")}`}
            label="Checklist"
            run={() => editor.chain().focus().toggleTaskList().run()}
          >
            <svg viewBox="0 0 16 16" {...I}>
              <rect x="1.4" y="1.6" width="3.6" height="3.6" rx="0.7" strokeWidth={1.05} />
              <path strokeWidth={1.05} d="M2.2 3.5 2.95 4.25 4.25 2.6" />
              <rect x="1.4" y="11" width="3.6" height="3.6" rx="0.7" strokeWidth={1.05} />
              <path d="M6.6 3.4h7M6.6 12.8h7" />
            </svg>
          </Btn>
        )}

        <span className="fmt__rule" />

        {!openingPage && (
          <>
            <Btn
              title="Table"
              label="Insert table"
              run={() =>
                editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
              }
            >
              <svg viewBox="0 0 16 16" {...I}>
                <rect x="2.6" y="3.4" width="10.8" height="9.2" rx="1" />
                <path d="M2.6 6.4h10.8M6.6 6.4v6.2M10 6.4v6.2" />
              </svg>
            </Btn>
            <Btn
              title="Divider"
              label="Insert divider"
              run={() => editor.chain().focus().setHorizontalRule().run()}
            >
              <svg viewBox="0 0 16 16" {...I}>
                <path d="M2.6 8h10.8" />
              </svg>
            </Btn>
          </>
        )}

        {/* A page's text box (docs/app/formatting/formats-and-layout.md#FMT-216):
          the lines selected go into one, or an empty one goes under the
          caret's line. Off in a list, a quotation, a table or a box. */}
        {hasTextBoxes(editor) && (
          <Btn
            title="Text Box"
            label="Insert text box"
            tutorial="text-box"
            disabled={!canInsertTextBox(editor.state)}
            run={() => {
              editor.view.focus();
              if (insertTextBox(editor, sheetCells(editor.view))) announce("Text box inserted");
            }}
          >
            <svg viewBox="0 0 16 16" {...I}>
              <rect x="2.2" y="2.6" width="11.6" height="10.8" rx="1" />
              <path d="M4.8 6h6.4M4.8 8.4h6.4M4.8 10.8h4" />
            </svg>
          </Btn>
        )}

        {/* A page file's editor holds fields; no other editor can. */}
        {hasPageFields(editor) && <InsertField editor={editor} />}

        {/* Only in a numbered list, and last on the bar, so that nothing else
          moves when it comes and goes. */}
        {numbering && (
          <>
            <span className="fmt__rule" />
            <PopupButton
              className="fmt__count"
              keepsCaret
              label="List numbering"
              title="Where this numbered list counts from"
              menuWidth={210}
              value={count}
              onChange={(value) => {
                if (value === "continue") run(continueNumbering);
                else if (value === "one") run(startNumberingAt(1));
              }}
              options={[
                {
                  value: "continue",
                  label: "Continue Numbering",
                  hint: numbering.next === null ? "no list above" : `from ${numbering.next}`,
                  disabled: numbering.next === null,
                },
                { value: "one", label: "Start at 1" },
                ...(count === "own"
                  ? [{ value: "own", label: `Start at ${numbering.start}` }]
                  : []),
              ]}
            />
          </>
        )}
      </div>
      {/* Outside the bar, whose own presses keep the page's caret: the sheet's
        fields are the sheet's. */}
      {linking && <LinkSheet editor={editor} onClose={() => setLinking(false)} />}
    </>
  );
}
