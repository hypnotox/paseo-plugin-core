/** One live plugin registration. Each join uses a fresh instance identifier. */
export type Member = {
    id: string;
    instance: string;
    version: string;
    port: number;
    secret: string;
    feature: string;
    digest: string;
};
/** A generation identifies the whole membership, including followers. */
export type Snapshot = {
    generation: number;
    leader: Member | null;
    members: Member[];
};
export declare class Superseded extends Error {
}
/** Cross-process election and leader-owned persistent state. Lease times are in milliseconds. */
export declare class RuntimeStore {
    #private;
    constructor(file: string);
    /** Replaces any earlier registration of the same plugin, including on downgrade. */
    join(member: Member, now: number, ttl: number): Snapshot;
    /** Rejoin after sleeping through a lease, without displacing another instance. */
    recover(member: Member, now: number, ttl: number): Snapshot;
    /** An expired or superseded registration cannot renew its lease. */
    beat(instance: string, now: number, ttl: number): Snapshot;
    leave(instance: string, now: number): Snapshot;
    snapshot(now: number): Snapshot;
    read(generation: number, instance: string): Record<string, string>;
    /** Apply all changes atomically. Null deletes a key, omitted keys are untouched. */
    commit(generation: number, instance: string, changes: Record<string, string | null>): void;
    close(): void;
}
