import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { verifyAgentTerminal } from "../src/lib/eval/stream-terminal.js";
import {
  testedDraft,
  candidateFailureMessages,
  canContinueRejectedDraft,
  repairableCandidate,
  repairMatrix,
} from "../scripts/verify01-native-verified-repair.mjs";
import { verifiedRepairOutcome } from "../scripts/verify01-native-acceptance-report.mjs";
import {
  lkFollowupGuidance,
  lkFollowupBudgets,
} from "../scripts/verify01-lk-followup.mjs";

const hash = (value) =>
  `sha256:${createHash("sha256").update(value).digest("hex")}`;
test("public correction feedback keeps separate candidate sites below repeated runner frames", () => {
  const file = "tests/candidate.js";
  const message = (line) =>
    "TypeError: missing fixture\n" +
    "    at runner (/workspace/node_modules/runner.js:1:1)\n".repeat(12) +
    `    at /workspace/${file}:${line}:8`;
  const failure = {
    stage: "candidate",
    failedTests: [{ messages: [...Array(6).fill(message(21)), message(42)] }],
  };
  assert.deepEqual(candidateFailureMessages(failure, [file]), [
    "tests/candidate.js:21:8 — TypeError: missing fixture",
    "tests/candidate.js:42:8 — TypeError: missing fixture",
  ]);
  assert.deepEqual(
    candidateFailureMessages({ ...failure, stage: "mutation" }, [file]),
    [],
  );
});
function fixture(t, stage, entry = "jetbrains") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cc-verified-repair-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = "e".repeat(40),
    group = stage === "document" ? "darwin-cli" : "darwin-" + entry,
    taskId = stage === "document" ? "verify-34" : "verify-09",
    sampleId = stage === "document" ? taskId : "first-run-" + group;
  const file =
      stage === "document"
        ? "docs/development/verify-followup-34.md"
        : "packages/cli/__tests__/candidate.test.js",
    text = stage === "document" ? "" : "it('follows the origin', () => {});";
  const options = {
    source,
    group,
    task: {
      id: taskId,
      expectedFiles: [file],
      ...(stage === "document"
        ? { taskEdition: "native-maintenance-36plus9/v2" }
        : {}),
    },
    sample: { id: sampleId },
    packageSetDigest: hash("packages"),
    projectCommit: "d".repeat(40),
    planDigest: hash("plan"),
    deliveryDir: path.join(root, "delivery"),
    acceptanceDir: path.join(root, `first-${group}-${sampleId}-${source}`),
  };
  function save(dir, name, data) {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const bytes = typeof data === "string" ? data : JSON.stringify(data);
    fs.writeFileSync(target, bytes);
    return hash(bytes);
  }
  const common = {
    group,
    executionSourceCommit: source,
    planDigest: options.planDigest,
    projectCommit: options.projectCommit,
    packageSetDigest: options.packageSetDigest,
    selectedSampleIds: [sampleId],
  };
  const candidate = {
    file,
    path: `${sampleId}/candidate/${file}`,
    bytes: Buffer.byteLength(text),
    digest: hash(text),
  };
  save(options.deliveryDir, candidate.path, text);
  save(options.deliveryDir, `${sampleId}/tree-before.json`, {
    [file]: { digest: hash("placeholder") },
  });
  const sourceSummaryDigest = save(options.deliveryDir, "summary.json", {
    ...common,
    schema: "chainlesschain.verify01-native-task-campaign/v1",
    samples: [
      { sampleId, taskId, expectedFiles: [file], candidates: [candidate] },
    ],
  });
  const code =
    stage === "mutation"
      ? "MUTANT_NOT_REJECTED_BY_ASSERTION"
      : stage === "document"
        ? "RUNBOOK_REQUIREMENTS_MISSING"
        : "CANDIDATE_REGRESSION";
  const failure = {
    stage,
    code,
    outcome:
      stage === "mutation"
        ? "behavior_change_survived"
        : stage === "document"
          ? "document_rejected"
          : "assertion_failure",
    ...(stage === "document"
      ? { messages: ["Provide the fingerprint command."] }
      : {}),
    failedTests: [{ messages: ["fixture mismatch"] }],
  };
  const receiptPath = "pack/evidence.json",
    receiptDigest = save(options.acceptanceDir, receiptPath, {
      taskId,
      stage: "check",
      pass: false,
      failure,
      failedMutation: { name: "private-control" },
    });
  const row = {
    sampleId,
    taskId,
    generationPassed: true,
    sourceScopePassed: true,
    passed: false,
    setup: { pass: true },
    check: { pass: false, failure, receiptPath, receiptDigest },
    candidateDelivery: { files: [{ file, candidateDigest: candidate.digest }] },
  };
  save(options.acceptanceDir, `${sampleId}/result.json`, row);
  save(options.acceptanceDir, "summary.json", {
    ...common,
    schema: "chainlesschain.verify01-native-task-acceptance/v1",
    deliverySourceCommit: source,
    acceptanceHost: "linux-docker",
    sourceSummaryDigest,
    samples: [row],
  });
  return {
    root,
    save,
    options,
    row,
    candidate,
    cell: {
      cell_id: `${group}-${sampleId}`,
      group,
      sample_ids: sampleId,
      entry: "jetbrains",
      os: "macos-15",
    },
  };
}
test("only the independently executed budget checkpoint can seed a remaining correction", (t) => {
  const { root, save, row, options, candidate, cell } = fixture(t, "candidate");
  const load = (dir, file = "summary.json") =>
    JSON.parse(fs.readFileSync(path.join(dir, file)));
  const delivery = load(options.deliveryDir);
  const acceptance = load(options.acceptanceDir);
  const receipt = load(options.acceptanceDir, row.check.receiptPath);
  const failure = {
    stage: "candidate",
    code: "CANDIDATE_REGRESSION",
    outcome: "non_assertion_failure",
    failedTests: [
      {
        messages: [
          `TypeError: getter is read-only\n    at fixture (/workspace/${candidate.file}:8:30)`,
        ],
      },
    ],
  };
  const execution = {
    setup: false,
    exitCode: 1,
    stdout: JSON.stringify({
      testResults: [{ name: `/workspace/${candidate.file}`, status: "failed" }],
    }),
  };
  Object.assign(receipt, { failure, executions: [execution] });
  Object.assign(row, {
    generationPassed: false,
    candidateAcceptancePassed: false,
    brokerStatus: { passed: true },
    host: {
      failureStage: "task_execution",
      failureCode: "budget-exhausted-without-checkpoint",
      candidateCheckpoint: {
        files: [
          {
            file: candidate.file,
            digest: candidate.digest,
            bytes: candidate.bytes,
          },
        ],
      },
    },
  });
  row.setup.receiptPath = "pack/setup.json";
  row.setup.receiptDigest = save(options.acceptanceDir, row.setup.receiptPath, {
    taskId: row.taskId,
    stage: "setup",
    pass: true,
  });
  row.candidateDelivery.passed = true;
  row.candidateDelivery.files[0].bytes = candidate.bytes;
  row.check.failure = failure;
  function bind() {
    row.check.receiptDigest = save(
      options.acceptanceDir,
      row.check.receiptPath,
      receipt,
    );
    save(options.acceptanceDir, `${row.sampleId}/result.json`, row);
    acceptance.samples = [row];
    acceptance.sourceSummaryDigest = save(
      options.deliveryDir,
      "summary.json",
      delivery,
    );
    save(options.acceptanceDir, "summary.json", acceptance);
  }
  bind();
  assert.deepEqual(
    repairMatrix([cell], root, "first", options.source).include,
    [cell],
  );
  const first = testedDraft(options);
  assert.deepEqual(first.evidence.files, [
    { file: candidate.file, digest: candidate.digest },
  ]);
  assert.match(first.evidence.messages[0], /getter is read-only/);
  row.passed = true;
  bind();
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 1),
    false,
  );
  row.passed = false;
  receipt.executions = [];
  bind();
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 1),
    false,
  );
  assert.throws(() => testedDraft(options), /no attributable/);
  receipt.executions = [execution];
  bind();
  fs.appendFileSync(
    path.join(options.acceptanceDir, row.check.receiptPath),
    " ",
  );
  assert.throws(
    () => canContinueRejectedDraft(options.acceptanceDir, acceptance, 1),
    /digest mismatch/,
  );
  bind();
  row.host.candidateCheckpoint.files[0].digest = hash("other candidate");
  bind();
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 1),
    false,
  );
  row.host.candidateCheckpoint.files[0].digest = candidate.digest;
  const predecessor = {
    ...first.evidence,
    checkReceiptDigest: hash("previous acceptance"),
  };
  delivery.verifiedRepair = acceptance.verifiedRepair = true;
  row.verifiedRepair = delivery.samples[0].verifiedRepair = predecessor;
  bind();
  assert.deepEqual(
    repairMatrix([cell], options.acceptanceDir, "first", options.source, 2)
      .include,
    [cell],
  );
  assert.equal(
    testedDraft({ ...options, repairRound: 2 }).evidence
      .firstPassCheckReceiptDigest,
    predecessor.checkReceiptDigest,
  );
  delivery.samples[0].verifiedRepair = {
    ...predecessor,
    checkReceiptDigest: hash("wrong predecessor"),
  };
  bind();
  assert.throws(() => testedDraft({ ...options, repairRound: 2 }));
  acceptance.repairRound = delivery.repairRound = 2;
  bind();
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 2),
    false,
  );
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 3),
    false,
  );
});
test("manual CLI correction requires both the budget-exhausted process and independent rejection of the same bytes", (t) => {
  function arrange(change = () => {}) {
    const { save, row, candidate, options } = fixture(t, "candidate", "cli");
    const load = (dir, p = "summary.json") =>
      JSON.parse(fs.readFileSync(path.join(dir, p)));
    const delivery = load(options.deliveryDir),
      acceptance = load(options.acceptanceDir);
    const session = "headless-fixture",
      model = "frozen-model",
      turns = 1;
    const events = [
      {
        type: "system",
        subtype: "init",
        session_id: session,
        max_turns: turns,
        model,
        provider: "custom",
      },
      { type: "model_response_summary" },
      { type: "iteration_budget_exhausted", budget: turns },
      {
        type: "result",
        subtype: "error_max_turns",
        is_error: true,
        session_id: session,
        num_turns: turns,
        usage: {
          input_tokens: 10,
          output_tokens: 2,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
        budget_recovery: {
          reason: "turn_budget_exhausted",
          can_resume: false,
          saved_files: [{ path: candidate.file, digest: candidate.digest }],
        },
      },
    ];
    const processReceipt = {
      command: "/bin/node",
      args: [
        "bin/chainlesschain.js",
        "agent",
        "--max-turns",
        "1",
        "--output-format",
        "stream-json",
        "--ephemeral",
      ],
      ok: false,
      exitCode: 3,
      signal: null,
      error: null,
      timedOut: false,
      aborted: false,
      outputLimit: false,
    };
    const request = {
      taskId: row.sampleId,
      id: 1,
      errorCode: null,
      response: { status: 200 },
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    };
    const stream = (records) =>
      records.map((e) => JSON.stringify(e)).join("\n") + "\n";
    const after = {
      [candidate.file]: {
        type: "file",
        bytes: candidate.bytes,
        digest: candidate.digest,
      },
    };
    Object.assign(delivery, {
      entry: "cli",
      executionBudgets: { modelTurns: turns, physicalRequests: 2 },
      modelTransport: { provider: "lk", runtimeProvider: "custom", model },
    });
    const host = { passed: false, restartRequired: false, failure: null };
    const brokerStatus = {
      passed: true,
      poisoned: null,
      errorCode: null,
      physicalRequestsStarted: 1,
      usageCompleteRequests: 1,
    };
    Object.assign(delivery.samples[0], {
      actualEntry: "cli",
      actualPlatform: "darwin",
      generationPassed: false,
      failure: "iteration-budget-exhausted",
      host,
      brokerStatus,
    });
    Object.assign(row, {
      generationPassed: false,
      candidateAcceptancePassed: false,
      host,
      brokerStatus,
      generationAssessment: {
        dialect: "one-shot",
        recoveryVerified: true,
        terminal: verifyAgentTerminal(stream(events)),
      },
      frozenSourceAssessment: { exact: true, contentVerified: true },
    });
    row.candidateDelivery.passed = true;
    Object.assign(row.candidateDelivery.files[0], {
      bytes: candidate.bytes,
      changed: true,
    });
    const receipt = load(options.acceptanceDir, row.check.receiptPath);
    const execution = {
      setup: false,
      exitCode: 1,
      signal: null,
      error: null,
      stdout: JSON.stringify({
        testResults: [
          { status: "failed", name: "/workspace/" + candidate.file },
        ],
      }),
    };
    Object.assign(receipt, {
      isolation: "docker",
      tests: [{ kind: "baseline", total: 2, passed: 2, failed: 0 }],
      executions: [execution],
    });
    const setup = { taskId: row.taskId, stage: "setup", pass: true };
    row.setup.receiptPath = "pack/setup.json";
    const capture = { stdout: stream(events) };
    change({
      events,
      processReceipt,
      request,
      after,
      delivery,
      acceptance,
      row,
      receipt,
      execution,
      capture,
      candidate,
      setup,
    });
    for (const [file, value] of Object.entries({
      "commands/model.process.json": processReceipt,
      "commands/model.stdout.log": capture.stdout,
      "model-stream.ndjson": stream(events),
      "broker/request-1.receipt.json": request,
      "tree-after.json": after,
    })) {
      save(options.deliveryDir, row.sampleId + "/" + file, value);
    }
    row.check.receiptDigest = save(
      options.acceptanceDir,
      row.check.receiptPath,
      receipt,
    );
    row.setup.receiptDigest = save(
      options.acceptanceDir,
      row.setup.receiptPath,
      setup,
    );
    acceptance.samples = [row];
    acceptance.sourceSummaryDigest = save(
      options.deliveryDir,
      "summary.json",
      delivery,
    );
    save(options.acceptanceDir, row.sampleId + "/result.json", row);
    save(options.acceptanceDir, "summary.json", acceptance);
    return { options, acceptance, candidate };
  }
  const { options, acceptance, candidate } = arrange();
  assert.equal(
    canContinueRejectedDraft(options.acceptanceDir, acceptance, 1),
    false,
  );
  assert.deepEqual(testedDraft(options).evidence.files, [
    { file: candidate.file, digest: candidate.digest },
  ]);
  for (const [name, change] of [
    ["signal", (x) => (x.processReceipt.signal = "SIGTERM")],
    ["timeout", (x) => (x.processReceipt.timedOut = true)],
    ["aborted", (x) => (x.processReceipt.aborted = true)],
    ["truncated", (x) => (x.processReceipt.outputLimit = true)],
    ["wrong exit", (x) => (x.processReceipt.exitCode = 0)],
    ["model-only budget event", (x) => (x.capture.stdout = "provider error")],
    [
      "transport failure terminal",
      (x) => {
        x.events.at(-1).subtype = "error";
        x.capture.stdout =
          x.events.map((e) => JSON.stringify(e)).join("\n") + "\n";
      },
    ],
    ["unsettled broker", (x) => (x.row.brokerStatus.usageCompleteRequests = 0)],
    [
      "unsettled tool",
      (x) => {
        x.events.splice(1, 0, {
          type: "tool_use",
          id: "open",
          tool: "read_file",
        });
        x.capture.stdout =
          x.events.map((e) => JSON.stringify(e)).join("\n") + "\n";
      },
    ],
    ["missing physical usage", (x) => (x.request.usage = null)],
    ["provider error", (x) => (x.request.response.status = 503)],
    [
      "changed final tree",
      (x) => (x.after[x.candidate.file].digest = hash("later")),
    ],
    [
      "wrong declared saved digest",
      (x) => {
        x.events.at(-1).budget_recovery.saved_files[0].digest = hash("other");
        x.capture.stdout =
          x.events.map((e) => JSON.stringify(e)).join("\n") + "\n";
      },
    ],
    ["different native entry", (x) => (x.delivery.entry = "vscode")],
    ["frozen source unchecked", (x) => delete x.row.frozenSourceAssessment],
    ["setup not verified", (x) => (x.row.setup.pass = false)],
    ["missing baseline", (x) => (x.receipt.tests = [])],
    ["candidate not run", (x) => (x.receipt.executions = [])],
    [
      "another failing suite",
      (x) =>
        (x.execution.stdout = JSON.stringify({
          testResults: [{ name: "/workspace/other.test.js", status: "failed" }],
        })),
    ],
    [
      "candidate passed",
      (x) => {
        x.row.check.pass = true;
        x.row.candidateAcceptancePassed = true;
        x.receipt.pass = true;
      },
    ],
    [
      "cleanup failure",
      (x) => {
        x.receipt.cleanupFailure = x.row.check.cleanupFailure =
          "worker cleanup";
      },
    ],
  ]) {
    const fixture = arrange(change);
    assert.throws(() => testedDraft(fixture.options), undefined, name);
  }
  fs.appendFileSync(path.join(options.deliveryDir, candidate.path), "changed");
  assert.throws(() => testedDraft(options), /digest mismatch/);
  const finished = arrange((x) => {
    x.delivery.verifiedRepair = x.acceptance.verifiedRepair = true;
    x.delivery.repairRound = x.acceptance.repairRound = 2;
  });
  assert.throws(
    () => testedDraft({ ...finished.options, repairRound: 2 }),
    /second correction requires/,
  );
  assert.throws(
    () => testedDraft({ ...finished.options, repairRound: 3 }),
    /invalid correction round/,
  );
});
for (const stage of ["candidate", "mutation", "document"])
  test(`same-entry repair verifies ${stage} receipts and draft bytes`, (t) => {
    const { root, options, row, candidate, cell } = fixture(t, stage);
    assert.deepEqual(repairMatrix([cell], root, "first", options.source), {
      include: [cell],
    });
    assert.deepEqual(
      repairMatrix([cell], options.acceptanceDir, "first", options.source),
      { include: [cell] },
    );
    assert.throws(
      () => repairMatrix([], options.acceptanceDir, "first", options.source),
      /outside the repair matrix/,
    );
    const { evidence } = testedDraft(options);
    assert.deepEqual(
      evidence.messages,
      stage === "candidate"
        ? ["fixture mismatch"]
        : stage === "document"
          ? ["Provide the fingerprint command."]
          : [],
    );
    assert.doesNotMatch(JSON.stringify(evidence), /private-control/);
    assert.throws(() => testedDraft({ ...options, group: "win32-cli" }));
    fs.appendFileSync(path.join(options.deliveryDir, candidate.path), " ");
    assert.throws(() => testedDraft(options), /digest mismatch/);
    for (const changed of [
      { passed: true },
      { generationPassed: false },
      { setup: { pass: false } },
      { check: { pass: false, failure: { stage: "baseline" } } },
    ])
      assert.equal(repairableCandidate({ ...row, ...changed }), false);
  });
test("a corrected result must be bound to its failed first-pass receipt", () => {
  const prior = {
      sampleId: "verify-09",
      passed: false,
      checkReceiptDigest: hash("original"),
    },
    row = {
      sampleId: prior.sampleId,
      passed: true,
      firstPassCheckReceiptDigest: prior.checkReceiptDigest,
    };
  const original = { passed: 28, total: 45, samples: [prior] },
    corrections = { complete: true, samples: [row] };
  assert.equal(
    verifiedRepairOutcome(original, corrections).passedAfterRepair,
    29,
  );
  assert.throws(() =>
    verifiedRepairOutcome(original, {
      ...corrections,
      samples: [{ ...row, firstPassCheckReceiptDigest: hash("other") }],
    }),
  );
});
for (const stage of ["candidate", "document"])
  test(`a second ${stage} correction loads only the independently rejected first correction and stops at two`, (t) => {
    const { options, row } = fixture(t, stage);
    assert.throws(() => testedDraft({ ...options, repairRound: 2 }));
    const firstPass = testedDraft(options).evidence;
    const read = (dir) =>
      JSON.parse(fs.readFileSync(path.join(dir, "summary.json")));
    const write = (dir, name, value) =>
      fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
    const delivery = read(options.deliveryDir),
      acceptance = read(options.acceptanceDir);
    delivery.verifiedRepair = acceptance.verifiedRepair = true;
    firstPass.checkReceiptDigest = hash("earlier rejection");
    delivery.samples[0].verifiedRepair = firstPass;
    row.verifiedRepair = firstPass;
    acceptance.samples = [row];
    write(options.acceptanceDir, `${row.sampleId}/result.json`, row);
    function bind() {
      write(options.deliveryDir, "summary.json", delivery);
      acceptance.sourceSummaryDigest = hash(JSON.stringify(delivery));
      write(options.acceptanceDir, "summary.json", acceptance);
    }
    bind();
    assert.throws(() => testedDraft(options), /first-pass/);
    const { evidence } = testedDraft({ ...options, repairRound: 2 });
    assert.equal(
      evidence.firstPassCheckReceiptDigest,
      firstPass.checkReceiptDigest,
    );
    assert.equal(evidence.checkReceiptDigest, row.check.receiptDigest);
    assert.throws(() => testedDraft({ ...options, repairRound: 3 }));
    delivery.repairRound = 2;
    bind();
    assert.throws(
      () => testedDraft({ ...options, repairRound: 2 }),
      /requires a first correction/,
    );
  });
test("two-round results preserve first pass, bind consecutive checks and reject corrections after a pass", () => {
  const sampleId = "verify-04",
    initial = hash("first"),
    previous = hash("next");
  const original = {
    total: 8,
    passed: 7,
    samples: [{ sampleId, passed: false, checkReceiptDigest: initial }],
  };
  const first = {
    complete: true,
    samples: [
      {
        sampleId,
        passed: false,
        firstPassCheckReceiptDigest: initial,
        checkReceiptDigest: previous,
      },
    ],
  };
  const second = {
    complete: true,
    samples: [
      {
        sampleId,
        passed: true,
        firstPassCheckReceiptDigest: initial,
        precedingCheckReceiptDigest: previous,
      },
    ],
  };
  const outcome = verifiedRepairOutcome(original, first, second);
  assert.deepEqual(
    [
      outcome.firstPassPassed,
      outcome.passedAfterFirstCorrection,
      outcome.passedAfterRepair,
    ],
    [7, 7, 8],
  );
  second.samples[0].precedingCheckReceiptDigest = initial;
  assert.throws(
    () => verifiedRepairOutcome(original, first, second),
    /another draft/,
  );
  first.samples[0].passed = true;
  assert.throws(
    () => verifiedRepairOutcome(original, first, second),
    /unexpected second correction/,
  );
});
test("fresh native and first-run guidance checks digest binding and caller cancellation without changing the v11 profile", () => {
  const manifest = (name) =>
    JSON.parse(
      fs.readFileSync(
        new URL(
          `../../../docs/research/cli/verify01-package-sets/${name}.json`,
          import.meta.url,
        ),
      ),
    );
  const before = manifest("2026-12-11-lk-public184"),
    after = manifest("2026-12-12-lk-public184-verified-repair");
  assert.deepEqual(
    lkFollowupBudgets(after, "lk"),
    lkFollowupBudgets(before, "lk"),
  );
  for (const kind of ["task", "first-run"]) {
    assert.match(
      lkFollowupGuidance(after, "lk", "verify-09", kind),
      /public operation that consumes sourceRef.digest/,
    );
    assert.doesNotMatch(
      lkFollowupGuidance(before, "lk", "verify-09", kind),
      /public operation that consumes sourceRef.digest/,
    );
    assert.match(
      lkFollowupGuidance(after, "lk", "verify-19", kind),
      /what the blocked tool actually receives/,
    );
  }
});
