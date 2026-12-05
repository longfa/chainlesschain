const assert = require("node:assert/strict");
const test = require("node:test");
const { errorDiagnostic } = require("../src/chat/agent-diagnostics");

test("provider stream interruption explicitly preserves unknown usage and no replay", () => {
  const code = "CC_CHAT_COMPLETIONS_STREAM_FAILED";
  for (const [category, explanation] of [
    ["upstream_failure", /upstream failure/],
    ["quota_exhausted", /quota is exhausted/],
    ["rate_limited", /rate limit/],
    ["private provider field", /stopped the response stream/],
  ]) {
    const result = errorDiagnostic({
      type: "result",
      is_error: true,
      code,
      error: "private provider response",
      error_details: {
        kind: "provider_stream",
        code,
        category,
        usageSettlement: "unconfirmed",
        noReplay: true,
      },
    });
    assert.equal(result.code, code);
    assert.match(result.text, explanation);
    assert.match(result.text, /Usage could not be confirmed/);
    assert.match(result.text, /request was not retried/);
    assert.doesNotMatch(result.text, /private provider/);
  }
  const httpFailure = errorDiagnostic({
    type: "result",
    is_error: true,
    error: "HTTP 403",
    failure: { stage: "provider_request", request_state: "response_received" },
  });
  assert.match(httpFailure.text, /HTTP 403/);
  assert.doesNotMatch(httpFailure.text, /request was not retried/);
});

test("compaction diagnostics explain provider failures using fixed categories", () => {
  for (const [category, guidance] of [
    ["authentication", /API credentials/],
    ["access_denied", /model permissions/],
    ["rate_limit", /wait before resuming/],
    ["server_error", /service availability/],
    ["http_error", /model endpoint/],
    ["network", /network and proxy/],
    ["invalid_response", /API compatibility/],
  ]) {
    const diagnostic = errorDiagnostic({
      type: "result",
      is_error: true,
      code: "CC_COMPACTION_USAGE_UNKNOWN",
      usage_unknown_reason: "provider_transport_outcome_unknown",
      provider_error: { category, message: "secret response body" },
      error: "secret API key",
    });
    assert.match(diagnostic.text, guidance);
    assert.match(diagnostic.text, /without retrying/);
    assert.ok(!JSON.stringify(diagnostic).includes("secret"));
  }
});

test("unknown compaction fields cannot become diagnostic prose", () => {
  const diagnostic = errorDiagnostic({
    type: "result",
    subtype: "error_compaction_usage_unknown",
    is_error: true,
    usage_unknown_reason: "secret reason",
    provider_error: {
      category: "secret category",
      httpStatus: "secret status",
    },
    error: "secret error",
  });
  assert.match(diagnostic.text, /could not be confirmed/);
  assert.ok(!diagnostic.text.includes("secret"));
});
