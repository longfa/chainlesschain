/** Provider-independent, digest-checked acceptance aggregation; no model calls. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { artifactFile } from "./verify01-native-task-checker.mjs";
import { loadNativePackageSet } from "./verify01-native-task-campaign.mjs";
import { DIAGNOSTIC } from "./verify01-volcengine-task-diagnostic.mjs";
import { loadNativeProjectRevision } from "./verify01-project-revision.mjs";
import { outcomeDigest } from "../src/lib/eval/outcomes.js";

const digest = (bytes) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

export function collectNativeAcceptance({
  inputDir,
  source,
  packages,
  plan,
  sampleIds,
  revisionBinding = null,
}) {
  assert.match(source, /^[a-f0-9]{40}$/u);
  const selected =
    sampleIds === undefined
      ? plan.samples
      : plan.samples.filter((s) => sampleIds.includes(s.id));
  assert.ok(selected.length > 0);
  if (sampleIds)
    assert.deepEqual(
      selected.map((s) => s.id).sort(),
      [...new Set(sampleIds)].sort(),
    );
  const expected = new Map(selected.map((s) => [s.id, s]));
  const rows = new Map(),
    artifacts = [];
  for (const name of fs.readdirSync(inputDir).sort()) {
    const root = path.join(inputDir, name);
    assert.ok(
      !fs.lstatSync(root).isSymbolicLink(),
      "linked acceptance artifact",
    );
    if (
      !fs.statSync(root).isDirectory() ||
      !fs.existsSync(path.join(root, "summary.json"))
    )
      continue;
    const bytes = fs.readFileSync(artifactFile(root, "summary.json"));
    const summary = JSON.parse(bytes);
    assert.equal(
      summary.schema,
      "chainlesschain.verify01-native-task-acceptance/v1",
    );
    assert.equal(summary.executionSourceCommit, source);
    assert.equal(summary.deliverySourceCommit, source);
    assert.equal(summary.projectCommit, plan.commitSha);
    assert.equal(summary.planDigest, outcomeDigest(plan));
    assert.deepEqual(summary.projectRevision ?? null, revisionBinding);
    assert.equal(summary.packageSetDigest, packages.packageSetDigest);
    assert.deepEqual(summary.versions, packages.versions);
    assert.equal(summary.acceptanceHost, "linux-docker");
    assert.deepEqual(
      summary.samples.map((r) => r.sampleId).sort(),
      [...summary.selectedSampleIds].sort(),
    );
    artifacts.push({
      name,
      summaryDigest: digest(bytes),
      finishedAt: summary.finishedAt ?? null,
    });
    for (const row of summary.samples) {
      assert.ok(expected.has(row.sampleId), "unexpected sample in acceptance");
      assert.ok(!rows.has(row.sampleId), "duplicate acceptance sample");
      const sample = expected.get(row.sampleId);
      assert.equal(row.taskId, sample.taskId);
      const plannedGroup = sample.stratum.replace(/-volcengine$/u, "");
      if (summary.plannedPlatform === "darwin") {
        const { platform, entry } = summary.actualGenerationHost ?? {};
        assert.ok(sampleIds && summary.selectionScope === "operator-subset");
        assert.ok(["linux", "win32"].includes(platform));
        assert.equal(plannedGroup, `darwin-${entry}`);
        assert.equal(summary.group, `${platform}-${entry}`);
      } else {
        assert.equal(summary.group, plannedGroup);
      }
      assert.deepEqual(
        read(artifactFile(root, `${row.sampleId}/result.json`)),
        row,
      );
      assert.equal(row.packageSetDigest, packages.packageSetDigest);
      assert.deepEqual(row.versions, packages.versions);
      assert.equal(
        row.passed,
        row.generationPassed === true && row.candidateAcceptancePassed === true,
      );
      for (const stage of ["setup", "check"]) {
        if (!row[stage]) continue;
        const evidence = fs.readFileSync(
          artifactFile(root, row[stage].receiptPath),
        );
        assert.equal(
          digest(evidence),
          row[stage].receiptDigest,
          "acceptance receipt digest mismatch",
        );
        const receipt = JSON.parse(evidence);
        assert.equal(receipt.taskId, row.taskId);
        assert.equal(receipt.stage, stage);
        assert.equal(receipt.pass, row[stage].pass);
      }
      if (row.candidateAcceptancePassed === true) {
        assert.equal(row.setup?.pass, true);
        assert.equal(row.check?.pass, true);
      }
      const failureStage =
        row.host?.failureStage ?? row.model?.final?.failure?.stage;
      const brokerFailure =
        failureStage === "provider_request"
          ? (row.brokerStatus?.poisoned ?? row.brokerStatus?.errorCode)
          : undefined;
      rows.set(row.sampleId, {
        sampleId: row.sampleId,
        taskId: row.taskId,
        group: summary.group,
        generationPassed: row.generationPassed,
        candidateAcceptancePassed: row.candidateAcceptancePassed,
        passed: row.passed,
        generationFailure:
          (row.host?.failureStage === "host_preparation" &&
            row.host.failureCode) ||
          brokerFailure ||
          row.model?.failureCategory ||
          null,
        ...(failureStage ? { generationFailureStage: failureStage } : {}),
        failure: row.failure ?? row.check?.detail ?? null,
        diagnostics: row.check?.failure ?? null,
        setupReceiptDigest: row.setup?.receiptDigest ?? null,
        checkReceiptDigest: row.check?.receiptDigest ?? null,
        finishedAt: row.finishedAt ?? null,
      });
    }
  }
  const samples = selected.map(
    (s) => rows.get(s.id) ?? { sampleId: s.id, passed: false, missing: true },
  );
  const missing = samples.filter((s) => s.missing).map((s) => s.sampleId);
  const complete =
    missing.length === 0 &&
    samples.every((s) => s.finishedAt) &&
    artifacts.every((a) => a.finishedAt);
  return {
    schema: "chainlesschain.native-acceptance-report/v1",
    source,
    projectCommit: plan.commitSha,
    packageSetDigest: packages.packageSetDigest,
    evidenceScope:
      "Independent acceptance artifacts and bound receipts; original delivery archives are not revalidated here",
    formalSample: false,
    historicalScoresUnchanged: true,
    status: complete ? "COMPLETE" : "INSUFFICIENT_EVIDENCE",
    complete,
    total: selected.length,
    observed: rows.size,
    passed: samples.filter((s) => s.passed).length,
    generationPassed: samples.filter((s) => s.generationPassed).length,
    candidateAcceptancePassed: samples.filter(
      (s) => s.candidateAcceptancePassed,
    ).length,
    missing,
    artifacts,
    samples,
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      "input-dir": { type: "string" },
      source: { type: "string" },
      "package-set-file": { type: "string" },
      "output-dir": { type: "string" },
      "sample-ids": { type: "string" },
      "project-revision-file": { type: "string" },
    },
  });
  const baseDir = new URL(
    "../../../docs/research/cli/verify01-plan-2026-10-13-volcengine/",
    import.meta.url,
  );
  const { plan, revisionBinding } = loadNativeProjectRevision({
    revisionFile: values["project-revision-file"] || undefined,
    plan: read(new URL("plan.json", baseDir)),
    catalog: read(new URL("tasks.json", baseDir)),
    bindings: read(new URL("comparison-bindings.json", baseDir)),
    baseProjectCommit: DIAGNOSTIC.projectCommit,
    basePlanDigest: DIAGNOSTIC.planDigest,
  });
  const report = collectNativeAcceptance({
    inputDir: values["input-dir"],
    source: values.source,
    packages: loadNativePackageSet(values["package-set-file"]),
    plan,
    revisionBinding,
    sampleIds: values["sample-ids"]?.split(","),
  });
  fs.mkdirSync(values["output-dir"], { recursive: true });
  fs.writeFileSync(
    path.join(values["output-dir"], "results.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  const message = `${report.status}: ${report.passed}/${report.total} end-to-end; generation ${report.generationPassed}, candidate acceptance ${report.candidateAcceptancePassed}; missing ${report.missing.length}. Historical scores unchanged.\n`;
  console.log(message.trim());
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, message);
  process.exitCode = report.complete ? 0 : 2;
}
