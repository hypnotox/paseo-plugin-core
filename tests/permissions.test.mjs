import assert from "node:assert/strict";
import test from "node:test";
import { compatibleToolApproval, ownToolApproval } from "paseo-plugin-core/permissions";

const tools = ["lookup"];
const allow = { behavior: "allow" };

test("structured MCP identity overrides every other tool hint", () => {
  for (const approve of [ownToolApproval, compatibleToolApproval]) {
    const request = { name: "mcp__paseo__lookup" };
    assert.deepEqual(approve({ ...request, mcp: { server: "paseo", tool: "lookup" } }, tools), allow);
    assert.equal(approve({ ...request, mcp: { server: "other", tool: "lookup" } }, tools), undefined);
    assert.equal(approve({ ...request, mcp: { server: "paseo", tool: "lookup_all" } }, tools), undefined);
  }
});

test("only the compatibility policy accepts legacy Claude, Antigravity and Codex requests", () => {
  for (const request of [
    { name: "mcp__paseo__lookup" },
    { name: "call_mcp_tool", input: { ServerName: "paseo", ToolName: "lookup" } },
    { metadata: { serverName: "paseo" }, description: 'Run tool "lookup"' },
  ]) {
    assert.equal(ownToolApproval(request, tools), undefined);
    assert.deepEqual(compatibleToolApproval(request, tools), allow);
    assert.equal(compatibleToolApproval(request, ["look"]), undefined);
  }
});

test("omp sends the safest offered answer under the response header for a single tool question", () => {
  const question = { header: "Tool", options: [{ label: "Approve" }, { label: "Approve Once" }] };
  const request = {
    provider: "omp",
    kind: "question",
    name: "OMP select",
    title: "Allow tool: lookup\r\ndetails",
    metadata: { extensionUiMethod: "select", answerHeader: "Action" },
    input: { questions: [question] },
  };
  for (const approve of [ownToolApproval, compatibleToolApproval]) {
    assert.deepEqual(approve(request, tools), { ...allow, updatedInput: { answers: { Action: "Approve Once" } } });
    const fallback = {
      ...request,
      metadata: { extensionUiMethod: "select" },
      input: { questions: [{ ...question, options: [{ label: "Approve" }] }] },
    };
    assert.deepEqual(approve(fallback, tools), { ...allow, updatedInput: { answers: { Tool: "Approve" } } });
    assert.equal(approve({ ...request, mcp: { server: "other", tool: "lookup" } }, tools), undefined);
    assert.equal(approve({ ...request, title: "Allow tool: lookup_all" }, tools), undefined);
    assert.equal(approve({ ...request, provider: "codex" }, tools), undefined);
    for (const questions of [[question, question], [null], [{ ...question, options: [{ label: "Deny" }] }]]) {
      assert.equal(approve({ ...request, input: { questions } }, tools), undefined);
    }
  }
});
