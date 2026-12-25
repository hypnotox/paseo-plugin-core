/** Parse a command hook's stdin. Empty or malformed JSON has no payload. */
export declare function readStdin(): Promise<unknown>;
/** Replace a file by rename. Callers that preserve symlinks supply the resolved target. */
export declare function writeAtomically(file: string, content: string): Promise<void>;
/** Publish a complete snapshot before a synchronous hook returns. */
export declare function writeJsonSync(file: string, value: unknown): void;
