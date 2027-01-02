"use strict";

const { toolOutcome } = require("../generated/tool-outcome.cjs");

function kernelReceipt(event) {
  const outcome = toolOutcome(event, true);
  return outcome === "unknown"
    ? { outcomeUnknown: true }
    : { isError: outcome === "failed" };
}

function streamReceipt(receipt) {
  return receipt.outcomeUnknown
    ? { outcomeUnknown: true }
    : { is_error: receipt.isError };
}

function planSettlement(receipt) {
  if (receipt.outcomeUnknown) {
    return {
      success: false,
      error: "Tool outcome unknown. Verify before retrying.",
    };
  }
  return {
    success: !receipt.isError,
    error: receipt.isError ? "Tool execution failed" : null,
  };
}

function settleSideEffect(ledger, id, receipt, error) {
  if (receipt.outcomeUnknown)
    ledger.unknown(id, "Tool outcome unknown. Verify before retrying.");
  else if (receipt.isError)
    ledger.fail(id, String(error || "Tool execution failed").slice(0, 200));
  else ledger.commit(id);
}

module.exports = {
  toolOutcome,
  kernelReceipt,
  streamReceipt,
  planSettlement,
  settleSideEffect,
};
