/** Paseo Continuity stores the immediate predecessor's agent ID on the successor. */
export const PREDECESSOR_KEY = "paseo-continuity.predecessor";
/** Copy the metadata selected for a handoff, replacing any earlier predecessor. */
export function handoffMetadata(predecessorId, carried) {
    return { ...carried, [PREDECESSOR_KEY]: predecessorId };
}
/** Read the immediate predecessor, or null if the agent has no string handoff marker. */
export function predecessorOf(agent) {
    const id = agent.metadata?.[PREDECESSOR_KEY];
    return typeof id === "string" ? id : null;
}
