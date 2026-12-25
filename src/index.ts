/** Paseo Continuity stores the immediate predecessor's agent ID on the successor. */
export const PREDECESSOR_KEY = "paseo-continuity.predecessor";

// A string index also covers the new marker, even when every carried value was a number.
type CarriedMetadata<T> = {
  [K in keyof T as Exclude<K, typeof PREDECESSOR_KEY>]: string extends K ? T[K] | string : T[K];
};

/** Copy the metadata selected for a handoff, replacing any earlier predecessor. */
export function handoffMetadata<T extends Readonly<Record<string, unknown>>>(
  predecessorId: string,
  carried: T,
): CarriedMetadata<T> & { [PREDECESSOR_KEY]: string } {
  return { ...carried, [PREDECESSOR_KEY]: predecessorId };
}

/** Read the immediate predecessor, or null if the agent has no string handoff marker. */
export function predecessorOf(agent: { metadata?: Readonly<Record<string, unknown>> | null | undefined }): string | null {
  const id = agent.metadata?.[PREDECESSOR_KEY];
  return typeof id === "string" ? id : null;
}

/** Narrow JSON objects at a harness or permission boundary. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export function subscription(signal: AbortSignal, start: (fail: (error: unknown) => void) => () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return resolve();
    let release: (() => void) | undefined;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      signal.removeEventListener("abort", close);
      try {
        release?.();
        resolve();
      } catch (error) {
        reject(error);
      }
    }
    // A snapshot can fail or trigger cancellation before setup returns.
    release = start((error) => {
      reject(error);
      close();
    });
    if (closed) release();
    else if (signal.aborted) close();
    else signal.addEventListener("abort", close, { once: true });
  });
}
