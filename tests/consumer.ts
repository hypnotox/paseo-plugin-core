import {
  handoffMetadata,
  normalizeWorkspaceText,
  PREDECESSOR_KEY,
  planWorkspacePrefixSync,
  planWorkspaceTopicWrite,
  predecessorOf,
  prefixWorkspaceTitle,
  readWorkspaceTopic,
  stripWorkspacePrefix,
  WORKSPACE_PREFIX_KEY,
  workspacePrefixOf,
} from "paseo-plugin-core";
import { readAwfVersion } from "paseo-plugin-core/awf";
import { insertedContext } from "paseo-plugin-core/context";

const carried = { [PREDECESSOR_KEY]: null, codexAccount: "2", flags: [true] };
const metadata = handoffMetadata("agent-2", carried);
metadata[PREDECESSOR_KEY] satisfies string;
metadata.codexAccount satisfies string;
metadata.flags satisfies boolean[];
predecessorOf({ metadata }) satisfies string | null;
handoffMetadata("agent-1", {}) satisfies Record<string, string>;

const counts: Record<string, number> = { turns: 2 };
const mixed = handoffMetadata("agent-2", counts);
mixed[PREDECESSOR_KEY] satisfies string;
mixed satisfies Record<string, number | string>;
// @ts-expect-error The predecessor adds a string even when the input only held numbers.
mixed satisfies Record<string, number>;

insertedContext("paseo-peers", "hello") satisfies string;
readAwfVersion satisfies (root: string) => Promise<string | null>;

const wsMeta = { [WORKSPACE_PREFIX_KEY]: "PBP" };
workspacePrefixOf({ metadata: wsMeta }) satisfies string | null;
normalizeWorkspaceText("  a  b ") satisfies string | null;
stripWorkspacePrefix("PBP - Auth", "PBP").topic satisfies string | null;
prefixWorkspaceTitle("Auth", "PBP") satisfies string;
readWorkspaceTopic({ title: "PBP - Auth", metadata: wsMeta }).activePrefix satisfies string | null;
planWorkspaceTopicWrite({ title: "PBP - Auth", metadata: wsMeta }, "Next")?.savedTitle satisfies string | undefined;
planWorkspacePrefixSync({ title: "Auth", metadata: {} }, "PBP").nextTitle satisfies string | undefined;
