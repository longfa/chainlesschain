import { toolOutcome } from "../runtime/tool-outcome.cjs";
import {
  createPreparedInputEvidence,
  formatPreparedInput,
} from "./prepared-input-evidence.js";
import { safeContextEvidence } from "./context-evidence.js";
// A projection of the existing ledger. Never emit raw IDs, paths, transcript
// data, exception text or approximate missing provider counters as zero.
const count = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : null;
function createRequestProjection(page) {
  const pageStart = page ? (page - 1) * 10 : 0;
  const evidenceByRow = new Map();
  const requests = [];
  const pending = new Map();
  const byCall = new Map();
  const retries = [];
  const compactions = [];
  let firstWriteAfter = null;
  function start(data) {
    const row = {
      ordinal: requests.length + 1,
      state: "unsettled",
      source: ["model", "semantic-compaction", "subagent"].includes(data.source)
        ? data.source
        : "other",
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    };
    const evidence = safeContextEvidence(data.contextEvidence);
    if (evidence) row.contextEvidence = evidence;
    requests.push(row);
    if (data.callId) {
      const previous = byCall.get(data.callId);
      if (previous) {
        delete requests[previous - 1].preparedInput;
        evidenceByRow.delete(previous);
      }
      byCall.set(data.callId, byCall.has(data.callId) ? null : row.ordinal);
      pending.set(data.callId, row);
    }
    return row;
  }
  function accept(event) {
    const data = event?.data || {};
    switch (event?.type) {
      case "model_usage_started": {
        const row = start(data);
        if (
          page &&
          row.ordinal > pageStart &&
          row.ordinal <= pageStart + 10 &&
          data.callId &&
          byCall.get(data.callId) === row.ordinal
        )
          evidenceByRow.set(
            row.ordinal,
            createPreparedInputEvidence(data.callId),
          );
        break;
      }
      case "model_input_diagnostic": {
        const row = pending.get(data.usageCallId);
        const collect = row && evidenceByRow.get(row.ordinal);
        if (collect) row.preparedInput = collect(data);
        break;
      }
      case "model_usage_unknown":
      case "token_usage": {
        const row = (data.callId && pending.get(data.callId)) || start(data);
        pending.delete(data.callId);
        evidenceByRow.delete(row.ordinal);
        if (event.type === "model_usage_unknown") {
          row.state = [
            "provider_call_failed",
            "provider_usage_missing",
            "provider_transport_outcome_unknown",
          ].includes(data.code)
            ? data.code
            : "unknown";
          break;
        }
        const usage = data.usage || data;
        row.inputTokens = count(usage.input_tokens ?? usage.prompt_tokens);
        row.outputTokens = count(
          usage.output_tokens ?? usage.completion_tokens,
        );
        row.cacheReadTokens = count(
          usage.cache_read_input_tokens ?? usage.cache_read_tokens,
        );
        row.cacheWriteTokens = count(
          usage.cache_creation_input_tokens ?? usage.cache_creation_tokens,
        );
        row.state =
          row.inputTokens !== null && row.outputTokens !== null
            ? "reported"
            : "unknown";
        break;
      }
      case "llm_retry":
        retries.push({
          call: data.call_id,
          after: requests.length,
          attempt: count(data.attempt),
        });
        break;
      case "compact":
        compactions.push(requests.length);
        break;
      case "tool_call":
        if (
          toolOutcome(data) === "completed" &&
          ["write_file", "edit_file", "edit_file_hashed"].includes(data.tool)
        )
          firstWriteAfter ??= requests.length;
        break;
    }
  }
  function finish() {
    const result = {
      requests,
      unknown: requests.filter((row) => row.state !== "reported").length,
      firstWriteAfter,
      compactionsAfter: compactions,
      retries: retries.map(({ call, after, attempt }) => ({
        request: byCall.get(call) ?? null,
        after,
        attempt,
      })),
    };
    return page ? pageFromUsage(result, page) : result;
  }
  return { accept, finish };
}

export function requestUsage(events) {
  const projection = createRequestProjection();
  for (const event of events) projection.accept(event);
  return projection.finish();
}

export function createRequestPage(page, legacyUsageOnly = false) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 999999)
    throw new Error("Request page must be between 1 and 999999");
  const projection = createRequestProjection(page);
  if (!legacyUsageOnly) return projection;
  return {
    accept: projection.accept,
    finish() {
      const { total, unknown, items, nextPage } = projection.finish();
      return {
        transcriptStatus: "legacy-unverified",
        page,
        total,
        unknown,
        // Keep the legacy shape independent of future diagnostic fields.
        items: items.map((row) => ({
          ordinal: row.ordinal,
          state: row.state,
          source: row.source,
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          cacheReadTokens: row.cacheReadTokens,
          cacheWriteTokens: row.cacheWriteTokens,
        })),
        nextPage,
      };
    },
  };
}

export function requestPage(events, page) {
  const projection = createRequestPage(page);
  for (const event of events) projection.accept(event);
  return projection.finish();
}

function pageFromUsage(
  { requests, unknown, firstWriteAfter, compactionsAfter, retries },
  page,
) {
  const size = 10,
    start = (page - 1) * size;
  const items = requests.slice(start, start + size).map((row) => ({
    ...row,
    retries: retries.filter((r) => r.request === row.ordinal).length,
    compactions: compactionsAfter.filter((n) => n === row.ordinal).length,
  }));
  return {
    page,
    total: requests.length,
    unknown,
    firstWriteAfter,
    items,
    nextPage: start + size < requests.length ? page + 1 : null,
  };
}
export function formatRequestPage({
  transcriptStatus,
  page,
  total,
  unknown,
  firstWriteAfter,
  items,
  nextPage,
}) {
  const legacy = transcriptStatus === "legacy-unverified";
  return [
    ...(legacy
      ? ["Legacy usage (unverified). Input evidence and writes unavailable."]
      : []),
    "Requests " +
      total +
      " | page " +
      page +
      " | unknown " +
      unknown +
      (legacy ? "" : " | first write after " + (firstWriteAfter ?? "none")),
    ...items.map(
      (r) =>
        "#" +
        r.ordinal +
        " " +
        r.source +
        " " +
        r.state +
        " in/out " +
        (r.inputTokens ?? "?") +
        "/" +
        (r.outputTokens ?? "?") +
        " cache read/write " +
        (r.cacheReadTokens ?? "?") +
        "/" +
        (r.cacheWriteTokens ?? "?") +
        (legacy
          ? ""
          : " retries " +
            r.retries +
            " compactions " +
            r.compactions +
            formatPreparedInput(r.preparedInput)),
    ),
    ...(nextPage ? ["Next: /requests " + nextPage] : []),
  ].join("\n");
}
