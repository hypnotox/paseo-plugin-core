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
/** Narrow JSON objects at a harness or permission boundary. */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export declare function errorMessage(error: unknown): string;
/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export declare function subscription(signal: AbortSignal, start: (fail: (error: unknown) => void) => () => void): Promise<void>;
export {};
