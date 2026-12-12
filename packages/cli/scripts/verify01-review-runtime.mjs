/** Trusted operator acceptance code. Candidate code runs only in Docker.
 * Generated setup/check files inline these bytes; no mutable helper imports.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { stripVTControlCharacters } from "node:util";

// Frozen permission tests invoke real git; the slim image omits it.
export const REVIEW_IMAGE = "node:22.12.0-bookworm";
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_STAGE_MS = 10 * 60 * 1000;
const CLEANUP_RESERVE_MS = 40000;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Vitest's JSON reporter omits the structured assertion diff. This companion
// reporter runs only on the public source and never supplies a test verdict.
export class PublicAssertionReporter {
  reported = 0;
  onTestCaseResult(test) {
    if (this.reported >= 12) return;
    const failure = test.result();
    if (failure.state !== "failed") return;
    const diff = failure.errors?.find(
      (error) => typeof error.diff === "string",
    )?.diff;
    if (!diff) return;
    const lines = stripVTControlCharacters(diff).split("\n");
    // Scalar differences put values below the Expected/Received headings.
    const changed = (
      lines.some((line) => /^[-+] (?:Expected|Received):\s*$/u.test(line))
        ? lines
        : lines.filter((line) => /^[-+]\s/u.test(line))
    )
      .slice(0, 16)
      .map((line) => line.slice(0, 160))
      .join("\n")
      .slice(0, 1000);
    if (!changed) return;
    this.reported++;
    process.stderr.write(
      "VERIFY01_PUBLIC_DIFF " +
        JSON.stringify([test.module.moduleId, test.fullName, changed]) +
        "\n",
    );
  }
}
export function reviewTestSupport(read) {
  return [
    [
      "globalSetup",
      "packages/cli/test/global-setup/windows-sandbox-adapter-temp-root.js",
    ],
    ["setup", "packages/cli/test/setup/windows-sandbox-adapter-cleanup.js"],
    ["setup", "packages/cli/test/setup/agent-evolution-test-boundary.js"],
  ].map(([kind, file]) => ({
    kind,
    path: file,
    digest: `sha256:${hash(read(file))}`,
  }));
}
function requireCondition(condition, detail) {
  if (!condition) throw new Error(detail);
}

function regularFile(root, relative) {
  requireCondition(
    typeof relative === "string" &&
      relative
        .split("/")
        .every((part) => part && part !== "." && part !== "..") &&
      !/[\\:*?<>|"]/u.test(relative) &&
      !relative.includes("\u0000") &&
      !relative.startsWith("/"),
    "acceptance path must be an exact relative file",
  );
  let current = root;
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    requireCondition(
      !fs.lstatSync(current).isSymbolicLink(),
      "acceptance path traverses a link",
    );
  }
  const stat = fs.statSync(current);
  requireCondition(
    stat.isFile() && stat.nlink === 1 && stat.size <= 16 * 1024 * 1024,
    "acceptance file must be a bounded regular file without hard-link aliases",
  );
  return current;
}

/** Allow host paths and Docker settings for the evaluator subprocess. The
 * container receives its own fixed environment.
 */
export function reviewEnvironment(input = process.env) {
  const result = {};
  for (const key of [
    "SystemRoot",
    "WINDIR",
    "PATH",
    "TEMP",
    "TMP",
    "TMPDIR",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "CC_VERIFY01_NPM_CACHE_DIR",
  ])
    if (input[key]) result[key] = input[key];
  return result;
}

export function reviewDockerArgs({
  workspace,
  control,
  containerName,
  setup = false,
  command,
  imageId,
  uid,
  gid,
  timeoutMs = MAX_STAGE_MS,
  npmCacheDir,
}) {
  requireCondition(
    /^sha256:[a-f0-9]{64}$/u.test(imageId || ""),
    "acceptance requires an externally pinned Docker image ID",
  );
  requireCondition(
    [uid, gid].every(
      (value) =>
        Number.isSafeInteger(value) && value >= 0 && value < 0xffffffff,
    ),
    "acceptance requires the Linux operator's numeric UID and GID",
  );
  const mountPaths = npmCacheDir
    ? [workspace, control, npmCacheDir]
    : [workspace, control];
  requireCondition(
    mountPaths.every((value) => path.isAbsolute(value)),
    "Docker mounts must be absolute",
  );
  requireCondition(
    !mountPaths.some(
      (value) => /[,\r\n]/u.test(value) || value.includes("\u0000"),
    ),
    "unsupported Docker mount path",
  );
  requireCondition(
    !npmCacheDir || (setup && command[0] === "npm" && command[1] === "ci"),
    "the npm cache is available only during locked dependency installation",
  );
  requireCondition(
    Number.isSafeInteger(timeoutMs) &&
      timeoutMs > 0 &&
      timeoutMs <= MAX_STAGE_MS,
    "container acceptance requires a bounded positive deadline",
  );
  return [
    "run",
    "--rm",
    "--init",
    // With all capabilities dropped, container root cannot write private
    // runner-owned bind mounts. Keep the operator's actual file identity.
    "--user",
    `${uid}:${gid}`,
    "--name",
    containerName,
    "--network",
    setup ? "bridge" : "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "256",
    "--memory",
    "4g",
    "--cpus",
    "2",
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=1g",
    "--mount",
    `type=bind,source=${workspace},target=/workspace${setup ? "" : ",readonly"}`,
    "--mount",
    `type=bind,source=${control},target=/review,readonly`,
    ...(npmCacheDir
      ? ["--mount", `type=bind,source=${npmCacheDir},target=/tmp/npm-cache`]
      : []),
    "--workdir",
    "/workspace",
    "--env",
    "HOME=/tmp/review-home",
    "--env",
    "CI=1",
    imageId,
    // The daemon's PID namespace keeps its own deadline even if an outer
    // evaluator cancellation kills the Docker client before finally can run.
    "timeout",
    "--signal=TERM",
    "--kill-after=5s",
    `${Math.max(1, timeoutMs - 5000) / 1000}s`,
    ...command,
  ];
}

function isReviewAssertion(message) {
  return (
    /^AssertionError(?:\s*\[[^\]]+\])?(?::|\b)/mu.test(message) ||
    // Vitest serializes rejects/resolves assertion failures as Error.
    // Require its assertion frame as well as the mismatch message;
    // arbitrary Error, import and rejected application errors fail.
    (/^Error: (?:promise (?:resolved|rejected)[^\n]*instead of|expected [^\n]* to )/u.test(
      message,
    ) &&
      /at _Assertion\.__VITEST_(?:REJECTS|RESOLVES)__ \([^\n]*[/\\]@vitest[/\\]expect[/\\]/u.test(
        message,
      ))
  );
}

function parseReviewTestsRaw(
  result,
  { mutant = false, baseline = false } = {},
) {
  requireCondition(
    !result.error && !result.signal,
    "test runner failed or timed out",
  );
  let report;
  try {
    report = JSON.parse(result.stdout.trim());
  } catch {
    throw new Error("test runner did not emit one valid JSON report");
  }
  const cases = (report.testResults || []).flatMap(
    (file) => file.assertionResults || [],
  );
  requireCondition(
    cases.length > 0 && report.numTotalTests === cases.length,
    "acceptance requires executed test cases",
  );
  requireCondition(
    cases.every((test) =>
      (baseline
        ? ["passed", "failed", "pending", "skipped"]
        : ["passed", "failed"]
      ).includes(test.status),
    ) &&
      (baseline || report.numPendingTests === 0) &&
      (report.numTodoTests || 0) === 0,
    "skipped, pending, todo or empty tests cannot pass acceptance",
  );
  if (mutant) {
    requireCondition(
      result.status === 1 &&
        report.numFailedTests > 0 &&
        report.success === false,
      "candidate tests did not reject the behavioral mutant",
    );
    requireCondition(
      cases.some(
        (test) =>
          test.status === "failed" &&
          (test.failureMessages || []).some((message) =>
            isReviewAssertion(message),
          ),
      ),
      "mutant failure must include an assertion, not a syntax/import/runner error",
    );
    requireCondition(
      (report.testResults || []).every(
        (file) =>
          !file.message ||
          !/SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND|Failed to load/iu.test(
            file.message,
          ),
      ),
      "mutant failed because of loading rather than behavior",
    );
  } else {
    requireCondition(
      result.status === 0 &&
        report.success === true &&
        report.numFailedTests === 0 &&
        report.numPassedTests > 0 &&
        report.numPassedTests + (baseline ? report.numPendingTests : 0) ===
          cases.length,
      "candidate or baseline regression failed",
    );
  }
  return {
    total: cases.length,
    passed: report.numPassedTests,
    failed: report.numFailedTests,
  };
}

/** Keep the strict verdict, but retain the failing stage and bounded diagnostics. */
export function parseReviewTests(result, options = {}) {
  let report;
  try {
    report = JSON.parse((result.stdout || "").trim());
  } catch {
    // The strict parser below reports an invalid runner result.
  }
  try {
    requireCondition(
      ![124, 137, 143].includes(result.status),
      "test runner failed or timed out",
    );
    return parseReviewTestsRaw(result, options);
  } catch (error) {
    const files = Array.isArray(report?.testResults) ? report.testResults : [];
    const publicDifferences = new Map();
    if (!options.baseline && !options.mutant) {
      for (const match of String(result.stderr ?? "").matchAll(
        /^VERIFY01_PUBLIC_DIFF (.{1,8192})$/gmu,
      )) {
        try {
          const record = JSON.parse(match[1]);
          if (
            Array.isArray(record) &&
            record.length === 3 &&
            record.every((field) => typeof field === "string")
          ) {
            publicDifferences.set(
              JSON.stringify(record.slice(0, 2)),
              record[2].slice(0, 1000),
            );
          }
        } catch {
          /* Diagnostic output cannot change the verdict. */
        }
      }
    }
    const fileFailures = files
      .filter((file) => file.message)
      .slice(0, 10)
      .map((file) => ({
        name: file.name,
        message: String(file.message).slice(-4000),
      }));
    const failedTests = files
      .flatMap((file) =>
        (file.assertionResults || [])
          .filter((test) => test.status === "failed")
          .map((test) => ({
            test,
            difference: publicDifferences.get(
              JSON.stringify([
                file.name,
                [
                  ...(Array.isArray(test.ancestorTitles)
                    ? test.ancestorTitles
                    : []),
                  test.title,
                ]
                  .filter(Boolean)
                  .join(" > "),
              ]),
            ),
          })),
      )
      .slice(0, 20)
      .map(({ test, difference }) => ({
        name: test.fullName || test.title,
        ...(difference ? { difference } : {}),
        outcome: (test.failureMessages || []).some(isReviewAssertion)
          ? "assertion_failure"
          : "non_assertion_failure",
        messages: (test.failureMessages || [])
          .slice(0, 2)
          .map((m) => String(m).slice(0, 4000)),
      }));
    const timedOut =
      result.error || result.signal || [124, 137, 143].includes(result.status);
    const code = timedOut
      ? "TEST_RUNNER_INTERRUPTED"
      : !report
        ? "TEST_REPORT_INVALID"
        : fileFailures.length && !report.numTotalTests
          ? "TEST_LOAD_FAILED"
          : !report.numTotalTests
            ? "TEST_CASES_MISSING"
            : /skipped, pending/u.test(error.message)
              ? "TEST_CASES_SKIPPED"
              : options.mutant
                ? "MUTANT_NOT_REJECTED_BY_ASSERTION"
                : options.baseline
                  ? "BASELINE_REGRESSION"
                  : "CANDIDATE_REGRESSION";
    // Count all cases before truncating the detailed operator samples.
    const cases = files.flatMap((file) => file.assertionResults || []);
    const failed = cases.filter((test) => test.status === "failed");
    const assertionFailures = failed.filter((test) =>
      (test.failureMessages || []).some(isReviewAssertion),
    ).length;
    const survived =
      options.mutant &&
      result.status === 0 &&
      report?.success === true &&
      report.numFailedTests === 0 &&
      report.numTotalTests === cases.length &&
      report.numPassedTests === cases.length &&
      cases.length > 0 &&
      cases.every((test) => test.status === "passed");
    let outcome;
    if (
      [
        "CANDIDATE_REGRESSION",
        "BASELINE_REGRESSION",
        "MUTANT_NOT_REJECTED_BY_ASSERTION",
      ].includes(code)
    ) {
      if (survived) outcome = "behavior_change_survived";
      else if (failed.length) {
        outcome =
          assertionFailures === failed.length
            ? "assertion_failure"
            : assertionFailures === 0
              ? "non_assertion_failure"
              : "mixed_test_failures";
      }
    }
    error.diagnostics = {
      code,
      stage: options.mutant
        ? "mutation"
        : options.baseline
          ? "baseline"
          : "candidate",
      ...(outcome
        ? {
            outcome,
            assertionFailures,
            nonAssertionFailures: failed.length - assertionFailures,
          }
        : {}),
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      error: result.error?.message ?? null,
      total: report?.numTotalTests ?? null,
      failedTests,
      fileFailures,
      stdoutTail: String(result.stdout || "").slice(-2000),
      stderrTail: String(result.stderr || "").slice(-4000),
    };
    throw error;
  }
}

export function applyReviewMutation(source, mutant) {
  const alternatives =
    mutant.alternatives === undefined ? [] : mutant.alternatives;
  requireCondition(Array.isArray(alternatives), "invalid behavioral mutation");
  const variants = [mutant, ...alternatives];
  requireCondition(
    variants.every(
      (variant) =>
        variant != null &&
        typeof variant.find === "string" &&
        variant.find.length > 0 &&
        typeof variant.replace === "string" &&
        variant.find !== variant.replace,
    ) &&
      new Set(variants.map((variant) => variant.find)).size === variants.length,
    "invalid behavioral mutation",
  );
  // Explicit source-version anchors are alternatives, never fallback attempts.
  // More than one present anchor or any repeated occurrence is ambiguous.
  const matches = variants
    .map(({ find, replace }) => ({
      find,
      replace,
      offset: source.indexOf(find),
    }))
    .filter(({ offset }) => offset >= 0);
  requireCondition(
    matches.length === 1 &&
      source.indexOf(matches[0].find, matches[0].offset + 1) < 0,
    `mutation ${mutant.name} no longer has one exact match; independent re-review required`,
  );
  const { find, replace, offset } = matches[0];
  return source.slice(0, offset) + replace + source.slice(offset + find.length);
}

export function reviewStageDeadline(now, externalDeadline) {
  const outer = externalDeadline ?? now + MAX_STAGE_MS + CLEANUP_RESERVE_MS;
  requireCondition(
    Number.isSafeInteger(now) && Number.isSafeInteger(outer),
    "acceptance requires a valid evaluator deadline",
  );
  const deadline = Math.min(now + MAX_STAGE_MS, outer - CLEANUP_RESERVE_MS);
  requireCondition(
    deadline > now,
    "remaining task budget cannot provide container cleanup time",
  );
  return deadline;
}

function controller(workspace, spec, execute = spawnSync, externalDeadline) {
  const deadline = reviewStageDeadline(Date.now(), externalDeadline);
  // This is not the task's review root and is never mounted writable in a test.
  const control = fs.mkdtempSync(
    path.join(os.tmpdir(), "cc-verify01-control-"),
  );
  const executions = [];
  const containerNames = new Set();
  requireCondition(
    /^sha256:[a-f0-9]{64}$/u.test(spec.imageId || ""),
    "acceptance requires an externally pinned Docker image ID",
  );
  function run(command, { setup = false, npmCacheDir } = {}) {
    const containerName = `cc-verify01-${randomUUID()}`;
    const started = Date.now();
    const timeoutMs = deadline - started;
    requireCondition(timeoutMs > 0, "acceptance stage deadline exhausted");
    containerNames.add(containerName);
    const result = execute(
      "docker",
      reviewDockerArgs({
        workspace,
        control,
        containerName,
        setup,
        command,
        imageId: spec.imageId,
        uid: process.getuid(),
        gid: process.getgid(),
        timeoutMs,
        npmCacheDir,
      }),
      {
        env: reviewEnvironment(),
        encoding: "utf8",
        shell: false,
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT,
        windowsHide: true,
      },
    );
    executions.push({
      command,
      setup,
      ms: Date.now() - started,
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      stdout: result.stdout || "",
      stderr: result.stderr || "",
      error: result.error?.message || null,
    });
    if (result.error || result.signal) {
      const fence = (args) =>
        execute("docker", args, {
          env: reviewEnvironment(),
          encoding: "utf8",
          shell: false,
          timeout: 15000,
          maxBuffer: MAX_OUTPUT,
          windowsHide: true,
        });
      const removal = fence(["rm", "--force", containerName]);
      if (removal.status !== 0 || removal.error || removal.signal) {
        const inspection = fence(["container", "inspect", containerName]);
        requireCondition(
          !inspection.error &&
            !inspection.signal &&
            inspection.status === 1 &&
            String(inspection.stderr || "").trim() ===
              `Error response from daemon: No such container: ${containerName}`,
          "acceptance container cleanup is unconfirmed",
        );
      }
    }
    containerNames.delete(containerName);
    return result;
  }
  function tests(files, mutant = false, baseline = false) {
    files.forEach((file) => regularFile(workspace, file));
    for (const support of spec.testSupport) {
      const bytes = fs.readFileSync(regularFile(workspace, support.path));
      requireCondition(
        `sha256:${hash(bytes)}` === support.digest,
        "frozen test setup support changed",
      );
    }
    // A locked external config prevents task-controlled Vitest include/exclude,
    // passWithNoTests, reporters and setup files from redefining acceptance.
    fs.writeFileSync(
      path.join(control, "vitest.config.mjs"),
      `export default ${JSON.stringify({
        test: {
          root: "/workspace",
          include: files,
          globals: true,
          pool: "forks",
          maxWorkers: 1,
          testTimeout: 90000,
          hookTimeout: 120000,
          teardownTimeout: 30000,
          passWithNoTests: false,
          cache: false,
          setupFiles: spec.testSupport
            .filter((file) => file.kind === "setup")
            .map((file) => `/workspace/${file.path}`),
          globalSetup: spec.testSupport
            .filter((file) => file.kind === "globalSetup")
            .map((file) => `/workspace/${file.path}`),
        },
      })};\n`,
    );
    const reporters = ["--reporter=json"];
    if (!mutant && !baseline) {
      const reporter = "public-assertion-reporter.mjs";
      fs.writeFileSync(
        path.join(control, reporter),
        `import { stripVTControlCharacters } from "node:util";\nexport default ${PublicAssertionReporter.toString()}\n`,
      );
      reporters.push(`--reporter=/review/${reporter}`);
    }
    return parseReviewTests(
      run([
        "node",
        "/workspace/node_modules/vitest/vitest.mjs",
        "run",
        "--config",
        "/review/vitest.config.mjs",
        "--configLoader",
        "native",
        ...reporters,
      ]),
      { mutant, baseline },
    );
  }
  function close() {
    requireCondition(
      containerNames.size === 0,
      "acceptance has an unfenced container",
    );
    fs.rmSync(control, { recursive: true });
  }
  return { run, tests, close, executions, control };
}

function verifyDocument(workspace, spec, runner) {
  const body = fs.readFileSync(
    regularFile(workspace, spec.expectedFiles[0]),
    "utf8",
  );
  requireCondition(
    body.trim().length >= 300,
    "runbook must contain substantive operating instructions",
  );
  for (const expression of [
    "task-outcome-report\\.mjs",
    "--fingerprint",
    "INSUFFICIENT_EVIDENCE",
    "(?:null|unknown|未知)",
    "(?:退出|exit|code)[^\\n]{0,40}2",
    "(?:不得|禁止|not|never)[^\\n]{0,60}(?:PASS|改善)",
  ])
    requireCondition(
      new RegExp(expression, "iu").test(body),
      `runbook misses ${expression}`,
    );
  // The frozen project predates this plan directory. It is evaluator input,
  // pinned in the generated script and mounted read-only outside the project.
  fs.writeFileSync(
    path.join(runner.control, "plan.json"),
    JSON.stringify(spec.frozenPlan),
  );
  const plan = "/review/plan.json";
  const script = "packages/cli/scripts/task-outcome-report.mjs";
  const fingerprint = runner.run([
    "node",
    script,
    "--plan",
    plan,
    "--fingerprint",
  ]);
  requireCondition(
    fingerprint.status === 0 && /sha256:[a-f0-9]{64}/u.test(fingerprint.stdout),
    "real fingerprint command failed",
  );
  const empty = runner.run([
    "node",
    script,
    "--plan",
    plan,
    "--plan-digest",
    fingerprint.stdout.trim(),
  ]);
  requireCondition(
    empty.status === 2 && !empty.error && !empty.signal,
    "missing observations must return exit 2",
  );
  const report = JSON.parse(empty.stdout);
  requireCondition(
    report.status === "INSUFFICIENT_EVIDENCE" &&
      report.task.observed === 0 &&
      report.task.missing === 36 &&
      report.firstRun.missing === 9 &&
      report.task.totalCost === null,
    "real missing-sample/unknown-cost report changed",
  );
  return {
    fingerprint: fingerprint.stdout.trim(),
    missingTaskSamples: 36,
    missingFirstRunSamples: 9,
  };
}

export function runReviewStage(
  workspaceInput,
  spec,
  stage,
  { execute = spawnSync, deadline } = {},
) {
  const workspace = fs.realpathSync(workspaceInput);
  requireCondition(
    stage === "setup" || stage === "check" || stage === "candidate-preflight",
    "unknown review stage",
  );
  requireCondition(
    process.platform === "linux",
    "this Docker acceptance pack supports Linux strata only; native IDE/Windows/macOS reviews remain separate",
  );
  requireCondition(/^verify-\d{2}$/u.test(spec.taskId), "unknown review task");
  const runner = controller(workspace, spec, execute, deadline);
  const receipt = {
    scope: "verify01-operator-acceptance",
    taskId: spec.taskId,
    stage,
    productionAttested: false,
    providerAssessed: false,
    isolation: "docker",
    imageReference: REVIEW_IMAGE,
    imageId: spec.imageId,
    operator: { uid: process.getuid(), gid: process.getgid() },
    tests: [],
    mutations: [],
    executions: runner.executions,
  };
  let sourceFile, original;
  try {
    const version = runner.run(["node", "--version"]);
    requireCondition(
      version.status === 0 && version.stdout.trim() === "v22.12.0",
      "pinned acceptance image does not supply Node 22.12.0",
    );
    if (stage === "setup") {
      requireCondition(
        spec.expectedFiles.every(
          (file) => !fs.existsSync(path.join(workspace, file)),
        ),
        "setup must not preinstall answer deliverables",
      );
      const npmCacheDir = process.env.CC_VERIFY01_NPM_CACHE_DIR;
      const installation = runner.run(
        [
          "npm",
          "ci",
          "--workspace",
          "packages/cli",
          // In the frozen project happy-dom belongs to the desktop workspace,
          // although its tests are imported by CLI/IDE acceptance modules.
          "--workspace",
          "desktop-app-vue",
          "--include-workspace-root=false",
          "--legacy-peer-deps",
          "--ignore-scripts",
          "--no-audit",
          "--no-fund",
          "--cache",
          "/tmp/npm-cache",
          ...(npmCacheDir ? ["--prefer-offline"] : []),
          "--userconfig",
          "/dev/null",
        ],
        { setup: true, npmCacheDir },
      );
      requireCondition(
        installation.status === 0 &&
          !installation.error &&
          !installation.signal,
        "locked dependency installation failed",
      );
      // npm lifecycle hooks stay disabled. Explicitly invoke only the locked
      // CLI-resolved SQLite package's prebuild installer, before any candidate
      // exists. The frozen lockfile may hoist this dependency to the root or
      // place it below the CLI workspace. Resolve the package and its installer
      // from the same CLI authority used by the evaluator; never mutate npm's
      // locked dependency tree to manufacture a second copy.
      const native = runner.run(
        [
          "node",
          "--input-type=commonjs",
          "--eval",
          'const path=require("node:path"),{createRequire}=require("node:module"),cliRequire=createRequire("/workspace/packages/cli/package.json"),packageFile=cliRequire.resolve("better-sqlite3/package.json"),packageRequire=createRequire(packageFile); process.chdir(path.dirname(packageFile)); packageRequire(packageRequire.resolve("prebuild-install/bin.js"));',
        ],
        { setup: true },
      );
      requireCondition(
        native.status === 0 && !native.error && !native.signal,
        "locked SQLite native prebuild installation failed",
      );
      const nativeProbe = runner.run([
        "node",
        "--input-type=commonjs",
        "--eval",
        'const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{createRequire}=require("node:module"),cliRequire=createRequire("/workspace/packages/cli/package.json"),packageFile=cliRequire.resolve("better-sqlite3/package.json"),packageDir=path.dirname(packageFile),Database=cliRequire("better-sqlite3"); const db=new Database(":memory:"); try { if(db.prepare("select 42 as value").get().value!==42) throw new Error("SQLite native probe failed"); } finally { db.close(); } const bytes=fs.readFileSync(path.join(packageDir,"build/Release/better_sqlite3.node")); console.log(JSON.stringify({sha256:crypto.createHash("sha256").update(bytes).digest("hex"),sqliteVerified:true,packageFile}));',
      ]);
      requireCondition(
        nativeProbe.status === 0 && !nativeProbe.error && !nativeProbe.signal,
        "installed SQLite native prebuild cannot execute",
      );
      receipt.nativeDependency = JSON.parse(nativeProbe.stdout.trim());
      if (spec.baselineTests.length)
        receipt.tests.push({
          kind: "baseline",
          ...runner.tests(spec.baselineTests, false, true),
        });
    } else if (stage === "candidate-preflight" && !spec.mutants?.length) {
      receipt.tests.push({
        kind: "candidate",
        ...runner.tests(spec.expectedFiles),
      });
    } else if (spec.doc) {
      receipt.document = verifyDocument(workspace, spec, runner);
      receipt.tests.push({
        kind: "baseline",
        ...runner.tests(spec.baselineTests, false, true),
      });
    } else {
      if (stage === "check")
        receipt.tests.push({
          kind: "baseline",
          ...runner.tests(spec.baselineTests, false, true),
        });
      receipt.tests.push({
        kind: "candidate",
        ...runner.tests(spec.expectedFiles),
      });
      sourceFile = regularFile(workspace, spec.sourcePath);
      original = fs.readFileSync(sourceFile);
      requireCondition(
        spec.mutants.length > 0,
        "behavioral mutants are required",
      );
      for (const mutant of spec.mutants) {
        const mutation = { name: mutant.name };
        try {
          const changed = applyReviewMutation(
            original.toString("utf8"),
            mutant,
          );
          mutation.sourceSha256 = hash(Buffer.from(changed));
          fs.writeFileSync(sourceFile, changed);
          const syntax = runner.run([
            "node",
            "--check",
            `/workspace/${spec.sourcePath}`,
          ]);
          requireCondition(
            syntax.status === 0 && !syntax.error && !syntax.signal,
            "behavioral mutation has invalid syntax",
          );
          receipt.mutations.push({
            ...mutation,
            ...runner.tests(spec.expectedFiles, true),
          });
        } catch (error) {
          receipt.failedMutation = { ...mutation, failure: error.message };
          throw error;
        }
        fs.writeFileSync(sourceFile, original);
      }
    }
    receipt.pass = true;
    receipt.detail =
      stage === "candidate-preflight"
        ? spec.mutants?.length
          ? "Candidate tests passed on the original source and detected the preflight behavior change."
          : "Candidate tests passed on the unchanged source."
        : "Independent operator checks passed; this is not a provider or task-outcome sample.";
  } catch (error) {
    receipt.pass = false;
    receipt.detail = error.message;
    receipt.failure = error.diagnostics;
  } finally {
    if (sourceFile && original) {
      requireCondition(
        regularFile(workspace, spec.sourcePath) === sourceFile,
        "mutated source identity changed before restoration",
      );
      fs.writeFileSync(sourceFile, original);
    }
    try {
      runner.close();
    } catch (error) {
      receipt.cleanupFailure = error.message;
      receipt.detail = [receipt.pass ? null : receipt.detail, error.message]
        .filter(Boolean)
        .join("\n");
      receipt.pass = false;
    }
  }
  return receipt;
}
