import { isRecord } from "../index.js";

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
export function hookCommand(scriptPath: string): string {
  return `node '${scriptPath.replaceAll("'", "'\\''")}'`;
}

function copyHooks(document: Document): Document {
  if (document.hooks === undefined) return {};
  if (!isRecord(document.hooks)) throw new Error("Expected an object at hooks.json: hooks");
  return { ...document.hooks };
}

function groupsOf(hooks: Document, event: HookEvent): unknown[] {
  const groups = hooks[event];
  if (groups === undefined) return [];
  if (!Array.isArray(groups)) throw new Error(`Expected an array at hooks.json: hooks.${event}`);
  return groups;
}

function owns(hook: unknown, spec: HookSpec, script: string): boolean {
  return isRecord(hook) && typeof hook.command === "string" && spec.runsScript(hook.command, script);
}

/** Update in place or append a matcher-less group without shifting any existing handler. */
export function planInstallation(
  document: Document,
  script: string,
  spec: HookSpec,
): {
  document: Document;
  actions: HookAction[];
} {
  const hooks = copyHooks(document);
  const definition = { type: "command", command: hookCommand(script), timeout: 10 };
  const actions = spec.events.map((event): HookAction => {
    const groups = [...groupsOf(hooks, event)];
    hooks[event] = groups;
    for (const [group, entry] of groups.entries()) {
      if (!isRecord(entry) || !Array.isArray(entry.hooks)) continue;
      const handlers: unknown[] = [...entry.hooks];
      const handler = handlers.findIndex((hook) => owns(hook, spec, script));
      if (handler === -1) continue;
      const changed = JSON.stringify(handlers[handler]) !== JSON.stringify(definition);
      handlers[handler] = definition;
      groups[group] = { ...entry, hooks: handlers };
      return { event, group, handler, action: changed ? "updated" : "kept" };
    }
    groups.push({ hooks: [definition] });
    return { event, group: groups.length - 1, handler: 0, action: "added" };
  });
  return { document: { ...document, hooks }, actions };
}

/**
 * Remove only this script's handlers. An empty group before another group
 * keeps that group's trust keys stable. Within a manually combined group,
 * handlers following the removed one still shift and need review.
 */
export function planRemoval(
  document: Document,
  script: string,
  spec: HookSpec,
): {
  document: Document;
  positions: HookPosition[];
} {
  const hooks = copyHooks(document);
  const positions: HookPosition[] = [];
  for (const event of spec.events) {
    const groups = [...groupsOf(hooks, event)];
    const before = positions.length;
    for (let group = groups.length - 1; group >= 0; group--) {
      const entry = groups[group];
      if (!isRecord(entry) || !Array.isArray(entry.hooks)) continue;
      const kept = entry.hooks.filter((hook: unknown, handler: number) => {
        if (!owns(hook, spec, script)) return true;
        positions.push({ event, group, handler });
        return false;
      });
      if (kept.length === entry.hooks.length) continue;
      if (kept.length === 0 && group === groups.length - 1) groups.pop();
      else groups[group] = { ...entry, hooks: kept };
    }
    if (positions.length === before) continue;
    if (groups.length === 0) delete hooks[event];
    else hooks[event] = groups;
  }
  return { document: { ...document, hooks }, positions };
}
