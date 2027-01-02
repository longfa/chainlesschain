import { createAgentCenterPage } from "../../src/lib/agent-center.js";
import { captureSessionExecutionScope } from "../../src/lib/session-execution-scope.js";

import { it, expect } from "vitest";
import {
  requestPage,
  formatRequestPage,
} from "../../src/lib/context-request-usage.js";
it("pages request counts and never emits paths, IDs or provider errors", () => {
  const events = Array.from({ length: 11 }, (_, i) => ({
    type: "model_usage_unknown",
    data: { callId: "private" + i, error: "sensitive" },
  }));
  events.push(
    { type: "compact" },
    { type: "tool_call", data: { tool: "write_file", is_error: false } },
  );
  const p = requestPage(events, 1);
  expect(p.items.length).toBe(10);
  expect(p.nextPage).toBe(2);
  const last = requestPage(events, 2);
  expect(last.items).toHaveLength(1);
  expect(last.firstWriteAfter).toBe(11);
  expect(last.items[0].compactions).toBe(1);
  expect(last.nextPage).toBeNull();
  expect(formatRequestPage(last)).not.toMatch(/private|sensitive/);
  expect(() => requestPage(events, 0)).toThrow();
});

const callId = "mdl-11111111-2222-3333-4444-555555555555";
const requestId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const start = {
  type: "model_usage_started",
  data: { callId, source: "model" },
};
const diagnostic = (data) => ({
  type: "model_input_diagnostic",
  data: {
    schema: "chainlesschain.model-input-diagnostic/v1",
    usageCallId: callId,
    requestId,
    private: "SECRET",
    ...data,
  },
});
const logical = diagnostic({
  phase: "logical-input",
  messages: [],
  logicalDigest: null,
  bytes: 0,
  messageCount: 0,
  toolCount: 0,
  planning: {
    covered: true,
    digest: null,
    selectedCount: 0,
    dropped: { expired: 2, SECRET: 4 },
  },
  projection: {
    covered: false,
    manifestDigest: null,
    projectionDigest: null,
    rulesetDigest: null,
  },
});
const body = (attempt, stage, extra = {}) =>
  diagnostic({
    phase: "body-prepared",
    attempt,
    stage,
    bodyCovered: true,
    bytes: 10 * attempt,
    bodyDigest: "a".repeat(64),
    providerAcceptanceVerified: true,
    ...extra,
  });

it("reports the final prepared body for each physical retry before settlement", () => {
  const events = [
    start,
    logical,
    body(1, "adapter-body"),
    body(1, "governed-fetch-body"),
    body(2, "fetch-body", { bodyDigest: "b".repeat(64) }),
    {
      type: "token_usage",
      data: {
        callId,
        usage: {
          input_tokens: 4,
          output_tokens: 2,
          cache_read_input_tokens: 1,
        },
      },
    },
    body(3, "fetch-body"),
  ];
  const report = requestPage(events, 1);
  expect(report.items[0]).toMatchObject({
    state: "reported",
    cacheReadTokens: 1,
    cacheWriteTokens: null,
    preparedInput: {
      selected: 0,
      excluded: 2,
      reasons: { expired: 2 },
      stage: "fetch-body",
      attempt: 2,
      bytes: 20,
      bodyDigest: "b".repeat(64),
      mapping: "unbound",
      sources: null,
      providerAcceptanceVerified: false,
    },
  });
  expect(formatRequestPage(report)).toContain("mapping unbound");
  expect(JSON.stringify(report)).not.toMatch(/SECRET|11111111|aaaaaaaa-bbbb/);
});

it("rejects mixed identities, malformed evidence, late attempts and repeated usage IDs", () => {
  for (const event of [
    body(2, "fetch-body", {
      requestId: "cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee",
    }),
    body(2, "fetch-body", { bodyDigest: "SECRET" }),
    body(1, "fetch-body"),
    body(2, "fake-stage"),
    logical,
  ]) {
    const report = requestPage(
      [start, logical, body(1, "fetch-body"), event],
      1,
    );
    expect(report.items[0].preparedInput).toBeNull();
  }
  const duplicate = requestPage(
    [
      start,
      logical,
      body(1, "fetch-body"),
      start,
      logical,
      body(2, "fetch-body"),
    ],
    1,
  );
  expect(duplicate.items.every((r) => r.preparedInput === undefined)).toBe(
    true,
  );
  const page = requestPage(
    [
      ...Array.from({ length: 10 }, (_, i) => ({
        type: "model_usage_unknown",
        data: { callId: "other-" + i },
      })),
      start,
      logical,
      body(1, "fetch-body", {
        bodyCovered: false,
        bytes: null,
        bodyDigest: null,
      }),
    ],
    2,
  );
  expect(page.items[0].preparedInput).toMatchObject({
    mapping: "body_unavailable",
    bytes: null,
    bodyDigest: null,
  });
});

it("shows the same evidence on agent-center and request pages and clears ambiguous input", () => {
  const project = (events) => {
    const page = createAgentCenterPage("evidence", 1, () => null);
    page.accept({
      type: "session_start",
      data: {
        sessionExecutionScope: captureSessionExecutionScope({
          cwd: process.cwd(),
        }),
      },
    });
    for (const item of events) page.accept(item);
    return page.finish().preparedInput;
  };
  const settled = { type: "model_usage_unknown", data: { callId } };
  const events = [start, logical, body(1, "fetch-body"), settled];
  const evidence = requestPage(events, 1).items[0].preparedInput;
  expect(project([...events, body(2, "fetch-body")])).toEqual(evidence);
  expect(project([...events, ...events])).toBeNull();
  expect(project([settled, ...events])).toBeNull();
  expect(project([...events, settled])).toBeNull();
  expect(
    project([
      ...events,
      { type: "model_usage_started", data: { callId: "other" } },
    ]),
  ).toBeNull();
});

it("does not count unknown or rejected writes as the first successful write", () => {
  for (const fields of [
    { outcomeUnknown: true },
    { status: "unknown" },
    { result: { success: false } },
    { result: { outcomeUnknown: true } },
  ]) {
    expect(
      requestPage(
        [
          start,
          {
            type: "tool_call",
            data: { tool: "write_file", is_error: false, ...fields },
          },
        ],
        1,
      ).firstWriteAfter,
    ).toBeNull();
  }
});
