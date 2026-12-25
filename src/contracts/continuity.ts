/** Paseo Continuity stores the immediate predecessor's agent ID on the successor. */
export const PREDECESSOR_KEY = "paseo-continuity.predecessor";

/** Read the immediate predecessor, or null if the agent has no string handoff marker. */
export function predecessorOf(agent: { metadata?: Readonly<Record<string, unknown>> | null | undefined }): string | null {
  const id = agent.metadata?.[PREDECESSOR_KEY];
  return typeof id === "string" ? id : null;
}
