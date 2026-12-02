import {
  snapshotDelivery,
  verifyDelivery,
} from "./workspace-delivery-receipt.js";

export const NATIVE_DELIVERY_RECOVERY_POLICY = "native-delivery-recovery-v1";
export const NATIVE_DELIVERY_RECOVERY_ENTRIES = Object.freeze([
  "cli",
  "jetbrains",
  "vscode",
]);

/** Record sizes at the provider boundary, without retaining text or arguments. */
export function summarizeNativeModelResponse(message, round, finishReason) {
  const text =
    typeof message?.content === "string"
      ? message.content
      : message && message.content == null
        ? ""
        : null;
  const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  return {
    round,
    finishReason: finishReason ?? null,
    characters: text === null ? null : [...text].length,
    bytes: text === null ? null : Buffer.byteLength(text),
    toolCallCount: calls.length,
    toolArgumentBytes: calls.every(
      (call) => typeof call.function?.arguments === "string",
    )
      ? calls.reduce(
          (sum, call) => sum + Buffer.byteLength(call.function.arguments),
          0,
        )
      : null,
  };
}

/** Opt-in native campaign policy; never increases the loop or broker budgets. */
export async function createNativeDeliveryRecovery(options, env = process.env) {
  const entry = env.CC_VERIFY01_RECOVERY_ENTRY;
  if (
    env.CC_VERIFY01_RECOVERY_POLICY !== NATIVE_DELIVERY_RECOVERY_POLICY ||
    !NATIVE_DELIVERY_RECOVERY_ENTRIES.includes(entry) ||
    options.hermeticExecution !== true ||
    options.exactToolNames !== true ||
    !options.fileMutationScope?.allowedPaths?.length
  )
    return null;
  const cwd = options.cwd || process.cwd();
  const before = await snapshotDelivery(
    cwd,
    options.fileMutationScope.allowedPaths,
    options.signal,
  );
  let continued = false;
  let checkpointRequested = false;
  return {
    async continuation(remaining) {
      if (entry !== "cli" || continued || remaining < 1) return null;
      const receipt = await verifyDelivery(cwd, before, {
        signal: options.signal,
      });
      if (!receipt.files.some((file) => file.status === "unchanged"))
        return null;
      continued = true;
      return {
        kind: "unchanged-delivery-continuation",
        attempt: 1,
        remainingModelTurns: remaining,
        files: receipt.files,
        prompt:
          "The expected deliverable still has unchanged placeholder content. Continue this same task once within the remaining budget. Inspect the read-only implementation as needed, write the expected files, then give your final response. Do not claim tests ran or weaken the task requirements.",
      };
    },
    checkpoint(remaining) {
      if (checkpointRequested || remaining > 2) return null;
      checkpointRequested = true;
      return {
        kind: "budget-checkpoint-requested",
        remainingModelTurns: remaining,
        prompt:
          "The task budget is nearly exhausted. Stop exploration now. Write the completed candidate files in this request, then finish with a concise final response in the remaining budget. Report any incomplete work explicitly; do not claim unrun tests passed.",
      };
    },
  };
}
