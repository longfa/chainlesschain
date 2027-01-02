// A repeated success for A arrives after B started. A separate denied
// operation has no invocation. B may have landed, so it needs inspection.
export function writeReceiptReplay() {
  const start = {
    type: "tool-executing",
    tool: "write_file",
    tool_use_id: "a",
    args: { path: "a.txt", content: "A" },
  };
  const done = {
    type: "tool-result",
    tool: "write_file",
    tool_use_id: "a",
    result: { success: true },
  };
  return [
    start,
    done,
    { ...start, tool_use_id: "b", args: { path: "b.txt", content: "B" } },
    { ...done },
    {
      ...done,
      tool_use_id: "denied",
      execution_started: false,
      error: "denied",
    },
    { ...done, tool_use_id: "b", result: { outcomeUnknown: true } },
    { type: "response-complete", content: "verify" },
    { type: "run-ended", reason: "complete" },
  ];
}
