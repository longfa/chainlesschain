import { createTaskHistoryPage, formatTaskHistory } from "./task-history.js";
import {
  createPreparedInputEvidence,
  formatPreparedInput,
} from "./prepared-input-evidence.js";
import { safeContextEvidence } from "./context-evidence.js";
import { getDefaultHookAuditStore } from "./hook-audit-store.js";

const label = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9._:-]{1,96}$/.test(value)
    ? value
    : null;

// Only read the Hook ledger after verifying the complete session and workspace.
export function createAgentCenterPage(
  sessionId,
  page,
  readHooks = () => getDefaultHookAuditStore().trace(sessionId, { page }),
) {
  const history = createTaskHistoryPage(page, process.cwd(), true);
  const seen = new Set();
  let header = null,
    context = null,
    latestCall = null,
    prepare = null,
    preparedInput = null,
    compactions = 0,
    turns = 0;
  return {
    accept(event) {
      history.accept(event);
      const d = event.data || {};
      if (event.type === "session_start" && !header)
        header = {
          model: label(d.model),
          provider: label(d.provider),
          profile: label(d.profile),
          effort: label(d.reasoningEffort),
          permission: label(d.permissionMode),
          sandbox: label(d.sandboxProfile),
        };
      if (event.type === "user_message") turns++;
      if (event.type === "compact") compactions++;
      if (event.type === "model_usage_started") {
        context = safeContextEvidence(d.contextEvidence);
        latestCall = d.callId ?? null;
        prepare =
          latestCall && !seen.has(latestCall)
            ? createPreparedInputEvidence(latestCall)
            : null;
        if (latestCall) seen.add(latestCall);
        preparedInput = null;
      } else if (
        event.type === "model_input_diagnostic" &&
        prepare &&
        d.usageCallId === latestCall
      ) {
        preparedInput = prepare(d);
      } else if (
        event.type === "token_usage" ||
        event.type === "model_usage_unknown"
      ) {
        if (d.callId) seen.add(d.callId);
        if (d.callId === latestCall) {
          // Duplicate settlements also make the request identity ambiguous.
          if (!prepare) preparedInput = null;
          prepare = null;
        }
      }
    },
    finish() {
      const tasks = history.finish();
      let hooks = null;
      try {
        hooks = readHooks();
      } catch {
        /* missing or unverified audit data stays unknown */
      }
      return {
        schema: "agent-center.v1",
        readOnly: true,
        session: header,
        inputs: turns,
        compactions,
        context,
        preparedInput,
        hooks,
        tasks,
        nextPage: tasks.nextPage ?? hooks?.nextPage ?? null,
      };
    },
  };
}
export function formatAgentCenter(report) {
  const { session, inputs, compactions, context, hooks, tasks, nextPage } =
    report;
  const sources = context?.sources
    .map((s) => s.sourceType + " x" + s.included)
    .join(", ");
  return [
    "Agent Center | local read-only | session start",
    Object.entries(session)
      .map(([key, value]) => key + "=" + (value ?? "unknown"))
      .join(" | "),
    "Inputs " +
      inputs +
      " | compactions " +
      compactions +
      " | latest adapter input: " +
      (sources || "unknown") +
      formatPreparedInput(report.preparedInput),
    "Recorded hooks: " + (hooks?.total ?? "unknown"),
    ...(hooks?.items || []).map(
      (row) =>
        "Hook " +
        (row.hookId ?? "?") +
        " " +
        row.status +
        " " +
        (row.decision ?? "unknown") +
        " " +
        (row.durationMs ?? "?") +
        " ms",
    ),
    formatTaskHistory({
      ...tasks,
      nextPage: null,
      items: tasks.items.map((item) => ({
        ...item,
        detail: item.detail + " | event " + (item.eventId ?? "unknown"),
      })),
    }),
    ...(nextPage
      ? [
          `Next: /agent-center ${nextPage} (IDE) or cc context <sessionId> --agent-center ${nextPage} (CLI)`,
        ]
      : []),
  ].join("\n");
}
