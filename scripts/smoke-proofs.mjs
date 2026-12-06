// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A new or changed check is proven before it reaches an alpha: a check that
 * passes once and fails one run in thirty would otherwise make its way to
 * every run.
 *
 * `node scripts/smoke.mjs --prove <check>…` runs each check named 60 times in
 * each engine, some of the runs with the host loaded and some with the clock a
 * day and a year ahead, and writes what it proved here, in
 * `scripts/smoke-proofs.json`: the check's source by hash, the hash of each
 * snapshot it held, and the counts.
 *
 * The build host's batch on `main` proves them: every check and snapshot of the tip that changed
 * since the baseline and that no proof names at its current text, grouped by
 * act, each act once for every thread's checks in it. `bun run land` reads the
 * same list and says what the batch leaves its run to prove; it refuses only a
 * check whose act runs in the real Windows app alone, which the Mac's run
 * cannot prove, and which is proven on a PC with `--engine webview2`.
 *
 * A check's hash is its name and its `run` function's source, so an edit to
 * the check itself needs a proof; an edit to a helper it calls is a change to
 * scripts/smoke-checks.mjs like any other, which every act's run proves.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";

export const PROOFS = "scripts/smoke-proofs.json";
/** Runs per engine a proof takes. */
export const PROOF_RUNS = 60;
/** Of those, how many run with the host loaded, and with the clock moved. */
export const PROOF_LOADED = 10;
export const PROOF_CLOCKS = [
  { label: "+1 day", ms: 24 * 3600_000, runs: 5 },
  { label: "+1 year", ms: 365 * 24 * 3600_000, runs: 5 },
];

const sha = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A check's hash: its name and its source. */
export function checkHash(check) {
  return sha(`${check.name}\n${check.run.toString()}`);
}

/** A snapshot's hash: its text as the file holds it. */
export const textHash = (text) => sha(text);

/** The proofs file, or an empty one. */
export function readProofs(top) {
  const file = join(top, PROOFS);
  if (!existsSync(file)) return { v: 1, checks: {} };
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The proofs file's text: its checks by name, as smoke and the pipeline both write it. */
export function proofsText(doc) {
  const sorted = Object.fromEntries(
    Object.entries(doc?.checks ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );
  return `${JSON.stringify({ v: 1, checks: sorted }, null, 2)}\n`;
}

/** `doc` with `entries` written over it, check by check: what a run proved, onto `main` as it is now. */
export function withProofs(doc, entries) {
  return { v: 1, checks: { ...(doc?.checks ?? {}), ...entries } };
}

/**
 * Two copies of the proofs file as one, for a rebase that met both sides
 * changing it (scripts/ops/renumber.mjs): every check either names, and for a
 * check both name, the later proof, `theirs` on a tie. Whichever is kept, a
 * proof is of a hash: one that no longer matches its check is no proof, and
 * the batch proves that check again.
 */
export function mergedProofs(ours, theirs) {
  const out = { ...(ours?.checks ?? {}) };
  for (const [name, e] of Object.entries(theirs?.checks ?? {})) {
    const o = out[name];
    if (!o || String(e.provenAt ?? "") >= String(o.provenAt ?? "")) out[name] = e;
  }
  return { v: 1, checks: out };
}

/**
 * Whether a proof entry is whole: every engine its check is proven in run the
 * full count. Smoke's two engines for most; the real Windows app's for a check
 * whose act runs only there (smoke-checks.mjs proofEngines).
 */
export function whole(entry, engines = ["chromium", "webkit"]) {
  return !!entry && engines.every((e) => (entry.runs?.[e] ?? 0) >= PROOF_RUNS);
}

/**
 * What a batch changes that no proof names. Pure. `base` and `head` are the
 * checks before and after (objects with `name` and `run`); `snapshots` maps
 * each changed snapshot's slug to its new text; `proofs` is the file;
 * `enginesOf` names the engines a check is proven in, smoke's two by default.
 * Returns `[{ kind: "check" | "snapshot", name, check? }]`, where a
 * snapshot's `check` is the check a proof last named for it, if any.
 */
export function unproven({ base, head, snapshots, proofs, enginesOf = () => undefined }) {
  const before = new Map(base.map((c) => [c.name, checkHash(c)]));
  const entries = proofs?.checks ?? {};
  const out = [];
  for (const c of head) {
    const hash = checkHash(c);
    if (before.get(c.name) === hash) continue;
    const e = entries[c.name];
    if (!(e && e.hash === hash && whole(e, enginesOf(c.name))))
      out.push({ kind: "check", name: c.name });
  }
  for (const [slug, text] of Object.entries(snapshots)) {
    const h = textHash(text);
    const by = Object.entries(entries).find(
      ([name, e]) => whole(e, enginesOf(name)) && e.snapshots?.[slug] === h,
    );
    if (by) continue;
    const last = Object.entries(entries).find(([, e]) => slug in (e.snapshots ?? {}));
    out.push({ kind: "snapshot", name: slug, check: last?.[0] ?? null });
  }
  return out;
}

/** The engines smoke proves in on the Mac; an act of the real Windows app's alone is proven on a PC. */
export const SMOKE_ENGINES = ["chromium", "webkit"];

/**
 * What a batch's run proves, grouped by act: each act once, for every check
 * in it to prove, whichever landing changed it.
 * Pure. `items` are unproven()'s; `owed` the checks an earlier run of `main`
 * could not prove, proven again until they are;
 * `acts` smoke-checks.mjs's ACTS; `enginesOf(act)` the engines its checks are
 * proven in; `holders(slug)` the checks a smoke run of this tip saw hold a
 * snapshot, for a snapshot no proof has named yet.
 *
 * Returns `{ groups, elsewhere, loose, gone }`: `groups` each `{ act,
 * engines, checks }`, every act once, in ACTS' order, with every check of it
 * to prove, whichever thread changed it; `elsewhere` the same for an act the
 * Mac cannot run (the real Windows app's alone); `loose` the snapshots no
 * check can be named for; `gone` the checks no act holds any more.
 */
export function proofPlan({ items, owed = [], acts, enginesOf, holders = () => [] }) {
  const actOf = new Map(acts.flatMap((a) => a.checks.map((c) => [c, a])));
  const wanted = new Set();
  const loose = [];
  const gone = [];
  for (const i of items) {
    if (i.kind === "check") {
      if (actOf.has(i.name)) wanted.add(i.name);
      else gone.push(i.name);
      continue;
    }
    const by =
      i.check && actOf.has(i.check)
        ? [i.check]
        : (holders(i.name) ?? []).filter((c) => actOf.has(c));
    if (by.length) for (const c of by) wanted.add(c);
    else loose.push(i.name);
  }
  for (const name of owed) {
    if (actOf.has(name)) wanted.add(name);
    else gone.push(name);
  }
  const groups = [];
  const elsewhere = [];
  for (const act of acts) {
    const checks = act.checks.filter((c) => wanted.has(c));
    if (!checks.length) continue;
    const engines = enginesOf(act) ?? SMOKE_ENGINES;
    const mac = engines.every((e) => SMOKE_ENGINES.includes(e));
    (mac ? groups : elsewhere).push({ act: act.name, engines, checks });
  }
  return { groups, elsewhere, loose: [...new Set(loose)], gone: [...new Set(gone)] };
}

/**
 * What a check's proof found.
 * Pure. `failures` are the proof's failed runs of the check, each `{ engine,
 * phase }`, and `phases` each `{ label, runs }`.
 *
 *   proven   no run failed;
 *   broken   in some engine, every run of some phase failed (with the host
 *            loaded, with the clock a year ahead, …): a fault that comes
 *            each time is real, and the batch is red for it, as for any red;
 *   flaky    it failed some runs and passed others: the check is set aside,
 *            owed a proof, with an incident opened at once, and holds no one's
 *            alpha.
 */
export function judgeProof({ failures, phases }) {
  if (!failures.length) return "proven";
  for (const p of phases) {
    const byEngine = new Map();
    for (const f of failures)
      if (f.phase === p.label) byEngine.set(f.engine, (byEngine.get(f.engine) ?? 0) + 1);
    if ([...byEngine.values()].some((n) => n >= p.runs)) return "broken";
  }
  return "flaky";
}

/** The smoke checks a copy of scripts/ holds, loaded from wherever it is. */
async function checksIn(dir) {
  return (await moduleIn(dir)).smokeChecks({ audit: async () => {}, hold: async () => {} });
}

async function moduleIn(dir) {
  return import(`${pathToFileURL(join(dir, "smoke-checks.mjs")).href}?at=${Date.now()}`);
}

/** The engines each check of a copy of scripts/ is proven in, by its act. */
async function enginesIn(dir) {
  const m = await moduleIn(dir);
  return (name) => {
    const act = m.ACTS?.find((a) => a.checks.includes(name));
    return act && m.proofEngines ? m.proofEngines(act) : undefined;
  };
}

/**
 * `upstream`'s checks written into `dir`, with every module of scripts/ they
 * import by a relative path, followed from one to the next: a fixed list of
 * them went stale the day the checks first imported word-samples.mjs, and
 * every batch after it that changed a check was refused (2026-12-04).
 */
function copyChecksAt(git, upstream, dir) {
  const queue = ["smoke-checks.mjs"];
  const seen = new Set();
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    const shown = git(["show", `${upstream}:scripts/${f}`]);
    if (!shown.ok) continue;
    const to = join(dir, f);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, `${shown.out}\n`);
    for (const m of shown.out.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+)["']/g)) {
      const next = posix.normalize(posix.join(posix.dirname(f), m[1]));
      if (!next.startsWith("../")) queue.push(next);
    }
  }
}

/**
 * The batch's unproven checks and snapshots, for `bun run land`: `git` runs
 * git in the worktree `top`, `upstream` is what the batch lands on. Nothing is
 * asked of a batch whose upstream has no proofs file yet: the rule starts on
 * `main` with the commit that brings it.
 */
export async function unprovenInBatch({ git, top, upstream }) {
  const files = git(["diff", "--name-only", "--diff-filter=AM", `${upstream}..HEAD`])
    .out.split("\n")
    .filter(Boolean);
  const checksChanged = files.includes("scripts/smoke-checks.mjs");
  const snapshotFiles = files.filter((f) => /^scripts\/aria\/[^/]+\.yml$/.test(f));
  if (!checksChanged && !snapshotFiles.length) return [];
  if (!git(["cat-file", "-e", `${upstream}:${PROOFS}`]).ok) return [];
  const head = await checksIn(join(top, "scripts"));
  let base = head;
  if (checksChanged) {
    // Inside the checkout, not the system's temporary folder: the checks
    // import packages (pages-sample.mjs, fflate), which resolve only from
    // the checkout's node_modules.
    const dir = mkdtempSync(join(top, "scripts", ".proofs-base-"));
    try {
      copyChecksAt(git, upstream, dir);
      base = existsSync(join(dir, "smoke-checks.mjs")) ? await checksIn(dir) : [];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const snapshots = Object.fromEntries(
    snapshotFiles.map((f) => [
      f.replace(/^scripts\/aria\//, "").replace(/\.yml$/, ""),
      readFileSync(join(top, f), "utf8"),
    ]),
  );
  const enginesOf = await enginesIn(join(top, "scripts"));
  // Each check named with the engines it is proven in, so a landing can tell
  // the Mac's run's to prove from a PC's.
  return unproven({ base, head, snapshots, proofs: readProofs(top), enginesOf }).map((i) =>
    i.kind === "check" ? { ...i, engines: enginesOf(i.name) } : i,
  );
}

/** Whether an unproven item is one only a PC proves: its act runs in the real Windows app alone. */
export const onlyOnPC = (i) =>
  i.kind === "check" && !!i.engines && !i.engines.every((e) => SMOKE_ENGINES.includes(e));

/** How a refusal says what to run. */
export function proveCommand(items) {
  const checks = [
    ...new Set(items.map((i) => (i.kind === "check" ? i.name : i.check)).filter(Boolean)),
  ];
  const loose = items.filter((i) => i.kind === "snapshot" && !i.check).map((i) => i.name);
  return [
    checks.length
      ? `node scripts/smoke.mjs --prove ${checks.map((c) => JSON.stringify(c)).join(" ")}`
      : null,
    loose.length ? `and --prove the checks that audit ${loose.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

// `node scripts/smoke-proofs.mjs unproven <upstream>`: the batch's unproven
// checks and snapshots as JSON, for `bun run land`, which runs it as a child
// so that its own steps stay synchronous.
if (process.argv[1] && process.argv[1].endsWith("smoke-proofs.mjs")) {
  const [command, upstream] = process.argv.slice(2);
  if (command !== "unproven" || !upstream) {
    console.error("usage: node scripts/smoke-proofs.mjs unproven <upstream>");
    process.exit(2);
  }
  const { spawnSync } = await import("node:child_process");
  const top = process.cwd();
  const git = (args) => {
    const r = spawnSync("git", args, { cwd: top, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return { ok: r.status === 0, out: (r.stdout ?? "").replace(/\n$/, ""), err: r.stderr ?? "" };
  };
  try {
    console.log(JSON.stringify(await unprovenInBatch({ git, top, upstream })));
  } catch (e) {
    console.error(`smoke-proofs: ${e.message}`);
    process.exit(1);
  }
}
