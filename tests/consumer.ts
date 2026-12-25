import { insertedContext } from "paseo-plugin-core/context";
import {
  normalizeWorkspaceText,
  readWorkspaceTopic,
  stripWorkspacePrefix,
  WORKSPACE_PREFIX_KEY,
  workspacePrefixOf,
} from "paseo-plugin-core/contracts/better-projects";
import { PREDECESSOR_KEY, predecessorOf } from "paseo-plugin-core/contracts/continuity";

predecessorOf({ metadata: { [PREDECESSOR_KEY]: "agent-2" } }) satisfies string | null;
insertedContext("paseo-peers", "hello") satisfies string;
const wsMeta = { [WORKSPACE_PREFIX_KEY]: "PBP" };
workspacePrefixOf({ metadata: wsMeta }) satisfies string | null;
normalizeWorkspaceText("  a  b ") satisfies string | null;
stripWorkspacePrefix("PBP - Auth", "PBP").topic satisfies string | null;
readWorkspaceTopic({ title: "PBP - Auth", metadata: wsMeta }).activePrefix satisfies string | null;
