import {
  snapshotDelivery,
  verifyDelivery,
} from "./workspace-delivery-receipt.js";

export const NATIVE_DELIVERY_RECOVERY_POLICY = "native-delivery-recovery-v1";
export const NATIVE_DELIVERY_FIRST_PASS_POLICY = "native-delivery-recovery-v2";
export const NATIVE_DELIVERY_STATIC_PREFLIGHT_POLICY =
  "native-delivery-recovery-v3";
export const NATIVE_DELIVERY_RECOVERY_ENTRIES = Object.freeze([
  "cli",
  "jetbrains",
  "vscode",
]);

export function isNativeDeliveryRecoveryPolicy(policy) {
  return (
    policy === NATIVE_DELIVERY_RECOVERY_POLICY ||
    policy === NATIVE_DELIVERY_FIRST_PASS_POLICY ||
    policy === NATIVE_DELIVERY_STATIC_PREFLIGHT_POLICY
  );
}

export function canContinueNativeDelivery(policy, entry) {
  return policy === NATIVE_DELIVERY_FIRST_PASS_POLICY ||
    policy === NATIVE_DELIVERY_STATIC_PREFLIGHT_POLICY
    ? NATIVE_DELIVERY_RECOVERY_ENTRIES.includes(entry)
    : policy === NATIVE_DELIVERY_RECOVERY_POLICY && entry === "cli";
}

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

export function createDeliveryCheckpoint(cwd, before, signal) {
  let earlyRequested = false;
  let finalChecked = false;
  return async (remaining, consecutiveReadOnlyRounds) => {
    const finalWindow = remaining <= 2;
    if (finalChecked || remaining > 6) return null;
    if (!finalWindow && (earlyRequested || consecutiveReadOnlyRounds < 3)) {
      return null;
    }
    const receipt = await verifyDelivery(cwd, before, { signal }).catch(
      () => null,
    );
    const changed = receipt?.status === "verified";
    if (finalWindow) {
      finalChecked = true;
      if (earlyRequested && changed) return null;
    } else {
      if (!receipt || changed) return null;
      earlyRequested = true;
    }
    return {
      kind: "budget-checkpoint-requested",
      remainingModelTurns: remaining,
      prompt: changed
        ? "The task budget is nearly exhausted. The expected files already contain verified changes. Stop exploration and summarize the work. Report incomplete work and checks you have not run."
        : "The task budget is nearly exhausted. Stop exploration now. Write the completed candidate files in this request, then finish with a concise final response in the remaining budget. Report any incomplete work explicitly; do not claim unrun tests passed.",
    };
  };
}

/** Opt-in native campaign policy; never increases the loop or broker budgets. */
export async function createNativeDeliveryRecovery(options, env = process.env) {
  const entry = env.CC_VERIFY01_RECOVERY_ENTRY;
  const policy = env.CC_VERIFY01_RECOVERY_POLICY;
  if (
    !isNativeDeliveryRecoveryPolicy(policy) ||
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
  return {
    policy,
    before,
    checkpoint: createDeliveryCheckpoint(cwd, before, options.signal),
    async continuation(remaining) {
      if (
        !canContinueNativeDelivery(policy, entry) ||
        continued ||
        remaining < 1
      )
        return null;
      const receipt = await verifyDelivery(cwd, before, {
        signal: options.signal,
      });
      const firstPass = policy !== NATIVE_DELIVERY_RECOVERY_POLICY;
      const pending = receipt.files.filter(
        ({ status }) => status === "unchanged",
      );
      if (!pending.length) {
        if (policy !== NATIVE_DELIVERY_STATIC_PREFLIGHT_POLICY) return null;
        const { inspectNativeCandidate } =
          await import("./native-candidate-static-preflight.js");
        const issues = await inspectNativeCandidate(
          cwd,
          receipt.files,
          options.signal,
        );
        if (!issues.length || options.signal?.aborted) return null;
        continued = true;
        return {
          kind: "candidate-static-preflight-continuation",
          attempt: 1,
          remainingModelTurns: remaining,
          files: receipt.files,
          issues,
          prompt: `Static readback found potential syntax, declaration, or test loading issues in the expected test files: ${JSON.stringify(issues)}. For vitest-commonjs-require, use an ESM import or dynamic import of Vitest. Check the indicated lines and correct confirmed issues using the existing tools and write scope, then finish this same task. Tests have not run.`,
        };
      }
      continued = true;
      return {
        kind: "unchanged-delivery-continuation",
        attempt: 1,
        remainingModelTurns: remaining,
        files: receipt.files,
        prompt: firstPass
          ? `Delivery check found these expected files unchanged: ${JSON.stringify(pending.map(({ path }) => path))}. Continue this same task once within the remaining budget. Write the expected files using the existing tools and scope, then finish. Report incomplete work and checks you did not run.`
          : "The expected deliverable still has unchanged placeholder content. Continue this same task once within the remaining budget. Inspect the read-only implementation as needed, write the expected files, then give your final response. Do not claim tests ran or weaken the task requirements.",
      };
    },
  };
}
