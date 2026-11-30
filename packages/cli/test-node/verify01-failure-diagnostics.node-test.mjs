import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseReviewTests } from "../scripts/verify01-review-runtime.mjs";

const failures = JSON.parse(
  fs.readFileSync(
    new URL(
      "./fixtures/verify01-46228995428-runner-failures.json",
      import.meta.url,
    ),
  ),
);

test("all 19 recorded runner failures remain failures and identify their actual stage", () => {
  assert.equal(failures.length, 19);
  for (const fixture of failures) {
    let captured;
    assert.throws(() => {
      try {
        parseReviewTests(fixture.result, fixture.options);
      } catch (error) {
        captured = error;
        throw error;
      }
    });
    assert.equal(
      captured.diagnostics.code,
      fixture.expectedCode,
      fixture.sampleId,
    );
    if (fixture.sampleId === "first-run-darwin-cli") {
      assert.equal(captured.diagnostics.code, "TEST_RUNNER_INTERRUPTED");
      assert.equal(captured.diagnostics.exitCode, 124);
      assert.equal(captured.diagnostics.stage, "mutation");
    }
    if (fixture.sampleId === "verify-15") {
      assert.equal(captured.diagnostics.code, "TEST_LOAD_FAILED");
      assert.match(
        captured.diagnostics.fileFailures[0].message,
        /Cannot find module/,
      );
    }
    if (fixture.expectedCode === "CANDIDATE_REGRESSION") {
      assert.equal(captured.diagnostics.stage, "candidate");
      assert.ok(captured.diagnostics.failedTests.length > 0);
    }
  }
});

test("strict parser still rejects malformed, empty, skipped and failed baseline reports", () => {
  const cases = [
    [
      { status: 0, stdout: "noise", stderr: "runner detail" },
      {},
      "TEST_REPORT_INVALID",
    ],
    [
      { status: 0, stdout: '{"numTotalTests":0,"testResults":[]}' },
      {},
      "TEST_CASES_MISSING",
    ],
    [
      {
        status: 1,
        stdout: JSON.stringify({
          numTotalTests: 1,
          numFailedTests: 1,
          numPassedTests: 0,
          success: false,
          testResults: [
            {
              assertionResults: [
                {
                  fullName: "baseline behavior",
                  status: "failed",
                  failureMessages: ["AssertionError: mismatch"],
                },
              ],
            },
          ],
        }),
      },
      { baseline: true },
      "BASELINE_REGRESSION",
    ],
  ];
  for (const [result, options, code] of cases) {
    assert.throws(
      () => parseReviewTests(result, options),
      (error) => error.diagnostics.code === code,
    );
  }
});
