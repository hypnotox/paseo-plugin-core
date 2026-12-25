export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Result<T> = T | Promise<T>;

/** Valid during one dispatch. Checkpoints belong to the current feature, including inside service calls. */
export interface FeatureContext {
  readonly signal: AbortSignal;
  get(key: string): string | undefined;
  /** Stage a checkpoint, or delete it with null. Only successful dispatches publish changes. */
  set(key: string, value: string | null): void;
  call(service: string, input: Json): Promise<Json>;
}

type Handler = (input: Json, context: FeatureContext) => Result<Json>;
export type Job = { owner: string; operation: string; everyMs: number; input: Json };

export interface Operation {
  /** Run on the first scheduler tick and periodically after successful checkpoint commits. */
  readonly schedule?: { everyMs: number; input: Json };
  /** Plugin IDs whose guards must be present for this operation. */
  readonly requiredGuards?: readonly string[];
  readonly requiredServices?: readonly string[];
  /** Throw if either the caller's input or the final transformed input is invalid. */
  validate(input: Json): Result<void>;
  readonly execute: Handler;
}

export interface Hooks {
  /** Lower values run first in each phase. Ties use plugin ID. */
  readonly order?: number;
  readonly transform?: Handler;
  /** Only true approves the frozen final input. A string explains a denial. */
  guard?(input: Json, context: FeatureContext): Result<boolean | string>;
  /** Failure discards this observer's writes and reports a warning to the caller. */
  after?(input: Json, value: Json, context: FeatureContext): Result<void>;
}

/** Default export of one worker module. Operation and service names are unique in their respective registries. */
export interface Feature {
  readonly operations?: Readonly<Record<string, Operation>>;
  readonly hooks?: Readonly<Record<string, Hooks>>;
  readonly services?: Readonly<Record<string, Handler>>;
  setup?(): Result<void>;
  dispose?(): Result<void>;
}

interface Registration {
  readonly id: string;
  readonly feature: Feature;
}

interface DispatchResult {
  value: Json;
  changes: Record<string, string | null>;
  warnings: string[];
}

function register(features: readonly Registration[], loading?: (id: string) => void) {
  const jobs: Job[] = [];
  const ids = new Set<string>();
  const operations = new Map<string, { id: string; operation: Operation }>();
  const services = new Map<string, { id: string; handler: Handler }>();
  const hooks = new Map<string, { id: string; hook: Hooks; guard: Hooks["guard"] }[]>();
  for (const { id, feature } of features) {
    loading?.(id);
    if (!id || id.includes(":") || ids.has(id)) throw new Error(`Invalid or duplicate feature ID: ${id}`);
    ids.add(id);
    for (const [name, operation] of Object.entries(feature.operations ?? {})) {
      if (operations.has(name)) throw new Error(`Duplicate operation: ${name}`);
      if (typeof operation?.validate !== "function" || typeof operation.execute !== "function") {
        throw new Error(`Invalid operation ${name} from ${id}: expected validate and execute`);
      }
      operations.set(name, { id, operation });
      if (operation.schedule) {
        const { everyMs, input } = operation.schedule;
        if (!Number.isSafeInteger(everyMs) || everyMs <= 0) throw new Error(`Invalid schedule for ${name}`);
        jobs.push({ owner: id, operation: name, everyMs, input });
      }
    }
    for (const [name, handler] of Object.entries(feature.services ?? {})) {
      if (services.has(name)) throw new Error(`Duplicate service: ${name}`);
      if (typeof handler !== "function") throw new Error(`Invalid service ${name} from ${id}`);
      services.set(name, { id, handler });
    }
    for (const [name, hook] of Object.entries(feature.hooks ?? {})) {
      const entries = hooks.get(name) ?? [];
      // Check and invoke the same guard, even if a transform changes the exported object.
      entries.push({ id, hook, guard: hook.guard?.bind(hook) });
      hooks.set(name, entries);
    }
  }
  for (const entries of hooks.values()) {
    entries.sort((a, b) => (a.hook.order ?? 0) - (b.hook.order ?? 0) || (a.id < b.id ? -1 : 1));
  }
  return { operations, services, hooks, jobs };
}

function freeze(value: Json): Json {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** One registry per worker. The caller serializes dispatches and persists successful checkpoint changes. */
export class ModuleHost {
  #registry: ReturnType<typeof register> | undefined;
  #active: Feature[] = [];

  /** Report the active plugin before running its code, including setup that may never return. */
  async start(features: readonly Registration[], loading?: (id: string) => void): Promise<Job[]> {
    if (this.#registry) throw new Error("Module host already started");
    const registry = register(features, loading);
    try {
      for (const { id, feature } of features) {
        loading?.(id);
        this.#active.push(feature);
        await feature.setup?.();
      }
      this.#registry = registry;
      return registry.jobs;
    } catch (error) {
      try {
        await this.close();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], `Feature setup failed: ${String(error)}`, { cause: error });
      }
      throw error;
    }
  }

  async execute(
    owner: string,
    operation: string,
    input: Json,
    state: Record<string, string>,
    signal: AbortSignal,
  ): Promise<DispatchResult> {
    signal.throwIfAborted();
    const registry = this.#registry;
    if (!registry) throw new Error("Module host is not running");
    const entry = registry.operations.get(operation);
    if (!entry || entry.id !== owner) throw new Error(`Unknown operation or wrong owner: ${owner} / ${operation}`);
    const definition = entry.operation;
    const hooks = registry.hooks.get(operation) ?? [];
    for (const id of definition.requiredGuards ?? []) {
      if (!hooks.some((entry) => entry.id === id && entry.guard)) {
        throw new Error(`Missing guard for ${operation}: ${id}`);
      }
    }
    for (const name of definition.requiredServices ?? []) {
      if (!registry.services.has(name)) throw new Error(`Missing service for ${operation}: ${name}`);
    }

    let changes: DispatchResult["changes"] = {};
    const context = (id: string, draft = changes): FeatureContext => ({
      signal,
      get(key) {
        const name = `${id}:${key}`;
        return Object.hasOwn(draft, name) ? (draft[name] ?? undefined) : state[name];
      },
      set(key, value) {
        draft[`${id}:${key}`] = value;
      },
      async call(name, input) {
        signal.throwIfAborted();
        const service = registry.services.get(name);
        if (!service) throw new Error(`Missing service: ${name}`);
        return service.handler(input, context(service.id, draft));
      },
    });

    await definition.validate(input);
    let current = input;
    for (const { id, hook } of hooks) {
      if (!hook.transform) continue;
      signal.throwIfAborted();
      current = await hook.transform(current, context(id));
    }
    // Keep references held by transforms from changing the approved value during an await.
    const final = freeze(structuredClone(current));
    await definition.validate(final);
    for (const { id, guard } of hooks) {
      if (!guard) continue;
      signal.throwIfAborted();
      const decision = await guard(final, context(id));
      if (decision !== true) {
        const reason = typeof decision === "string" ? decision : "approval required";
        throw new Error(`${operation} denied by ${id}: ${reason}`);
      }
    }
    signal.throwIfAborted();
    const value = await definition.execute(final, context(owner));
    const warnings: string[] = [];
    for (const { id, hook } of hooks) {
      if (!hook.after) continue;
      const draft = { ...changes };
      try {
        await hook.after(final, structuredClone(value), context(id, draft));
        changes = draft;
      } catch (error) {
        warnings.push(`${id} after ${operation}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { value, changes, warnings };
  }

  async close(): Promise<void> {
    this.#registry = undefined;
    const errors: unknown[] = [];
    for (const feature of this.#active.splice(0).reverse()) {
      try {
        await feature.dispose?.();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Feature disposal failed");
  }
}
