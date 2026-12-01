#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REQUIRED_CLI_RELEASE_GATES = Object.freeze([
  {
    workflow: "cli-ci.yml",
    name: "CLI CI",
    platforms: ["linux", "windows", "macos"],
    optionalJobs: [/dry-run-publish/i],
  },
  {
    workflow: "cli-strict-sandbox.yml",
    name: "CLI Strict Sandbox",
    platforms: ["linux", "windows", "macos"],
  },
]);

const PLATFORM_PATTERNS = Object.freeze({
  linux: /ubuntu|linux/i,
  windows: /windows/i,
  macos: /macos|mac-/i,
});

const MACOS_DEFERRAL_MARKER =
  "Scoped documentation check (macOS deferred for npm) / Detect and validate scoped documentation";
const MACOS_DEFERRAL_SKIPS = Object.freeze({
  "cli-ci.yml": [
    "test-macos",
    "Test-only PM exploration recovery three-OS aggregate",
  ],
  "cli-strict-sandbox.yml": [
    "macOS native capability (macos-15)",
    "macos-latest-capability",
  ],
});

function assertString(value, name) {
  if (!value || typeof value !== "string") {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function githubJson(fetchImpl, url, token) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} for ${url}`);
  }
  return response.json();
}

export function jobPlatform(job) {
  const haystack = [job?.name, ...(job?.labels || [])]
    .filter(Boolean)
    .join(" ");
  for (const [platform, pattern] of Object.entries(PLATFORM_PATTERNS)) {
    if (pattern.test(haystack)) return platform;
  }
  return null;
}

export function assertGateJobs(gate, jobs) {
  const isOptional = (job) =>
    (gate.optionalJobs || []).some((pattern) => pattern.test(job?.name || ""));
  const requiredJobs = (jobs || []).filter((job) => !isOptional(job));
  const failures = requiredJobs.filter(
    (job) => job.status !== "completed" || job.conclusion !== "success",
  );
  if (failures.length > 0) {
    throw new Error(
      `${gate.name} contains non-success jobs: ${failures
        .map((job) => `${job.name}=${job.status}/${job.conclusion}`)
        .join(", ")}`,
    );
  }
  const observed = new Set(requiredJobs.map(jobPlatform).filter(Boolean));
  const missing = gate.platforms.filter((platform) => !observed.has(platform));
  if (missing.length > 0) {
    throw new Error(
      `${gate.name} is missing required platform jobs: ${missing.join(", ")}`,
    );
  }
  return [...observed].sort();
}

async function latestJobs(get, runId, gate) {
  // Preserve the latest result of each job across reruns and read every page.
  const pageSize = 20;
  const jobs = [];
  let totalCount;
  for (let page = 1; ; page += 1) {
    const payload = await get(
      `actions/runs/${runId}/jobs?filter=latest&per_page=${pageSize}&page=${page}`,
    );
    const pageJobs = payload.jobs || [];
    totalCount ??= payload.total_count;
    jobs.push(...pageJobs);
    if (
      (totalCount !== undefined && jobs.length >= totalCount) ||
      pageJobs.length < pageSize
    )
      break;
  }
  if (totalCount !== undefined && jobs.length !== totalCount) {
    throw new Error(
      `${gate.name} returned ${jobs.length} of ${totalCount} latest jobs`,
    );
  }
  return jobs;
}

function verifyMacosDeferral(gate, run, jobs, sha) {
  const allowed = MACOS_DEFERRAL_SKIPS[gate.workflow];
  const markers = jobs.filter((job) => job.name === MACOS_DEFERRAL_MARKER);
  if (
    !allowed ||
    run.event !== "workflow_dispatch" ||
    run.status !== "completed" ||
    markers.length !== 1 ||
    markers[0].conclusion !== "success" ||
    jobs.some((job) => job.head_sha !== sha || job.status !== "completed")
  ) {
    throw new Error(
      `${gate.name} has invalid exact-source macOS deferral evidence`,
    );
  }
  const isAllowedSkip = (job) =>
    job.conclusion === "skipped" &&
    (allowed.includes(job.name) ||
      gate.optionalJobs?.some((pattern) => pattern.test(job.name)));
  const required = jobs.filter(
    (job) => job !== markers[0] && !isAllowedSkip(job),
  );
  const platforms = assertGateJobs(
    {
      ...gate,
      optionalJobs: [],
      platforms: gate.platforms.filter((platform) => platform !== "macos"),
    },
    required,
  );
  return {
    platforms,
    deferredPlatforms: ["macos"],
    deferredJobs: jobs
      .filter(
        (job) => job.conclusion === "skipped" && allowed.includes(job.name),
      )
      .map((job) => job.name),
  };
}

export async function verifyWorkflowGate(options) {
  const {
    fetchImpl = fetch,
    apiUrl = "https://api.github.com",
    repository,
    token,
    sha,
    gate,
    allowMacosCapacityException = false,
    waitMs = Number(process.env.CC_RELEASE_GATE_WAIT_MS || 0),
    pollMs = Number(process.env.CC_RELEASE_GATE_POLL_MS || 30000),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  assertString(repository, "repository");
  assertString(token, "token");
  assertString(sha, "sha");
  const runsUrl =
    `${apiUrl}/repos/${repository}/actions/workflows/${gate.workflow}/runs` +
    `?head_sha=${encodeURIComponent(sha)}&per_page=100`;
  const deadline = Date.now() + Math.max(0, waitMs);
  const get = (endpoint) =>
    githubJson(fetchImpl, `${apiUrl}/repos/${repository}/${endpoint}`, token);
  for (;;) {
    const runPayload = await githubJson(fetchImpl, runsUrl, token);
    const exactRuns = (runPayload.workflow_runs || []).filter(
      (candidate) => candidate.head_sha === sha,
    );
    const successfulRuns = exactRuns
      .filter((candidate) => candidate.conclusion === "success")
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    for (const run of successfulRuns) {
      const jobs = await latestJobs(get, run.id, gate);
      const deferred = jobs.some((job) => job.name === MACOS_DEFERRAL_MARKER);
      if (deferred && !allowMacosCapacityException) continue;
      const result = deferred
        ? verifyMacosDeferral(gate, run, jobs, sha)
        : { platforms: assertGateJobs(gate, jobs) };
      return {
        workflow: gate.workflow,
        name: gate.name,
        sha,
        runId: run.id,
        runUrl: run.html_url || null,
        conclusion: run.conclusion,
        ...result,
      };
    }
    const activeRun = exactRuns.some(
      (candidate) => candidate.status !== "completed",
    );
    const terminalFailure = exactRuns.find(
      (candidate) =>
        candidate.status === "completed" &&
        candidate.conclusion &&
        candidate.conclusion !== "success",
    );
    if ((!activeRun && terminalFailure) || Date.now() >= deadline) {
      const observed = exactRuns
        .map(
          (candidate) =>
            `${candidate.id}:${candidate.conclusion || candidate.status}`,
        )
        .join(", ");
      throw new Error(
        `${gate.name} has no successful completed run for exact SHA ${sha}` +
          (observed ? ` (observed ${observed})` : ""),
      );
    }
    await sleep(Math.max(1000, pollMs));
  }
}

export async function verifyCliReleaseGates(options = {}) {
  const sha = assertString(options.sha || process.env.GITHUB_SHA, "GITHUB_SHA");
  const repository = assertString(
    options.repository || process.env.GITHUB_REPOSITORY,
    "GITHUB_REPOSITORY",
  );
  const token = assertString(
    options.token || process.env.GITHUB_TOKEN,
    "GITHUB_TOKEN",
  );
  const results = [];
  for (const gate of options.gates || REQUIRED_CLI_RELEASE_GATES) {
    results.push(
      await verifyWorkflowGate({
        ...options,
        repository,
        token,
        sha,
        gate,
      }),
    );
  }
  return {
    schema: 1,
    verifiedAt: new Date().toISOString(),
    repository,
    sha,
    gates: results,
  };
}

async function main() {
  const result = await verifyCliReleaseGates({
    allowMacosCapacityException:
      process.env.CC_RELEASE_ALLOW_MACOS_CAPACITY_EXCEPTION === "true",
  });
  const output = path.resolve(
    process.env.CC_RELEASE_GATE_OUTPUT || "cli-release-gate.json",
  );
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  process.stdout.write(
    `Verified ${result.gates.length} CLI release gates for exact SHA ${result.sha}\n`,
  );
  for (const gate of result.gates) {
    if (gate.deferredPlatforms?.includes("macos")) {
      process.stdout.write(`${gate.name} recorded explicit macOS deferral\n`);
    }
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main().catch((error) => {
    process.stderr.write(`CLI release gate failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
