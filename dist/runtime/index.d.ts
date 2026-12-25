import type { PluginServerContext, PluginServerContribution } from "@getpaseo/plugin/server";
import type { Daemon, Options } from "./installation.js";
import type { Json } from "./modules.js";
import { type Runtime } from "./runtime.js";
export type { Daemon, Options } from "./installation.js";
export { connectRuntime, type Runtime, type RuntimeStatus } from "./runtime.js";
export interface Adapter {
    ready(paseo: Daemon): Promise<Runtime>;
    invoke(paseo: Daemon, operation: string, input: Json, signal?: AbortSignal): Promise<Json>;
}
/** Register Paseo contributions synchronously; connect on the first hook, RPC or tool call. */
export declare function createAdapter(options: Options, register?: (server: PluginServerContext, adapter: Adapter) => () => void | Promise<void>): PluginServerContribution;
