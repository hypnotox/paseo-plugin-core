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

/** Ensure `<prefix> - ` appears once at the start of a normalized title. */
export function prefixWorkspaceTitle(title: string, prefix: string): string {
  const normalized = normalizeWorkspaceText(title);
  if (normalized === null) return "";
  const key = normalizeWorkspaceText(prefix);
  if (key === null) return normalized;
  const lead = `${key}${WORKSPACE_PREFIX_SEPARATOR}`;
  if (normalized.startsWith(lead) || normalized === `${key} -`) return normalized;
  return `${lead}${normalized}`;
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

/**
 * Plan a one-shot workspace topic write while preserving any active project prefix.
 * Strips at most one redundant leading prefix and returns null when the resulting topic is empty.
 */
export function planWorkspaceTopicWrite(workspace: WorkspaceLike, rawTopic: string): WorkspaceTopicWritePlan | null {
  const normalized = normalizeWorkspaceText(rawTopic);
  if (normalized === null) return null;
  const { activePrefix } = readWorkspaceTopic(workspace);
  const topic = activePrefix !== null ? stripWorkspacePrefix(normalized, activePrefix).topic : normalized;
  if (topic === null) return null;
  const savedTitle = activePrefix !== null ? `${activePrefix}${WORKSPACE_PREFIX_SEPARATOR}${topic}` : topic;
  return { topic, savedTitle, prefix: activePrefix };
}

/** Plan the minimal title and metadata writes needed to reconcile a workspace with a desired project key. */
export function planWorkspacePrefixSync(workspace: WorkspaceLike, desiredKey: string | null | undefined): WorkspacePrefixPlan {
  const targetKey = normalizeWorkspaceText(desiredKey);
  const rawTitle = normalizeWorkspaceText(workspace.title);
  const storedPrefix = workspacePrefixOf(workspace);
  const meta = workspace.metadata;
  const hasStoredEntry =
    meta !== undefined && meta !== null && Object.hasOwn(meta, WORKSPACE_PREFIX_KEY) && meta[WORKSPACE_PREFIX_KEY] !== null;
  const metaMatches = targetKey === null ? !hasStoredEntry : meta?.[WORKSPACE_PREFIX_KEY] === targetKey;

  let nextTitle: string | undefined;
  if (rawTitle !== null) {
    let baseTopic = rawTitle;
    if (storedPrefix !== null && storedPrefix !== targetKey) {
      const stripped = stripWorkspacePrefix(rawTitle, storedPrefix);
      if (stripped.stripped && stripped.topic !== null) baseTopic = stripped.topic;
    }
    const desiredTitle = targetKey !== null ? prefixWorkspaceTitle(baseTopic, targetKey) : baseTopic;
    if (desiredTitle !== rawTitle) nextTitle = desiredTitle;
  }

  const plan: { nextTitle?: string; nextMetadata?: string | null } = {};
  if (nextTitle !== undefined) plan.nextTitle = nextTitle;
  if (!metaMatches) plan.nextMetadata = targetKey;
  return plan;
}

/** Narrow JSON objects at a harness or permission boundary. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Keep a Paseo subscription pending until abort or a reported failure.
 * Setup registers listeners synchronously and returns their cleanup function.
 */
export function subscription(signal: AbortSignal, start: (fail: (error: unknown) => void) => () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return resolve();
    let release: (() => void) | undefined;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      signal.removeEventListener("abort", close);
      try {
        release?.();
        resolve();
      } catch (error) {
        reject(error);
      }
    }
    // A snapshot can fail or trigger cancellation before setup returns.
    release = start((error) => {
      reject(error);
      close();
    });
    if (closed) release();
    else if (signal.aborted) close();
    else signal.addEventListener("abort", close, { once: true });
  });
}
