import { type HostDirectory } from "../hosts.js";
export type AwfStatus = {
    version: string;
    efforts: number | null;
    worktrees: number | null;
    topics: number | null;
    pending: number | null;
};
export type AwfUpdateInput = {
    version: string;
    tag: string;
};
declare function version(value: unknown): value is string | null;
declare function status(value: unknown): value is AwfStatus | null;
/** Runtime messages contain snapshots only. Files and network access stay with AWF. */
export declare const AWF: {
    readonly version: {
        readonly name: "awf.version";
        readonly isInput: typeof version;
        readonly isResult: typeof version;
    };
    readonly counts: {
        readonly name: "awf.counts";
        readonly isInput: typeof status;
        readonly isResult: typeof status;
    };
    readonly update: {
        readonly name: "awf.update";
        readonly isInput: (value: unknown) => value is AwfUpdateInput;
        readonly isResult: typeof version;
    };
};
/** Missing records are omitted. A null version means the record could not be read. */
export type AwfProjectVersion = {
    projectId: string;
    version: string | null;
};
export type LoadAwf = (input: {
    serverId: string;
}) => Promise<AwfProjectVersion[]>;
export declare function isAwfProjectVersions(value: unknown): value is AwfProjectVersion[];
export declare const AWF_VERSIONS_KEY: unique symbol;
/** Either client can subscribe before the first connected installation registers. */
export declare function awfVersionsDirectory(): HostDirectory<LoadAwf>;
export {};
