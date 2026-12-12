/** Bind each correction to its immediately preceding independently tested draft. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { HEADLESS_EXIT_CODES } from "../src/lib/exit-codes.cjs";
import {
  parseAgentStream,
  verifyAgentTerminal,
} from "../src/lib/eval/stream-terminal.js";
import {
  artifactFile,
  validateNativeCandidate,
} from "./verify01-native-candidate-artifact.mjs";

const digest = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const read = (directory, file) =>
  fs.readFileSync(artifactFile(directory, file));

function rejectedBudgetCheckpoint(row, receipt) {
  if (
    row.host?.failureCode !== "budget-exhausted-without-checkpoint" ||
    row.host.failureStage !== "task_execution" ||
    row.brokerStatus?.passed !== true ||
    row.candidateDelivery?.passed !== true ||
    receipt?.pass !== false ||
    receipt.failure?.stage !== "candidate" ||
    receipt.failure.code !== "CANDIDATE_REGRESSION"
  )
    return false;
  const files = row.candidateDelivery.files;
  const checkpoint = row.host.candidateCheckpoint?.files;
  if (
    !Array.isArray(files) ||
    !files.length ||
    !Array.isArray(checkpoint) ||
    checkpoint.length !== files.length ||
    new Set(files.map(({ file }) => file)).size !== files.length ||
    !files.every(
      ({ file, candidateDigest, bytes }) =>
        typeof file === "string" &&
        file.length > 0 &&
        Number.isSafeInteger(bytes) &&
        bytes > 0 &&
        /^sha256:[a-f0-9]{64}$/u.test(candidateDigest) &&
        checkpoint.some(
          (entry) =>
            entry.file === file &&
            entry.digest === candidateDigest &&
            entry.bytes === bytes,
        ),
    )
  )
    return false;
  return failedCandidateExecution(receipt, files);
}

function failedCandidateExecution(receipt, files) {
  // The checker records baseline and candidate commands in the same receipt.
  // Attribute a saved draft only when the failed run names a delivered file.
  return (
    Array.isArray(receipt.executions) &&
    receipt.executions.some((run) => {
      if (run.setup || run.exitCode !== 1 || run.signal || run.error)
        return false;
      try {
        return JSON.parse(run.stdout).testResults?.some(
          (suite) =>
            suite.status === "failed" &&
            files.some(({ file }) => suite.name === `/workspace/${file}`),
        );
      } catch {
        return false;
      }
    })
  );
}

// Only the manual resume has both original operator artifacts. A terminal
// event alone cannot distinguish a model interruption from a rejected draft.
function verifyRejectedCliBudgetDraft(
  directory,
  delivery,
  row,
  receipt,
  files,
) {
  const native = delivery.samples[0];
  const broker = row.brokerStatus;
  const turns = delivery.executionBudgets?.modelTurns;
  assert.ok(
    delivery.entry === "cli" &&
      native.actualEntry === "cli" &&
      delivery.modelTransport?.provider === "lk" &&
      delivery.group === native.actualPlatform + "-cli" &&
      native.generationPassed === false &&
      row.generationPassed === false &&
      native.failure === "iteration-budget-exhausted" &&
      native.host?.passed === false &&
      native.host.restartRequired === false &&
      native.host.failure === null &&
      !native.host.cleanupUnconfirmed &&
      !native.host.cleanupFailure &&
      row.sourceScopePassed === true &&
      row.frozenSourceAssessment?.exact === true &&
      row.frozenSourceAssessment.contentVerified === true &&
      row.generationAssessment?.dialect === "one-shot" &&
      row.generationAssessment.recoveryVerified === true &&
      row.setup?.pass === true &&
      row.candidateDelivery?.passed === true &&
      row.check?.pass === false &&
      !row.check.cleanupFailure &&
      row.passed === false &&
      row.candidateAcceptancePassed === false &&
      receipt?.pass === false &&
      receipt.isolation === "docker" &&
      receipt.failure?.stage === "candidate" &&
      receipt.failure.code === "CANDIDATE_REGRESSION" &&
      receipt.tests?.some(
        (t) =>
          t.kind === "baseline" &&
          t.total > 0 &&
          t.total === t.passed &&
          t.failed === 0,
      ) &&
      failedCandidateExecution(receipt, files),
    "no attributable candidate failure",
  );
  assert.deepEqual(row.host, native.host);
  assert.deepEqual(broker, native.brokerStatus);
  assert.ok(
    Number.isSafeInteger(turns) &&
      turns > 0 &&
      broker?.passed === true &&
      broker.errorCode === null &&
      broker.poisoned === null &&
      Number.isSafeInteger(broker.physicalRequestsStarted) &&
      broker.physicalRequestsStarted >= turns &&
      broker.physicalRequestsStarted <=
        delivery.executionBudgets.physicalRequests &&
      broker.usageCompleteRequests === broker.physicalRequestsStarted,
    "unsettled CLI broker",
  );

  const sampleFile = (name) => read(directory, native.sampleId + "/" + name);
  const sampleJson = (name) => JSON.parse(sampleFile(name));
  const processReceipt = sampleJson("commands/model.process.json");
  const args = processReceipt.args;
  assert.ok(
    processReceipt.ok === false &&
      processReceipt.exitCode === HEADLESS_EXIT_CODES.MAX_TURNS &&
      processReceipt.signal === null &&
      processReceipt.error === null &&
      processReceipt.timedOut === false &&
      processReceipt.aborted === false &&
      processReceipt.outputLimit === false &&
      typeof processReceipt.command === "string" &&
      ["node", "node.exe"].includes(
        path.win32.basename(processReceipt.command),
      ) &&
      Array.isArray(args) &&
      args[1] === "agent" &&
      args.includes("--ephemeral") &&
      args.includes("--max-turns") &&
      args[args.indexOf("--max-turns") + 1] === String(turns) &&
      args.includes("--output-format") &&
      args[args.indexOf("--output-format") + 1] === "stream-json",
    "CLI process did not exit normally at its configured turn budget",
  );

  const stream = sampleFile("model-stream.ndjson");
  assert.ok(
    stream.equals(sampleFile("commands/model.stdout.log")),
    "CLI stream differs from host stdout",
  );
  const terminal = verifyAgentTerminal(stream);
  assert.deepEqual(terminal.failureCodes, ["result-is-error"]);
  assert.deepEqual(row.generationAssessment.terminal, terminal);
  const { events } = parseAgentStream(stream);
  const init = events[0],
    final = events.at(-1);
  const budgetEvents = events.filter(
    (e) => e.type === "iteration_budget_exhausted",
  );
  assert.ok(
    init?.type === "system" &&
      init.subtype === "init" &&
      init.max_turns === turns &&
      typeof init.session_id === "string" &&
      init.session_id.length > 0 &&
      final.session_id === init.session_id &&
      init.model === delivery.modelTransport.model &&
      init.provider === delivery.modelTransport.runtimeProvider &&
      !terminal.observedFallback &&
      terminal.usage &&
      final.subtype === "error_max_turns" &&
      final.is_error === true &&
      final.num_turns === turns &&
      events.filter((event) => event.type === "model_response_summary")
        .length === turns &&
      final.budget_recovery?.reason === "turn_budget_exhausted" &&
      budgetEvents.length === 1 &&
      budgetEvents[0].budget === turns,
    "CLI stream is missing its bound budget terminal",
  );
  const outstandingTools = new Map();
  for (const event of events) {
    if (event.type === "tool_use") {
      assert.ok(
        typeof event.id === "string" && !outstandingTools.has(event.id),
        "ambiguous CLI tool call",
      );
      outstandingTools.set(event.id, event.tool);
    } else if (event.type === "tool_result") {
      assert.ok(
        outstandingTools.has(event.id) &&
          outstandingTools.get(event.id) === event.tool,
        "unmatched CLI tool result",
      );
      outstandingTools.delete(event.id);
    }
  }
  assert.equal(outstandingTools.size, 0, "unsettled CLI tools");
  assert.deepEqual(
    final.budget_recovery.saved_files,
    files.map((f) => ({ path: f.file, digest: f.digest })),
  );
  const after = sampleJson("tree-after.json");
  for (const { file, digest, bytes } of files) {
    const checked = row.candidateDelivery.files.find(
      (entry) => entry.file === file,
    );
    assert.ok(
      checked.changed === true && checked.bytes === bytes.length,
      "independent delivery bytes differ",
    );
    assert.equal(after[file]?.type, "file");
    assert.equal(after[file].digest, digest);
    assert.equal(after[file].bytes, bytes.length);
  }
  const receiptDirectory = path.dirname(
    artifactFile(directory, native.sampleId + "/broker/request-1.receipt.json"),
  );
  assert.equal(
    fs
      .readdirSync(receiptDirectory)
      .filter((name) => /^request-\d+\.receipt\.json$/u.test(name)).length,
    broker.physicalRequestsStarted,
    "CLI broker request count does not match its receipts",
  );
  for (let id = 1; id <= broker.physicalRequestsStarted; id++) {
    const attempt = sampleJson("broker/request-" + id + ".receipt.json");
    assert.ok(
      attempt.id === id &&
        attempt.taskId === native.sampleId &&
        !attempt.errorCode &&
        attempt.response?.status >= 200 &&
        attempt.response.status < 300 &&
        Number.isSafeInteger(attempt.usage?.prompt_tokens) &&
        attempt.usage.prompt_tokens >= 0 &&
        Number.isSafeInteger(attempt.usage.completion_tokens) &&
        attempt.usage.completion_tokens >= 0,
      "CLI broker receipt is missing settled usage",
    );
  }
}

export function repairableCandidate(row, checkReceipt) {
  const failure = row?.check?.failure;
  return (
    row?.sourceScopePassed === true &&
    row.setup?.pass === true &&
    row.check?.pass === false &&
    !row.check.cleanupFailure &&
    row.passed === false &&
    (row.generationPassed === true ||
      rejectedBudgetCheckpoint(row, checkReceipt)) &&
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

export function readAcceptanceReceipt(directory, row, stage) {
  const observation = row[stage];
  const bytes = read(directory, observation.receiptPath);
  assert.equal(
    digest(bytes),
    observation.receiptDigest,
    "acceptance receipt digest mismatch",
  );
  const receipt = JSON.parse(bytes);
  assert.equal(receipt.taskId, row.taskId);
  assert.equal(receipt.stage, stage);
  assert.equal(receipt.pass, observation.pass);
  if (stage === "check" && !receipt.pass) {
    assert.deepEqual(receipt.failure ?? null, observation.failure ?? null);
    assert.deepEqual(
      receipt.cleanupFailure ?? null,
      observation.cleanupFailure ?? null,
    );
  }
  return receipt;
}

function rejectedCheckReceipt(directory, row) {
  if (row.check?.pass !== false || !row.check.receiptPath) return null;
  if (!row.generationPassed) {
    if (!row.setup?.receiptPath || !row.setup.pass) return null;
    readAcceptanceReceipt(directory, row, "setup");
  }
  return readAcceptanceReceipt(directory, row, "check");
}

function precedesCorrection(report, nextRound) {
  if (report.samples.length !== 1) return false;
  const prior = report.samples[0].verifiedRepair;
  if (nextRound === 1)
    return !report.verifiedRepair && !prior && (report.repairRound ?? 1) === 1;
  return (
    nextRound === 2 &&
    report.verifiedRepair === true &&
    (report.repairRound ?? 1) === 1 &&
    (prior?.repairRound ?? 1) === 1 &&
    /^sha256:[a-f0-9]{64}$/u.test(prior?.checkReceiptDigest) &&
    /^sha256:[a-f0-9]{64}$/u.test(prior?.sourceSummaryDigest)
  );
}

/** A first correction can seed a second one. A second correction is terminal. */
export function canContinueRejectedDraft(directory, report, nextRound) {
  if (!precedesCorrection(report, nextRound)) return false;
  const [row] = report.samples;
  assert.deepEqual(
    row,
    JSON.parse(read(directory, `${row.sampleId}/result.json`)),
  );
  const receipt = rejectedCheckReceipt(directory, row);
  return !!receipt && repairableCandidate(row, receipt);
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
    assert.ok(
      precedesCorrection(record, repairRound),
      repairRound === 1
        ? "only first-pass drafts are eligible"
        : "second correction requires a first correction bound to its predecessor",
    );
  }
  const [row] = acceptance.samples;
  assert.deepEqual(row.verifiedRepair, delivery.samples[0].verifiedRepair);
  assert.deepEqual(
    row,
    JSON.parse(read(acceptanceDir, `${sample.id}/result.json`)),
  );
  const receipt = rejectedCheckReceipt(acceptanceDir, row);
  const alreadyEligible = receipt && repairableCandidate(row, receipt);
  assert.ok(
    alreadyEligible || (receipt && delivery.entry === "cli"),
    "no attributable candidate failure",
  );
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
  if (!alreadyEligible)
    verifyRejectedCliBudgetDraft(deliveryDir, delivery, row, receipt, files);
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

export function repairMatrix(cells, directory, prefix, source, nextRound = 1) {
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
    return {
      include: eligibleForRepair(directory, report, cell, source, nextRound)
        ? [cell]
        : [],
    };
  }
  const include = [];
  for (const cell of cells) {
    const root = path.join(directory, `${prefix}-${cell.cell_id}-${source}`);
    if (!fs.existsSync(path.join(root, "summary.json"))) continue;
    const report = JSON.parse(read(root, "summary.json"));
    if (eligibleForRepair(root, report, cell, source, nextRound))
      include.push(cell);
  }
  return { include };
}

function eligibleForRepair(directory, report, cell, source, nextRound) {
  assert.equal(report.executionSourceCommit, source);
  assert.equal(report.group, cell.group);
  assert.deepEqual(report.selectedSampleIds, [cell.sample_ids]);
  assert.equal(report.samples.length, 1);
  const [row] = report.samples;
  assert.equal(row.sampleId, cell.sample_ids);
  return canContinueRejectedDraft(directory, report, nextRound);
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
    Number(process.argv[4] ?? 1),
  );
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `matrix=${JSON.stringify(matrix)}\ncount=${matrix.include.length}\nsample_ids=${matrix.include.map((row) => row.sample_ids).join(",")}\n`,
  );
}
