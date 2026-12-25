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
/** Better Projects records the active project prefix on workspaces it manages. */
export declare const WORKSPACE_PREFIX_KEY = "paseo-better-projects.workspacePrefix";
export declare const WORKSPACE_PREFIX_SEPARATOR = " - ";
export interface WorkspaceLike {
    readonly title?: string | null | undefined;
    readonly metadata?: Readonly<Record<string, unknown>> | null | undefined;
}
export interface StrippedWorkspacePrefix {
    readonly topic: string | null;
    readonly stripped: boolean;
}
export interface WorkspaceTopicView {
    /** Normalized raw title stored on Paseo, or null when untitled. */
    readonly rawTitle: string | null;
    /** Stored project prefix key from metadata, or null when absent or invalid. */
    readonly storedPrefix: string | null;
    /** Active project prefix honored on this workspace (null if no longer present on a titled workspace). */
    readonly activePrefix: string | null;
    /** Clean topic with any active project prefix stripped, or null when untitled. */
    readonly topic: string | null;
}
export interface WorkspacePrefixPlan {
    /** Target title to write via setTitle, omitted when title needs no change. */
    readonly nextTitle?: string;
    /** Target metadata value for WORKSPACE_PREFIX_KEY, omitted when metadata needs no change. */
    readonly nextMetadata?: string | null;
}
export interface WorkspaceTopicWritePlan {
    /** Clean topic after stripping at most one accidental leading active prefix. */
    readonly topic: string;
    /** Exact title to write to Paseo (prefixed when an active project prefix is present). */
    readonly savedTitle: string;
    /** Active project prefix applied to savedTitle, or null when unprefixed. */
    readonly prefix: string | null;
}
/** Trim and collapse internal whitespace; return null when empty. */
export declare function normalizeWorkspaceText(raw: string | null | undefined): string | null;
/** Read the stored workspace prefix key, or null when absent or invalid. */
export declare function workspacePrefixOf(workspace: Pick<WorkspaceLike, "metadata">): string | null;
/** Strip at most one leading exact-case `<prefix> - ` (or bare `<prefix> -`) from a title. */
export declare function stripWorkspacePrefix(title: string, prefix: string): StrippedWorkspacePrefix;
/** Ensure `<prefix> - ` appears once at the start of a normalized title. */
export declare function prefixWorkspaceTitle(title: string, prefix: string): string;
/** Resolve a workspace's raw title, active project prefix, and clean topic. */
export declare function readWorkspaceTopic(workspace: WorkspaceLike): WorkspaceTopicView;
/**
 * Plan a one-shot workspace topic write while preserving any active project prefix.
 * Strips at most one redundant leading prefix and returns null when the resulting topic is empty.
 */
export declare function planWorkspaceTopicWrite(workspace: WorkspaceLike, rawTopic: string): WorkspaceTopicWritePlan | null;
/** Plan the minimal title and metadata writes needed to reconcile a workspace with a desired project key. */
export declare function planWorkspacePrefixSync(workspace: WorkspaceLike, desiredKey: string | null | undefined): WorkspacePrefixPlan;
/** Narrow JSON objects at a harness or permission boundary. */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export declare function errorMessage(error: unknown): string;
/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export declare function subscription(signal: AbortSignal, start: (fail: (error: unknown) => void) => () => void): Promise<void>;
export {};
