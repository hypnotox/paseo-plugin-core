import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceHandle, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { WorkspaceFeed } from "paseo-plugin-core/workspaces";

const feed = new WorkspaceFeed([(_update: PaseoWorkspaceUpdate) => {}], {
  reset() {},
  publish() {},
  disconnect(_error: unknown) {},
  report(_error: unknown) {},
});

void feed;
type CheckApi = PaseoApi;
type CheckWorkspace = PaseoWorkspace;
type CheckHandle = PaseoWorkspaceHandle;
void (null as unknown as CheckApi | CheckWorkspace | CheckHandle);

import { AWF, type AwfStatus } from "paseo-plugin-core/contracts/awf";
import { PLAN_WORKSPACE_PREFIX, type WorkspacePrefixPlan } from "paseo-plugin-core/contracts/better-projects";
import { type Adapter, type Daemon, invokeOperation } from "paseo-plugin-core/runtime";

declare const adapter: Adapter;
declare const daemon: Daemon;
invokeOperation(adapter, daemon, AWF.counts, null) satisfies Promise<AwfStatus | null>;
invokeOperation(adapter, daemon, PLAN_WORKSPACE_PREFIX, { title: null, prefix: null, key: "P" }) satisfies Promise<WorkspacePrefixPlan>;
// @ts-expect-error A version string is not a counts snapshot.
invokeOperation(adapter, daemon, AWF.counts, "1.0.0");
