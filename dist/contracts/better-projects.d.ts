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
export type WorkspacePrefixPlan = {
    /** Target title to write via setTitle, omitted when title needs no change. */
    readonly nextTitle?: string;
    /** Target metadata value for WORKSPACE_PREFIX_KEY, omitted when metadata needs no change. */
    readonly nextMetadata?: string | null;
};
/** Trim and collapse internal whitespace; return null when empty. */
export declare function normalizeWorkspaceText(raw: string | null | undefined): string | null;
/** Read the stored workspace prefix key, or null when absent or invalid. */
export declare function workspacePrefixOf(workspace: Pick<WorkspaceLike, "metadata">): string | null;
/** Strip at most one leading exact-case `<prefix> - ` (or bare `<prefix> -`) from a title. */
export declare function stripWorkspacePrefix(title: string, prefix: string): StrippedWorkspacePrefix;
/** Resolve a workspace's raw title, active project prefix, and clean topic. */
export declare function readWorkspaceTopic(workspace: WorkspaceLike): WorkspaceTopicView;
/** Decode a topic supplied with an already resolved active project prefix. */
export declare function readTopicInput(topic: string, prefix: string | null): string | null;
export type WorkspacePrefixInput = {
    title: string | null;
    prefix: string | null;
    key: string | null;
};
export declare const PLAN_WORKSPACE_PREFIX: {
    readonly name: "workspace.prefix.plan";
    readonly isInput: (value: unknown) => value is WorkspacePrefixInput;
    readonly isResult: (value: unknown) => value is WorkspacePrefixPlan;
};
/** Public, device-local subset of Better Projects' per-host presentation data. */
export declare const PROJECT_TREE_KEY: unique symbol;
export interface ProjectTreeDirectory {
    read(): ReadonlyMap<string, unknown>;
    subscribe(listener: () => void): () => void;
}
type TreeNode = {
    parent?: string;
};
type ProjectNode = TreeNode & {
    key?: string;
};
export type ProjectTree = {
    projects: Record<string, ProjectNode>;
    folders: Record<string, TreeNode>;
};
/** Omit stale, unavailable and malformed peers. Never expose private organization fields. */
export declare function readTree(hosts: ReadonlyMap<string, unknown> | undefined, hostId: string): ProjectTree | null;
export {};
