import { createHostDirectory, type HostDirectory } from "../hosts.js";
import { isRecord } from "../index.js";

export type AwfStatus = {
  version: string;
  efforts: number | null;
  worktrees: number | null;
  topics: number | null;
  pending: number | null;
};
export type AwfUpdateInput = { version: string; tag: string };
function isVersion(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256;
}
function version(value: unknown): value is string | null {
  return value === null || isVersion(value);
}
function count(value: unknown) {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}
function status(value: unknown): value is AwfStatus | null {
  return (
    value === null ||
    (isRecord(value) &&
      isVersion(value.version) &&
      count(value.efforts) &&
      count(value.worktrees) &&
      count(value.topics) &&
      count(value.pending))
  );
}
/** Runtime messages contain snapshots only. Files and network access stay with AWF. */
export const AWF = {
  version: { name: "awf.version", isInput: version, isResult: version },
  counts: { name: "awf.counts", isInput: status, isResult: status },
  update: {
    name: "awf.update",
    isInput(value: unknown): value is AwfUpdateInput {
      return isRecord(value) && isVersion(value.version) && typeof value.tag === "string";
    },
    isResult: version,
  },
} as const;

/** Missing records are omitted. A null version means the record could not be read. */
export type AwfProjectVersion = { projectId: string; version: string | null };
export type LoadAwf = (input: { serverId: string }) => Promise<AwfProjectVersion[]>;
export function isAwfProjectVersions(value: unknown): value is AwfProjectVersion[] {
  return (
    Array.isArray(value) &&
    value.every((item) => isRecord(item) && typeof item.projectId === "string" && item.projectId.length > 0 && version(item.version))
  );
}

export const AWF_VERSIONS_KEY = Symbol.for("paseo.awf.versions.v1");
/** Either client can subscribe before the first connected installation registers. */
export function awfVersionsDirectory(): HostDirectory<LoadAwf> {
  const scope: typeof globalThis & { [AWF_VERSIONS_KEY]?: HostDirectory<LoadAwf> } = globalThis;
  scope[AWF_VERSIONS_KEY] ??= createHostDirectory<LoadAwf>();
  return scope[AWF_VERSIONS_KEY];
}
