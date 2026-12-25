import { createHostDirectory } from "../hosts.js";
import { isRecord } from "../index.js";
function isVersion(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 256;
}
function version(value) {
    return value === null || isVersion(value);
}
function count(value) {
    return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}
function status(value) {
    return (value === null ||
        (isRecord(value) &&
            isVersion(value.version) &&
            count(value.efforts) &&
            count(value.worktrees) &&
            count(value.topics) &&
            count(value.pending)));
}
/** Runtime messages contain snapshots only. Files and network access stay with AWF. */
export const AWF = {
    version: { name: "awf.version", isInput: version, isResult: version },
    counts: { name: "awf.counts", isInput: status, isResult: status },
    update: {
        name: "awf.update",
        isInput(value) {
            return isRecord(value) && isVersion(value.version) && typeof value.tag === "string";
        },
        isResult: version,
    },
};
export function isAwfProjectVersions(value) {
    return (Array.isArray(value) &&
        value.every((item) => isRecord(item) && typeof item.projectId === "string" && item.projectId.length > 0 && version(item.version)));
}
export const AWF_VERSIONS_KEY = Symbol.for("paseo.awf.versions.v1");
/** Either client can subscribe before the first connected installation registers. */
export function awfVersionsDirectory() {
    const scope = globalThis;
    scope[AWF_VERSIONS_KEY] ??= createHostDirectory();
    return scope[AWF_VERSIONS_KEY];
}
