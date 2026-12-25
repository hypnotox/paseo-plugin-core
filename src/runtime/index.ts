import type { PluginServerContext, PluginServerContribution } from "@getpaseo/plugin/server";
import type { Daemon, Options } from "./installation.js";
import type { Json } from "./modules.js";
import { bounded, connectRuntime, type Runtime } from "./runtime.js";

export type { Daemon, Options } from "./installation.js";
export { connectRuntime, type Runtime, type RuntimeStatus } from "./runtime.js";

export interface Adapter {
  ready(paseo: Daemon): Promise<Runtime>;
  invoke(paseo: Daemon, operation: string, input: Json, signal?: AbortSignal): Promise<Json>;
}

/** Register Paseo contributions synchronously; connect on the first hook, RPC or tool call. */
export function createAdapter(
  options: Options,
  register?: (server: PluginServerContext, adapter: Adapter) => () => void | Promise<void>,
): PluginServerContribution {
  return (server) => {
    let stopped = false;
    const lifetime = new AbortController();
    let starting: Promise<Runtime> | undefined;
    const ready = async (paseo: Daemon) => {
      if (stopped) throw new Error("Adapter disposed");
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
      if (stopped) return;
      stopped = true;
      lifetime.abort();
      remove();
      try {
        await cleanup?.();
      } finally {
        await (await starting?.catch(() => undefined))?.close();
      }
    };
  };
}
