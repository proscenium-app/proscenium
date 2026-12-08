# Withdrawn requirement ids

Archived during the documentation cleanup, 2026-09-21. This is an audit record, not the current contract.

<a id="STOR-26"></a>

**STOR-26 — Withdrawn.** The cleanup initially assigned this id to the editorial label “Rules:”. It imposed no independent obligation. The surrounding requirements retain their ids and meanings.

<a id="STOR-165"></a>

**STOR-165 — Withdrawn.** The cleanup initially assigned this id to the editorial label “That is the whole protocol.”. It imposed no independent obligation. The surrounding requirements retain their ids and meanings.

<a id="PRIV-33"></a>

**PRIV-33 — Withdrawn.** The initial allocation tagged the editorial introduction “Sources:”. Its following obligations retain their own ids; this label had no independent testable requirement.

<a id="EDIT-41"></a>

**EDIT-41 — Withdrawn.** The initial allocation tagged the editorial introduction “Two mechanics make this safe rather than cosmetic:”. Its following obligations retain their own ids; this label had no independent testable requirement.

<a id="EDIT-64"></a>

**EDIT-64 — Withdrawn.** The initial allocation tagged the editorial introduction “When the prediction is wrong:”. Its following obligations retain their own ids; this label had no independent testable requirement.

<a id="EDIT-82"></a>

**EDIT-82 — Withdrawn.** The initial allocation tagged the editorial introduction “Being the one doing the checking is what buys the rules that make it usable in a script:”. Its following obligations retain their own ids; this label had no independent testable requirement.

<a id="PLAT-21"></a>

**PLAT-21 — Withdrawn.** The initial allocation tagged the editorial introduction “Implementation notes worth keeping:”. Its following obligations retain their own ids; this label had no independent testable requirement.

<a id="STOR-112"></a>

**STOR-112 — Withdrawn.** Superseded by STOR-169 through STOR-173 during tutorial reconciliation, 2026-09-21. The legacy layout remains readable. Original contract:

 **Tutorial practice.** `<app data>/tutorials/practice/` holds ordinary play folders,
with the same manifests, Fountain files, guarded writes, recovery and Versions
as personal plays. A no-argument native command grants this app-owned directory;
the page cannot choose its path. Symlinked practice roots are refused. Starting,
resuming and leaving practice use the normal workspace settlement queue. Practice
never replaces `lastVault`, its bookmark, or `lastPlay`. Replay creates a new
play folder and retains every earlier attempt. The Help panel lists those attempts.
Tutorial metadata is separate in `tutorials/progress.json`, schema version 1,
written atomically under a native lock with an expected-content hash. It records
lesson and step IDs, outcomes and practice-folder identities, never keystrokes or
script text. Unknown or corrupt metadata is preserved and reported. Practice
files remain discoverable independently of that metadata. These files are
retained writing, not disposable cache; app-data deletion removes them.

<a id="STOR-114"></a>

**STOR-114 — Withdrawn.** Superseded by [STOR-175](../app/keeping-work/storage-and-file-format.md#STOR-175), which explicitly includes retained tutorial practice in the consequences of app-data deletion. Original contract:

On a sandboxed Mac this resolves inside the app's container. Deleting the
whole directory retains canonical files in the play folder, but loses local
history and any unsaved words whose only surviving copy is recovery data.

## Withdrawn 2026-09-22: CI/CD on the Mac mini and update tracks

The maintainer's decisions of 2026-09-22 replaced the pre-launch plan: no repository before launch, a matrix of hosted runners, signing on the maintainer's Mac, and a pull agent to the maintainer's MacBook. In its place, a private development repository's CI runs every gate and the native self-test on the maintainer's Mac mini, the build host, which also signs every build, and the ordinary updater delivers each green `main` as an alpha. Nothing runs on a paid plan. Each entry quotes the requirement as it stood.

<a id="REL-6"></a>

**REL-6 — Withdrawn 2026-09-22.** It read: “Acceptance: a CI-built app reports both architectures, launches natively on the Intel runner (not under Rosetta), and passes docs/release-engineering.md#REL-D4 there.” It named a GitHub-hosted Intel runner, and the maintainer ruled out hosted macOS runners for the native self-test. Replaced by [docs/ci-cd-and-update-tracks.md#CICD-38](#CICD-38), itself withdrawn on 2026-09-25.

<a id="REL-11"></a>

**REL-11 — Withdrawn 2026-09-22.** It read: “No repository before launch. It is created at launch, public, with the whole project as its one commit, and is open source from then on. So nothing in this section runs before launch, and a private repository's billing never applies. Until then each proof the matrix was to give comes from somewhere else:” The maintainer reversed it on 2026-09-22: a private repository now, and the public one still clean at launch. Replaced by a private development repository that holds the whole history, and a public repository whose `main` only a sync from it writes ([docs/engineering/release-engineering.md#REL-85](release-engineering.md#REL-85)).

<a id="REL-12"></a>

**REL-12 — Withdrawn 2026-09-22.** It read: “Every gate and the arm64 self-test: this Mac, before every merge (docs/release-engineering.md#REL-D4).” The gates and the self-test moved from this Mac, before every merge, to CI on the build host. Every push runs the gates, then the native self-test and its negative control, and a branch reaches `main` only once its run is green.

<a id="REL-13"></a>

**REL-13 — Withdrawn 2026-09-22.** It read: “Intel: the x86_64 slice under Rosetta on this Mac, and the Wave 3 launch on a real Intel Mac. The self-test app is self-contained, so that launch can be the self-test itself.” The Intel slice runs under Rosetta on the build host; the real Intel launch before release stands. Replaced by [docs/ci-cd-and-update-tracks.md#CICD-38](#CICD-38), itself withdrawn on 2026-09-25.

<a id="REL-14"></a>

**REL-14 — Withdrawn 2026-09-22.** It read: “The Sonoma floor: `check:webkit-floor` for the frontend. For the app, that Intel Mac, if it can be one still on Sonoma. The static frontend floor check does not prove a native launch on Sonoma.” The Sonoma floor's native proof now waits on a virtual machine or another Mac on Sonoma. Replaced by [docs/ci-cd-and-update-tracks.md#CICD-39](#CICD-39), itself withdrawn on 2026-09-25.

<a id="REL-15"></a>

**REL-15 — Withdrawn 2026-09-22.** It read: “At launch: the matrix runs for the first time. `macos-14` will probably be retired by then; it comes out of the matrix rather than failing it.” There is no hosted matrix to run at launch; the public repository's pull requests get the gates only, on GitHub's hosted runners, free for a public repository, with no secrets, and deciding nothing, because every change is checked again on the build host.

<a id="REL-16"></a>

**REL-16 — Withdrawn 2026-09-22.** It read: “`ci.yml` on every push and pull request, on `macos-15` (arm64): install with a frozen lockfile, then every gate — `bun test ./src`, `typecheck`, `check:layout`, `check:design`, `check:spdx`, `check:network`, `check:names`, `check:docs`, `check:webkit-floor`, `smoke`, `cargo test` — and `cargo clippy -- -D warnings` once the tree is clean of warnings (T5 may tighten it later).” The gates run on the build host's runner, not on `macos-15`, on every push.

<a id="REL-17"></a>

**REL-17 — Withdrawn 2026-09-22.** It read: “The native matrix, on the same triggers: build the universal app ad-hoc signed, then run the docs/release-engineering.md#REL-D4 self-test on” No hosted macOS runner runs the native self-test (the maintainer, 2026-09-22). Replaced by the self-test on the build host, behind its locked screen: the self-test build, which never ships, stands its own window in as the key window and turns off WebKit's occlusion detection and hidden-page timer throttling.

<a id="REL-18"></a>

**REL-18 — Withdrawn 2026-09-22.** It read: “`macos-14` — arm64, the floor;” The hosted Sonoma runner is gone from the design, and was retiring in any case. Replaced by [docs/ci-cd-and-update-tracks.md#CICD-39](#CICD-39), itself withdrawn on 2026-09-25.

<a id="REL-19"></a>

**REL-19 — Withdrawn 2026-09-22.** It read: “`macos-15-intel` — x86_64, the free Intel runner, and GitHub's last x86_64 image ;” The hosted Intel runner is gone from the design. Replaced by [docs/ci-cd-and-update-tracks.md#CICD-38](#CICD-38), itself withdrawn on 2026-09-25.

<a id="REL-20"></a>

**REL-20 — Withdrawn 2026-09-22.** It read: “`macos-26` — arm64, the current release .” The build host runs the current macOS itself. Replaced as [REL-17](#REL-17) is.

<a id="REL-21"></a>

**REL-21 — Withdrawn 2026-09-22.** It read: “Cache Cargo and Bun between runs. Upload the self-test screenshots as artifacts, so a failure on Intel can be looked at.” Caches persist on the build host, and the evidence is kept with each run as its artifacts.

<a id="REL-22"></a>

**REL-22 — Withdrawn 2026-09-22.** It read: “Acceptance: a pull request shows the gates and all three native jobs, and the workflow badge is green on main.” Its three native jobs were hosted runners. Replaced by the gates green on `main` in the build host's pipeline, shown on each pull request, and the native self-test accepted on the locked build host: three clean passes on `main` in a row, the negative control caught on the collapsed frame, snapshots of the real surfaces kept, and the host left as it was.

<a id="REL-30"></a>

**REL-30 — Withdrawn 2026-09-22.** It read: “Acceptance: a test that breaks a `flex` rule fails on all three runners in the real WebKit, and the release build has no `selftest` symbols.” It asked for the negative control on three hosted runners; it runs on the build host now. The release build's lack of self-test symbols stays docs/release-engineering.md#REL-29. Replaced by the self-test's acceptance on the build host, as for [REL-22](#REL-22).

<a id="REL-49"></a>

**REL-49 — Withdrawn 2026-09-22.** It read: “One release script, run on [the maintainer's] Mac. With no repository before launch (docs/release-engineering.md#REL-D3), every signed build before launch — the enrollment-day proof, the 0.9.x candidates — has to be made on [the maintainer's] Mac. So the pipeline is `scripts/release.mjs`, and `release.yml` is that script run with Actions secrets. On the Mac, the certificate and its key sit in the login keychain, where Xcode creates them, and the notarization key and updater key are keychain items that `scripts/release-keychain.mjs` and `scripts/updater-keygen.mjs` put there without printing them. Whether releases after launch move to Actions is [the maintainer's] call then; nothing needs rewriting either way. The Actions contract follows.” Signed builds are made on the build host from its own keychain, not on the maintainer's Mac: a stable tag builds, signs, notarizes and checks the release there with `scripts/release.mjs`.

<a id="REL-50"></a>

**REL-50 — Withdrawn 2026-09-22.** It read: “`release.yml` on a `v*` tag, on `macos-15`:” `release.yml` runs on the build host. Replaced by `tagged-release.yml`, on `v*` tags, on the build host's runner: a `-beta.N` tag publishes a beta, and a plain `vX.Y.Z` tag runs `release.mjs`, signing from the host keychain.

<a id="REL-51"></a>

**REL-51 — Withdrawn 2026-09-22.** It read: “`tauri-action` builds universal and signs with `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` and `APPLE_SIGNING_IDENTITY`.” The workflow never used tauri-action: it runs `scripts/release.mjs`, which now signs from the build host's keychain, with the Actions secrets as a redundant copy that no runner reads.

<a id="REL-52"></a>

**REL-52 — Withdrawn 2026-09-22.** It read: “It notarizes with an App Store Connect API key (`APPLE_API_ISSUER`, `APPLE_API_KEY`, and the `.p8` written to `APPLE_API_KEY_PATH` from a secret), then staples the app and the DMG.” Notarization uses the key in the build host's keychain.

<a id="REL-53"></a>

**REL-53 — Withdrawn 2026-09-22.** It read: “It produces `latest.json` with the updater signatures (docs/release-engineering.md#REL-D6) and drafts a GitHub Release. A human publishes the draft.” What a stable tag produces, and when it is drafted, is now stated with the public repository's launch: until then a stable tag's run keeps the release's files as its artifacts and publishes nothing, and from launch it drafts the release on the public repository.

<a id="REL-58"></a>

**REL-58 — Withdrawn 2026-09-22.** It read: “`tauri-plugin-updater`, with the endpoint `latest.json` on GitHub Releases and the public key in `tauri.conf.json`.” Copies now ask a track's address on updates.proscenium.ink, with GitHub's `latest.json` as stable's fallback only. The plugin and the public key in tauri.conf.json are unchanged. Replaced by [docs/services-and-feedback.md#SERV-246](services-and-feedback.md#SERV-246) and [docs/services-and-feedback.md#SERV-D1](services-and-feedback.md#SERV-D1).

<a id="REL-59"></a>

**REL-59 — Withdrawn 2026-09-22.** It read: “The key. `tauri signer generate`, run while [the maintainer] is present, writing the private key to a file he moves into 1Password at once, with a second backup. In CI it is `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The key is never committed and never printed. For releases made on [the maintainer's] Mac it is also an item in the login keychain.” No password manager holds it (the maintainer, 2026-09-22). Its copies are the maintainer's, kept outside this repository.

<a id="MINI-4"></a>

**MINI-4 — Withdrawn 2026-09-22.** It read: “A merged change reaches the MacBook politely. It lands in `/Applications` with no agent session running on the MacBook, and it never comes to the front. It waits while a call is on, while Proscenium is the front app or has unsaved words, and while `lastVault` is not [the maintainer's] Plays folder. If the app was running, it reopens behind his windows; if it was not, it stays closed.” The pull agent was withdrawn unbuilt; the ordinary updater brings each green main, and the restart is the maintainer's.

<a id="MINI-5"></a>

**MINI-5 — Withdrawn 2026-09-22.** It read: “The agent can say whether [the maintainer] has it. A receipt says which build the MacBook installed and when, or what it is waiting for.” There is no pull agent to write a receipt. Settings › Updates names the version a copy runs, and each run records what it published.

<a id="MINI-7"></a>

**MINI-7 — Withdrawn 2026-09-22.** It read: “The Mini never opens [the maintainer's] plays and holds no signing material.” The Mini holds the signing material now, in its own keychain. Its other half stands: the Mini never opens the maintainer's plays.

<a id="MINI-8"></a>

**MINI-8 — Withdrawn 2026-09-22.** It read: “One repository. Main lives on the Mini. Nothing commits anywhere else.” Main lives on GitHub, in the private development repository, which both Macs push to.

<a id="MINI-9"></a>

**MINI-9 — Withdrawn 2026-09-22.** It read: “An in-progress build can be tried beside the real app without touching the real app's settings, its Plays folder or its data.” Proscenium Dev was withdrawn unbuilt; the in-progress build the maintainer uses is the alpha, which the ordinary updater brings from every green `main`.

<a id="SERV-110"></a>

**SERV-110 — Withdrawn 2026-09-22.** It read: “A deploy token scoped to Workers on this zone, filed in the login keychain like the signing material (`release-keychain.mjs`), and used only by `wrangler`.” The token also needs R2 on the one bucket the tracks are published to, and is filed in the build host's keychain too. Replaced by SERV-244, which was withdrawn the same day (below), and then by [docs/services-and-feedback.md#SERV-251](services-and-feedback.md#SERV-251).

<a id="SERV-244"></a>

**SERV-244 — Withdrawn 2026-09-22.** It read: “A deploy token scoped to Workers on this zone and to R2 object read and write on the `proscenium-updates` bucket, nothing wider. It is filed in the login keychain and the build host's keychain like the signing material (`release-keychain.mjs`), and used only by `wrangler`.” The maintainer ruled out a new or scoped token: the existing token gains R2. Replaced by [docs/services-and-feedback.md#SERV-251](services-and-feedback.md#SERV-251).

<a id="CICD-21"></a>

**CICD-21 — Withdrawn 2026-09-22.** It read: “The Cloudflare token gains R2 on that bucket, and nothing wider.” The maintainer ruled out a new or scoped token: the existing token gains R2. Replaced by [docs/services-and-feedback.md#SERV-251](services-and-feedback.md#SERV-251).

## Withdrawn 2026-09-22: the guide at the work

The tutorials needed to show the writer where to type and how, to notice by themselves whether an instruction was followed, and to write one play across all lessons ([docs/tutorials.md#TUT-D100](../app/preferences-and-help/tutorials.md#TUT-D100)).

<a id="STOR-169"></a>

**STOR-169 — Withdrawn 2026-09-22.** Replaced by [STOR-176](../app/keeping-work/storage-and-file-format.md#STOR-176) when every lesson came to write one practice play ([TUT-10](../app/preferences-and-help/tutorials.md#TUT-10)). Practice written under it stays readable and is listed in Saved Practice. Original contract:

 Tutorial practice is retained writing under app data, outside the Plays folder. Native code derives its root; callers supply only a validated session ID. Every new attempt reserves an exclusive directory at `tutorials/sessions/<sessionId>/Practice Play/` and receives a new play identity. Symlinks and path escapes are refused. Ordinary editor, manifest, note, recovery and Versions writers operate within that grant. Starting again, demonstrating and skipping ahead preserve earlier attempts. Deleting app data deletes practice; it is not a backup.

<a id="TUT-3"></a>

**TUT-3 — Withdrawn 2026-09-22.** Replaced by [TUT-8](../app/preferences-and-help/tutorials.md#TUT-8): the guide is a card at the control or line the step is about, not a panel of text beside the writing. Original contract:

 The guide stays beside the writing and explains the current action.

## Withdrawn 2026-09-24: Pages imports directly

A `.pages` document needed to import directly ([docs/app/importing/document-import.md#IMPT-D12](../app/importing/document-import.md#IMPT-D12)). Pages' Word export stays, as the route for the documents the reader refuses.

<a id="IMPT-15"></a>

**IMPT-15 — Withdrawn 2026-09-24.** Replaced by [IMPT-91](../app/importing/document-import.md#IMPT-91): the Word export is now the fallback, named where a document is refused, rather than the way in. Original contract:

 Pages exports Word documents directly. Make the path visible when choosing a file and repeat it when a `.pages` file is selected. This is an export route, not native Pages parsing. [Apple's Pages export guide](https://support.apple.com/en-gb/guide/pages/tance1161f26/mac).

<a id="IMPT-19"></a>

**IMPT-19 — Withdrawn 2026-09-24.** Replaced by [IMPT-87](../app/importing/document-import.md#IMPT-87) and [IMPT-88](../app/importing/document-import.md#IMPT-88), the direct route and its fidelity boundary. Original support-matrix row:

 | Pages | File → Export To → Word | Native `.pages` packages are not parsed. |

<a id="EDIT-63"></a>

**EDIT-63 — Withdrawn 2026-09-25.** Replaced by [EDIT-170](../app/writing/editor-ux.md#EDIT-170), what the element bar holds, and [EDIT-171](../app/writing/editor-ux.md#EDIT-171), how it fits a narrow pane. The palette it described was deleted because Tab, `;` and each element's ⌘⌥ chord already reach every element. Original contract:

> **The element bar rests compact.** It shows the element you are in, B/I/U, the two breaks, and the page count in one row; a chevron expands the full element palette, and that choice persists. Every element type is already on Tab, on `;`, and on its ⌘⌥ chord.

## Withdrawn 2026-09-25: no human pass

The maintainer, 2026-09-25: "There's never going to be a human pass. Find your way around it." Each gate that waited on a person using the app is replaced by a machine proof or withdrawn with the claim it supported, and the release record lists each one.

<a id="A11Y-1"></a>

**A11Y-1 — Withdrawn 2026-09-25.** It read: “Full keyboard use, VoiceOver, Voice Control, Increase Contrast, Reduce Motion and Reduce Transparency are requirements of this system, not a pass made over it.” VoiceOver and Voice Control were to be proven by a person using them. Replaced by [A11Y-18](../app/preferences-and-help/accessibility.md#A11Y-18), which holds the accessibility tree they read, by machine.

<a id="A11Y-14"></a>

**A11Y-14 — Withdrawn 2026-09-25.** It read: “`bun run smoke` runs axe-core against WCAG 2.2 A and AA on every surface it opens, in both schemes, and fails on a serious or critical finding; best-practice advice is printed and does not fail. It also presses the keys the rules above promise. Neither replaces a pass with VoiceOver on the real WKWebView: smoke is Chromium, and WebKit's accessibility tree is its own.” The VoiceOver pass it deferred to will not run. Replaced by [A11Y-15](#A11Y-15) (smoke in Chromium and WebKit, with the tree held), [A11Y-16](../app/preferences-and-help/accessibility.md#A11Y-16) (WebKit's own tree in the real app) and [A11Y-17](../app/preferences-and-help/accessibility.md#A11Y-17) (what may be claimed).

<a id="REL-1"></a>

**REL-1 — Withdrawn 2026-09-25.** It read: “The release contract: one universal Proscenium that launches correctly on every Mac from Sonoma up, Apple silicon and Intel alike; proven on those Macs by CI rather than by inference; signed, notarized and self-updating.” No machine this project uses can launch it on Sonoma or on Intel hardware. Replaced by [REL-122](#REL-122), itself withdrawn on 2026-09-26, which says what is proven and what is not.

<a id="CICD-37"></a>

**CICD-37 — Withdrawn 2026-09-25.** It read: “Plan B, only if A cannot be made trustworthy, and only after asking [the maintainer], because of the disk. A macOS virtual machine on the Mini (tart), never locked, started by the job and stopped after it. It would also give the Sonoma floor a real native run.” Its last sentence is false on the Mini: an M4 Pro cannot boot a macOS older than Sequoia 15.1 as a guest. Replaced by the same plan B without that sentence: a virtual machine only if the locked-screen self-test cannot be made trustworthy, and never a Sonoma run.

<a id="CICD-38"></a>

**CICD-38 — Withdrawn 2026-09-25.** It read: “The Intel slice runs under Rosetta on the Mini, already installed there (verified 2026-09-22), or inside the plan B machine. A real launch on [the maintainer's] Intel Mac still happens before a release (docs/engineering/release-engineering.md#SHIP-D109): Rosetta is not an Intel Mac.” The real-Mac launch was a person's. Replaced by the Rosetta run, launch to export, as the Intel proof, with its limit stated: a fault only Intel hardware shows is not covered.

<a id="CICD-39"></a>

**CICD-39 — Withdrawn 2026-09-25.** It read: “The Sonoma floor. `check:webkit-floor` proves the frontend on every run. A native launch on Sonoma needs plan B's machine or one of [the maintainer's] other Macs running Sonoma, in the pass before release. Until one of those exists, the native half of docs/engineering/release-engineering.md#REL-1 for Sonoma is not proven by CI, and the release record says so.” Neither machine is coming: plan B cannot host Sonoma on the Mini, and no other Mac is used. Replaced by the static proof alone: `check:webkit-floor` on every run, a native half that is stated as unproven, and no release waiting on it.

<a id="SERV-129"></a>

**SERV-129 — Withdrawn 2026-09-25.** It read: “Launch day. The 0.9.x copy on the second account updates to 1.0.0 through `updates.proscenium.ink`. With that host blocked, it updates through GitHub.” A person drove the second account. Replaced by [SERV-260](#SERV-260), itself withdrawn on 2026-09-26.

<a id="SHIP-D7-second-account"></a>

**The release procedure's second-account iCloud check — withdrawn 2026-09-25** ([release-engineering.md#SHIP-D7](release-engineering.md#SHIP-D7)). It read, for the maintainer: on a second macOS account signed into iCloud, open the DMG from `/Users/Shared`, drag Proscenium into that account's own Applications folder, open it, and check that it launches with no warning, that the Welcome screen offers “iCloud Drive”, and that Finder shows iCloud Drive › Proscenium; then tell the agent. Replaced by file checks with no window touched: the entitlements, the public container in the Info.plist, and the resolved, synced container on a Mac where the signed alpha runs.

<a id="SHIP-D104-step-8"></a>

**Launch day, steps 5 and 8 — withdrawn 2026-09-25** ([release-engineering.md#SHIP-D104](release-engineering.md#SHIP-D104)). Step 5 read: “Agent: make sure a signed 0.9.x from before launch is installed on the second account from setup step 7. Step 8 needs it.” Step 8 read: “[The maintainer], on the second account: open the 0.9.x copy, open a play, type a line, then Settings › Updates → Check Now → Restart to Update. It comes back as 1.0.0. The line you typed is in the play. This is the first update through the real address; do it before telling anyone about the release.” Replaced by the Stable update proof ([release-engineering.md#SHIP-D104](release-engineering.md#SHIP-D104), step 8): a workflow on the build host that updates a copy of the previous release through the real address and reads back the line it typed.

<a id="SHIP-D109-step-7"></a>

**Every release, step 7 — withdrawn 2026-09-25** ([release-engineering.md#SHIP-D109](release-engineering.md#SHIP-D109)). It read: “[The maintainer], for 1.0.0 and for any release that changes signing, entitlements or the updater: the second-account check from setup step 7.” Replaced by setup step 7's file checks and the Stable update proof.

## Withdrawn 2026-09-25: alpha behind a key

The maintainer made the alpha track his own: "I want to limit who can access alpha, and then have stable and beta as options."

<a id="SET-31"></a>

**SET-31 — Withdrawn 2026-09-25.** Replaced by [SET-37](../app/preferences-and-help/settings.md#SET-37), the tracks a writer is offered, [SET-38](../app/preferences-and-help/settings.md#SET-38), the key, and [SET-39](../app/preferences-and-help/settings.md#SET-39), alpha without one. Original contract:

> **Updates › Update track** — Stable (the default), Beta or Alpha, each with one plain sentence saying what arrives on it. A note says, only while it is true, that moving to a slower track waits for that track to pass the version already installed, because Proscenium never installs an older one. The setting is `updateTrack` in `settings.json`; what each track is and what a change of track does is [the CI/CD plan's Tracks].

## Withdrawn 2026-09-26: the update proof, from 1.0.0 on

The update proof could not start from a copy that was already built. A release build takes no input but a person's, and the route that would have driven one was not taken. So the proof builds the version updated from out of its own tag, and it can prove only from a version that carries it, 1.0.0 and later. Each requirement below counted the launch-day update, 0.9.x to 1.0.0, as proven.

<a id="CICD-58"></a>

**CICD-58 — Withdrawn 2026-09-26.** It read: “**"Stable update proof": the update a writer's copy makes, made by the build host.** A `workflow_dispatch` workflow on the Mini's runner, behind the lock and inside the self-test's bench, takes a from-version and a to-version. It puts a copy of the from-version in a scratch location under a scratch HOME whose `settings.json` turns reports off, so the launch is not counted. It opens a scratch play, types a line through the harness, and presses Check Now and then Restart to Update against the real `updates.proscenium.ink`. It passes only when the copy comes back as the to-version, notarized and running, with the line in the play. It runs against stable on launch day, and against the alpha track before then. It replaces the second-account update check of docs/engineering/release-engineering.md#SHIP-D104 and docs/engineering/release-engineering.md#SHIP-D109.” Replaced by the same workflow, which builds the version updated from out of its own tag and so proves only from 1.0.0 on, and not on alpha, whose one key stays on the maintainer's Mac.

<a id="SERV-260"></a>

**SERV-260 — Withdrawn 2026-09-26.** It read: “**Launch day.** The Stable update proof ([release-engineering.md#SHIP-D104](release-engineering.md#SHIP-D104), step 8) updates a copy of the last 0.9.x to 1.0.0 through `updates.proscenium.ink`. The updater's way to GitHub with that host unreachable is proven by its native tests and the rehearsal that ran it headless. It replaces SERV-129 (docs/engineering/withdrawn-requirements.md#SERV-129), which a person ran on a second macOS account.” Replaced by [SERV-264](services-and-feedback.md#SERV-264).

<a id="REL-122"></a>

**REL-122 — Withdrawn 2026-09-26.** It read: “**The release contract:** one universal Proscenium, meant to launch correctly on every Mac from Sonoma up, Apple silicon and Intel alike; signed, notarized and self-updating. What is proven, and by what, is the machine's alone, and no release waits on a person: the frontend against the floor's Safari on every run (`check:webkit-floor`); the native app on the build host's macOS on Apple silicon, and its Intel slice under Rosetta, launch to export; the update itself on the build host, by the Stable update proof (launch day, step 8). A native launch on Sonoma and a launch on Intel hardware are not proven, because no machine this project uses can give either, and the release record says so. This replaces REL-1 (docs/engineering/withdrawn-requirements.md#REL-1), whose "proven on those Macs by CI" no machine this project uses can give for Sonoma or Intel hardware.” Replaced by [REL-123](release-engineering.md#REL-123).

## Withdrawn 2026-09-26: one queue on main

The private pipeline ran every push of every branch, then the same commit again on `main`, on one runner: every landing was tested twice, a documents-only commit took the whole run and made an alpha, and a push waited a median of 80 minutes for its result. The maintainer approved one queue on `main` in its place, with what each run tests following from what changed, and Intel proven only on the stable tag.

<a id="CICD-9"></a>

**CICD-9 — Withdrawn 2026-09-26.** It read: “**Three tracks.** Stable: tags `vX.Y.Z`. Beta: tags `vX.Y.Z-beta.N`. Alpha: every commit on backstage `main` whose gates and native self-test passed. [The maintainer's] own, behind a key.” An alpha now comes from the tip each green run tested, when its batch held app, Rust or harness files, and alpha and beta are built for Apple silicon only. Replaced by the private contract's CICD-69.

<a id="CICD-24"></a>

**CICD-24 — Withdrawn 2026-09-26.** It read: “**Every push and pull request to backstage runs the gates on the build host.** That is the list in AGENTS.md, installed from the lockfiles, followed by the native self-test and its negative control. A red result anywhere stops that commit. CI is the authority on `main`: a branch is fast-forwarded into `main` only once its run is green.” No branch starts a run now. Replaced by the private contract's CICD-66 (one queue on `main`, testing the tip), CICD-70 (what a run tests) and CICD-73 (landing is a push after the fast gates).

<a id="CICD-25"></a>

**CICD-25 — Withdrawn 2026-09-26.** It read: “**On `main`, when all of it is green, the alpha.** The build host builds the universal app, signs it with the Developer ID from its own keychain, has Apple notarize it, and staples the app and its DMG. It makes the update archive, signs it with the updater key, and publishes it to the alpha track. One job, one commit, no one asked.” The alpha is a step of the batch's own run, built for Apple silicon from the tip it tested. Replaced by the private contract's CICD-68.

<a id="CICD-47"></a>

**CICD-47 — Withdrawn 2026-09-26.** It read: “**The gates are green on `main` in the pipeline on the build host,** and a pull request shows them.” No pull request runs the private pipeline now. Replaced by the private contract's CICD-76: the queue's invariant, proven by run before it is recorded done.

<a id="A11Y-15"></a>

**A11Y-15 — Withdrawn 2026-09-26.** It read: “**Smoke, in two engines.** `bun run smoke` runs every check in Chromium and in Playwright's WebKit, in both schemes. On every surface it opens it runs axe-core against WCAG 2.2 A and AA, failing on a serious or critical finding (best-practice advice is printed and does not fail); it presses the keys the rules above promise. In Chromium, in both schemes, it takes Playwright's ARIA snapshot of every surface (`locator.ariaSnapshot()`) and holds it against the checked-in `scripts/aria/<surface>.yml`: roles, names, states and the live regions, with the page's own words and other timing left out. In both engines, dedicated checks hold the script as a named text box whose words are what was just typed, a live region whose words in the tree are what `src/ui/announce.ts` just said, and the order Tab takes through a sheet, each engine's own file where they differ. Limits: the snapshot is Playwright's own reading of the ARIA and HTML-AAM rules, which reads the same in both engines, so it is held once and is not either engine's platform tree; it gives an editable element no value; and Playwright's WebKit is a WebKit, not Apple's WKWebView and not the floor's Safari.” It ran every check again in a whole second pass in the dark scheme, which cost as long as the first. Running only the auditing checks there changed the page under them, since the checks stand on each other's state. Replaced by [A11Y-19](../app/preferences-and-help/accessibility.md#A11Y-19): one pass per engine, each audited surface switched to dark and read again in place.

<a id="MINI-3"></a>

**MINI-3 — Withdrawn 2026-09-26.** It read: “**The gates run on the Mini.** Every command in AGENTS.md's list is green there before a merge. That includes the native self-test and its negative control, and the Intel slice under Rosetta.” Nothing is tested before a merge now: every push to `main` is tested there, by the plan for the files it changed, and the Intel slice under Rosetta on a stable tag. Replaced by the private contract's MINI-14.

<a id="CICD-55"></a>

**CICD-55 — Withdrawn 2026-09-26.** It read: “**The Intel slice's proof is its run under Rosetta on the Mini, launch to export.** The self-test's x86_64 run launches the universal self-test app translated, runs every check, and exports a PDF through the Export sheet that the Intel slice's own writer puts on disk and the check reads back. The run keeps that PDF with its evidence. Rosetta is not an Intel Mac: a fault only Intel hardware shows is not covered, no real Intel Mac is used, and the release record says so. Replaces CICD-38.” The same proof now runs once, on the stable tag, since no Intel Mac runs anything below stable. Replaced by the private contract's CICD-67 and docs/engineering/release-engineering.md#REL-124.

## Withdrawn 2026-09-25: importing into an open play

The maintainer, 2026-09-25: "import off of the plays page to make a new play, import within a play to make a binder or a new script or whatever. So two functions." Import on the Plays screen still makes a play; inside a play it adds a script or a binder document to that play ([docs/app/importing/document-import.md#IMPT-D13](../app/importing/document-import.md#IMPT-D13)).

<a id="IMPT-1"></a>

**IMPT-1 — Withdrawn 2026-09-25.** Replaced by [IMPT-93](../app/importing/document-import.md#IMPT-93). Original contract:

 Import reads local source files, presents a correctable interpretation, and creates a new play only on confirmation.

<a id="IMPT-6"></a>

**IMPT-6 — Withdrawn 2026-09-25.** Replaced by [IMPT-94](../app/importing/document-import.md#IMPT-94). Original contract:

 Nothing is written until **Create New Play**.

<a id="IMPT-7"></a>

**IMPT-7 — Withdrawn 2026-09-25.** Replaced by [IMPT-101](../app/importing/document-import.md#IMPT-101). Original contract:

 The import creates a separate play. It does not append to or replace an open script, and never overwrites an existing file.

<a id="IMPT-37"></a>

**IMPT-37 — Withdrawn 2026-09-25.** Replaced by [IMPT-96](../app/importing/document-import.md#IMPT-96). Original contract:

 The destination is the current Plays folder, displayed in review. Choosing the folder remains the existing onboarding/Settings action. Import does not quietly switch it. A Finder request waits until a Plays folder exists.

<a id="IMPT-39"></a>

**IMPT-39 — Withdrawn 2026-09-25.** Replaced by [IMPT-102](../app/importing/document-import.md#IMPT-102). Original contract:

 Heading: **Import a Draft**. Subtitle: **Review your draft before creating a play.**

<a id="IMPT-50"></a>

**IMPT-50 — Withdrawn 2026-09-25.** Replaced by [IMPT-97](../app/importing/document-import.md#IMPT-97). Original contract:

 Editable **New play name**; visible Plays folder; **Choose Different Files…**.

<a id="IMPT-55"></a>

**IMPT-55 — Withdrawn 2026-09-25.** Replaced by [IMPT-99](../app/importing/document-import.md#IMPT-99). Original contract:

 Fixed footer: the create/copy consequence, Cancel, optional Skip This File, and **Create New Play**.

## Withdrawn 2026-09-27: admission and halts with no deploy

The update service now reads which releases it admits, and which versions it has halted, from a list a release writes to its R2 bucket, so a release is admitted and a bad one stopped within a minute and with no deploy. Reading a list it cannot rely on is the one thing the Worker has to say of its own, and a message may now carry the build version it came from.

<a id="SERV-41"></a>

**SERV-41 — Withdrawn 2026-09-27.** It read: “Workers Logs stays off, and the Worker writes no log line of its own.” The Worker now says, in one kind of line and nothing of any request, that its admission list could not be read or is not one. Replaced by [SERV-275](services-and-feedback.md#SERV-275).

<a id="SERV-34"></a>

**SERV-34 — Withdrawn 2026-09-27.** It read: “The Worker checks the sizes, a well-formed email if there is one, and that no other field is present.” A message may also carry the whole build version it came from, which the Worker checks and keeps. Replaced by [SERV-276](services-and-feedback.md#SERV-276) and [SERV-273](services-and-feedback.md#SERV-273).

## Withdrawn 2026-10-07: a comment is about the words it was made on

A comment made on a selection highlighted the whole sentence before it, because a Fountain note stands at a point and nothing recorded where the selection began. The script now fences the stretch with two marker notes, which another editor shows as two short notes; that cost was the reason ranges were out of scope, and it is accepted.

<a id="COMM-19"></a>

**COMM-19 — Withdrawn 2026-10-07.** Replaced by [COMM-59](../app/writing/comments.md#COMM-59). Original contract:

> **The anchor highlight.** An inline decoration over the phrase the comment follows (`model.ts anchorSpan`: back to the last clause ending, inside that text run, capped at 64 characters). It sets a *background colour and nothing else* — no padding, no border, no metrics — so it cannot move a wrap. Clicking it reads that comment; clicking the card darkens it. This is presentation, not a stored range: the scope limits still hold.

<a id="COMM-35"></a>

**COMM-35 — Withdrawn 2026-10-07.** Replaced by [COMM-60](../app/writing/comments.md#COMM-60). Original contract:

> **Comment on the selection**: **⌘⌥M** and a `+ Comment` button in the element bar. The note lands immediately after the selection and its card opens in the margin for typing (⌘⏎ saves, Esc cancels and takes the empty note with it). Honesty about anchoring: a Fountain note anchors at a *point*, so "comment on this phrase" means "the comment sits immediately after the phrase" — a selection is a placement gesture, not a persisted range, and what the highlight then paints is derived from the text, not from what was selected. The note is born with placeholder text because an empty inline node cannot hold the DOM caret (breaks.ts); the first save replaces it, and a save with nothing in it deletes the note.

<a id="COMM-39"></a>

**COMM-39 — Withdrawn 2026-10-07.** Replaced by [COMM-61](../app/writing/comments.md#COMM-61) and the requirements beside it. Original contract, under Scope limits:

> **Range highlights.** Not expressible in Fountain without inventing markers other tools would print or display. Point anchors only — the margin's highlight is *derived* from the phrase before the note on every render, and a different tool, a hand edit, or a re-parse changes what it paints without changing a byte. Nothing stores a range.

## Withdrawn 2026-10-06: a comment can be answered, and a name is any script's

A script traded with a reader has two voices in its margin, and the second needs answering where it spoke. A reply is the adjacent comment the scope limit already named, now read as one conversation; and a name is no longer held to ASCII, which read a comment signed “Zoë” as nobody's.

<a id="COMM-37"></a>

**COMM-37 — Withdrawn 2026-10-06.** Replaced by [COMM-50](../app/writing/comments.md#COMM-50) and the requirements beside it. Original contract, under Scope limits:

> **Threads / replies.** A reply in the margin is an adjacent comment. Revisit only with real multi-human collaboration, which is itself out of scope.

<a id="COMM-12"></a>

**COMM-12 — Withdrawn 2026-10-06.** Replaced by [COMM-51](../app/writing/comments.md#COMM-51). Original contract:

> **Attribution is a leading `Name:` token, display-parsed only.** `[[Robin: is this earned?]]` · `[[Sam: repeats the sc. 3 argument]]`. Pattern: `^\s*([A-Za-z][A-Za-z0-9 .'-]{0,23}):\s`. The panel and margin bubble render the token as a chip; the source of truth remains the note text, verbatim, and a note with no token is simply unattributed. Never stored anywhere else, never required.

## Withdrawn 2026-10-19: a card holds what a writer uses on one

A writer looking at the board asked what a scene's status and label were for, found the status's choices in Settings, and could not change the color the rail drew beside every scene. The card now holds the heading, the summary, the notes and a color chosen where it shows, and the board runs across or down.

<a id="WORK-24"></a>

**WORK-24 — Withdrawn 2026-10-19.** Replaced by [WORK-85](../app/organizing/workspace-model.md#WORK-85). Original contract:

> Each card shows: the scene heading (or act/scene label), the **synopsis** (the Fountain `=` line — editable on the card, writes back to the script), and the card chips — **color**, **status** (`idea · outline · draft · revised · locked`), and **label**. Heading and synopsis come from the script and are recomputed on every reconcile, never stored; color/status/label come from the play file (`scripts[<binder id>].scenes[].card`, canonical there). This is the one-home-per-datum rule from docs/app/keeping-work/storage-and-file-format.md#STOR-D6 made visible.

<a id="WORK-35"></a>

**WORK-35 — Withdrawn 2026-10-19.** Replaced by [WORK-87](../app/organizing/workspace-model.md#WORK-87). Original contract:

> **The table**, below it: the same scenes as rows in a sortable, scannable list — heading · synopsis · status · label · length (estimated pages/lines). Good for a bird's-eye pass: retitle, rewrite synopses, bulk-set status, spot a sagging act. Editing a synopsis or heading writes to the script; editing status/label writes to the sidecar. Reordering rows reorders scenes exactly as the corkboard does.

<a id="WORK-70"></a>

**WORK-70 — Withdrawn 2026-10-19.** Replaced by [WORK-85](../app/organizing/workspace-model.md#WORK-85) and [WORK-87](../app/organizing/workspace-model.md#WORK-87). Original contract:

> Board cards use a drag handle and keyboard-accessible move buttons; notes and labels live under Details. Outline summaries and notes share a text-control treatment. Scene status is a free-form label, with the offered choices edited in Settings → Writing. Existing labels are preserved when that list changes.

<a id="SET-9"></a>

**SET-9 — Withdrawn 2026-10-19.** Replaced by [SET-42](../app/preferences-and-help/settings.md#SET-42). Original contract:

> **Writing** — the scene navigation strip (formerly Page map); spell check on or off (the same setting the document menu toggles); dictionary words with Add Word and Forget; editable scene status labels.

## Withdrawn 2026-12-03: a format chooses its face

A writer who must send her plays in Times New Roman could set them only in Courier Prime, because the one paginator assumed a monospace grid. The paginator now measures the faces the app carries, and a format chooses one of them ([FMT-189](../app/formatting/formats-and-layout.md#FMT-189)).

<a id="FMT-68"></a>

**FMT-68 — Withdrawn 2026-12-03.** Replaced by [FMT-196](../app/formatting/formats-and-layout.md#FMT-196). Original contract:

> **Type:** Courier Prime only — the engine assumes a monospace grid, and non-monospace formats stay parked until a measured-font design exists; size in points; line height.

<a id="FMT-74"></a>

**FMT-74 — Withdrawn 2026-12-04.** Replaced by [FMT-205](../app/formatting/formats-and-layout.md#FMT-205). Original contract:

> Sample text is a built-in **format sampler**: a short play that exercises every element, a dialogue split across a page, dual dialogue, act and scene headings, and a title page. A **Preview with This Play** switch uses the open script instead.

<a id="FMT-143"></a>

**FMT-143 — Withdrawn 2026-12-04.** Replaced by [FMT-207](../app/formatting/formats-and-layout.md#FMT-207), with [FMT-208](../app/formatting/formats-and-layout.md#FMT-208): File › Export Anonymous Copy… opens the dialog with the box ticked, and the box stands first among the dialog's options. Original contract:

> Export PDF and Print offer **Anonymous copy**. It is off whenever the dialog opens and is never saved with the play. When it is on, the title page leaves out the byline, authors and contact details, `{author}` prints nothing in a header or footer, and the file's properties name no author. A title page written as prose cannot be taken apart safely, so the copy prints the title alone in its place. The title, draft date, cast, opening notes and production notes remain. The preview shows the copy, and the suggested file name ends `(anonymous)`.

<a id="FMT-115"></a>

**FMT-115 — Withdrawn 2026-12-03.** Replaced by [FMT-190](#FMT-190), itself replaced by [FMT-201](../app/formatting/formats-and-layout.md#FMT-201). Original contract:

> `type.family` must start with `Courier Prime`, the bundled face used by both the editor and PDF. Optional fallbacks are `Courier New`, `Courier`, and `monospace`; other faces are rejected until their metrics and PDF embedding are supported. Names may be quoted. Tracking contributes to the shared character advance, wrapping, alignment, preview, and PDF text placement.

<a id="FMT-190"></a>

**FMT-190 — Withdrawn 2026-12-03.** Replaced by [FMT-201](../app/formatting/formats-and-layout.md#FMT-201): a family may name a font installed on the computer before its carried face, which stands in for it where the font is not set ([FMT-203](../app/formatting/formats-and-layout.md#FMT-203)). Original contract:

> `type.family` names a carried face ([FMT-189](../app/formatting/formats-and-layout.md#FMT-189)) first. After it, it may name that face's fallbacks, as [Carried faces](../app/formatting/formats-and-layout.md#FMT-D112) lists them, and nothing else. Names may be quoted. A family that starts with any other name is refused, and the refusal names the carried faces. Tracking ([FMT-123](../app/formatting/formats-and-layout.md#FMT-123)) adds to every character's width in wrapping, alignment, the preview and the PDF, whatever the face.

<a id="EDIT-16"></a>

**EDIT-16 — Withdrawn 2026-12-03.** Replaced by [EDIT-222](../app/writing/editor-ux.md#EDIT-222). Original contract:

> **Page styling** uses a Courier face on a page-width frame at the correct margins, so line breaks and the look match print closely.

## Withdrawn 2026-12-05: Import a Draft, one action

The maintainer, 2026-12-05, on the opening screen of Import a Draft: it read as another odd modal, to be fixed up and made cleaner. A dashed box, a list of formats in small grey type, a note on bringing several drafts, a section headed with a question and a footer line stood around one button. The screen now has one action in one field, the formats and the several-drafts rule in one line under it, and another app's steps as a line and its help ([docs/app/importing/document-import.md#IMPT-114](../app/importing/document-import.md#IMPT-114)).

<a id="IMPT-40"></a>

**IMPT-40 — Withdrawn 2026-12-05.** Replaced by [IMPT-114](../app/importing/document-import.md#IMPT-114). Original contract:

> The leading area says “Choose a draft to bring in,” offers **Choose Files…** and accepts drops. Under it, list the direct formats in everyday language and explain multiple selection: one file becomes one play, reviewed in sequence.

<a id="IMPT-41"></a>

**IMPT-41 — Withdrawn 2026-12-05.** Replaced by [IMPT-115](../app/importing/document-import.md#IMPT-115). Original contract:

> Below, **Coming from another app?** has a Source App popup, the recommended export, and instructions for that app alone. Pages is initially shown. Choosing an app changes the help, never how a file is parsed. The writer never has to select an app before selecting a readable file. The opening sheet is 720px wide; the paragraph review expands to 1060px, both constrained by the window. Body copy uses the shared 13px UI scale. The drop area uses a neutral field surface.

<a id="WORK-53"></a>

**WORK-53 — Withdrawn 2026-12-05.** Replaced by [WORK-102](../app/organizing/workspace-model.md#WORK-102): a note keeps underline as `<u>`. Original contract:

> **The bar offers only what round-trips.** No underline and no strikethrough: Markdown has no underline at all, and `~~strike~~` is not in the dialect doc.ts writes, so either would apply, look applied, and vanish on the next save. Both extensions are switched off in the editor so their keyboard shortcuts and input rules cannot smuggle them back in.

## Withdrawn 2026-12-05: one export screen for every file

File carried six exports, and a .fountain went out with no window to show what was in it. One export screen now offers every file type, and File and the script-name menu open it on the files a writer makes most ([FMT-221](../app/formatting/formats-and-layout.md#FMT-221)).

<a id="FMT-62"></a>

**FMT-62 — Withdrawn 2026-12-05.** Replaced by [FMT-226](../app/formatting/formats-and-layout.md#FMT-226): the export screen no longer asks for a language; a PDF is in the play's, set in Play Language…. Original contract:

> The Export PDF sheet accepts a BCP 47 language code (for example `en-US`, `fr`, or `zh-Hant`). Export saves it for the play before writing the PDF. Cancel does not change it, and a refused save leaves the dialog open. Existing plays default to `en-US`. Document menu > Play Language offers the same setting and selects American or British script spelling. Other languages have no bundled checker. Script and document surfaces inherit the play's language for screen readers. See [script-formats.md](../app/formatting/formats-and-layout.md). The structure and parent-tree links are tested against generated bytes; assistive-reader verification remains a separate check. No PDF/UA conformance is claimed.

<a id="FMT-145"></a>

**FMT-145 — Withdrawn 2026-12-05.** Replaced by [FMT-224](../app/formatting/formats-and-layout.md#FMT-224): there is no **Export .odt…** item; an .odt is chosen on the export screen. Original contract:

> File menu › **Export .docx…** and **Export .odt…**, and the same items in the document menu, open the export dialog with that file type chosen. The dialog's **File type** choice (PDF, .docx, .odt, .rtf) switches between them; an .rtf is chosen there, with no menu item of its own. The dialog's title and export button name the type, and a hint beside the buttons says that a word processor sets its own page breaks. Part, Pages, Include, Anonymous copy and Language apply to every type, and the language is saved for the play before the file is written, as for a PDF ([FMT-62](#FMT-62)). Print always prints the PDF. The suggested name follows the PDF's rule with the type's extension. The file goes where the writer chooses in the save panel, through the same atomic write as a PDF; nothing is written until they choose.

<a id="FMT-171"></a>

**FMT-171 — Withdrawn 2026-12-05.** Replaced by [FMT-225](../app/formatting/formats-and-layout.md#FMT-225): a .fountain is chosen on the export screen, which shows the file's text before it is saved, and there is no **Export Fountain…** item. Its second paragraph, on what the file holds, continues unchanged under FMT-225. Original contract:

> **A script leaves its folder whole, as one Fountain file.** File menu › **Export Fountain…**, and the same item in the document menu after **Export .odt…**, save the open script as one `.fountain` file with its pages before the script in it, for any Fountain app: pages kept as files in a Front Matter folder ([FMT-169](../app/formatting/formats-and-layout.md#FMT-169)) are the play's, and a script that went out without them would not be the play. There is no dialog. The file goes where the writer chooses in the save panel (on an iPad, the share sheet: [docs/engineering/cross-platform.md#PLAT-36](cross-platform.md#PLAT-36)), named for the script, through the same atomic write as a PDF ([FMT-145](#FMT-145)); nothing is written until they choose.

## Withdrawn 2026-12-05: Version History

The script-name menu carried **Play Version…** and **Versions…** three rows apart, and a writer took them for one thing. The draft's label is now **Draft Label…**, and the saved history **Version History**.

<a id="STOR-15"></a>

**STOR-15 — Withdrawn 2026-12-05.** Replaced by [STOR-214](../app/keeping-work/storage-and-file-format.md#STOR-214): the writer's word for the saved history is **Version History**, opened with **Version History…**, so it no longer reads like the play's draft label, once **Play Version…**. Original row of the vocabulary table:

> | history ring, snapshot | **Versions** (a version) |

## Withdrawn 2026-12-06: the running time in the Scene tab

The Scene tab's running time stood above the scene's summary and notes, gave the play's figure beside the scene's, and opened its account in place, where it stayed until it was closed. A writer took the two figures as noise while writing and had to close an account they had not meant to leave open. The tab now gives the scene's figure in one row under the scene's own fields, the play's is the status bar's, and the account is a sheet ([docs/app/organizing/workspace-model.md#WORK-110](../app/organizing/workspace-model.md#WORK-110)).

<a id="WORK-104"></a>

**WORK-104 — Withdrawn 2026-12-06.** Replaced by [WORK-110](../app/organizing/workspace-model.md#WORK-110). Original contract:

> **The running time is said where a writer checks length.** In the inspector's Scene tab a Running Time group, under the heading, gives This Scene and The Play, or The Play alone for a play that is one scene ([WORK-93](../app/organizing/workspace-model.md#WORK-93)), each heard by a screen reader in words, "about 6 to 9 minutes". With the caret above every scene, The Play stands under No Scene Here. Below them, How It's Worked Out opens an account of the play's figure: that it comes from the words and not the pages, so every format gives the same time; a row for each part it counted, with how many and how long (speech in words, the gaps between speeches, songs, stage directions, pauses, times the script states, scene changes; a part with none has no row); and a line giving the pace and saying to read the play aloud with a timer before sending it. The account stays open or closed as the caret moves between scenes. The status bar gives the play's figure, "About 6–9 min", beside the save state; pressing it brings the script to the front if a sheet is there, opens the inspector on the Scene tab with the account open, and puts the keyboard on How It's Worked Out; a screen reader hears "Running time: about 6 to 9 minutes". Export's summary gives it beside the whole script's pages, "The whole script — 8 pages, about 6–9 min", and not for a part's sides or a range of pages. Every other length stays in pages: the board, the outline, Go to Scene, the element bar and the page map, which once gave a minute for each page and stopped, since a page is not a minute. With Settings › Writing › Show Running Time off ([docs/app/preferences-and-help/settings.md#SET-47](../app/preferences-and-help/settings.md#SET-47)), none of these says it.

## Withdrawn 2026-12-06: a length a direction names, in the running time

A direction that named a length counted as that length in place of the time it took to read it. A turn of phrase read as one ("she waits a second" made a whole direction last a second), and the account's row for it, Timed in the Script, told a writer nothing they could check. Every direction is now timed by how long it takes to read.

<a id="WORK-103"></a>

**WORK-103 — Withdrawn 2026-12-06.** Replaced by [WORK-111](../app/organizing/workspace-model.md#WORK-111). Original contract:

> **A play's running time is worked out from its words, never its pages.** A page is not a minute: the same speech takes more lines with the name above it than beside it, so the same script is 8 pages in one format and 6 in another. The estimate reads the script itself, on this computer, the same way every time, and changing the format changes the pages and never the time. It counts the words of every speech at 150 a minute; 0.3 s between one speech and the next; each stage direction for as long as it takes to read aloud at that pace, at least a second and at most fifteen; a beat, a pause and a long pause or silence, in a direction or a parenthetical, at 1, 2 and 4 s; sung lines at 100 words a minute; and 10 s for each change of scene, a scene line or a transition (a blackout) with something played after it, so a last blackout is none. A direction that says how long it takes ("The dance lasts two minutes.", "Thirty seconds of silence.") counts as that long, and story time ("ten minutes later", "an hour ago") does not. Two speeches side by side are spoken at once, so only the longer counts. Cues, parentheticals other than a pause, notes, the boneyard, summaries and headings take no time, and nothing counts an intermission. The result is always a range, a brisk run to a measured one: speech at 165 to 135 words a minute, gaps 0.2 to 0.4 s, directions and pauses three quarters to five quarters of their time, changes 5 to 15 s. It is written "about 6–9 min", "about 3 min" when both ends round to one minute, "under a minute" when the measured end is under 45 s, and in hours and minutes, to five minutes, from half an hour ("about 1 hr 35 min – 1 hr 50 min"). A script with no words has no running time. Like the page map, it is derived and never stored.
