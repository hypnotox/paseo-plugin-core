/** One hook as Codex's `hooks/list` reports it. */
export interface ListedHook {
    /** `<hooks.json path>:<snake_case event>:<group>:<handler>`. */
    readonly key: string;
    readonly command: string | undefined;
    readonly currentHash: string;
    readonly trustStatus: string;
}
export interface StartOptions {
    readonly clientName?: string;
    readonly command?: string;
    readonly args?: readonly string[];
    readonly timeoutMs?: number;
}
/**
 * A session with `codex app-server` over stdio, so hooks are listed and trust
 * is written by Codex itself: it computes the hashes and edits its own
 * `config.toml`.
 */
export declare class CodexAppServer {
    #private;
    private constructor();
    static start(env: NodeJS.ProcessEnv, options?: StartOptions): Promise<CodexAppServer>;
    request(method: string, params: unknown): Promise<unknown>;
    /** The user-level hooks Codex sees from `cwd`. */
    userHooks(cwd: string): Promise<ListedHook[]>;
    /** Records the user's trust in hooks' current definitions, as Codex's `/hooks` does. */
    trust(hooks: readonly ListedHook[]): Promise<void>;
    /** Removes a hook's trust entry. */
    forget(key: string): Promise<void>;
    close(): void;
}
