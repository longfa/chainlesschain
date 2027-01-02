import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { testHome, CLI_BIN } from "./_helpers/cli-e2e.js";

it("pages recorded usage through the CLI without exposing provider details", () => {
  const t = testHome("context-requests");
  try {
    const dir = path.join(t.home, "sessions");
    fs.mkdirSync(dir, { recursive: true });
    const events = Array.from({ length: 11 }, (_, i) => ({
      type: "model_usage_unknown",
      timestamp: Date.now(),
      data: { callId: "internal-id-" + i, error: "private-provider-message" },
    }));
    fs.writeFileSync(
      path.join(dir, "page-test.jsonl"),
      events.map((e) => JSON.stringify(e)).join("\n") + "\n",
    );
    const result = spawnSync(
      process.execPath,
      [CLI_BIN, "context", "page-test", "--request-page", "2", "--json"],
      { cwd: t.workspace, env: t.env(), encoding: "utf8", timeout: 30000 },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toMatch(/private-provider-message|internal-id-/);
    expect(JSON.parse(result.stdout)).toMatchObject({
      page: 2,
      total: 11,
      nextPage: null,
      items: [{ ordinal: 11 }],
    });
  } finally {
    t.cleanup();
  }
}, 60000);

it("labels legacy counts and keeps input evidence, writes and task history unavailable", () => {
  const t = testHome("context-legacy-usage");
  try {
    const dir = path.join(t.home, "sessions");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "old-usage.jsonl");
    const callId = "private-call";
    const content =
      [
        { type: "model_usage_started", data: { callId, source: "model" } },
        {
          type: "model_input_diagnostic",
          data: { usageCallId: callId, raw: "private-body" },
        },
        {
          type: "token_usage",
          data: { callId, usage: { prompt_tokens: 17, completion_tokens: 0 } },
        },
        {
          type: "tool_call",
          data: { tool: "write_file", is_error: false, path: "private-path" },
        },
      ]
        .map((event) => JSON.stringify(event))
        .join("\n") + "\n";
    fs.writeFileSync(file, content);
    const run = (...args) =>
      spawnSync(process.execPath, [CLI_BIN, "context", "old-usage", ...args], {
        cwd: t.workspace,
        env: t.env(),
        encoding: "utf8",
        timeout: 30000,
      });
    const json = run("--request-page", "1", "--json");
    expect(json.status, json.stderr).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({
      transcriptStatus: "legacy-unverified",
      page: 1,
      total: 1,
      unknown: 0,
      nextPage: null,
      items: [
        {
          ordinal: 1,
          state: "reported",
          source: "model",
          inputTokens: 17,
          outputTokens: 0,
          cacheReadTokens: null,
          cacheWriteTokens: null,
        },
      ],
    });
    const text = run("--request-page", "1");
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toContain("Legacy usage (unverified)");
    expect(text.stdout).toContain("in/out 17/0");
    expect(text.stdout + text.stderr).not.toMatch(
      /private-|first write after|retries|compactions/,
    );
    for (const option of ["--task-page", "--agent-center"]) {
      const denied = run(option, "1", "--json");
      expect(denied.status).toBe(1);
      expect(denied.stdout + denied.stderr).not.toMatch(/private-|inputTokens/);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(content);
    expect(fs.readdirSync(dir)).toEqual(["old-usage.jsonl"]);
  } finally {
    t.cleanup();
  }
}, 60000);
