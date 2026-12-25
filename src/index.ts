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
