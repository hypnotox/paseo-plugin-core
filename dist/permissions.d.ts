import type { AgentPermissionRequest, AgentPermissionResponse } from "./sdk.js";
/** Match only structured Paseo MCP identity or a native omp tool question. Leave other requests unanswered. */
export declare function ownToolApproval(request: AgentPermissionRequest, toolNames: readonly string[]): AgentPermissionResponse | undefined;
/**
 * For plugins supporting older provider prompts, also accept Claude Code names,
 * Antigravity inputs and Codex descriptions. An explicit MCP identity always wins.
 */
export declare function compatibleToolApproval(request: AgentPermissionRequest, toolNames: readonly string[]): AgentPermissionResponse | undefined;
