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
/** Narrow JSON objects at a harness or permission boundary. */
export function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export function subscription(signal, start) {
    return new Promise((resolve, reject) => {
        if (signal.aborted)
            return resolve();
        let release;
        let closed = false;
        function close() {
            if (closed)
                return;
            closed = true;
            signal.removeEventListener("abort", close);
            try {
                release?.();
                resolve();
            }
            catch (error) {
                reject(error);
            }
        }
        // A snapshot can fail or trigger cancellation before setup returns.
        release = start((error) => {
            reject(error);
            close();
        });
        if (closed)
            release();
        else if (signal.aborted)
            close();
        else
            signal.addEventListener("abort", close, { once: true });
    });
}
