# Privacy

Your plays and files stay on your Mac, PC or iPad. Proscenium never collects your writing:
no play text, titles, character names, filenames or paths. Usage counts record
which features are used, never what you write with them. Send Feedback sends
only the words you choose to put in its form, and TestFlight, Apple's app for
testing Proscenium for iPad before its release, only the screenshot or crash
report you choose to send from it. Exporting, copying and sharing a
file do what you ask them to do. A Plays folder in a sync service and the
system's own features, such as Writing Tools, Services and Universal Clipboard
on a Mac, follow their own settings.

**Everything Proscenium collects, and why.** The table below is the complete
list of data that may leave your Mac, PC or iPad; anything not in it is not collected. No
reason, no field. A test holds the table to the app's list of events and to our
service's, so neither can send something this page does not list.

| What is sent | Fields and allowed values | Why |
|---|---|---|
| Update check | platform `darwin` or `windows`; chip `aarch64` or `x86_64`; current app version; in `Proscenium-OS`, macOS major/minor, or Windows' version and build (`10.0.<build>`). An iPad sends none: the App Store, or TestFlight, updates it | Find a compatible update and count how often copies of each version are used on each system. This is an estimate of copies, not a count of people. |
| Release download | release version and one of its own DMG, Windows installer, signed archive or signature filenames | Deliver the chosen release and count it by version, system and chip, and as a download from our website or Homebrew, an update, or a signature, so downloads and updates are never one number. The route asked, and the name your browser or Homebrew sends with any request, choose which; neither is kept. These are our release filenames, never yours. |
| Every usage batch | `version`, `platform` (`darwin` on a Mac, `windows` on Windows, `ios` on an iPad), `arch`, `os` (macOS's or iPadOS's major/minor, or Windows' version and build), `channel` (`developer-id` or `app-store` on a Mac; `download` or `microsoft-store` on Windows; `app-store` on an iPad, from the App Store or TestFlight) | See which releases, systems and delivery channels need support. |
| Usage batch shape | `events`: up to 25 items, each with `name` and `props` from the rows below | Group counts into fewer requests without identifying a session. |
| `app_launched` | no extra properties | Count how often the app opens each day. |
| `play_opened` | `plays`: `1`, `2-5`, `6-20`, `21+` | Guide work on the Plays screen without an exact play count. |
| `surface_shown` | `surface`: `script`, `board`, `outline`, `cast`, `changes`, `format-designer` | See which parts of the app get used and which need work. |
| `pdf_exported` | `kind`: `whole`, `range`, `sides`; `format`: `dg-modern`, `dg-modern-times`, `stage-us-modern`, `stage-uk`, `samuel-french`, `dg-traditional`, `dg-musical`, `sketch-comedy`, `user` | Decide which exports and built-in formats to improve. |
| `format_saved` | no extra properties | Know whether writers make their own formats. |
| `update_installed` | `from`: released version numbers; `to`: released version numbers | Check whether updates arrive and how far behind copies fall. |
| `copy_active` | `period`: `day`, `week`, `month`; `installed`: `new`, `recent`, `earlier` | Count how many copies are in use each day, week and month, and how many are new, without anything that tells one copy from another. Each copy sends it at most once a day, once a week and once a month; it remembers when on your computer and never sends that. `installed` says whether the copy first ran in the last 7 days, the last 30, or before. |
| `error_shown` | `code`: `E-BOOT`, `E-FOLDER-OPEN`, `E-FOLDER-REFUSED`, `E-FOLDER-ACCESS`, `E-ICLOUD`, `E-PLAY-OPEN`, `E-PLAY-NO-SCRIPT`, `E-PLAY-DETAILS`, `E-PLAY-SETTINGS`, `E-PLAY-TRASH`, `E-IMPORT-OPEN`, `E-SCRIPT-OPEN`, `E-PLAY-MISSING`, `E-PLAY-CREATE`, `E-NAME-TAKEN`, `E-SAVE`, `E-SAVE-LOCKED`, `E-SAVE-PERMISSION`, `E-SAVE-NOT-ALLOWED`, `E-SAVE-DISK-FULL`, `E-SAVE-READ-ONLY`, `E-SAVE-FOLDER-GONE`, `E-SAVE-UNREACHABLE`, `E-CHANGED-ON-DISK`, `E-VERSIONS`, `E-BINDER`, `E-ACTION-STALE`, `E-VAULT-READ`, `E-VAULT-PERMISSION`, `E-EXPORT-PDF`, `E-EXPORT-FONT`, `E-PRINT`, `E-FORMAT-READ`, `E-FORMAT-IMPORT`, `E-FORMAT-EXPORT`, `E-FORMAT-SAVE`, `E-FORMAT-TRASH`, `E-FORMATS-FOLDER`, `E-REVEAL`, `E-FINDER-OPEN`, `E-UPDATE-RESTART`, `E-WATCH`, `E-PRACTICE`, `E-WORKSPACE`, `E-OTHER` | Fix the errors writers actually meet without collecting error messages. |
| `tutorial_offered` | `choice`: `shown`, `try`, `see-all`, `skip` | See whether writers take the guided start when it is offered. `shown` is sent once, when the invitation first appears; the others say which of its buttons was chosen. |
| `lesson_progress` | `lesson`: `first-exchange`, `format`, `scene-cards`, `characters`, `files`, `export`, `submission-format`, `send-out`; `moment`: `started`, `continued`, `finished`, `finished-with-skips` | See which lessons writers start, come back to and finish. Nothing you write in a lesson is sent. |
| `lesson_stopped` | `lesson`: `first-exchange`, `format`, `scene-cards`, `characters`, `files`, `export`, `submission-format`, `send-out`; `step`: `speaker`, `line`, `speaker-two`, `reply`, `saved`, `emphasis`, `line-break`, `page-break`, `format`, `board`, `scene`, `summary`, `move-scene`, `outline`, `cast`, `characters-page`, `add-character`, `opening-notes`, `document`, `note`, `tags`, `rename`, `export`, `export-range`, `export-opening`, `export-preview`, `theatre-format`, `format-editor`, `format-copy`, `title-author`, `anonymous`, `anonymous-check`, `export-type`, `export-name` | See which step of a lesson writers leave at, so that step can be made clearer. Sent when you stop a lesson before its end, or open another play during one. |
| One crash | `event_id`: a random UUID for that crash, repeated in the envelope | Let Sentry recognize a retry of the same crash. It does not identify a writer, device or session. |
| Crash context | `release`: app version; `platform`: javascript (omitted for native, the protocol default); `tags`: app platform, chip, and macOS's or iPadOS's major/minor, or Windows' `10.0.<build>`; `timestamp`: UTC day at midnight, as Unix seconds | Find the affected build and system, and the day it failed. No precise crash time leaves your computer or iPad. |
| Crash failure | `level`: fatal; one `exception` with a kind from the closed list and a `stacktrace` | Group failures by where execution stopped. No exception message or value is allowed. |
| Each stack frame | `module`: native or webview; optional compiled `function`, `lineno`, `colno`; for a webview frame, `package`: which of the release's own script files it ran in, as a number from 1 to 65535 that the file's name gives | Locate the failing code. No filename, path, source line, memory address or local variable is sent. |
| Crash envelope | item `type`: event; byte `length`; event id | Give Sentry the format and size of its single crash event. No other item type is allowed. |
| One error report | `event_id`: a random UUID for that report, repeated in the envelope, sent as a crash is | Let Sentry recognize a retry of the same report. It does not identify a writer, device or session. |
| Error context | `release`, `platform` and `timestamp` as for a crash, `platform` being javascript when the page's stack comes last; `tags`: app platform, chip, the system's version and `channel` as for usage, and `code`: the error code below of a fault the writer was shown (a refusal's code is never reported), or `none` when nothing was shown; `how`: `shown`, `logged`, `unshown`; `surface`: `starting`, `welcome`, `plays`, `script`, `board`, `outline`, `cast`, `changes`, `format-designer`, `page`; `play`: `none`, `open`, `practice`; `provider`: `none`, `local`, `icloud`, `dropbox`, `onedrive`, `google-drive`, `box`, `syncthing`, `other`; and, when they apply, `command`: one of the app's own commands below; `step`: one of the storage steps below; `io_kind`: a system failure kind below; `os_error`: the system's error number | Find what failed, where, on which system and in what state, without anything of yours. |
| Error causes | `level`: error, the protocol default, left out; one or two `exception`s, the native failure's then the page's, each with a kind from the lists below and a `stacktrace` by a crash's frame rules; the last one's `value` says the tags again in fixed words, such as `E-PLAY-OPEN · shown · vault_open · read · os error 32 (ResourceBusy)`; `fingerprint`: Sentry's own grouping and the code | Group each error by where it was raised and by its code. No exception message is allowed: the value says only what the tags say. |
| Error trail | `breadcrumbs`: up to 30, each with a `category`: `command`, `refused`, `surface`, `play`, `shown`, `app`; a `message` from that category's list: a command below, a system failure kind below, a surface or play value above, an error code below, or `launched`, `reports-on`; `data`: `before`, whole seconds before the report, up to a day, and `times`, how often it repeated; a `timestamp` that is the report's day at midnight | Know what was done just before, in the app's own words. No time of day, argument or path. |
| Feedback | `id`: one random submission UUID; `message`: your text | Store the message once, including when a response is lost, and let you tell us what you need. |
| Optional feedback email | `email`: only when you enter it | Reply to you. It is not used for marketing or added to a usage or crash report. |
| Optional feedback details | The exact text under View Details, only when Include technical details is checked | Help understand the problem you are reporting. |
| Included diagnostic facts | app version/channel, chip, the system's version, accent, built-in format ids or `user`, default format, preference switches, sync-provider kind | Reproduce the setup that matters to your feedback. No play, user-format name, learned word or path appears. |
| Included diagnostic history | last 20 error codes with their local times/repeat counts; safe local crash summaries; the error reports waiting to be sent, by code, how, command, step and system error | Understand the failures you chose to show us. These precise local times appear only in details you inspect and include. |
| What you send through TestFlight | a screenshot you send, with what you write beside it, or a crash report you choose to share; the build, the iPad's model and its iPadOS version. Never your name or email address | Hear what testers of Proscenium for iPad find before its release. It comes to us through Apple, and nothing is sent unless you send it; Apple's own terms cover what TestFlight keeps. |
| A browser link you choose | releases, one release version, license, support, privacy or the Guide | Open the page you requested. These links are not usage events. |

The failure kinds are `RustPanic` for a native panic and `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `EvalError`, `URIError`, `AggregateError`, `InternalError`, `UnhandledRejection`, `PageError`, `AbortError`, `DataCloneError`, `InvalidStateError`, `NotFoundError`, `NotAllowedError`, `NotSupportedError`, `SecurityError`, `QuotaExceededError`, `NetworkError`, `TimeoutError`, `InvalidCharacterError`, `HierarchyRequestError`, `IndexSizeError` for a page failure. An unrecognized page failure uses `Error`.

An error report's page kinds are `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `EvalError`, `URIError`, `AggregateError`, `InternalError`, `AbortError`, `DataCloneError`, `InvalidStateError`, `NotFoundError`, `NotAllowedError`, `NotSupportedError`, `SecurityError`, `QuotaExceededError`, `NetworkError`, `TimeoutError`, `InvalidCharacterError`, `HierarchyRequestError`, `IndexSizeError`, `CommandRefused`, `Raised`: a thrown error's own name, `CommandRefused` for a command's refusal, and `Raised` for an error the app raised itself. Its native kinds, and the system failure kinds of `io_kind` and the trail, are `NotFound`, `PermissionDenied`, `ConnectionRefused`, `ConnectionReset`, `HostUnreachable`, `NetworkUnreachable`, `ConnectionAborted`, `NotConnected`, `AddrInUse`, `AddrNotAvailable`, `NetworkDown`, `BrokenPipe`, `AlreadyExists`, `WouldBlock`, `NotADirectory`, `IsADirectory`, `DirectoryNotEmpty`, `ReadOnlyFilesystem`, `StaleNetworkFileHandle`, `InvalidInput`, `InvalidData`, `TimedOut`, `WriteZero`, `StorageFull`, `NotSeekable`, `QuotaExceeded`, `FileTooLarge`, `ResourceBusy`, `ExecutableFileBusy`, `Deadlock`, `CrossesDevices`, `TooManyLinks`, `InvalidFilename`, `ArgumentListTooLong`, `Interrupted`, `Unsupported`, `UnexpectedEof`, `OutOfMemory`, `InProgress`, `Other`, `Uncategorized`, and `RustError` for a native failure that is not the system's. Its storage steps are `read`, `list`, `trash`, `create-dir`, `create-temp`, `write-new`, `replace`, `rename-exclusive`, `exchange`, `finish-exchange`, `sync-dir`, `sync-file`. Its commands are the app's own: `app_info`, `capabilities`, `diagnostics_copy`, `diagnostics_review`, `export_format_file`, `feedback_copy`, `feedback_discard`, `feedback_load`, `feedback_save`, `feedback_send`, `folder_access_retry`, `folder_access_state`, `font_face_file`, `fonts_installed`, `formatting_symbols`, `get_last_vault`, `get_settings`, `import_format_file`, `keyboard_inset`, `leaving_settled`, `list_user_formats`, `open_formats_folder`, `open_guide`, `open_license`, `open_privacy`, `open_release_notes`, `open_support`, `opened_facts`, `opened_read`, `opened_read_binary`, `opened_read_package`, `opens_take`, `page_painted`, `print_export`, `quit_heard`, `quit_now`, `quit_settled`, `recovery_list`, `recovery_read`, `recovery_release`, `recovery_remove`, `recovery_write`, `reveal_plays_folder`, `save_export`, `save_user_format`, `set_buffer_state`, `set_last_vault`, `steady_caret`, `store_read`, `store_remove`, `store_write`, `system_accent`, `telemetry_configured`, `telemetry_error`, `telemetry_page_error`, `telemetry_record`, `telemetry_state`, `trash_list`, `trash_put_back`, `trash_user_format`, `tutorials_copy_file`, `tutorials_read`, `tutorials_reserve_copy`, `tutorials_root`, `tutorials_session`, `tutorials_sessions`, `tutorials_trash`, `tutorials_write`, `update_check`, `update_restart`, `update_settings`, `update_state`, `vault_begin_move`, `vault_cloud_root`, `vault_copy_file`, `vault_create_binary`, `vault_default_root`, `vault_documents_root`, `vault_download`, `vault_exists`, `vault_finish_move`, `vault_folder_below`, `vault_folder_facts`, `vault_list`, `vault_mkdir`, `vault_open`, `vault_pick_folder`, `vault_read`, `vault_read_binary`, `vault_read_saved_copy`, `vault_rename`, `vault_reopen_last`, `vault_reveal`, `vault_rollback_move`, `vault_saved_copies`, `vault_trash`, `vault_write`, `versions_list`, `versions_read`, `versions_snapshot`, `watcher_status`.

The built-in format values are `dg-modern`, `dg-modern-times`, `stage-us-modern`, `stage-uk`, `samuel-french`, `dg-traditional`, `dg-musical`, `sketch-comedy`, and
`user` for every format you made. The error code values are `E-BOOT`, `E-FOLDER-OPEN`, `E-FOLDER-REFUSED`, `E-FOLDER-ACCESS`, `E-ICLOUD`, `E-PLAY-OPEN`, `E-PLAY-NO-SCRIPT`, `E-PLAY-DETAILS`, `E-PLAY-SETTINGS`, `E-PLAY-TRASH`, `E-IMPORT-OPEN`, `E-SCRIPT-OPEN`, `E-PLAY-MISSING`, `E-PLAY-CREATE`, `E-NAME-TAKEN`, `E-SAVE`, `E-SAVE-LOCKED`, `E-SAVE-PERMISSION`, `E-SAVE-NOT-ALLOWED`, `E-SAVE-DISK-FULL`, `E-SAVE-READ-ONLY`, `E-SAVE-FOLDER-GONE`, `E-SAVE-UNREACHABLE`, `E-CHANGED-ON-DISK`, `E-VERSIONS`, `E-BINDER`, `E-ACTION-STALE`, `E-VAULT-READ`, `E-VAULT-PERMISSION`, `E-EXPORT-PDF`, `E-EXPORT-FONT`, `E-PRINT`, `E-FORMAT-READ`, `E-FORMAT-IMPORT`, `E-FORMAT-EXPORT`, `E-FORMAT-SAVE`, `E-FORMAT-TRASH`, `E-FORMATS-FOLDER`, `E-REVEAL`, `E-FINDER-OPEN`, `E-UPDATE-RESTART`, `E-WATCH`, `E-PRACTICE`, `E-WORKSPACE`, `E-OTHER`.

There are no usage/session/user ids, exact play counts, location fields,
locale, device names, cookies, custom user-agent strings or writing in the
automatic reports. Any connection shows your internet address to the service
that answers it. Our service uses it only while answering, to handle the
connection and limit abuse; it is not stored, turned into an identifier or
passed on. Sentry labels each crash report with an approximate country and
city, worked out from the server that passed the report on: one near you,
never your own address. We do not use that label. If our update service
cannot be reached, the app checks GitHub for updates instead, connecting to it
directly.

Our service runs on Cloudflare, and crash reports are stored with Sentry.
Both handle this data only on our behalf. Update checks, downloads and usage
counts are kept only as daily totals, for two years, with no record of any
single request. Crash and error reports are kept for 30 days, and our service keeps no
copy of them, only a count per day of each answer it gave one (accepted, or why
refused), with nothing of the report or your copy. On your Mac, PC or iPad, unsent usage counts wait only in memory, for up to
seven days, and at most 20 crash records wait until they are sent or replaced
by newer ones, as do at most 20 error reports. The app also keeps there, and never sends, the day
it first ran and the last day, week and month it counted itself as in use, and
for that day a hash of each place an error was reported from.

Feedback is held privately and securely by the Proscenium team, and every
copy is deleted after one year. Only the team reads it, and it is never
forwarded or shared. What you send through TestFlight is held the same way.
Your address is used only to reply to you. The app keeps one unsent
draft outside the Plays folder until a confirmed send or Discard Draft. It is
never sent in the background. Technical details are gathered fresh and are not
saved in the draft.

Settings > Privacy turns usage, crash and error reports off immediately and discards
queued reports. Update checks have their own switch. Feedback remains available
with both off. Opening or closing Feedback sends nothing.

**This website** counts visits with Cloudflare Web Analytics: totals such as
the pages viewed, the site that sent you there and your country. It sets no
cookies, stores nothing in your browser and does not follow you from site to
site. A link you open from the app is an ordinary visit; the app itself sends
nothing to the website.

**Sponsors** give through GitHub Sponsors, and GitHub handles the payment; we
never see card details. GitHub tells us each sponsorship's amount and date and,
unless you sponsor privately, your public GitHub name. We keep that only to
thank you by name on this website and in the app's About. A private sponsor is
counted, never named. A monthly sponsor is removed when the sponsorship ends,
and a one-time gift after a year. The app never asks for the list: each release
carries it as it stood when that release was built. GitHub's own terms cover
what GitHub keeps and shows us.
