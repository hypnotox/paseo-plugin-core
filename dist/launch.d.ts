/** Linux provider commands supported by the shared launcher. */
export type LaunchProvider = "codex" | "antigravity";
/** Lower orders wrap higher orders. Insert provider arguments before the original arguments. */
export interface LaunchContribution {
    readonly order?: number;
    readonly prefix?: readonly string[];
    readonly args?: readonly string[];
    /** Variables used by Paseo's observers but not by the CLI itself. */
    readonly unset?: readonly string[];
}
/** Keep acp separate so Paseo can substitute its version and usage probes. */
export declare function providerCommand(provider: LaunchProvider): string[];
/** Reject modified or incompatible launchers before applying any provider-specific fallback. */
export declare function usesProviderCommand(provider: LaunchProvider, command: unknown): boolean;
/** Replace or withdraw one trusted adapter's contribution without exposing it to the shared worker. */
export declare function withLaunch(env: Readonly<Record<string, string>>, owner: string, contribution?: LaunchContribution): Record<string, string>;
