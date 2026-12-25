/** Paseo Continuity stores the immediate predecessor's agent ID on the successor. */
export declare const PREDECESSOR_KEY = "paseo-continuity.predecessor";
type CarriedMetadata<T> = {
    [K in keyof T as Exclude<K, typeof PREDECESSOR_KEY>]: string extends K ? T[K] | string : T[K];
};
/** Copy the metadata selected for a handoff, replacing any earlier predecessor. */
export declare function handoffMetadata<T extends Readonly<Record<string, unknown>>>(predecessorId: string, carried: T): CarriedMetadata<T> & {
    [PREDECESSOR_KEY]: string;
};
/** Read the immediate predecessor, or null if the agent has no string handoff marker. */
export declare function predecessorOf(agent: {
    metadata?: Readonly<Record<string, unknown>> | null | undefined;
}): string | null;
export {};
