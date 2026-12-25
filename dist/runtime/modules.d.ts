export type Json = null | boolean | number | string | Json[] | {
    [key: string]: Json;
};
type Result<T> = T | Promise<T>;
/** Valid during one dispatch. Checkpoints belong to the current feature, including inside service calls. */
export interface FeatureContext {
    readonly signal: AbortSignal;
    get(key: string): string | undefined;
    /** Stage a checkpoint, or delete it with null. Only successful dispatches publish changes. */
    set(key: string, value: string | null): void;
    call(service: string, input: Json): Promise<Json>;
}
type Handler = (input: Json, context: FeatureContext) => Result<Json>;
export type Job = {
    owner: string;
    operation: string;
    everyMs: number;
    input: Json;
};
export interface Operation {
    /** Run on the first scheduler tick and periodically after successful checkpoint commits. */
    readonly schedule?: {
        everyMs: number;
        input: Json;
    };
    /** Plugin IDs whose guards must be present for this operation. */
    readonly requiredGuards?: readonly string[];
    readonly requiredServices?: readonly string[];
    /** Throw if either the caller's input or the final transformed input is invalid. */
    validate(input: Json): Result<void>;
    readonly execute: Handler;
}
export interface Hooks {
    /** Lower values run first in each phase. Ties use plugin ID. */
    readonly order?: number;
    readonly transform?: Handler;
    /** Only true approves the frozen final input. A string explains a denial. */
    guard?(input: Json, context: FeatureContext): Result<boolean | string>;
    /** Failure discards this observer's writes and reports a warning to the caller. */
    after?(input: Json, value: Json, context: FeatureContext): Result<void>;
}
/** Default export of one worker module. Operation and service names are unique in their respective registries. */
export interface Feature {
    readonly operations?: Readonly<Record<string, Operation>>;
    readonly hooks?: Readonly<Record<string, Hooks>>;
    readonly services?: Readonly<Record<string, Handler>>;
    setup?(): Result<void>;
    dispose?(): Result<void>;
}
interface Registration {
    readonly id: string;
    readonly feature: Feature;
}
interface DispatchResult {
    value: Json;
    changes: Record<string, string | null>;
    warnings: string[];
}
/** One registry per worker. The caller serializes dispatches and persists successful checkpoint changes. */
export declare class ModuleHost {
    #private;
    /** Report the active plugin before running its code, including setup that may never return. */
    start(features: readonly Registration[], loading?: (id: string) => void): Promise<Job[]>;
    execute(owner: string, operation: string, input: Json, state: Record<string, string>, signal: AbortSignal): Promise<DispatchResult>;
    close(): Promise<void>;
}
export {};
