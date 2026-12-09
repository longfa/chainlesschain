import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentLoop, chatWithTools } from "../helpers/test-model-egress.js";
import { chatWithStreaming } from "../../src/lib/chat-core.js";
import { projectRuntimeUsageBoundary } from "../../src/lib/runtime-usage-ledger.js";

const messages = [{ role: "user", content: "List the files and summarize." }];
const options = {
  provider: "custom",
  baseUrl: "https://api.vv666.ai/v1",
  model: "gpt-6.1-sol",
  apiKey: "test-key",
  contextMemorySkipPlanning: true,
  runnableProviderFallback: false,
  autoCompact: false,
  exactToolNames: true,
};

function completion(message, finishReason = "stop") {
  return Response.json({
    choices: [
      {
        message: { role: "assistant", ...message },
        finish_reason: finishReason,
      },
    ],
    usage: { prompt_tokens: 5, completion_tokens: 3 },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("LK outage recovery", () => {
  it("waits 20s on each outage and resumes the same agent turn after a completed tool", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubEnv("CC_LK_RETRY_SECONDS", "20");
    vi.stubEnv("CC_MAX_RETRIES", undefined);
    vi.stubEnv("CLAUDE_CODE_MAX_RETRIES", undefined);
    const cwd = mkdtempSync(join(tmpdir(), "cc-lk-recovery-"));
    const controller = new AbortController();
    const error = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connection refused"), {
        code: "ECONNREFUSED",
      }),
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        completion(
          {
            content: null,
            tool_calls: [
              {
                id: "call_list",
                type: "function",
                function: { name: "list_dir", arguments: '{"path":"."}' },
              },
            ],
          },
          "tool_calls",
        ),
      )
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
      .mockResolvedValueOnce(completion({ content: "Listing complete." }));
    vi.stubGlobal("fetch", fetch);
    const firstWait = Promise.withResolvers();
    const secondWait = Promise.withResolvers();
    const onStreamRetry = vi.fn((attempt) =>
      (attempt === 1 ? firstWait : secondWait).resolve(),
    );
    const events = [];
    const run = (async () => {
      for await (const event of agentLoop(messages, {
        ...options,
        cwd,
        enabledToolNames: ["list_dir"],
        onStreamRetry,
        signal: controller.signal,
      }))
        events.push(event);
    })();
    try {
      await Promise.race([firstWait.promise, run]);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(onStreamRetry).toHaveBeenCalledWith(
        1,
        error,
        expect.objectContaining({ retryDelayMs: 20_000 }),
      );
      await vi.advanceTimersByTimeAsync(19_999);
      expect(fetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.race([secondWait.promise, run]);
      expect(fetch).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(20_000);
      await run;
      expect(fetch).toHaveBeenCalledTimes(4);
      expect(
        events.filter((event) => event.type === "tool-result"),
      ).toHaveLength(1);
      expect(events).toContainEqual({
        type: "response-complete",
        content: "Listing complete.",
      });
      const payloads = fetch.mock.calls
        .slice(1)
        .map(([, init]) => JSON.parse(init.body));
      expect(payloads[0].messages).toContainEqual(
        expect.objectContaining({ role: "tool", tool_call_id: "call_list" }),
      );
      expect(payloads).toEqual([payloads[0], payloads[0], payloads[0]]);
    } finally {
      controller.abort();
      await run.catch(() => {});
      await rm(cwd, { recursive: true, force: true });
    }
  }, 20_000);

  it("defaults to a 60s wait and streams the answer once", async () => {
    vi.useFakeTimers();
    vi.stubEnv("CC_LK_RETRY_SECONDS", undefined);
    vi.stubEnv("CC_MAX_RETRIES", undefined);
    vi.stubEnv("CLAUDE_CODE_MAX_RETRIES", undefined);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Overloaded", { status: 529 }))
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"Recovered"}}]}\ndata: [DONE]\n',
        ),
      );
    vi.stubGlobal("fetch", fetch);
    const onEvent = vi.fn();
    const answer = chatWithStreaming(
      messages,
      { ...options, baseUrl: "https://api.lk666.ai/v1" },
      onEvent,
    );
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(answer).resolves.toBe("Recovered");
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "response-token",
      "response-complete",
    ]);
  });

  it("cancels a streaming agent retry while it is waiting", async () => {
    vi.stubEnv("CC_MAX_RETRIES", undefined);
    vi.stubEnv("CLAUDE_CODE_MAX_RETRIES", undefined);
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    const stopped = new DOMException("Task stopped", "AbortError");
    await expect(
      chatWithTools(messages, {
        ...options,
        signal: controller.signal,
        onToken: vi.fn(),
        onStreamRetry: () => controller.abort(stopped),
      }),
    ).rejects.toBe(stopped);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("records a failed LK attempt's safe transport evidence on the usage ledger row", async () => {
    const error = new TypeError("fetch failed", {
      cause: Object.assign(new Error("private transport details"), {
        code: "ECONNRESET",
      }),
    });
    const fetch = vi.fn().mockRejectedValue(error);
    vi.stubGlobal("fetch", fetch);
    const events = [];
    await expect(
      (async () => {
        for await (const event of agentLoop(messages, {
          ...options,
          enabledToolNames: [],
          onToken: vi.fn(),
        }))
          events.push(event);
      })(),
    ).rejects.toBe(error);
    const started = events.find(
      (event) => event.type === "model-usage-started",
    );
    const unknown = events.find(
      (event) => event.type === "model-usage-unknown",
    );
    const stored = projectRuntimeUsageBoundary(unknown, "unknown");
    expect(stored.callId).toBe(started.callId);
    expect(stored.failure).toEqual({
      stage: "request_transport",
      request_state: "unknown",
      transport_code: "ECONNRESET",
    });
    expect(JSON.stringify(stored)).not.toContain("private transport details");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([401, 429, 502, 504])(
    "surfaces HTTP %i without another model request",
    async (status) => {
      const fetch = vi.fn().mockResolvedValue(new Response(null, { status }));
      vi.stubGlobal("fetch", fetch);
      await expect(chatWithTools(messages, options)).rejects.toMatchObject({
        status,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
});
