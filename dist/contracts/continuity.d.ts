/** Paseo Continuity stores the immediate predecessor's agent ID on the successor. */
export declare const PREDECESSOR_KEY = "paseo-continuity.predecessor";
/** Read the immediate predecessor, or null if the agent has no string handoff marker. */
export declare function predecessorOf(agent: {
    metadata?: Readonly<Record<string, unknown>> | null | undefined;
}): string | null;
