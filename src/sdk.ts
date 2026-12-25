import type { PluginHookContext, PluginHooks, PluginSessionOpenRequest } from "@getpaseo/plugin/server";

/** Derive API and event types from the consuming plugin's Paseo SDK. */
export type PaseoApi = PluginHookContext["paseo"];
export type PaseoAgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;
export type PaseoAgentUpdate = Parameters<Parameters<PaseoApi["agents"]["subscribe"]>[0]>[0];
export type PaseoAgent = Extract<PaseoAgentUpdate, { kind: "upsert" }>["agent"];
export type PaseoWorkspaceHandle = ReturnType<PaseoApi["workspaces"]["ref"]>;
export type PaseoWorkspaceUpdate = Parameters<Parameters<PaseoApi["workspaces"]["subscribe"]>[0]>[0];
export type PaseoWorkspace = Extract<PaseoWorkspaceUpdate, { kind: "upsert" }>["workspace"];
export type AgentPermissionRequest = PluginHooks["agent.permission.before"]["payload"]["request"];
export type AgentPermissionResponse = PluginHooks["agent.permission.after"]["payload"]["resolution"];

/** Append a plugin's contribution after the caller has selected an interactive open. */
export function appendSessionTools(
  request: PluginSessionOpenRequest,
  tools: Readonly<PluginSessionOpenRequest["tools"]>,
  guidance: readonly string[],
): PluginSessionOpenRequest {
  return {
    ...request,
    tools: [...request.tools, ...tools],
    appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ...guidance],
  };
}
