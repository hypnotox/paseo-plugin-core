/** Immutable snapshots shared across client bundles, keyed by daemon ID. */
export interface HostDirectory<T> {
    read(): ReadonlyMap<string, T>;
    subscribe(listener: () => void): () => void;
    register(serverId: string, value: T): () => void;
}
export declare function createHostDirectory<T>(): HostDirectory<T>;
