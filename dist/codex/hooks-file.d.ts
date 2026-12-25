type Document = Record<string, unknown>;
export type HookEvent = "PostToolUse" | "Stop" | "UserPromptSubmit";
export interface HookSpec {
    readonly events: readonly HookEvent[];
    /** Recognize the exact installed command and any older forms this plugin owns. */
    readonly runsScript: (command: string | undefined, script: string) => boolean;
}
/** Codex keys trust by the event, group and handler indices in hooks.json. */
export interface HookPosition {
    readonly event: HookEvent;
    readonly group: number;
    readonly handler: number;
}
export interface HookAction extends HookPosition {
    readonly action: "added" | "updated" | "kept";
}
/** Quote the script path for POSIX shells and fish. */
export declare function hookCommand(scriptPath: string): string;
/** Update in place or append a matcher-less group without shifting any existing handler. */
export declare function planInstallation(document: Document, script: string, spec: HookSpec): {
    document: Document;
    actions: HookAction[];
};
/**
 * Remove only this script's handlers. An empty group before another group
 * keeps that group's trust keys stable. Within a manually combined group,
 * handlers following the removed one still shift and need review.
 */
export declare function planRemoval(document: Document, script: string, spec: HookSpec): {
    document: Document;
    positions: HookPosition[];
};
export {};
