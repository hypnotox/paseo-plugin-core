/** Narrow JSON objects at a harness or permission boundary. */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export declare function errorMessage(error: unknown): string;
/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export declare function subscription(signal: AbortSignal, start: (fail: (error: unknown) => void) => () => void): Promise<void>;
