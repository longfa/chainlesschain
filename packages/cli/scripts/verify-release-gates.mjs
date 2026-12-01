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

const MACOS_CAPACITY_NOTE =
  "Due to capacity constraints, jobs targeting macOS arm64 runners";
const RUNNER_NOT_ACQUIRED = "The job was not acquired by Runner of type hosted";
const PM_MATRIX_JOB = "Test-only PM exploration recovery three-OS aggregate";
const PM_MATRIX_REFUSAL = "Refuse an incomplete PM recovery platform matrix";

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

async function readJobs(get, endpoint) {
  // Large matrices can return 502 for a 100-job response.
  const pageSize = 20;
  const jobs = [];
  let totalCount;
  for (let page = 1; ; page += 1) {
    const separator = endpoint.includes("?") ? "&" : "?";
    const payload = await get(
      `${endpoint}${separator}per_page=${pageSize}&page=${page}`,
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
      `GitHub returned ${jobs.length} of ${totalCount} latest jobs for ${endpoint}`,
    );
  }
  return jobs;
}

function isUnallocatedMacosJob(job) {
  return (
    job.status === "completed" &&
    job.conclusion === "cancelled" &&
    job.runner_id === 0 &&
    Array.isArray(job.steps) &&
    job.steps.length === 0 &&
    job.labels?.includes("macos-15")
  );
}

async function readCapacityEvidence(get, jobs) {
  const evidence = await Promise.all(
    jobs.map(async (job) => {
      if (!Number.isSafeInteger(job.id) || job.id <= 0) return null;
      const annotations = await get(
        `check-runs/${job.id}/annotations?per_page=100`,
      );
      const messages = annotations.map((annotation) => annotation.message);
      if (
        !messages.some((message) => message?.includes(RUNNER_NOT_ACQUIRED)) ||
        !messages.some((message) => message?.includes(MACOS_CAPACITY_NOTE))
      )
        return null;
      return { id: job.id, name: job.name, labels: job.labels, messages };
    }),
  );
  return evidence.every(Boolean) ? evidence : null;
}

function isPmMatrixRefusal(gate, job, unallocated) {
  if (
    gate.workflow !== "cli-ci.yml" ||
    job.name !== PM_MATRIX_JOB ||
    job.conclusion !== "failure" ||
    !unallocated.some((item) => item.name === "verify-cli (macos-15)")
  )
    return false;
  const steps =
    job.steps?.filter((step) => step.conclusion === "failure") ?? [];
  return steps.length === 1 && steps[0].name === PM_MATRIX_REFUSAL;
}

async function verifyMacosCapacityException({ get, gate, run, sha }) {
  if (
    run.status !== "completed" ||
    run.conclusion !== "failure" ||
    !Number.isSafeInteger(run.run_attempt) ||
    run.run_attempt < 2
  )
    return null;

  const endpoint = `actions/runs/${run.id}`;
  const jobs = await readJobs(get, `${endpoint}/jobs?filter=latest`);
  if (jobs.some((job) => job.head_sha !== sha || job.status !== "completed"))
    return null;
  const unallocated = jobs.filter(isUnallocatedMacosJob);
  if (unallocated.length === 0) return null;
  const accepted = jobs.filter(
    (job) =>
      !unallocated.includes(job) && !isPmMatrixRefusal(gate, job, unallocated),
  );
  if (
    accepted.some(
      (job) =>
        job.conclusion !== "success" &&
        !(
          job.conclusion === "skipped" &&
          gate.optionalJobs?.some((pattern) => pattern.test(job.name))
        ),
    )
  )
    return null;

  const required = gate.platforms.filter((platform) => platform !== "macos");
  const platforms = [
    ...new Set(
      accepted
        .filter((job) => job.conclusion === "success")
        .map(jobPlatform)
        .filter(Boolean),
    ),
  ].sort();
  if (required.some((platform) => !platforms.includes(platform))) return null;

  const previous = await readJobs(
    get,
    `${endpoint}/attempts/${run.run_attempt - 1}/jobs`,
  );
  if (
    previous.some((job) => job.head_sha !== sha || job.status !== "completed")
  )
    return null;
  const previousMacos = previous.filter(isUnallocatedMacosJob);
  if (previousMacos.length === 0) return null;
  const unresolved = new Set(unallocated.map((job) => job.name));
  if (
    previous.some(
      (job) =>
        unresolved.has(job.name) &&
        job.conclusion !== "success" &&
        !isUnallocatedMacosJob(job),
    )
  )
    return null;

  const [currentEvidence, previousEvidence] = await Promise.all([
    readCapacityEvidence(get, unallocated),
    readCapacityEvidence(get, previousMacos),
  ]);
  if (!currentEvidence || !previousEvidence) return null;
  const latest = await get(endpoint);
  if (
    latest.head_sha !== sha ||
    latest.run_attempt !== run.run_attempt ||
    latest.status !== "completed" ||
    latest.conclusion !== "failure"
  )
    return null;
  return {
    platforms: platforms.filter((platform) => platform !== "macos"),
    macosCapacityException: {
      attempts: [run.run_attempt - 1, run.run_attempt],
      waivedJobs: currentEvidence,
      previousCapacityJobs: previousEvidence,
      deferredAggregate:
        jobs.find((job) => isPmMatrixRefusal(gate, job, unallocated))?.name ??
        null,
    },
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
  let run;
  let exactRuns = [];
  for (;;) {
    const runPayload = await githubJson(fetchImpl, runsUrl, token);
    exactRuns = (runPayload.workflow_runs || []).filter(
      (candidate) => candidate.head_sha === sha,
    );
    run = exactRuns
      .filter((candidate) => candidate.conclusion === "success")
      .sort((a, b) =>
        String(b.updated_at).localeCompare(String(a.updated_at)),
      )[0];
    if (run) break;
    if (allowMacosCapacityException) {
      const newest = exactRuns
        .filter((candidate) => candidate.status === "completed")
        .sort((a, b) =>
          String(b.updated_at).localeCompare(String(a.updated_at)),
        )[0];
      if (newest) {
        const exception = await verifyMacosCapacityException({
          get,
          gate,
          run: newest,
          sha,
        });
        if (exception)
          return {
            workflow: gate.workflow,
            name: gate.name,
            sha,
            runId: newest.id,
            runUrl: newest.html_url || null,
            conclusion: newest.conclusion,
            ...exception,
          };
      }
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
  const jobs = await readJobs(get, `actions/runs/${run.id}/jobs?filter=latest`);
  const platforms = assertGateJobs(gate, jobs);
  return {
    workflow: gate.workflow,
    name: gate.name,
    sha,
    runId: run.id,
    runUrl: run.html_url || null,
    conclusion: run.conclusion,
    platforms,
  };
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
    if (gate.macosCapacityException) {
      process.stdout.write(
        `${gate.name} deferred ${gate.macosCapacityException.waivedJobs.length} macOS jobs after verified runner allocation failures\n`,
      );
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
