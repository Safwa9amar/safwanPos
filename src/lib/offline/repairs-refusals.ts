/**
 * Plain, translated sentences for the reasons Blink refuses a repairs change, by the server's own `code`. Anything not listed shows
 * the server's own text. (The sync centre's line comes from the foundation's `apiCallReasonKey`; the ticket page and the collect form
 * use this one.)
 */
const REASONS: Record<string, string> = {
  repair_credit_exceeded: "repairs.offline.reason.repair_credit_exceeded",
  dependency_failed: "repairs.offline.reason.dependency_failed",
  api_call_not_allowed: "repairs.offline.reason.not_allowed",
};

export const repairRefusalKey = (code: string | null | undefined): string | null => (code ? (REASONS[code] ?? null) : null);

/**
 * The sentence for a waiting call that could not be taken back: "being sent right now" (`sending`), "another waiting change uses it"
 * (`has_dependents`, the area's own wording passed as `linkedKey`), or "just sent, wait for the refresh" (anything else).
 */
export const cancelFailKey = (outcome: "not_waiting" | "has_dependents" | "sending", linkedKey: string): string =>
  outcome === "sending" ? "repairs.offline.err.sending" : outcome === "has_dependents" ? linkedKey : "repairs.offline.err.partWait";
