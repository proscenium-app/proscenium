# Privacy and telemetry

[Keeping your work](README.md) › Privacy

This contract defines the privacy promise, permitted network traffic, report contents and the controls a writer has over them.

[Privacy promise](#PRIV-D1) · [Network boundary](#PRIV-D2) · [Usage counts](#PRIV-D3) · [Crash reports](#PRIV-D4) · [Error reports](#PRIV-D8) · [Diagnostics](#PRIV-D5)

## Requirements

<a id="PRIV-D100"></a>

<a id="PRIV-1"></a>

**PRIV-1** Automatic reports carry no writing. Send Feedback sends only what the writer chooses to send.

<a id="PRIV-D1"></a>

### The privacy promise

- <a id="PRIV-2"></a> **PRIV-2** **Your plays and files stay on your Mac.** Proscenium never sends your writing, a title, a character's name, or
  where your files are automatically. Send Feedback sends the words you choose
  to put in its form. It checks for updates, and unless you switch it off it
  sends a few anonymous facts — which version, which features get used, when it
  crashed or met an error — so it can get better. No accounts, no sign-in, no cloud.
- <a id="PRIV-3"></a> **PRIV-3** The README, product description and release material must state the same privacy boundary.
- <a id="PRIV-4"></a> **PRIV-4** **The site** writes its own words from the facts below.

<a id="PRIV-D2"></a>

### The network, locked down

1. <a id="PRIV-5"></a> **PRIV-5** **All network traffic leaves from Rust.** The webview gets a strict content
   security policy in `tauri.conf.json` (`security.csp`):
   - <a id="PRIV-6"></a> **PRIV-6** `default-src 'self'`, and `connect-src` limited to the IPC origins;
   - <a id="PRIV-7"></a> **PRIV-7** no remote scripts, frames, fonts or images;
   - <a id="PRIV-8"></a> **PRIV-8** development allowances in `devCsp` only.

   On macOS a `WKContentRuleList` is compiled and installed before the window
   is created. It blocks every URL except the app's local schemes and IPC;
   development adds only its local server. A policy compilation failure stops
   startup. This closes speculative preconnects that bypass CSP.
2. <a id="PRIV-9"></a> **PRIV-9** **One allowlist.** A single Rust module holds the only outbound hosts: the
   owned update, reports and feedback hosts, plus the updater's independent
   GitHub fallback. Browser links go through `go.proscenium.ink`.
   - <a id="PRIV-10"></a> **PRIV-10** A unit test asserts that list.
   - <a id="PRIV-11"></a> **PRIV-11** A CI check fails on an `http(s)://` literal anywhere else in `src/` or
     `src-tauri/src/`, except documentation comments and the allowlist itself.
   - <a id="PRIV-83"></a> **PRIV-83** The sponsors' program in Settings › About is baked into a release
     at build time (docs/app/preferences-and-help/settings.md#SET-34); the app never fetches it,
     and it names only sponsors who chose to be public.
   - <a id="PRIV-12"></a> **PRIV-12** Update manifest URLs, archive URLs, and every redirect are checked against
     the owned update host or the exact fallback GitHub hosts over HTTPS. Archive downloads stop at 512 MiB,
     including chunked responses; signature verification precedes unpacking.
3. <a id="PRIV-13"></a> **PRIV-13** **Smoke proves the page is silent.** It records every request the webview makes
   and fails on any that is not to the local test server.
   `bun run check:webkit-network` additionally runs the actual release rules and
   CSP in an offscreen WKWebView. An unprotected control must reach a loopback
   TCP listener; the protected preconnect must make zero connections. This
   measures sockets, not public DNS packets; floor-macOS and DNS observation
   remain separate release checks.

<a id="PRIV-D3"></a>

### Usage counts

<a id="PRIV-14"></a>

**PRIV-14** Usage is stored as daily totals in Cloudflare D1. There is no analytics account or key in the app. Rust posts to
`reports.proscenium.ink/v1/events`; the page only names an event from its closed
IPC enum. A release build opts in at compile time with
`PROSCENIUM_REPORTS=1`, set by release.mjs and, for the Mac App Store's copy,
release-app-store.mjs; the iPad's release build opts in with the crate's `reports`
feature, given by release-ios.mjs, since Xcode builds its Rust through the Tauri
CLI, which passes Cargo its features and not the environment. Each release's
check refuses a binary without the mark that build carries. Rehearsals, development builds and app:install builds send
no usage or crash reports.

<a id="PRIV-15"></a>

**PRIV-15** The batch is `{ version, platform, arch, os, channel, events }`. `platform` is
`darwin` on a Mac, `windows` on Windows and `ios` on an iPad; `arch` is `aarch64` or
`x86_64`, and an iPad's is `aarch64`; `os` is the macOS or iPadOS major/minor
version, or Windows' version and build (`10.0.<build>`, never the monthly patch
number); `channel` is `developer-id` or `app-store` on a Mac, `download` or
`microsoft-store` on Windows, and `app-store` on an iPad, whether the App Store or
TestFlight installed it: a TestFlight copy's whole version says which track it
is, as a Mac's does (docs/engineering/services-and-feedback.md#SERV-272). Each event is `{ name, props }`.
There is no client timestamp, session id, user id, locale, device name, cookie
or user-agent. No property accepts arbitrary text. Unknown names, properties,
values, versions or platforms cause the Worker to refuse the whole batch.

| Event | Properties | Requirement |
|---|---| --- |
| `app_launched` | none; channel belongs to the batch | <a id="PRIV-16"></a>PRIV-16 |
| `play_opened` | `plays`: `1`, `2-5`, `6-20`, `21+` | <a id="PRIV-17"></a>PRIV-17 |
| `surface_shown` | `surface`: `script`, `board`, `outline`, `cast`, `changes`, `format-designer`; each at most once per launch | <a id="PRIV-18"></a>PRIV-18 |
| `pdf_exported` | `kind`: `whole`, `range`, `sides`; `format`: a shipped format id or `user` | <a id="PRIV-19"></a>PRIV-19 |
| `format_saved` | none | <a id="PRIV-20"></a>PRIV-20 |
| `update_installed` | `from`, `to`: released versions | <a id="PRIV-21"></a>PRIV-21 |
| `error_shown` | `code`: one of the error codes in events.rs | <a id="PRIV-22"></a>PRIV-22 |
| `copy_active` | `period`: `day`, `week`, `month`; `installed`: `new`, `recent`, `earlier`; at most once a period (PRIV-86) | <a id="PRIV-87"></a>PRIV-87 |
| `tutorial_offered` | `choice`: `shown`, `try`, `see-all`, `skip`; when (PRIV-95) | <a id="PRIV-89"></a>PRIV-89 |
| `lesson_progress` | `lesson`: a lesson's id in src/tutorial/lessons.ts; `moment`: `started`, `continued`, `finished`, `finished-with-skips` | <a id="PRIV-90"></a>PRIV-90 |
| `lesson_stopped` | `lesson`: a lesson's id; `step`: one of the course's step ids | <a id="PRIV-91"></a>PRIV-91 |

<a id="PRIV-23"></a>

**PRIV-23** `events.rs` is the closed native list. A JSON copy in `services/edge/` drives
Worker validation and the public table; a Rust test compares the two. The
public table also has a test, so adding a field requires adding its reason.
The usage event list excludes `crash_reported`. Sentry receives crash reports separately.

<a id="PRIV-24"></a>

**PRIV-24** The Worker stores only a UTC day, the batch dimensions, an event name, its
properties and a count. Each accepted event adds one to its combination. D1
never stores the original batch or a request record. Daily totals are kept
for two years, then deleted by the Worker's daily retention job. Every event
but `copy_active` counts actions, not people: a repeated launch counts again.
`copy_active` counts copies, and is deduplicated on the copy itself (PRIV-86),
never by an identifier: nothing in a batch, and nothing the Worker stores, tells
one copy from another. A retry after a lost response can count again,
`copy_active` included. No identifier is added to deduplicate people or copies.

<a id="PRIV-25"></a>

**PRIV-25** The switch, **Share anonymous usage and crash reports**, stays on by
default. The Welcome notice appears once, or the same notice appears in the
workspace if a release opens straight into a play. Sending waits until the
notice has appeared and a minute has passed since launch. Turning the switch
off clears the pending queues immediately. A request already on the wire
cannot be recalled. Updates have their own switch. Manual feedback does not
use either switch.

<a id="PRIV-26"></a>

**PRIV-26** Usage events wait in memory, never on disk: at most 100, oldest first. What
the copy keeps on disk is only what PRIV-86 names, the day it first ran and the
periods it has counted itself in: never an event, and none of it sent. A batch
holds at most 25. Events seven days old are discarded. A network failure,
server failure or rate limit puts the batch back; another event must arrive
before the next scheduled attempt. There is no retry timer for a failed batch.
Other 4xx replies discard the batch. A normal quit has at most two seconds for
one final flush, subject to the same notice, grace period and consent gates.

<a id="PRIV-86"></a>

**PRIV-86** **Active copies.** A copy counts itself with one `copy_active` the first
time it runs in each UTC day, ISO week (Monday to Sunday, UTC) and calendar
month, including a period that begins while it is open: it asks at launch and
each minute after. `installed` is how long ago it first ran: `new` on that day
and the six after, `recent` on days 8 to 30, `earlier` from day 31. The copy
keeps in app data, never in the Plays folder, the UTC day it first ran and the
last day, week and month it counted itself in. A copy that ran before it kept
these takes its first day from the day its app-data folder was made. None of
it is sent, and the event carries nothing else, so the service cannot link two
events to one copy, and summing a period's events over the days it covers gives
that period's active copies exactly. A period is written down only once the
service answers a batch carrying its event, so a copy offline at launch still
counts once it connects; an event still unsent when its period ends is dropped
unsent, because the service counts an event on the day it arrives and a late
one would count the copy twice in the next period. A batch the service refuses
spends the periods it carried, so a refusal is not repeated each minute. The
switch, the notice, the grace period and the queue are every usage event's
(PRIV-25, PRIV-26): switched off, nothing is queued, sent or written down but
the first day, which is kept so a copy switched on later says its true age. The
Worker refuses a batch carrying two for one period. Betas count on their own
track (docs/engineering/services-and-feedback.md#SERV-272); alpha builds send
none the service takes. Days, weeks and months follow the copy's clock, so one
set wrong may count a copy in a neighbouring period.

<a id="PRIV-95"></a>

**PRIV-95** **Tutorial use** (docs/app/preferences-and-help/tutorials.md#TUT-D101).
`tutorial_offered` says `shown` once, when the one-time invitation is recorded
as seen; `try`, `see-all` or `skip` when the writer chooses that button. An
invitation that ends another way sends nothing more. `lesson_progress` says
`started` when a lesson begins from its first step or a step chosen in Help &
Tutorials (Start, Start Again, Next Lesson, Start Over), `continued` when
Continue picks up a paused lesson, and `finished` or `finished-with-skips`
when its last step is done, the second when any step in it was skipped.
`lesson_stopped` says which step a lesson was at when Stop Tutorial, or
opening another play, left it before its end; a finished lesson sends no stop.
These are counts of actions, as every event but `copy_active` is: one copy
taking the course twice counts twice. Nothing written in practice, no play,
no name, no time spent and no order of steps is sent: a lesson and a step are
ids from the course's own closed list, which a test holds to the Worker's.

<a id="PRIV-D4"></a>

### Crash reports

<a id="PRIV-27"></a>

**PRIV-27** Sentry receives Rust panics and uncaught JavaScript failures, and the errors the app handles (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8). The reports switch controls them, on by default. No memory dump is made
or sent. A report contains stack frames and the small set of fields in docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D7.
It never contains a panic/error message, a file path, source text, local
variables, a request or an attachment. The only breadcrumbs are an error
report's trail of the app's own steps (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-100). There are no performance
traces, session replays, profiles, automatic HTTP integrations or AI features.

<a id="PRIV-28"></a>

**PRIV-28** The native panic hook reads compiled stack symbols and line numbers without
reading the panic's message. It never serializes a symbol's source filename.
JavaScript supplies only validated frames from the app's bundle and a failure
kind from a closed list. The app drops origins, filenames and paths; a page
frame says which of the bundle's files it ran in by a number that file's name
gives, the same in every copy of a release, so the frame is read in the file
it ran in and never in another one long enough to hold it. Frames
name a code module, a compiled native function when available, and line/column
numbers. A native frame is a function whose code ran: a function inlined into
another is that one's frame, at the line of the call, and a release build's
native frame carries no column. A failure without a usable stack is not sent; it is not turned into
a message report. The hook writes a panic's file from the app's first line,
before any plugin, window or menu starts, in the folder the app's own
identifier names, the one its next launch reads. OS aborts, process kills and
macOS's own crash handling are outside this hook. Proscenium does not enable a dump collector to cover them.

<a id="PRIV-29"></a>

**PRIV-29** At most 20 crash files stay in app data. They carry a random id for that crash
only, so a failed send can retry without inventing another crash. They carry
no identifier shared by two crashes. The next release launch queues readable,
validated records from the last seven days. The same grace period and consent
check used for counts applies. A successful receipt removes that local record;
an offline attempt keeps it. Switching reports off clears the pending queue
and leaves local files available to Copy Diagnostics. Old crash files are
never trusted as ready-made network payloads.

<a id="PRIV-30"></a>

**PRIV-30** The Sentry SDK's protocol types build a single event envelope. The app uses
its own Rust transport to `reports.proscenium.ink`; no Sentry address or key is
in the app. The Worker accepts only that project route, one event item, bounded
stack frames, and the exact schema in docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D7. It refuses unknown keys and every
other envelope item type, including attachments and minidumps. The actual
Sentry destination is a Worker secret. Outbound requests contain no incoming
headers or sender address. Forwarding uses a TLS socket with an explicit HTTP
request, so Cloudflare's fetch layer cannot insert visitor-address headers.

<a id="PRIV-31"></a>

**PRIV-31** The forwarding path requires proof. Cloudflare documents that ordinary Worker
subrequests can receive implicit visitor-address headers even when application
code starts with empty headers. Tests inspect the exact outgoing bytes. The
live Sentry check also confirms that the event has no user/address fields, and
**Prevent Storing of IP Addresses** must be on before the route is enabled.
Worker request logs stay off.

<a id="PRIV-32"></a>

**PRIV-32** Use Sentry's free Developer plan, with its 30-day error lookback. Confirm the
actual project's retention before enabling it and record that verification as release evidence. Quotas drop excess reports; no paid overage or AI add-on is enabled.
No account is created and no project setting is changed by this repo's build.
The maintainer creates the account and approves the project settings separately.

Sources:
[Cloudflare's header behavior](https://developers.cloudflare.com/fundamentals/reference/http-headers/),
[Cloudflare TLS sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/),
[Sentry event payloads](https://develop.sentry.dev/sdk/foundations/envelopes/event-payloads/),
[Sentry envelopes](https://develop.sentry.dev/sdk/envelopes/),
[Sentry plans and retention](https://sentry.io/pricing/).

<a id="PRIV-D8"></a>

### Error reports

<a id="PRIV-97"></a>

**PRIV-97** Every fault the app meets is reported, as a crash is: an error it
shows the writer that it did not expect, one it writes to its log and goes on
from, and a command's refusal that nothing showed. A refusal of the writer's
choice, or of their computer, is counted and not reported
(docs/app/keeping-work/privacy-and-telemetry.md#PRIV-108). Each report holds
as much as this contract lets a report hold, so the cause can be found from the
report alone. The reports switch
(docs/app/keeping-work/privacy-and-telemetry.md#PRIV-25) covers them: with it
off, nothing is kept to send.

<a id="PRIV-98"></a>

**PRIV-98** A report carries the error's code
(docs/app/keeping-work/privacy-and-telemetry.md#PRIV-34) when the writer was
shown it; how it was met; the stack where it was raised, by a crash's frame
rules (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-28), the native
failure's and the page's when both took part; each one's kind; for a failure
of the system, its error number and kind (a sharing violation on Windows is
`32`, `ResourceBusy`); the command that refused and the storage step that
failed; the surface in front, whether a play or a practice play was open, and
the Plays folder's provider kind; and the app's last steps before it.

<a id="PRIV-99"></a>

**PRIV-99** Every word a report holds comes from a closed list that the app,
our service and its tests read from one file, and our service refuses a report
holding any other. A report never holds the error's message, the writer's
words, the name of a play, file or folder, a path, or anything that tells one
person or copy from another. The page hands the app's native side only a code,
a kind, line and column numbers in the app's own bundle and a command's name:
the words an error was shown with stay on the page, which uses them only to
find where it was raised.

<a id="PRIV-100"></a>

**PRIV-100** The trail holds at most 30 steps, each a category and a word
from its list: a command called or refused, a surface shown, a play opened or
closed, an error shown by its code, the app launched or reports switched on.
Each says how long before the report it came, in whole seconds up to a day, and
how often it repeated; never a time of day, an argument or a path.

<a id="PRIV-101"></a>

**PRIV-101** A copy sends at most one report a day for an error at one place,
and at most 20 a day in all. It counts them itself, keeping only a hash of
each place for the day. A refusal because something was not there, or was
there already, that nothing showed the writer is the app working as it should
and is not reported, and nor is the computer's own answer that nothing showed:
a permission refused, a read-only or full disk, a network or drive that did not
answer. A fault the page shows is reported once, as shown, with the native
failure behind it. A failure of the page's own code that a catch
went on from is reported as logged when it is a fault (`TypeError`,
`RangeError`, `ReferenceError`, `EvalError`, `URIError`, `InternalError`,
`AggregateError`); a value or a feature that is not there is the fallback the
catch was written for, and is not. A copy of the alpha track keeps and sends
none: our service admits only a release's or a published beta's report
(docs/engineering/services-and-feedback.md#SERV-272).

<a id="PRIV-102"></a>

**PRIV-102** At most 20 error reports wait in app data to be sent, under
crash files' rules (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-29),
and Copy Diagnostics lists them. Sentry groups them by where they were raised
and by code.

<a id="PRIV-108"></a>

**PRIV-108** Each error code is a fault or a refusal, decided in the app beside
the code itself. A refusal is the app rightly refusing the writer's choice, or
rightly saying what their computer did: a folder it will not keep plays in
(`E-FOLDER-REFUSED`), iCloud Drive off (`E-ICLOUD`), a name already taken
(`E-NAME-TAKEN`), and a save the computer refused (`E-SAVE-LOCKED`,
`E-SAVE-PERMISSION`, `E-SAVE-NOT-ALLOWED`, `E-SAVE-DISK-FULL`,
`E-SAVE-READ-ONLY`, `E-SAVE-UNREACHABLE`). A refusal is counted, as every
error shown is (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-64), for
what a later design might change, and is never reported: no stack, no state,
no trail. Every other code is a fault, and a new code takes its side when it is
made.

<a id="PRIV-109"></a>

**PRIV-109** A native frame names a function only when the build names its
functions truly, and never with the nearest name the build happens to hold.
A build without its own debug tables finds, where a frame ran, the nearest
symbol it has, which may be another function's. So a release build names a
frame of its own code from the name table it carries, made from its own debug
tables as it was built (docs/engineering/frame-names.md): of each function,
where its code lies, its name and the lines of its own code, never a file's
name. Code two functions share, which a linker's folding or a compiler's
merge leaves, is named after neither. Once in a run the app asks the build to
name a private function of its own, with its line; a build that cannot, as
one whose table is missing or another build's, names no frame of a report or
a crash. Its reports keep everything else that is true, the page's stack, the
code, the command, the step, the kind and the system's number, and a failure
left with no usable stack is not sent
(docs/app/keeping-work/privacy-and-telemetry.md#PRIV-28). A name Windows
writes with a `$` for what the compiler made, an `async fn`'s body
(`vault_read::async_fn$0`), a closure or an `impl` block, is carried in the
words a Mac's build names the same function in (`vault_read::{{closure}}`,
`{impl#2}`), since no frame carries a `$`. A Windows build is linked so that
no two functions share an address, which an optimized link otherwise gives
functions whose code came out the same.

<a id="PRIV-D5"></a>

### Diagnostics a writer controls

- <a id="PRIV-34"></a> **PRIV-34** **Error codes.** Errors the app shows get stable codes (`E-VAULT-READ`,
  `E-EXPORT-FONT`, …), kept in a small local ring log. The local ring excludes the retired `conflict-repro.log` instrumentation.
  A code says what the writer saw: each sentence the app writes carries one
  code's phrases and no other's, and an error passed on in the system's own
  words takes the code of its cause when its words name one (a permission, a
  missing file) and otherwise the code of where it arose (opening a play or a
  script, a folder, the binder, a play's settings, Versions, practice).
  `E-WORKSPACE` is left for a place nobody foresaw. Practice shows its errors
  in place rather than as toasts, and logs their codes as a toast does.
- <a id="PRIV-35"></a> **PRIV-35** **Help › Copy Diagnostics** (also in Settings › About) puts plain text on the
  clipboard:
  - <a id="PRIV-36"></a> **PRIV-36** app version and channel, architecture, the system and its version as the system says it (macOS's or iPadOS's, with its patch number, or Windows' `10.0.<build>`);
  - <a id="PRIV-37"></a> **PRIV-37** the accent, and the format ids in use (user formats as `user`);
  - <a id="PRIV-38"></a> **PRIV-38** the settings switches;
  - <a id="PRIV-39"></a> **PRIV-39** the Plays folder's provider kind (iCloud, Dropbox, Syncthing or local) —
    never its path;
  - <a id="PRIV-40"></a> **PRIV-40** the last 20 error codes with times, any crash files, and the
    error reports waiting to be sent, each by its code, how it was met, its
    command and step and the system's error number.

  The writer reads it before pasting it anywhere.
- <a id="PRIV-41"></a> **PRIV-41** **Send Feedback** (toolbar, Help and About) opens the private feedback sheet.
  The message is required; email and the exact inspectable technical details
  are optional. Closing keeps one draft outside the Plays folder. Nothing is
  sent until Send, and only a matching 201 receipt clears the draft. See
  [feedback.md](../../engineering/services-and-feedback.md).

<a id="PRIV-D6"></a>

### Tests and proof

- <a id="PRIV-42"></a> **PRIV-42** Unit tests:
  - <a id="PRIV-43"></a> **PRIV-43** the event enum serializes to exactly the documented properties;
  - <a id="PRIV-44"></a> **PRIV-44** the bucketing;
  - <a id="PRIV-45"></a> **PRIV-45** the allowlist;
  - <a id="PRIV-46"></a> **PRIV-46** the panic hook and envelope contain neither messages nor paths;
  - <a id="PRIV-47"></a> **PRIV-47** Worker event schema and the public table agree with every enum value;
  - <a id="PRIV-48"></a> **PRIV-48** strict crash envelopes and forwarding bytes contain no address header;
  - <a id="PRIV-49"></a> **PRIV-49** diagnostics text contains no path, via a test with a play at a known path.
- <a id="PRIV-50"></a> **PRIV-50** Smoke: the webview makes no external request, and the Privacy section passes
  its audit.
- <a id="PRIV-51"></a> **PRIV-51** A manual check with a network monitor (Little Snitch or `nettop`) on a real
  launch-to-export session, recorded as release evidence: only allowlisted service hosts
  appear; with both automatic switches off, none unless the writer explicitly
  sends feedback.

<a id="PRIV-D7"></a>

### Facts for the site and the store

<a id="PRIV-52"></a>

**PRIV-52** Your plays and files stay on your Mac, PC or iPad. Proscenium never collects your writing:
no play text, titles, character names, filenames or paths. Usage counts record
which features are used, never what you write with them. Send Feedback sends
only the words you choose to put in its form, and TestFlight, Apple's app for
testing Proscenium for iPad before its release, only the screenshot or crash
report you choose to send from it. Exporting, copying and sharing a
file do what you ask them to do. A Plays folder in a sync service and the
system's own features, such as Writing Tools, Services and Universal Clipboard
on a Mac, follow their own settings.

<a id="PRIV-53"></a>

**PRIV-53** **Everything Proscenium collects, and why.** The table below is the complete
list of data that may leave your Mac, PC or iPad; anything not in it is not collected. No
reason, no field. A test holds the table to the app's list of events and to our
service's, so neither can send something this page does not list.

| What is sent | Fields and allowed values | Why | Requirement |
|---|---|---| --- |
| Update check | platform `darwin` or `windows`; chip `aarch64` or `x86_64`; current app version; in `Proscenium-OS`, macOS major/minor, or Windows' version and build (`10.0.<build>`). An iPad sends none: the App Store, or TestFlight, updates it | Find a compatible update and count how often copies of each version are used on each system. This is an estimate of copies, not a count of people. | <a id="PRIV-54"></a>PRIV-54 |
| Release download | release version and one of its own DMG, Windows installer, signed archive or signature filenames | Deliver the chosen release and count it by version, system and chip, and as a download from our website or Homebrew, an update, or a signature, so downloads and updates are never one number. The route asked, and the name your browser or Homebrew sends with any request, choose which; neither is kept. These are our release filenames, never yours. | <a id="PRIV-55"></a>PRIV-55 |
| Every usage batch | `version`, `platform` (`darwin` on a Mac, `windows` on Windows, `ios` on an iPad), `arch`, `os` (macOS's or iPadOS's major/minor, or Windows' version and build), `channel` (`developer-id` or `app-store` on a Mac; `download` or `microsoft-store` on Windows; `app-store` on an iPad, from the App Store or TestFlight) | See which releases, systems and delivery channels need support. | <a id="PRIV-56"></a>PRIV-56 |
| Usage batch shape | `events`: up to 25 items, each with `name` and `props` from the rows below | Group counts into fewer requests without identifying a session. | <a id="PRIV-57"></a>PRIV-57 |
| `app_launched` | no extra properties | Count how often the app opens each day. | <a id="PRIV-58"></a>PRIV-58 |
| `play_opened` | `plays`: `1`, `2-5`, `6-20`, `21+` | Guide work on the Plays screen without an exact play count. | <a id="PRIV-59"></a>PRIV-59 |
| `surface_shown` | `surface`: `script`, `board`, `outline`, `cast`, `changes`, `format-designer` | See which parts of the app get used and which need work. | <a id="PRIV-60"></a>PRIV-60 |
| `pdf_exported` | `kind`: `whole`, `range`, `sides`; `format`: `dg-modern`, `dg-modern-times`, `stage-us-modern`, `stage-uk`, `samuel-french`, `dg-traditional`, `dg-musical`, `sketch-comedy`, `user` | Decide which exports and built-in formats to improve. | <a id="PRIV-61"></a>PRIV-61 |
| `format_saved` | no extra properties | Know whether writers make their own formats. | <a id="PRIV-62"></a>PRIV-62 |
| `update_installed` | `from`: released version numbers; `to`: released version numbers | Check whether updates arrive and how far behind copies fall. | <a id="PRIV-63"></a>PRIV-63 |
| `copy_active` | `period`: `day`, `week`, `month`; `installed`: `new`, `recent`, `earlier` | Count how many copies are in use each day, week and month, and how many are new, without anything that tells one copy from another. Each copy sends it at most once a day, once a week and once a month; it remembers when on your computer and never sends that. `installed` says whether the copy first ran in the last 7 days, the last 30, or before. | <a id="PRIV-88"></a>PRIV-88 |
| `error_shown` | `code`: `E-BOOT`, `E-FOLDER-OPEN`, `E-FOLDER-REFUSED`, `E-FOLDER-ACCESS`, `E-ICLOUD`, `E-PLAY-OPEN`, `E-PLAY-NO-SCRIPT`, `E-PLAY-DETAILS`, `E-PLAY-SETTINGS`, `E-PLAY-TRASH`, `E-IMPORT-OPEN`, `E-SCRIPT-OPEN`, `E-PLAY-MISSING`, `E-PLAY-CREATE`, `E-NAME-TAKEN`, `E-SAVE`, `E-SAVE-LOCKED`, `E-SAVE-PERMISSION`, `E-SAVE-NOT-ALLOWED`, `E-SAVE-DISK-FULL`, `E-SAVE-READ-ONLY`, `E-SAVE-FOLDER-GONE`, `E-SAVE-UNREACHABLE`, `E-CHANGED-ON-DISK`, `E-VERSIONS`, `E-BINDER`, `E-ACTION-STALE`, `E-VAULT-READ`, `E-VAULT-PERMISSION`, `E-EXPORT-PDF`, `E-EXPORT-FONT`, `E-PRINT`, `E-FORMAT-READ`, `E-FORMAT-IMPORT`, `E-FORMAT-EXPORT`, `E-FORMAT-SAVE`, `E-FORMAT-TRASH`, `E-FORMATS-FOLDER`, `E-REVEAL`, `E-FINDER-OPEN`, `E-UPDATE-RESTART`, `E-WATCH`, `E-PRACTICE`, `E-WORKSPACE`, `E-OTHER` | Fix the errors writers actually meet without collecting error messages. | <a id="PRIV-64"></a>PRIV-64 |
| `tutorial_offered` | `choice`: `shown`, `try`, `see-all`, `skip` | See whether writers take the guided start when it is offered. `shown` is sent once, when the invitation first appears; the others say which of its buttons was chosen. | <a id="PRIV-92"></a>PRIV-92 |
| `lesson_progress` | `lesson`: `first-exchange`, `format`, `scene-cards`, `characters`, `files`, `export`, `submission-format`, `send-out`; `moment`: `started`, `continued`, `finished`, `finished-with-skips` | See which lessons writers start, come back to and finish. Nothing you write in a lesson is sent. | <a id="PRIV-93"></a>PRIV-93 |
| `lesson_stopped` | `lesson`: `first-exchange`, `format`, `scene-cards`, `characters`, `files`, `export`, `submission-format`, `send-out`; `step`: `speaker`, `line`, `speaker-two`, `reply`, `saved`, `emphasis`, `line-break`, `page-break`, `format`, `board`, `scene`, `summary`, `move-scene`, `outline`, `cast`, `characters-page`, `add-character`, `opening-notes`, `document`, `note`, `tags`, `rename`, `export`, `export-range`, `export-opening`, `export-preview`, `theatre-format`, `format-editor`, `format-copy`, `title-author`, `anonymous`, `anonymous-check`, `export-type`, `export-name` | See which step of a lesson writers leave at, so that step can be made clearer. Sent when you stop a lesson before its end, or open another play during one. | <a id="PRIV-94"></a>PRIV-94 |
| One crash | `event_id`: a random UUID for that crash, repeated in the envelope | Let Sentry recognize a retry of the same crash. It does not identify a writer, device or session. | <a id="PRIV-65"></a>PRIV-65 |
| Crash context | `release`: app version; `platform`: javascript (omitted for native, the protocol default); `tags`: app platform, chip, and macOS's or iPadOS's major/minor, or Windows' `10.0.<build>`; `timestamp`: UTC day at midnight, as Unix seconds | Find the affected build and system, and the day it failed. No precise crash time leaves your computer or iPad. | <a id="PRIV-66"></a>PRIV-66 |
| Crash failure | `level`: fatal; one `exception` with a kind from the closed list and a `stacktrace` | Group failures by where execution stopped. No exception message or value is allowed. | <a id="PRIV-67"></a>PRIV-67 |
| Each stack frame | `module`: native or webview; optional compiled `function`, `lineno`, `colno`; for a webview frame, `package`: which of the release's own script files it ran in, as a number from 1 to 65535 that the file's name gives | Locate the failing code. No filename, path, source line, memory address or local variable is sent. | <a id="PRIV-68"></a>PRIV-68 |
| Crash envelope | item `type`: event; byte `length`; event id | Give Sentry the format and size of its single crash event. No other item type is allowed. | <a id="PRIV-69"></a>PRIV-69 |
| One error report | `event_id`: a random UUID for that report, repeated in the envelope, sent as a crash is | Let Sentry recognize a retry of the same report. It does not identify a writer, device or session. | <a id="PRIV-103"></a>PRIV-103 |
| Error context | `release`, `platform` and `timestamp` as for a crash, `platform` being javascript when the page's stack comes last; `tags`: app platform, chip, the system's version and `channel` as for usage, and `code`: the error code below of a fault the writer was shown (a refusal's code is never reported), or `none` when nothing was shown; `how`: `shown`, `logged`, `unshown`; `surface`: `starting`, `welcome`, `plays`, `script`, `board`, `outline`, `cast`, `changes`, `format-designer`, `page`; `play`: `none`, `open`, `practice`; `provider`: `none`, `local`, `icloud`, `dropbox`, `onedrive`, `google-drive`, `box`, `syncthing`, `other`; and, when they apply, `command`: one of the app's own commands below; `step`: one of the storage steps below; `io_kind`: a system failure kind below; `os_error`: the system's error number | Find what failed, where, on which system and in what state, without anything of yours. | <a id="PRIV-104"></a>PRIV-104 |
| Error causes | `level`: error, the protocol default, left out; one or two `exception`s, the native failure's then the page's, each with a kind from the lists below and a `stacktrace` by a crash's frame rules; the last one's `value` says the tags again in fixed words, such as `E-PLAY-OPEN · shown · vault_open · read · os error 32 (ResourceBusy)`; `fingerprint`: Sentry's own grouping and the code | Group each error by where it was raised and by its code. No exception message is allowed: the value says only what the tags say. | <a id="PRIV-105"></a>PRIV-105 |
| Error trail | `breadcrumbs`: up to 30, each with a `category`: `command`, `refused`, `surface`, `play`, `shown`, `app`; a `message` from that category's list: a command below, a system failure kind below, a surface or play value above, an error code below, or `launched`, `reports-on`; `data`: `before`, whole seconds before the report, up to a day, and `times`, how often it repeated; a `timestamp` that is the report's day at midnight | Know what was done just before, in the app's own words. No time of day, argument or path. | <a id="PRIV-106"></a>PRIV-106 |
| Feedback | `id`: one random submission UUID; `message`: your text | Store the message once, including when a response is lost, and let you tell us what you need. | <a id="PRIV-70"></a>PRIV-70 |
| Optional feedback email | `email`: only when you enter it | Reply to you. It is not used for marketing or added to a usage or crash report. | <a id="PRIV-71"></a>PRIV-71 |
| Optional feedback details | The exact text under View Details, only when Include technical details is checked | Help understand the problem you are reporting. | <a id="PRIV-72"></a>PRIV-72 |
| Included diagnostic facts | app version/channel, chip, the system's version, accent, built-in format ids or `user`, default format, preference switches, sync-provider kind | Reproduce the setup that matters to your feedback. No play, user-format name, learned word or path appears. | <a id="PRIV-73"></a>PRIV-73 |
| Included diagnostic history | last 20 error codes with their local times/repeat counts; safe local crash summaries; the error reports waiting to be sent, by code, how, command, step and system error | Understand the failures you chose to show us. These precise local times appear only in details you inspect and include. | <a id="PRIV-74"></a>PRIV-74 |
| What you send through TestFlight | a screenshot you send, with what you write beside it, or a crash report you choose to share; the build, the iPad's model and its iPadOS version. Never your name or email address | Hear what testers of Proscenium for iPad find before its release. It comes to us through Apple, and nothing is sent unless you send it; Apple's own terms cover what TestFlight keeps. | <a id="PRIV-96"></a>PRIV-96 |
| A browser link you choose | releases, one release version, license, support, privacy or the Guide | Open the page you requested. These links are not usage events. | <a id="PRIV-75"></a>PRIV-75 |

<a id="PRIV-76"></a>

**PRIV-76** The failure kinds are `RustPanic` for a native panic and `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `EvalError`, `URIError`, `AggregateError`, `InternalError`, `UnhandledRejection`, `PageError`, `AbortError`, `DataCloneError`, `InvalidStateError`, `NotFoundError`, `NotAllowedError`, `NotSupportedError`, `SecurityError`, `QuotaExceededError`, `NetworkError`, `TimeoutError`, `InvalidCharacterError`, `HierarchyRequestError`, `IndexSizeError` for a page failure. An unrecognized page failure uses `Error`.

<a id="PRIV-107"></a>

**PRIV-107** An error report's page kinds are `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `EvalError`, `URIError`, `AggregateError`, `InternalError`, `AbortError`, `DataCloneError`, `InvalidStateError`, `NotFoundError`, `NotAllowedError`, `NotSupportedError`, `SecurityError`, `QuotaExceededError`, `NetworkError`, `TimeoutError`, `InvalidCharacterError`, `HierarchyRequestError`, `IndexSizeError`, `CommandRefused`, `Raised`: a thrown error's own name, `CommandRefused` for a command's refusal, and `Raised` for an error the app raised itself. Its native kinds, and the system failure kinds of `io_kind` and the trail, are `NotFound`, `PermissionDenied`, `ConnectionRefused`, `ConnectionReset`, `HostUnreachable`, `NetworkUnreachable`, `ConnectionAborted`, `NotConnected`, `AddrInUse`, `AddrNotAvailable`, `NetworkDown`, `BrokenPipe`, `AlreadyExists`, `WouldBlock`, `NotADirectory`, `IsADirectory`, `DirectoryNotEmpty`, `ReadOnlyFilesystem`, `StaleNetworkFileHandle`, `InvalidInput`, `InvalidData`, `TimedOut`, `WriteZero`, `StorageFull`, `NotSeekable`, `QuotaExceeded`, `FileTooLarge`, `ResourceBusy`, `ExecutableFileBusy`, `Deadlock`, `CrossesDevices`, `TooManyLinks`, `InvalidFilename`, `ArgumentListTooLong`, `Interrupted`, `Unsupported`, `UnexpectedEof`, `OutOfMemory`, `InProgress`, `Other`, `Uncategorized`, and `RustError` for a native failure that is not the system's. Its storage steps are `read`, `list`, `trash`, `create-dir`, `create-temp`, `write-new`, `replace`, `rename-exclusive`, `exchange`, `finish-exchange`, `sync-dir`, `sync-file`. Its commands are the app's own: `app_info`, `capabilities`, `diagnostics_copy`, `diagnostics_review`, `export_format_file`, `feedback_copy`, `feedback_discard`, `feedback_load`, `feedback_save`, `feedback_send`, `folder_access_retry`, `folder_access_state`, `font_face_file`, `fonts_installed`, `formatting_symbols`, `get_last_vault`, `get_settings`, `import_format_file`, `keyboard_inset`, `leaving_settled`, `list_user_formats`, `open_formats_folder`, `open_guide`, `open_license`, `open_privacy`, `open_release_notes`, `open_support`, `opened_facts`, `opened_read`, `opened_read_binary`, `opened_read_package`, `opens_take`, `page_painted`, `print_export`, `quit_heard`, `quit_now`, `quit_settled`, `recovery_list`, `recovery_read`, `recovery_release`, `recovery_remove`, `recovery_write`, `reveal_plays_folder`, `save_export`, `save_user_format`, `set_buffer_state`, `set_last_vault`, `steady_caret`, `store_read`, `store_remove`, `store_write`, `system_accent`, `telemetry_configured`, `telemetry_error`, `telemetry_page_error`, `telemetry_record`, `telemetry_state`, `trash_list`, `trash_put_back`, `trash_user_format`, `tutorials_copy_file`, `tutorials_read`, `tutorials_reserve_copy`, `tutorials_root`, `tutorials_session`, `tutorials_sessions`, `tutorials_trash`, `tutorials_write`, `update_check`, `update_restart`, `update_settings`, `update_state`, `vault_begin_move`, `vault_cloud_root`, `vault_copy_file`, `vault_create_binary`, `vault_default_root`, `vault_documents_root`, `vault_download`, `vault_exists`, `vault_finish_move`, `vault_folder_below`, `vault_folder_facts`, `vault_list`, `vault_mkdir`, `vault_open`, `vault_pick_folder`, `vault_read`, `vault_read_binary`, `vault_read_saved_copy`, `vault_rename`, `vault_reopen_last`, `vault_reveal`, `vault_rollback_move`, `vault_saved_copies`, `vault_trash`, `vault_write`, `versions_list`, `versions_read`, `versions_snapshot`, `watcher_status`.

<a id="PRIV-77"></a>

**PRIV-77** The built-in format values are `dg-modern`, `dg-modern-times`, `stage-us-modern`, `stage-uk`, `samuel-french`, `dg-traditional`, `dg-musical`, `sketch-comedy`, and
`user` for every format you made. The error code values are `E-BOOT`, `E-FOLDER-OPEN`, `E-FOLDER-REFUSED`, `E-FOLDER-ACCESS`, `E-ICLOUD`, `E-PLAY-OPEN`, `E-PLAY-NO-SCRIPT`, `E-PLAY-DETAILS`, `E-PLAY-SETTINGS`, `E-PLAY-TRASH`, `E-IMPORT-OPEN`, `E-SCRIPT-OPEN`, `E-PLAY-MISSING`, `E-PLAY-CREATE`, `E-NAME-TAKEN`, `E-SAVE`, `E-SAVE-LOCKED`, `E-SAVE-PERMISSION`, `E-SAVE-NOT-ALLOWED`, `E-SAVE-DISK-FULL`, `E-SAVE-READ-ONLY`, `E-SAVE-FOLDER-GONE`, `E-SAVE-UNREACHABLE`, `E-CHANGED-ON-DISK`, `E-VERSIONS`, `E-BINDER`, `E-ACTION-STALE`, `E-VAULT-READ`, `E-VAULT-PERMISSION`, `E-EXPORT-PDF`, `E-EXPORT-FONT`, `E-PRINT`, `E-FORMAT-READ`, `E-FORMAT-IMPORT`, `E-FORMAT-EXPORT`, `E-FORMAT-SAVE`, `E-FORMAT-TRASH`, `E-FORMATS-FOLDER`, `E-REVEAL`, `E-FINDER-OPEN`, `E-UPDATE-RESTART`, `E-WATCH`, `E-PRACTICE`, `E-WORKSPACE`, `E-OTHER`.

<a id="PRIV-78"></a>

**PRIV-78** There are no usage/session/user ids, exact play counts, location fields,
locale, device names, cookies, custom user-agent strings or writing in the
automatic reports. Any connection shows your internet address to the service
that answers it. Our service uses it only while answering, to handle the
connection and limit abuse; it is not stored, turned into an identifier or
passed on. Sentry labels each crash report with an approximate country and
city, worked out from the server that passed the report on: one near you,
never your own address. We do not use that label. If our update service
cannot be reached, the app checks GitHub for updates instead, connecting to it
directly.

<a id="PRIV-79"></a>

**PRIV-79** Our service runs on Cloudflare, and crash reports are stored with Sentry.
Both handle this data only on our behalf. Update checks, downloads and usage
counts are kept only as daily totals, for two years, with no record of any
single request. Crash and error reports are kept for 30 days, and our service keeps no
copy of them, only a count per day of each answer it gave one (accepted, or why
refused), with nothing of the report or your copy. On your Mac, PC or iPad, unsent usage counts wait only in memory, for up to
seven days, and at most 20 crash records wait until they are sent or replaced
by newer ones, as do at most 20 error reports. The app also keeps there, and never sends, the day
it first ran and the last day, week and month it counted itself as in use, and
for that day a hash of each place an error was reported from.

<a id="PRIV-80"></a>

**PRIV-80** Feedback is held privately and securely by the Proscenium team, and every
copy is deleted after one year. Only the team reads it, and it is never
forwarded or shared. What you send through TestFlight is held the same way.
Your address is used only to reply to you. The app keeps one unsent
draft outside the Plays folder until a confirmed send or Discard Draft. It is
never sent in the background. Technical details are gathered fresh and are not
saved in the draft.

<a id="PRIV-81"></a>

**PRIV-81** Settings > Privacy turns usage, crash and error reports off immediately and discards
queued reports. Update checks have their own switch. Feedback remains available
with both off. Opening or closing Feedback sends nothing.

<a id="PRIV-84"></a>

**PRIV-84** **This website** counts visits with Cloudflare Web Analytics: totals such as
the pages viewed, the site that sent you there and your country. It sets no
cookies, stores nothing in your browser and does not follow you from site to
site. A link you open from the app is an ordinary visit; the app itself sends
nothing to the website.

<a id="PRIV-85"></a>

**PRIV-85** **Sponsors** give through GitHub Sponsors, and GitHub handles the payment; we
never see card details. GitHub tells us each sponsorship's amount and date and,
unless you sponsor privately, your public GitHub name. We keep that only to
thank you by name on this website and in the app's About. A private sponsor is
counted, never named. A monthly sponsor is removed when the sponsorship ends,
and a one-time gift after a year. The app never asks for the list: each release
carries it as it stood when that release was built. GitHub's own terms cover
what GitHub keeps and shows us.

<a id="PRIV-82"></a>

**PRIV-82** For a store submission, describe Product Interaction and Crash Data as not
linked to a person and not used for tracking. `copy_active` keeps both true: it
carries no identifier, and nothing the service receives or keeps can link two
of them to one copy (PRIV-86). Manual feedback also carries
user-provided Other User Content and, optionally, Email Address. Confirm the
store's current definitions and the deployed service settings at submission;
do not claim Data Not Collected. The separately maintained website,
proscenium.ink, must publish this same table before reports are
enabled for distribution.

## Design

Native networking is confined to `src-tauri/src/telemetry/allowlist.rs` and the clients that consume it. Closed event enums and envelope validators bound payloads before transport. The webview supplies typed events and validated stack frames, with CSP and native WebKit content rules fencing its network access.

`services/edge/events.json` and `crash-kinds.json` describe the service-side closed schemas. Native tests compare the event list and public fact table with those files. The website's independently maintained privacy copy is checked against `docs/site-privacy.md`; no app-to-site generation occurs.

The Facts section is exact about what leaves the Mac and how long each kind is kept, and names the service providers that hold it. It says nothing of which machine holds a copy or how copies move (docs/engineering/services-and-feedback.md#SERV-51); that operational detail belongs to the services contract. `services/edge/test/reports.test.ts` holds `docs/site-privacy.md` to this section's prose, and the website's `tools/check-privacy.ts` holds its page to `docs/site-privacy.md`.

The Facts for the site and the store table above is the complete field-and-reason contract. The native event tests, service schema tests and allowlist are its implementation sources. Deployment proofs and retention checks belong in the privacy and service records.
