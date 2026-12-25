import type { PaseoApi } from "../sdk.js";
import type { Member } from "./store.js";
export type Daemon = {
    hosts: Pick<PaseoApi["hosts"], "list">;
    config: Pick<PaseoApi["config"], "get">;
};
export type Options = {
    id: string;
    /** Private parent directory. Core separates daemons within it. */
    directory?: string;
    report?: (error: Error) => void;
};
export declare function installation(paseo: Daemon, { id, directory }: Options): Promise<{
    feature: string;
    digest: string;
    worker: string;
    version: string;
    file: string;
}>;
export declare class Inactive extends Error {
    readonly instance: string;
    constructor(member: Member, cause: unknown);
}
export declare function activeFeatures(paseo: Daemon, members: Member[]): Promise<{
    id: string;
    feature: string;
    digest: string;
}[]>;
