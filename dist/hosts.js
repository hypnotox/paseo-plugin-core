export function createHostDirectory() {
    const listeners = new Set();
    const owners = new Map();
    let hosts = new Map();
    function notify() {
        for (const listener of listeners)
            listener();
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
                if (owners.get(serverId) !== owner)
                    return;
                owners.delete(serverId);
                hosts = new Map(hosts);
                hosts.delete(serverId);
                notify();
            };
        },
    };
}
