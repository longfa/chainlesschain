/** Bind each correction to its immediately preceding independently tested draft. */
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
        failure.code === "MUTANT_NOT_REJECTED_BY_ASSERTION") ||
      (row.taskId === "verify-34" &&
        failure?.stage === "document" &&
        failure.code === "RUNBOOK_REQUIREMENTS_MISSING" &&
        failure.outcome === "document_rejected"))
  );
}

/** Keep public assertion sites visible even below a long Vitest/Chai stack. */
export function candidateFailureMessages(failure, paths) {
  if (
    failure.stage === "document" &&
    failure.code === "RUNBOOK_REQUIREMENTS_MISSING"
  )
    return (failure.messages ?? [])
      .filter((message) => typeof message === "string")
      .slice(0, 8)
      .map((message) => stripVTControlCharacters(message).slice(0, 480));
  if (failure.stage !== "candidate") return [];
  const messages = new Set();
  for (const { message, difference } of [
    ...(failure.failedTests ?? []).flatMap((test) =>
      (test.messages ?? []).map((message) => ({
        message,
        difference: test.difference,
      })),
    ),
    ...(failure.fileFailures ?? []),
  ]) {
    if (typeof message !== "string") continue;
    const clean = stripVTControlCharacters(message);
    const location = [
      ...clean.matchAll(/\/workspace\/([^\n():]+):(\d+):(\d+)/gu),
    ].find((match) => paths.includes(match[1]));
    const detail = clean
      .split(/^\s*at\s+/mu, 1)[0]
      .trim()
      .slice(0, 360);
    if (!detail) continue;
    const site = location
      ? `${location[1]}:${location[2]}:${location[3]} — `
      : "";
    const assertion = (site + detail).slice(0, 480);
    messages.add(
      typeof difference === "string" && difference
        ? assertion + "\n" + difference.slice(0, 1000)
        : assertion,
    );
    if (messages.size === 4) break;
  }
  return [...messages];
}

export function testedDraft({
  deliveryDir,
  acceptanceDir,
  source,
  checkerSource = source,
  repairRound = 1,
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
  assert.ok([1, 2].includes(repairRound), "invalid correction round");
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
    if (repairRound === 1) {
      assert.ok(
        !record.verifiedRepair && !record.samples[0].verifiedRepair,
        "only first-pass drafts are eligible",
      );
    } else {
      assert.equal(record.verifiedRepair, true);
      assert.equal(
        record.repairRound ?? 1,
        1,
        "second correction requires a first correction",
      );
      assert.match(
        record.samples[0].verifiedRepair?.checkReceiptDigest ?? "",
        /^sha256:[a-f0-9]{64}$/u,
      );
      assert.match(
        record.samples[0].verifiedRepair?.sourceSummaryDigest ?? "",
        /^sha256:[a-f0-9]{64}$/u,
      );
    }
  }
  const [row] = acceptance.samples;
  assert.deepEqual(row.verifiedRepair, delivery.samples[0].verifiedRepair);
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
  if (receipt.failure.stage === "document")
    assert.deepEqual(receipt.failure, row.check.failure);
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
  const messages = candidateFailureMessages(
    failure,
    files.map(({ file }) => file),
  );
  return {
    files,
    evidence: {
      ...(repairRound === 2
        ? {
            repairRound,
            firstPassCheckReceiptDigest: row.verifiedRepair.checkReceiptDigest,
          }
        : {}),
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
  // download-artifact writes a single match directly to the destination.
  const single = path.join(directory, "summary.json");
  if (fs.existsSync(single)) {
    const report = JSON.parse(read(directory, "summary.json"));
    const cell = cells.find(
      (candidate) =>
        candidate.group === report.group &&
        candidate.sample_ids === report.selectedSampleIds?.[0],
    );
    assert.ok(cell, "single acceptance artifact is outside the repair matrix");
    return { include: eligibleForRepair(report, cell, source) ? [cell] : [] };
  }
  const include = [];
  for (const cell of cells) {
    const root = path.join(directory, `${prefix}-${cell.cell_id}-${source}`);
    if (!fs.existsSync(path.join(root, "summary.json"))) continue;
    const report = JSON.parse(read(root, "summary.json"));
    if (eligibleForRepair(report, cell, source)) include.push(cell);
  }
  return { include };
}

function eligibleForRepair(report, cell, source) {
  assert.equal(report.executionSourceCommit, source);
  assert.equal(report.group, cell.group);
  assert.deepEqual(report.selectedSampleIds, [cell.sample_ids]);
  assert.equal(report.samples.length, 1);
  const [row] = report.samples;
  assert.equal(row.sampleId, cell.sample_ids);
  return repairableCandidate(row);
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
