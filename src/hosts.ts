/** Immutable snapshots shared across client bundles, keyed by daemon ID. */
export interface HostDirectory<T> {
  read(): ReadonlyMap<string, T>;
  subscribe(listener: () => void): () => void;
  register(serverId: string, value: T): () => void;
}

export function createHostDirectory<T>(): HostDirectory<T> {
  const listeners = new Set<() => void>();
  const owners = new Map<string, symbol>();
  let hosts = new Map<string, T>();
  function notify() {
    for (const listener of listeners) listener();
  }
  return {
    read: () => hosts,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    register(serverId, value) {
      const owner = Symbol();
      owners.set(serverId, owner);
      hosts = new Map(hosts).set(serverId, value);
      notify();
      return () => {
        if (owners.get(serverId) !== owner) return;
        owners.delete(serverId);
        hosts = new Map(hosts);
        hosts.delete(serverId);
        notify();
      };
    },
  };
}
