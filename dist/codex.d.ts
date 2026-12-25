import { type HookSpec } from "./codex/hooks-file.js";
export { CodexAppServer, type ListedHook } from "./codex/app-server.js";
export { type HookAction, type HookEvent, type HookPosition, type HookSpec, hookCommand, planInstallation, planRemoval, } from "./codex/hooks-file.js";
/** A user-level hook shipped beside an installer entry point. */
export interface CodexInstaller extends HookSpec {
    /** Stable filename stem inside $CODEX_HOME/hooks and app-server client name. */
    readonly id: string;
    readonly bundle: URL | string;
    /** Description shown to the user before the installer writes files or records trust. */
    readonly description: string;
}
/**
 * Run the installer's CLI with --yes and --remove. Trust only the definitions
 * previewed for this plugin. Reject failures so the plugin can report them and exit nonzero.
 */
export declare function runCodexInstaller(spec: CodexInstaller, args?: readonly string[]): Promise<void>;
