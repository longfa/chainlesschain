/** One same-run correction, bound to the exact independently tested draft. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import {
  artifactFile,
  validateNativeCandidate,
} from "./verify01-native-candidate-artifact.mjs";

const digest = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const read = (directory, file) =>
  fs.readFileSync(artifactFile(directory, file));

export function repairableCandidate(row) {
  const failure = row?.check?.failure;
  return (
    row?.generationPassed === true &&
    row.sourceScopePassed === true &&
    row.setup?.pass === true &&
    row.check?.pass === false &&
    !row.check.cleanupFailure &&
    row.passed === false &&
    ((failure?.stage === "candidate" &&
      [
        "CANDIDATE_REGRESSION",
        "TEST_LOAD_FAILED",
        "TEST_CASES_MISSING",
        "TEST_CASES_SKIPPED",
      ].includes(failure.code)) ||
      (failure?.stage === "mutation" &&
        failure.outcome === "behavior_change_survived" &&
        failure.code === "MUTANT_NOT_REJECTED_BY_ASSERTION"))
  );
}

export function testedDraft({
  deliveryDir,
  acceptanceDir,
  source,
  checkerSource = source,
  projectCommit,
  planDigest,
  packageSetDigest,
  group,
  sample,
  task,
}) {
  const sourceBytes = read(deliveryDir, "summary.json");
  const delivery = JSON.parse(sourceBytes);
  const acceptance = JSON.parse(read(acceptanceDir, "summary.json"));
  assert.equal(
    acceptance.schema,
    "chainlesschain.verify01-native-task-acceptance/v1",
  );
  assert.equal(
    delivery.schema,
    "chainlesschain.verify01-native-task-campaign/v1",
  );
  assert.equal(acceptance.acceptanceHost, "linux-docker");
  assert.equal(acceptance.sourceSummaryDigest, digest(sourceBytes));
  assert.equal(acceptance.deliverySourceCommit, source);
  for (const record of [acceptance, delivery]) {
    assert.equal(
      record.executionSourceCommit,
      record === acceptance ? checkerSource : source,
    );
    assert.equal(record.projectCommit, projectCommit);
    assert.equal(record.planDigest, planDigest);
    assert.equal(record.packageSetDigest, packageSetDigest);
    assert.equal(record.group, group);
    assert.deepEqual(record.selectedSampleIds, [sample.id]);
    assert.equal(record.samples.length, 1);
    assert.equal(record.samples[0].sampleId, sample.id);
    assert.equal(record.samples[0].taskId, task.id);
    assert.ok(
      !record.verifiedRepair && !record.samples[0].verifiedRepair,
      "only first-pass drafts are eligible",
    );
  }
  const [row] = acceptance.samples;
  assert.deepEqual(
    row,
    JSON.parse(read(acceptanceDir, `${sample.id}/result.json`)),
  );
  assert.ok(repairableCandidate(row), "no attributable candidate failure");
  const receiptBytes = read(acceptanceDir, row.check.receiptPath);
  assert.equal(digest(receiptBytes), row.check.receiptDigest);
  const receipt = JSON.parse(receiptBytes);
  assert.equal(receipt.taskId, task.id);
  assert.equal(receipt.stage, "check");
  assert.equal(receipt.pass, false);
  assert.equal(receipt.failure.code, row.check.failure.code);
  assert.equal(receipt.failure.stage, row.check.failure.stage);
  const before = JSON.parse(read(deliveryDir, `${sample.id}/tree-before.json`));
  const files = validateNativeCandidate(
    deliveryDir,
    delivery.samples[0],
    task,
    before,
  );
  assert.deepEqual(
    files.map((f) => [f.file, f.digest]),
    row.candidateDelivery.files.map((f) => [f.file, f.candidateDigest]),
  );
  const { failure } = receipt;
  // Only failures on the unchanged, public source carry test output. A hidden
  // control releases a verdict, never its name, source, or process output.
  const messages =
    failure.stage === "candidate"
      ? [
          ...(failure.failedTests ?? []).flatMap((t) => t.messages ?? []),
          ...(failure.fileFailures ?? []).map((f) => f.message),
        ]
          .filter((m) => typeof m === "string")
          .slice(0, 4)
          .map((m) =>
            stripVTControlCharacters(m)
              .split(/\r?\n/u)
              .slice(0, 7)
              .join("\n")
              .slice(0, 480),
          )
      : [];
  return {
    files,
    evidence: {
      sourceSummaryDigest: acceptance.sourceSummaryDigest,
      checkReceiptDigest: row.check.receiptDigest,
      failureCode: failure.code,
      stage: failure.stage,
      messages,
      files: files.map(({ file, digest }) => ({ file, digest })),
    },
  };
}

export function repairMatrix(cells, directory, prefix, source) {
  const include = [];
  for (const cell of cells) {
    const root = path.join(directory, `${prefix}-${cell.cell_id}-${source}`);
    if (!fs.existsSync(path.join(root, "summary.json"))) continue;
    const report = JSON.parse(read(root, "summary.json"));
    assert.equal(report.executionSourceCommit, source);
    assert.equal(report.group, cell.group);
    assert.deepEqual(report.selectedSampleIds, [cell.sample_ids]);
    assert.equal(report.samples.length, 1);
    const [row] = report.samples;
    assert.equal(row.sampleId, cell.sample_ids);
    if (repairableCandidate(row)) include.push(cell);
  }
  return { include };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const matrix = repairMatrix(
    JSON.parse(process.env.NATIVE_MATRIX).include,
    process.argv[2],
    process.argv[3],
    process.env.GITHUB_SHA,
  );
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `matrix=${JSON.stringify(matrix)}\ncount=${matrix.include.length}\nsample_ids=${matrix.include.map((row) => row.sample_ids).join(",")}\n`,
  );
}
