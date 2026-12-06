// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scratchGitEnv } from "./scratch-git.mjs";
import { ACTS, ENGINES, actRunsIn, proofEngines } from "./smoke-checks.mjs";
import {
  PROOF_RUNS,
  checkHash,
  judgeProof,
  mergedProofs,
  onlyOnPC,
  proofPlan,
  proofsText,
  proveCommand,
  textHash,
  unproven,
  unprovenInBatch,
  withProofs,
} from "./smoke-proofs.mjs";

const check = (name: string, body: string) => ({
  name,
  // biome-ignore lint/security/noGlobalEval: a check's source is what is hashed
  run: eval(`(async function run(page) { ${body} })`),
});
const proof = (c: { name: string; run: () => unknown }, snapshots = {}, runs = PROOF_RUNS) => ({
  hash: checkHash(c),
  snapshots,
  runs: { chromium: runs, webkit: runs },
});

describe("a check is proven in the engines its act runs in", () => {
  const pc = check("pc", "await page.host.hold('x');");
  const onPC = (name: string) => (name === "pc" ? ["webview2"] : undefined);

  test("a check whose act runs only in the real Windows app is proven there, and smoke's two engines are not asked", () => {
    const there = { hash: checkHash(pc), snapshots: {}, runs: { webview2: PROOF_RUNS } };
    expect(
      unproven({
        base: [],
        head: [pc],
        snapshots: {},
        proofs: { checks: { pc: there } },
        enginesOf: onPC,
      }),
    ).toEqual([]);
    // Without its engines named, the same entry is no proof: smoke's two never ran it.
    expect(
      unproven({ base: [], head: [pc], snapshots: {}, proofs: { checks: { pc: there } } }),
    ).toEqual([{ kind: "check", name: "pc" }]);
    // A proof in smoke's engines is none for a check that runs only on a PC.
    expect(
      unproven({
        base: [],
        head: [pc],
        snapshots: {},
        proofs: { checks: { pc: proof(pc) } },
        enginesOf: onPC,
      }),
    ).toEqual([{ kind: "check", name: "pc" }]);
  });

  test("every act that names its engines names real ones, and says why the others cannot run it", () => {
    for (const act of ACTS) {
      expect(proofEngines(act).length).toBeGreaterThan(0);
      if (!act.engines) continue;
      expect(act.engines.length).toBeGreaterThan(0);
      for (const e of act.engines) expect(ENGINES).toContain(e);
      expect(act.elsewhere).toBeTruthy();
      for (const e of ENGINES) expect(actRunsIn(act, e)).toBe(act.engines.includes(e));
    }
    // The acts that stage a PC's files run in the real Windows app alone.
    const held = ACTS.find((a) => a.name === "files another program holds");
    expect(held?.engines).toEqual(["webview2"]);
    expect(proofEngines(held)).toEqual(["webview2"]);
    expect(proofEngines(ACTS[0])).toEqual(["chromium", "webkit"]);
  });

  test("an act that runs again from a dark launch says why, and runs in the Mac's own WebKit", () => {
    const dark = ACTS.filter((a) => "darkLaunch" in a);
    for (const act of dark) {
      expect(typeof act.darkLaunch).toBe("string");
      expect(act.darkLaunch.length).toBeGreaterThan(20);
      // Only the native self-test can launch the real app dark.
      expect(actRunsIn(act, "native")).toBe(true);
    }
    // The acts whose checks read the scheme the app launched in, or choose the other one.
    expect(dark.map((a) => a.name)).toEqual(["settings", "launch"]);
  });
});

describe("a new or changed check is proven before it lands", () => {
  const a = check("a", "await page.click('x');");
  const a2 = check("a", "await page.click('y');");
  const b = check("b", "await page.click('z');");

  test("an unchanged check needs nothing; a changed or new one needs a whole proof of its text", () => {
    expect(unproven({ base: [a, b], head: [a, b], snapshots: {}, proofs: null })).toEqual([]);
    expect(unproven({ base: [a, b], head: [a2, b], snapshots: {}, proofs: null })).toEqual([
      { kind: "check", name: "a" },
    ]);
    const c = check("c", "await page.click('w');");
    expect(unproven({ base: [a], head: [a, c], snapshots: {}, proofs: null })).toEqual([
      { kind: "check", name: "c" },
    ]);
    // Proven at its current text: nothing asked.
    const proofs = { v: 1, checks: { a: proof(a2) } };
    expect(unproven({ base: [a, b], head: [a2, b], snapshots: {}, proofs })).toEqual([]);
    // A proof of the old text, or a short one, is no proof.
    expect(
      unproven({ base: [a, b], head: [a2, b], snapshots: {}, proofs: { checks: { a: proof(a) } } }),
    ).toHaveLength(1);
    expect(
      unproven({
        base: [a, b],
        head: [a2, b],
        snapshots: {},
        proofs: { checks: { a: proof(a2, {}, PROOF_RUNS - 1) } },
      }),
    ).toHaveLength(1);
  });

  test("a changed snapshot needs a proof that held its new text, and names the check that last held it", () => {
    const proofs = { v: 1, checks: { b: proof(b, { "undo-toast": textHash("old") }) } };
    expect(
      unproven({ base: [a, b], head: [a, b], snapshots: { "undo-toast": "new" }, proofs }),
    ).toEqual([{ kind: "snapshot", name: "undo-toast", check: "b" }]);
    const now = { v: 1, checks: { b: proof(b, { "undo-toast": textHash("new") }) } };
    expect(
      unproven({ base: [a, b], head: [a, b], snapshots: { "undo-toast": "new" }, proofs: now }),
    ).toEqual([]);
    expect(
      proveCommand([
        { kind: "check", name: "a" },
        { kind: "snapshot", name: "undo-toast", check: "b" },
        { kind: "snapshot", name: "loose", check: null },
      ]),
    ).toBe('node scripts/smoke.mjs --prove "a" "b", and --prove the checks that audit loose');
  });

  test("in a repository: nothing is asked until main holds the proofs file, then a changed check is", async () => {
    const top = mkdtempSync(join(tmpdir(), "proofs-"));
    try {
      const git = (args: string[]) => {
        const r = spawnSync("git", args, { cwd: top, env: scratchGitEnv(), encoding: "utf8" });
        return {
          ok: r.status === 0,
          out: (r.stdout ?? "").replace(/\n$/, ""),
          err: r.stderr ?? "",
        };
      };
      mkdirSync(join(top, "scripts", "aria"), { recursive: true });
      // The checks import a package through pages-sample.mjs, as the real ones
      // do (fflate): main's copy of them must resolve it from the checkout.
      mkdirSync(join(top, "node_modules", "zip-stand-in"), { recursive: true });
      writeFileSync(
        join(top, "node_modules", "zip-stand-in", "package.json"),
        '{ "name": "zip-stand-in", "type": "module", "exports": "./index.mjs" }\n',
      );
      writeFileSync(
        join(top, "node_modules", "zip-stand-in", "index.mjs"),
        "export const zip = () => 1;\n",
      );
      writeFileSync(join(top, ".gitignore"), "node_modules/\n");
      writeFileSync(
        join(top, "scripts", "pages-sample.mjs"),
        'import { zip } from "zip-stand-in";\nexport const sample = zip;\n',
      );
      // And main's copy brings every module of its own the checks import, not
      // a list of them: a landing once added word-samples.mjs to the checks'
      // imports, and every batch after it that changed a check was refused.
      writeFileSync(join(top, "scripts", "word-samples.mjs"), "export const words = 1;\n");
      const checks = (body: string) =>
        `import { sample } from "./pages-sample.mjs";\nimport { words } from "./word-samples.mjs";\nexport function smokeChecks() { return [{ name: "one", async run(page) { sample(words); ${body} } }]; }\n`;
      writeFileSync(join(top, "scripts", "smoke-checks.mjs"), checks("await page.a();"));
      writeFileSync(join(top, "scripts", "aria", "one.yml"), "- button\n");
      git(["init", "-q", "-b", "main"]);
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "add", "-A"]);
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "base"]);
      const base = git(["rev-parse", "HEAD"]).out;
      writeFileSync(join(top, "scripts", "smoke-checks.mjs"), checks("await page.b();"));
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qam", "change"]);
      // main has no proofs file yet: the rule starts with the commit that brings it.
      expect(await unprovenInBatch({ git, top, upstream: base })).toEqual([]);
      git(["checkout", "-q", base]);
      writeFileSync(join(top, "scripts", "smoke-proofs.json"), '{ "v": 1, "checks": {} }\n');
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "add", "-A"]);
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "the rule"]);
      const ruled = git(["rev-parse", "HEAD"]).out;
      writeFileSync(join(top, "scripts", "smoke-checks.mjs"), checks("await page.c();"));
      writeFileSync(join(top, "scripts", "aria", "one.yml"), '- button "Save"\n');
      git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qam", "change"]);
      expect(await unprovenInBatch({ git, top, upstream: ruled })).toEqual([
        { kind: "check", name: "one" },
        { kind: "snapshot", name: "one", check: null },
      ]);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });
});

describe("the batch on main proves every landing's checks together, each act once", () => {
  const acts = [
    { name: "opening", checks: ["welcome"] },
    { name: "editor", checks: ["e1", "e2", "e3"] },
    { name: "spell", checks: ["s1"] },
    { name: "files another program holds", checks: ["pc1"], engines: ["webview2"] },
    { name: "webkit alone", checks: ["w1"], engines: ["webkit"] },
  ];
  const enginesOf = (act: { engines?: string[] }) => act.engines;

  test("two branches that each add a check to one act: that act is proven once, for both", () => {
    // Two landings in one batch, each with a check of its own in `editor`.
    const items = [
      { kind: "check", name: "e3" },
      { kind: "check", name: "e1" },
    ];
    expect(proofPlan({ items, acts, enginesOf })).toEqual({
      groups: [{ act: "editor", engines: ["chromium", "webkit"], checks: ["e1", "e3"] }],
      elsewhere: [],
      loose: [],
      gone: [],
    });
  });

  test("acts in ACTS' order; a changed snapshot brings the check that holds it; a debt is proven again", () => {
    const items = [
      { kind: "check", name: "s1" },
      { kind: "snapshot", name: "undo-toast", check: "e2" },
      { kind: "snapshot", name: "new-surface", check: null },
      { kind: "snapshot", name: "nobody", check: null },
      { kind: "check", name: "removed since" },
    ];
    const p = proofPlan({
      items,
      owed: ["e1", "w1", "gone too"],
      acts,
      enginesOf,
      holders: (slug: string) => (slug === "new-surface" ? ["e2", "s1"] : []),
    });
    expect(p.groups).toEqual([
      { act: "editor", engines: ["chromium", "webkit"], checks: ["e1", "e2"] },
      { act: "spell", engines: ["chromium", "webkit"], checks: ["s1"] },
      { act: "webkit alone", engines: ["webkit"], checks: ["w1"] },
    ]);
    expect(p.loose).toEqual(["nobody"]);
    expect(p.gone).toEqual(["removed since", "gone too"]);
  });

  test("a check of an act only the real Windows app runs is not the Mac's to prove", () => {
    const items = [{ kind: "check", name: "pc1", engines: ["webview2"] }];
    const p = proofPlan({ items, acts, enginesOf });
    expect(p.groups).toEqual([]);
    expect(p.elsewhere).toEqual([
      { act: "files another program holds", engines: ["webview2"], checks: ["pc1"] },
    ]);
    // A landing refuses it without its proof, and nothing else (scripts/ops/land.mjs).
    expect(items.filter(onlyOnPC)).toHaveLength(1);
    expect(
      [
        { kind: "check", name: "e1", engines: ["chromium", "webkit"] },
        { kind: "check", name: "w1", engines: ["webkit"] },
        { kind: "check", name: "x" },
        { kind: "snapshot", name: "s", check: null },
      ].filter(onlyOnPC),
    ).toEqual([]);
  });
});

describe("what a failed proof is: broken holds the batch, flaky is set aside", () => {
  const phases = [
    { label: "loaded", runs: 10 },
    { label: "clock +1 year", runs: 5 },
    { label: "as a pass runs", runs: 40 },
  ];
  const fail = (engine: string, phase: string, n: number) =>
    Array.from({ length: n }, () => ({ engine, phase }));

  test("no failure is proven; some failures that came and went are flaky", () => {
    expect(judgeProof({ failures: [], phases })).toBe("proven");
    expect(judgeProof({ failures: fail("webkit", "loaded", 3), phases })).toBe("flaky");
    // Four of five a year ahead in one engine, one in the other: still came and went.
    const mixed = [...fail("webkit", "clock +1 year", 4), ...fail("chromium", "clock +1 year", 1)];
    expect(judgeProof({ failures: mixed, phases })).toBe("flaky");
  });

  test("every run of one condition in one engine is broken: a real failure", () => {
    expect(judgeProof({ failures: fail("webkit", "clock +1 year", 5), phases })).toBe("broken");
    expect(judgeProof({ failures: fail("chromium", "as a pass runs", 40), phases })).toBe("broken");
  });
});

describe("two copies of the proofs file", () => {
  const e = (hash: string, provenAt: string) => ({
    hash,
    runs: { chromium: PROOF_RUNS, webkit: PROOF_RUNS },
    snapshots: {},
    provenAt,
  });

  test("a run's proofs go onto main as it is now, check by check, sorted", () => {
    const main = { v: 1, checks: { b: e("old", "2026-11-01"), z: e("z", "2026-11-02") } };
    const doc = withProofs(main, { b: e("new", "2026-11-27"), a: e("a", "2026-11-27") });
    expect(Object.keys(JSON.parse(proofsText(doc)).checks)).toEqual(["a", "b", "z"]);
    expect(doc.checks.b.hash).toBe("new");
    expect(doc.checks.z.hash).toBe("z");
    expect(proofsText(doc).endsWith("}\n")).toBe(true);
  });

  test("a rebase that met both sides keeps every check, and the later proof of one both name", () => {
    const ours = { v: 1, checks: { a: e("a1", "2026-11-20"), b: e("b1", "2026-11-27") } };
    const theirs = {
      v: 1,
      checks: { a: e("a2", "2026-11-26"), b: e("b2", "2026-11-25"), c: e("c", "2026-11-26") },
    };
    const m = mergedProofs(ours, theirs);
    expect(Object.fromEntries(Object.entries(m.checks).map(([k, v]) => [k, v.hash]))).toEqual({
      a: "a2",
      b: "b1",
      c: "c",
    });
    // A tie goes to the commit being replayed.
    expect(
      mergedProofs({ checks: { a: e("x", "d") } }, { checks: { a: e("y", "d") } }).checks.a.hash,
    ).toBe("y");
  });
});
