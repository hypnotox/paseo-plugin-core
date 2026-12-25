import { type WorkspaceLike, type WorkspacePrefixPlan, type WorkspaceTopicWritePlan } from "./index.js";
import type { PaseoApi, PaseoWorkspaceHandle, PaseoWorkspaceUpdate } from "./sdk.js";
type Listener = (update: PaseoWorkspaceUpdate) => void;
export type WorkspaceTopicWriteResult = WorkspaceTopicWritePlan;
export type WorkspaceTitleHandle = Pick<PaseoWorkspaceHandle, "setTitle">;
export type WorkspacePrefixHandle = Pick<PaseoWorkspaceHandle, "setTitle" | "setMetadata">;
/**
 * Write a clean workspace topic while preserving any active project prefix
 * recorded on the workspace. Returns null without writing if the topic is empty.
 */
export declare function writeWorkspaceTopic(handle: WorkspaceTitleHandle, workspace: WorkspaceLike, rawTopic: string): Promise<WorkspaceTopicWriteResult | null>;
/**
 * Reconcile a workspace's title and prefix metadata against a desired project key.
 * Writes title before metadata so a partial failure or restart self-heals on retry
 * without losing the prior prefix or double-prefixing.
 */
export declare function syncWorkspacePrefix(handle: WorkspacePrefixHandle, workspace: WorkspaceLike, desiredKey: string | null | undefined): Promise<WorkspacePrefixPlan>;
/** Apply a validated plan in the Paseo session that owns the write. */
export declare function applyWorkspacePrefixPlan(handle: WorkspacePrefixHandle, plan: WorkspacePrefixPlan): Promise<void>;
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
