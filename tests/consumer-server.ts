import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceHandle, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { syncWorkspacePrefix, WorkspaceFeed, writeWorkspaceTopic } from "paseo-plugin-core/workspaces";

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
void writeWorkspaceTopic;
void syncWorkspacePrefix;
