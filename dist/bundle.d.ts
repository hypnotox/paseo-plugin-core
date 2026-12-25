import type { build as esbuild } from "esbuild";
type Mode = "write" | "check";
interface HookBundle {
    entry: string;
    output: string;
    command?: boolean;
}
/** Write a generated file or fail a freshness check without modifying the checkout. */
export declare function updateBundle(root: URL, output: string, fresh: string, mode: Mode): Promise<void>;
/** Bundle with the plugin's own pinned esbuild. Command entries are executable through npx. */
export declare function bundleHooks(build: typeof esbuild, root: URL, hooks: readonly HookBundle[], mode: Mode): Promise<void>;
export {};
