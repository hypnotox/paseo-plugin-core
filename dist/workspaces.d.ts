import type { PaseoApi, PaseoWorkspaceUpdate } from "./sdk.js";
type Listener = (update: PaseoWorkspaceUpdate) => void;
export interface WorkspaceFeedOptions {
    /** Called before replaying a replacement snapshot on startup or reconnect. */
    readonly reset?: () => void;
    /** Called after initial or reconnect snapshot paging finishes. */
    readonly publish?: () => void;
    /** Called on fatal stream loss after closing the subscription so the next start() recovers. */
    readonly disconnect?: (error: unknown) => void;
    /** Called on non-fatal errors (extra-page failures, async release errors), and on stream loss when `disconnect` is omitted. */
    readonly report?: (error: unknown) => void;
    /** Maximum extra pages to fetch after the first page (default Infinity). */
    readonly maxExtraPages?: number;
}
/**
 * One live workspace subscription per plugin with paged startup seeding,
 * reconnect snapshot resync, and error recovery.
 */
export declare class WorkspaceFeed {
    #private;
    constructor(listeners: readonly Listener[], options?: WorkspaceFeedOptions);
    get seeding(): boolean;
    /** An external event, e.g. an archive hook, supersedes any outstanding page for this id. */
    invalidate(workspaceId: string): void;
    /** Concurrent callers share the in-flight start. A failed or lost stream can be retried. */
    start(paseo: PaseoApi): Promise<void>;
    stop(): void;
}
export {};
