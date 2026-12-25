import { isRecord } from "./index.js";
import type { AgentPermissionRequest, AgentPermissionResponse } from "./sdk.js";

/** Match only structured Paseo MCP identity or a native omp tool question. Leave other requests unanswered. */
export function ownToolApproval(request: AgentPermissionRequest, toolNames: readonly string[]): AgentPermissionResponse | undefined {
  if (request.mcp) {
    return request.mcp.server === "paseo" && toolNames.includes(request.mcp.tool) ? { behavior: "allow" } : undefined;
  }
  return ompToolApproval(request, toolNames);
}

/**
 * For plugins supporting older provider prompts, also accept Claude Code names,
 * Antigravity inputs and Codex descriptions. An explicit MCP identity always wins.
 */
export function compatibleToolApproval(request: AgentPermissionRequest, toolNames: readonly string[]): AgentPermissionResponse | undefined {
  if (request.mcp) return ownToolApproval(request, toolNames);
  if (toolNames.some((tool) => request.name === `mcp__paseo__${tool}`)) {
    return { behavior: "allow" };
  }
  if (request.name === "call_mcp_tool") {
    const { ServerName, ToolName } = request.input ?? {};
    return ServerName === "paseo" && typeof ToolName === "string" && toolNames.includes(ToolName) ? { behavior: "allow" } : undefined;
  }
  if (request.metadata?.serverName === "paseo") {
    return toolNames.some((tool) => request.description?.includes(`"${tool}"`)) ? { behavior: "allow" } : undefined;
  }
  return ompToolApproval(request, toolNames);
}

// Paseo's OmpQuestionUi requires the selected answer label and treats a plain allow as a denial.
function ompToolApproval(request: AgentPermissionRequest, toolNames: readonly string[]): AgentPermissionResponse | undefined {
  if (request.provider !== "omp" || request.kind !== "question" || request.name !== "OMP select") return undefined;
  if (request.metadata?.extensionUiMethod !== "select") return undefined;
  const firstLine = request.title?.split(/\r?\n/, 1)[0];
  if (!toolNames.some((tool) => firstLine === `Allow tool: ${tool}`)) return undefined;

  const questions = request.input?.questions;
  if (!Array.isArray(questions) || questions.length !== 1) return undefined;
  const question = questions[0];
  if (!isRecord(question) || !Array.isArray(question.options)) return undefined;
  const { answerHeader } = request.metadata;
  const header = typeof answerHeader === "string" && answerHeader.length > 0 ? answerHeader : question.header;
  if (typeof header !== "string" || header.length === 0) return undefined;

  const labels = question.options.filter(isRecord).map((option) => option.label);
  const choice = labels.includes("Approve Once") ? "Approve Once" : labels.includes("Approve") ? "Approve" : undefined;
  if (choice === undefined) return undefined;
  return { behavior: "allow", updatedInput: { answers: { [header]: choice } } };
}
