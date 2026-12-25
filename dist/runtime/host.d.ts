import type { Job } from "./modules.js";
import type { Installation, Result, Work } from "./worker.js";
export declare class Host {
    #private;
    readonly generation: number;
    readonly ready: Promise<void>;
    jobs: readonly Job[];
    rejected: string | undefined;
    constructor(entry: string, generation: number, features: Installation[]);
    get failed(): boolean;
    execute(work: Work, signal: AbortSignal): Promise<Result>;
    close(): Promise<void>;
}
