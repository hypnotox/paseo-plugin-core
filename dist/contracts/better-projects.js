import { isRecord } from "../index.js";
/** Better Projects records the active project prefix on workspaces it manages. */
export const WORKSPACE_PREFIX_KEY = "paseo-better-projects.workspacePrefix";
export const WORKSPACE_PREFIX_SEPARATOR = " - ";
/** Trim and collapse internal whitespace; return null when empty. */
export function normalizeWorkspaceText(raw) {
    if (typeof raw !== "string")
        return null;
    const normalized = raw.trim().replace(/\s+/g, " ");
    return normalized.length > 0 ? normalized : null;
}
/** Read the stored workspace prefix key, or null when absent or invalid. */
export function workspacePrefixOf(workspace) {
    const value = workspace.metadata?.[WORKSPACE_PREFIX_KEY];
    return typeof value === "string" ? normalizeWorkspaceText(value) : null;
}
/** Strip at most one leading exact-case `<prefix> - ` (or bare `<prefix> -`) from a title. */
export function stripWorkspacePrefix(title, prefix) {
    const normalized = normalizeWorkspaceText(title);
    const key = normalizeWorkspaceText(prefix);
    if (normalized === null || key === null)
        return { topic: normalized, stripped: false };
    const lead = `${key}${WORKSPACE_PREFIX_SEPARATOR}`;
    if (normalized.startsWith(lead)) {
        const rest = normalized.slice(lead.length).trim();
        return { topic: rest.length > 0 ? rest : null, stripped: true };
    }
    if (normalized === `${key} -`)
        return { topic: null, stripped: true };
    return { topic: normalized, stripped: false };
}
/** Resolve a workspace's raw title, active project prefix, and clean topic. */
export function readWorkspaceTopic(workspace) {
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
export function readTopicInput(topic, prefix) {
    return prefix === null ? normalizeWorkspaceText(topic) : stripWorkspacePrefix(topic, prefix).topic;
}
function nullableText(value) {
    return value === null || typeof value === "string";
}
export const PLAN_WORKSPACE_PREFIX = {
    name: "workspace.prefix.plan",
    isInput(value) {
        return isRecord(value) && nullableText(value.title) && nullableText(value.prefix) && nullableText(value.key);
    },
    isResult(value) {
        return (isRecord(value) &&
            (value.nextTitle === undefined || typeof value.nextTitle === "string") &&
            (value.nextMetadata === undefined || nullableText(value.nextMetadata)));
    },
};
/** Public, device-local subset of Better Projects' per-host presentation data. */
export const PROJECT_TREE_KEY = Symbol.for("paseo.better-projects.tree.v1");
function nodes(value, projects) {
    if (!isRecord(value))
        return null;
    const entries = [];
    for (const [id, node] of Object.entries(value)) {
        if (!isRecord(node))
            return null;
        const item = {};
        if (node.parent !== undefined) {
            if (typeof node.parent !== "string")
                return null;
            item.parent = node.parent;
        }
        if (projects && node.key !== undefined) {
            if (typeof node.key !== "string")
                return null;
            item.key = node.key;
        }
        entries.push([id, item]);
    }
    return Object.fromEntries(entries);
}
/** Omit stale, unavailable and malformed peers. Never expose private organization fields. */
export function readTree(hosts, hostId) {
    const peer = hosts?.get(hostId);
    if (!isRecord(peer) || peer.unavailable !== false || !isRecord(peer.org))
        return null;
    const projects = nodes(peer.org.projects, true);
    const folders = nodes(peer.org.folders, false);
    return projects && folders ? { projects, folders } : null;
}
