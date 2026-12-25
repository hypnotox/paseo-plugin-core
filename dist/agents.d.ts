import type { PaseoAgentUpdate, PaseoApi } from "./sdk.js";
/** Paseo labels children created through create_agent with their parent's agent ID. */
export declare const PARENT_LABEL = "paseo.parent-agent-id";
export declare function parentOf(agent: {
    labels?: Readonly<Record<string, unknown>> | null | undefined;
}): string | null;
type Listener = (update: PaseoAgentUpdate) => void;
/**
 * For consumers that replace their view on reconnect. Reset before each snapshot
 * and publish after paging, including partial results on a reported page error.
 */
export interface AgentSnapshots {
    reset(): void;
    publish(): void;
    report(error: unknown): void;
    maxExtraPages: number;
}
/**
 * One subscription per plugin, including background agents. By default listen
 * before the initial list, treating a failed page as a failed start. A snapshot
 * consumer instead uses the listed subscription's ordered replay and resyncs.
 */
export declare class AgentFeed {
    #private;
    constructor(listeners: readonly Listener[], snapshots?: AgentSnapshots);
    get seeding(): boolean;
    /** An external event, e.g. an archive hook, supersedes any outstanding page for this id. */
    invalidate(agentId: string): void;
    /** Concurrent callers share the in-flight start. A rejected start can be retried. */
    start(paseo: PaseoApi): Promise<void>;
    stop(): void;
}
export {};
