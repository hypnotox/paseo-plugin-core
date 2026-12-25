import { bounded, connectRuntime } from "./runtime.js";
export { connectRuntime } from "./runtime.js";
/** Invoke the adapter's own operation and check both boundaries across independently pinned versions. */
export async function invokeOperation(adapter, paseo, contract, input, signal) {
    if (!contract.isInput(input))
        throw new Error(`Invalid input for ${contract.name}`);
    const result = await adapter.invoke(paseo, contract.name, input, signal);
    if (!contract.isResult(result))
        throw new Error(`Invalid result for ${contract.name}`);
    return result;
}
/** Register Paseo contributions synchronously; connect on the first hook, RPC or tool call. */
export function createAdapter(options, register) {
    return (server) => {
        let stopped = false;
        const lifetime = new AbortController();
        let starting;
        const ready = async (paseo) => {
            if (stopped)
                throw new Error("Adapter disposed");
            starting ??= connectRuntime({ ...options, paseo, signal: lifetime.signal }).catch((error) => {
                starting = undefined;
                throw error;
            });
            return starting;
        };
        const remove = server.addHook("agent.open.before", async (_event, { paseo }) => {
            await ready(paseo).catch(options.report ?? console.error);
        });
        const cleanup = register?.(server, {
            ready,
            invoke: async (paseo, operation, input, signal = lifetime.signal) => {
                signal.throwIfAborted();
                const runtime = await bounded(ready(paseo), signal);
                return runtime.invoke(operation, input, signal);
            },
        });
        return async () => {
            if (stopped)
                return;
            stopped = true;
            lifetime.abort();
            remove();
            try {
                await cleanup?.();
            }
            finally {
                await (await starting?.catch(() => undefined))?.close();
            }
        };
    };
}
