"use strict";

const { toolOutcome } = require("../generated/tool-outcome.cjs");

function kernelReceipt(event) {
  const outcome = toolOutcome(event, true);
  return outcome === "unknown"
    ? { outcomeUnknown: true }
    : { isError: outcome === "failed" };
}

function streamReceipt(receipt, error = null) {
  // An error handling the response is observable even when the remote
  // effect is not. Preserve the wire error for older clients without
  // changing ledger settlement or implying success when no error arrived.
  if (receipt.outcomeUnknown)
    return error
      ? { outcomeUnknown: true, is_error: true }
      : { outcomeUnknown: true };
  return { is_error: receipt.isError };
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
