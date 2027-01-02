// Keep the detail visible even if the result arrived before the start.
export function pendingToolReason(msg, en = false) {
  if (msg.unpaired)
    return en ? "No unique call for this result." : "无法确定结果对应的调用。";
  if (msg.outcomeUnknown)
    return en
      ? "Effect unconfirmed. Check the original operation before retrying."
      : "操作是否生效尚未确认。请先核对原操作，再决定是否重试。";
  return en
    ? "No matching tool result received."
    : "尚未收到可匹配的工具结果。";
}

export function toolStatusText(status, en = false) {
  if (status === "done") return en ? "Completed" : "已完成";
  if (status === "running") return en ? "Running" : "执行中";
  if (status === "interrupted") return en ? "Interrupted" : "已中断";
  if (status === "failed") return en ? "Failed" : "执行失败";
  return en ? "Result unconfirmed" : "结果待确认";
}
