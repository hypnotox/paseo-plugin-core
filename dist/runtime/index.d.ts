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
/** JSON message format shared by an operation's owner and its callers. */
export interface OperationContract<Input extends Json, Output extends Json> {
    readonly name: string;
    isInput(value: unknown): value is Input;
    isResult(value: unknown): value is Output;
}
/** Invoke the adapter's own operation and check both boundaries across independently pinned versions. */
export declare function invokeOperation<Input extends Json, Output extends Json>(adapter: Pick<Adapter, "invoke">, paseo: Daemon, contract: OperationContract<Input, Output>, input: NoInfer<Input>, signal?: AbortSignal): Promise<Output>;
/** Register Paseo contributions synchronously; connect on the first hook, RPC or tool call. */
export declare function createAdapter(options: Options, register?: (server: PluginServerContext, adapter: Adapter) => () => void | Promise<void>): PluginServerContribution;
