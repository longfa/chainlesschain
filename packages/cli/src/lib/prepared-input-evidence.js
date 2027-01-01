import { projectStoredModelInputDiagnostic } from "./session-model-input-diagnostics.js";

// Input diagnostics already have strict role, reason and protocol allowlists.
// Only retain counts and digests for the requested page. Never persist request
// text, source paths, API credentials, fragments or internal identifiers here.
export function createPreparedInputEvidence(callId) {
  let requestId,
    planning,
    summary,
    logical,
    lastAttempt = 0,
    lastStage,
    invalid = false;
  return function accept(data) {
    if (invalid || !callId || data?.usageCallId !== callId) return null;
    try {
      const d = projectStoredModelInputDiagnostic(data);
      if (d.phase === "logical-input") {
        if (requestId) throw new Error("Duplicate logical input");
        requestId = d.requestId;
        planning = d.planning;
        logical =
          d.sourceMapping?.covered === true &&
          d.sourceMapping.sourceCount === planning.sourceCount;
        summary = {
          selected: planning.covered ? planning.selectedCount : null,
          excluded: planning.covered
            ? Object.values(planning.dropped).reduce((n, v) => n + v, 0)
            : null,
          reasons: planning.covered ? planning.dropped : null,
          truncated: planning.sourcesTruncated ?? null,
          providerAcceptanceVerified: false,
        };
        return { stage: d.phase, ...summary };
      }
      if (
        requestId !== d.requestId ||
        !d.attempt ||
        d.attempt < lastAttempt ||
        (d.attempt === lastAttempt &&
          !(lastStage === "adapter-body" && d.stage === "governed-fetch-body"))
      ) {
        throw new Error("Ambiguous input attempt");
      }
      lastAttempt = d.attempt;
      lastStage = d.stage;
      const mapping = d.sourceMapping;
      const bodyKnown = d.bodyCovered && !!d.bodyDigest && d.bytes !== null;
      const covered =
        bodyKnown &&
        logical &&
        planning.covered &&
        planning.sourceDetailsCovered &&
        !planning.sourcesTruncated &&
        mapping?.covered === true &&
        mapping.sourceCount === planning.sourceCount;
      const groups = new Map();
      if (covered) {
        for (const source of mapping.sources) {
          const item = planning.sources[source.ordinal];
          if (
            (item.disposition === "excluded") !==
            (source.status === "excluded")
          )
            throw new Error("Mismatched source");
          if (!groups.has(item.kind))
            groups.set(item.kind, {
              sourceType: item.kind,
              included: 0,
              excluded: 0,
              omitted: 0,
            });
          const group = groups.get(item.kind);
          if (source.status === "mapped") group.included++;
          else if (source.status === "excluded") group.excluded++;
          else group.omitted++;
        }
      }
      return {
        stage: d.stage,
        protocol: mapping?.protocol ?? null,
        attempt: d.attempt,
        bytes: bodyKnown ? d.bytes : null,
        bodyDigest: bodyKnown ? d.bodyDigest : null,
        ...summary,
        sources: covered ? [...groups.values()] : null,
        mapping: covered
          ? "complete"
          : !bodyKnown
            ? "body_unavailable"
            : mapping?.covered === false
              ? mapping.reason
              : "unbound",
      };
    } catch {
      // A malformed diagnostic must not silently reuse a previous attempt.
      invalid = true;
      return null;
    }
  };
}

export function formatPreparedInput(evidence) {
  if (!evidence) return "";
  const included = evidence.sources?.reduce(
    (total, s) => total + s.included,
    0,
  );
  return (
    " | " +
    evidence.stage +
    " " +
    (evidence.protocol ?? "?") +
    " selected/excluded/mapped " +
    (evidence.selected ?? "?") +
    "/" +
    (evidence.excluded ?? "?") +
    "/" +
    (included ?? "?") +
    (evidence.mapping ? " mapping " + evidence.mapping : "") +
    (evidence.attempt ? " attempt " + evidence.attempt : "")
  );
}
