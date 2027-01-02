/**
 * Pair execution boundaries within one agent loop. Keep bookkeeping on the
 * invocation, never on the public tool call or on a global "last write".
 * Missing IDs are only safe when exactly one invocation can match.
 */
export class ToolInvocations {
  #pending = new Set();
  #closed = new Map();

  start(event, call = null) {
    const invocation = {
      id: event.tool_use_id || null,
      tool: event.tool,
      turn: event.turn_id || null,
      call,
      effectId: null,
    };
    this.#pending.add(invocation);
    return invocation;
  }

  take(event) {
    if (event.execution_started === false || event.preExecutionDenied === true)
      return null;
    const id = event.tool_use_id;
    const compatible = (entry) =>
      (!event.tool || entry.tool === event.tool) &&
      (!event.turn_id || !entry.turn || event.turn_id === entry.turn);
    const prior = this.#closed.get(id);
    let match = null;
    for (const entry of this.#pending) {
      if (id && entry.id !== id) continue;
      if (!compatible(entry)) continue;
      if (match) return null;
      match = entry;
    }
    // A provider can reuse IDs on a later turn. A result with no turn
    // cannot disambiguate a settled call from a newer one with the same ID.
    if (prior?.some(compatible) && (!match || (match.turn && !event.turn_id)))
      return { replayed: true };
    if (!match) return null;
    this.#pending.delete(match);
    if (match.id) {
      const closed = this.#closed.get(match.id) ?? [];
      closed.push({ tool: match.tool, turn: match.turn });
      this.#closed.set(match.id, closed);
    }
    return match;
  }
}
