import { isRecord } from "../index.js";
/** Better Projects records the active project prefix on workspaces it manages. */
export const WORKSPACE_PREFIX_KEY = "paseo-better-projects.workspacePrefix";

export const WORKSPACE_PREFIX_SEPARATOR = " - ";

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
export function normalizeWorkspaceText(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().replace(/\s+/g, " ");
  return normalized.length > 0 ? normalized : null;
}

/** Read the stored workspace prefix key, or null when absent or invalid. */
export function workspacePrefixOf(workspace: Pick<WorkspaceLike, "metadata">): string | null {
  const value = workspace.metadata?.[WORKSPACE_PREFIX_KEY];
  return typeof value === "string" ? normalizeWorkspaceText(value) : null;
}

/** Strip at most one leading exact-case `<prefix> - ` (or bare `<prefix> -`) from a title. */
export function stripWorkspacePrefix(title: string, prefix: string): StrippedWorkspacePrefix {
  const normalized = normalizeWorkspaceText(title);
  const key = normalizeWorkspaceText(prefix);
  if (normalized === null || key === null) return { topic: normalized, stripped: false };
  const lead = `${key}${WORKSPACE_PREFIX_SEPARATOR}`;
  if (normalized.startsWith(lead)) {
    const rest = normalized.slice(lead.length).trim();
    return { topic: rest.length > 0 ? rest : null, stripped: true };
  }
  if (normalized === `${key} -`) return { topic: null, stripped: true };
  return { topic: normalized, stripped: false };
}

/** Resolve a workspace's raw title, active project prefix, and clean topic. */
export function readWorkspaceTopic(workspace: WorkspaceLike): WorkspaceTopicView {
  const rawTitle = normalizeWorkspaceText(workspace.title);
  const storedPrefix = workspacePrefixOf(workspace);
  if (rawTitle === null) {
    return { rawTitle: null, storedPrefix, activePrefix: storedPrefix, topic: null };
  }
  if (storedPrefix !== null) {
    const { topic, stripped } = stripWorkspacePrefix(rawTitle, storedPrefix);
    if (stripped && topic !== null) {
      return { rawTitle, storedPrefix, activePrefix: storedPrefix, topic };
    }
  }
  return { rawTitle, storedPrefix, activePrefix: null, topic: rawTitle };
}

/** Decode a topic supplied with an already resolved active project prefix. */
export function readTopicInput(topic: string, prefix: string | null): string | null {
  return prefix === null ? normalizeWorkspaceText(topic) : stripWorkspacePrefix(topic, prefix).topic;
}

export type WorkspacePrefixInput = { title: string | null; prefix: string | null; key: string | null };
function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export const PLAN_WORKSPACE_PREFIX = {
  name: "workspace.prefix.plan",
  isInput(value: unknown): value is WorkspacePrefixInput {
    return isRecord(value) && nullableText(value.title) && nullableText(value.prefix) && nullableText(value.key);
  },
  isResult(value: unknown): value is WorkspacePrefixPlan {
    return (
      isRecord(value) &&
      (value.nextTitle === undefined || typeof value.nextTitle === "string") &&
      (value.nextMetadata === undefined || nullableText(value.nextMetadata))
    );
  },
} as const;

/** Public, device-local subset of Better Projects' per-host presentation data. */
export const PROJECT_TREE_KEY = Symbol.for("paseo.better-projects.tree.v1");
export interface ProjectTreeDirectory {
  read(): ReadonlyMap<string, unknown>;
  subscribe(listener: () => void): () => void;
}
type TreeNode = { parent?: string };
type ProjectNode = TreeNode & { key?: string };
export type ProjectTree = { projects: Record<string, ProjectNode>; folders: Record<string, TreeNode> };

function nodes(value: unknown, projects: boolean): Record<string, ProjectNode> | null {
  if (!isRecord(value)) return null;
  const entries: [string, ProjectNode][] = [];
  for (const [id, node] of Object.entries(value)) {
    if (!isRecord(node)) return null;
    const item: ProjectNode = {};
    if (node.parent !== undefined) {
      if (typeof node.parent !== "string") return null;
      item.parent = node.parent;
    }
    if (projects && node.key !== undefined) {
      if (typeof node.key !== "string") return null;
      item.key = node.key;
    }
    entries.push([id, item]);
  }
  return Object.fromEntries(entries);
}

/** Omit stale, unavailable and malformed peers. Never expose private organization fields. */
export function readTree(hosts: ReadonlyMap<string, unknown> | undefined, hostId: string): ProjectTree | null {
  const peer = hosts?.get(hostId);
  if (!isRecord(peer) || peer.unavailable !== false || !isRecord(peer.org)) return null;
  const projects = nodes(peer.org.projects, true);
  const folders = nodes(peer.org.folders, false);
  return projects && folders ? { projects, folders } : null;
}
