import { type Daemon, type Options } from "./installation.js";
import type { Json } from "./modules.js";
export type RuntimeStatus = {
    generation: number;
    leader: string | null;
    version: string | null;
    participants: string[];
};
export interface Runtime {
    status(): RuntimeStatus;
    invoke(operation: string, input: Json, signal?: AbortSignal): Promise<Json>;
    close(): Promise<void>;
}
/** Bound uninterruptible SDK lookups as well as time spent waiting in the queue. */
export declare function bounded<T>(pending: Promise<T>, signal: AbortSignal): Promise<T>;
export declare function connectRuntime(options: Options & {
    paseo: Daemon;
    signal?: AbortSignal;
}): Promise<Runtime>;
