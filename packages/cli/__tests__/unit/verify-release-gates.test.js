import { describe, expect, it } from "vitest";
import {
  assertGateJobs,
  jobPlatform,
  verifyWorkflowGate,
} from "../../scripts/verify-release-gates.mjs";

const gate = {
  workflow: "cli-ci.yml",
  name: "CLI CI",
  platforms: ["linux", "windows", "macos"],
};

function job(name, labels = []) {
  return { name, labels, status: "completed", conclusion: "success" };
}

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

function capacityFixture({
  attempt = 2,
  current,
  previous,
  missingNotes = [],
} = {}) {
  const sha = "release-sha";
  const macos = (id) => ({
    ...job("verify-cli (macos-15)", ["macos-15"]),
    head_sha: sha,
    id,
    conclusion: "cancelled",
    runner_id: 0,
    steps: [],
  });
  const refusal = {
    ...job("Test-only PM exploration recovery three-OS aggregate"),
    head_sha: sha,
    conclusion: "failure",
    steps: [
      {
        name: "Refuse an incomplete PM recovery platform matrix",
        conclusion: "failure",
      },
    ],
  };
  const base = [
    { ...job("verify-cli (ubuntu-latest)", ["ubuntu-latest"]), head_sha: sha },
    {
      ...job("verify-cli (windows-latest)", ["windows-latest"]),
      head_sha: sha,
    },
  ];
  const run = {
    id: 80,
    head_sha: sha,
    run_attempt: attempt,
    status: "completed",
    conclusion: "failure",
  };
  const fetchImpl = async (url) => {
    if (url.includes("/workflows/")) return response({ workflow_runs: [run] });
    if (url.includes("/attempts/"))
      return response({ jobs: previous ? previous(macos(81)) : [macos(81)] });
    if (url.includes("/check-runs/")) {
      const id = Number(url.match(/check-runs\/(\d+)/)[1]);
      return response(
        missingNotes.includes(id)
          ? []
          : [
              {
                message:
                  "The job was not acquired by Runner of type hosted even after multiple attempts",
              },
              {
                message:
                  "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.",
              },
            ],
      );
    }
    if (url.includes("/jobs?"))
      return response({
        jobs: current
          ? current(base, macos(82), refusal)
          : [...base, macos(82), refusal],
      });
    return response(run);
  };
  return {
    fetchImpl,
    repository: "org/repo",
    token: "test",
    sha,
    gate,
    allowMacosCapacityException: true,
  };
}

describe("exact-SHA CLI release gates", () => {
  it("classifies runner labels and requires all three platforms", () => {
    expect(jobPlatform(job("test", ["ubuntu-latest"]))).toBe("linux");
    expect(jobPlatform(job("test", ["windows-latest"]))).toBe("windows");
    expect(jobPlatform(job("verify-cli (macos-15)"))).toBe("macos");
    expect(
      assertGateJobs(gate, [
        job("linux", ["ubuntu-latest"]),
        job("windows", ["windows-latest"]),
        job("mac", ["macos-15"]),
      ]),
    ).toEqual(["linux", "macos", "windows"]);
  });

  it("rejects skipped/failed jobs and an incomplete matrix", () => {
    expect(() =>
      assertGateJobs(gate, [
        job("linux", ["ubuntu-latest"]),
        { ...job("windows", ["windows-latest"]), conclusion: "skipped" },
        job("mac", ["macos-15"]),
      ]),
    ).toThrow(/non-success jobs/);
    expect(() =>
      assertGateJobs(gate, [
        job("linux", ["ubuntu-latest"]),
        job("windows", ["windows-latest"]),
      ]),
    ).toThrow(/missing required platform jobs: macos/);
  });

  it("permits only explicitly optional skipped jobs", () => {
    expect(
      assertGateJobs({ ...gate, optionalJobs: [/dry-run-publish/i] }, [
        job("linux", ["ubuntu-latest"]),
        job("windows", ["windows-latest"]),
        job("mac", ["macos-15"]),
        {
          ...job("dry-run-publish", ["ubuntu-latest"]),
          conclusion: "skipped",
        },
      ]),
    ).toEqual(["linux", "macos", "windows"]);
  });

  it("selects only a successful run attached to the exact release SHA", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      if (url.includes("/workflows/")) {
        return response({
          workflow_runs: [
            { id: 1, head_sha: "old", conclusion: "success" },
            {
              id: 2,
              head_sha: "release-sha",
              conclusion: "success",
              updated_at: "2026-08-01T00:00:00Z",
              html_url: "https://example.test/runs/2",
            },
          ],
        });
      }
      return response({
        jobs: [
          job("linux", ["ubuntu-latest"]),
          job("windows", ["windows-latest"]),
          job("mac", ["macos-15"]),
        ],
      });
    };
    await expect(
      verifyWorkflowGate({
        fetchImpl,
        apiUrl: "https://api.example.test",
        repository: "org/repo",
        token: "test",
        sha: "release-sha",
        gate,
      }),
    ).resolves.toMatchObject({ sha: "release-sha", runId: 2 });
    expect(calls[1]).toContain("/actions/runs/2/jobs");
    expect(calls[1]).toContain("filter=latest");
  });

  it("checks failures on later pages of the latest run attempt", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      if (url.includes("/workflows/")) {
        return response({
          workflow_runs: [
            { id: 7, head_sha: "release-sha", conclusion: "success" },
          ],
        });
      }
      const firstPage = url.includes("page=1");
      return response({
        total_count: 21,
        jobs: firstPage
          ? [
              job("linux", ["ubuntu-latest"]),
              job("windows", ["windows-latest"]),
              job("mac", ["macos-15"]),
              ...Array.from({ length: 17 }, (_, i) => job(`job-${i}`)),
            ]
          : [{ ...job("late failure"), conclusion: "failure" }],
      });
    };
    await expect(
      verifyWorkflowGate({
        fetchImpl,
        repository: "org/repo",
        token: "test",
        sha: "release-sha",
        gate,
      }),
    ).rejects.toThrow(/late failure=completed\/failure/);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain("filter=latest&per_page=20&page=2");
  });

  it("rejects an incomplete latest-attempt job listing", async () => {
    const fetchImpl = async (url) =>
      url.includes("/workflows/")
        ? response({
            workflow_runs: [
              { id: 8, head_sha: "release-sha", conclusion: "success" },
            ],
          })
        : response({
            total_count: 21,
            jobs: [
              job("linux", ["ubuntu-latest"]),
              job("windows", ["windows-latest"]),
              job("mac", ["macos-15"]),
            ],
          });
    await expect(
      verifyWorkflowGate({
        fetchImpl,
        repository: "org/repo",
        token: "test",
        sha: "release-sha",
        gate,
      }),
    ).rejects.toThrow(/returned 3 of 21 latest jobs/);
  });

  it("rejects a green run belonging only to an older SHA", async () => {
    const fetchImpl = async () =>
      response({
        workflow_runs: [{ id: 1, head_sha: "old", conclusion: "success" }],
      });
    await expect(
      verifyWorkflowGate({
        fetchImpl,
        repository: "org/repo",
        token: "test",
        sha: "release-sha",
        gate,
      }),
    ).rejects.toThrow(/no successful completed run for exact SHA release-sha/);
  });

  it("waits for an active retry instead of failing on an older failed run", async () => {
    let runPolls = 0;
    const fetchImpl = async (url) => {
      if (!url.includes("/workflows/")) {
        return response({
          jobs: [
            job("linux", ["ubuntu-latest"]),
            job("windows", ["windows-latest"]),
            job("mac", ["macos-15"]),
          ],
        });
      }
      runPolls += 1;
      return response({
        workflow_runs:
          runPolls === 1
            ? [
                {
                  id: 4,
                  head_sha: "release-sha",
                  status: "completed",
                  conclusion: "failure",
                },
                {
                  id: 5,
                  head_sha: "release-sha",
                  status: "in_progress",
                  conclusion: null,
                },
              ]
            : [
                {
                  id: 5,
                  head_sha: "release-sha",
                  status: "completed",
                  conclusion: "success",
                },
              ],
      });
    };
    await expect(
      verifyWorkflowGate({
        fetchImpl,
        repository: "org/repo",
        token: "test",
        sha: "release-sha",
        gate,
        waitMs: 60_000,
        pollMs: 1,
        sleep: async () => {},
      }),
    ).resolves.toMatchObject({ runId: 5 });
  });

  it("records the exact same run's repeated macOS acquisition cancellations", async () => {
    await expect(verifyWorkflowGate(capacityFixture())).resolves.toMatchObject({
      sha: "release-sha",
      runId: 80,
      conclusion: "failure",
      platforms: ["linux", "windows"],
      macosCapacityException: {
        attempts: [1, 2],
        waivedJobs: [{ id: 82, name: "verify-cli (macos-15)" }],
        previousCapacityJobs: [{ id: 81 }],
        deferredAggregate:
          "Test-only PM exploration recovery three-OS aggregate",
      },
    });
  });

  it.each([
    ["ordinary full-matrix mode", { allowMacosCapacityException: false }],
    ["a single attempt", { attempt: 1 }],
    ["an unconfirmed current cancellation", { missingNotes: [82] }],
    ["an unconfirmed prior cancellation", { missingNotes: [81] }],
    [
      "a prior executed failure for the deferred job",
      { previous: (mac) => [{ ...mac, runner_id: 5, conclusion: "failure" }] },
    ],
    [
      "a cancellation after runner assignment",
      {
        current: (base, mac, refusal) => [
          ...base,
          { ...mac, runner_id: 5 },
          refusal,
        ],
      },
    ],
    [
      "a timeout",
      {
        current: (base, mac, refusal) => [
          ...base,
          { ...mac, conclusion: "timed_out" },
          refusal,
        ],
      },
    ],
    [
      "a different source",
      {
        current: (base, mac, refusal) => [
          ...base,
          { ...mac, head_sha: "old" },
          refusal,
        ],
      },
    ],
    [
      "a missing Windows verification",
      { current: (base, mac, refusal) => [base[0], mac, refusal] },
    ],
    [
      "a skipped Windows verification",
      {
        current: (base, mac, refusal) => [
          base[0],
          { ...base[1], conclusion: "skipped" },
          mac,
          refusal,
        ],
      },
    ],
    [
      "an unrelated aggregate failure",
      {
        current: (base, mac, refusal) => [
          ...base,
          mac,
          {
            ...refusal,
            steps: [{ name: "Verify complete matrix", conclusion: "failure" }],
          },
        ],
      },
    ],
  ])("blocks the macOS exception for %s", async (_name, options) => {
    await expect(
      verifyWorkflowGate({ ...capacityFixture(options), ...options }),
    ).rejects.toThrow(/no successful completed run for exact SHA/);
  });
});
