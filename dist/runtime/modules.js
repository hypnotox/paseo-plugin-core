function register(features, loading) {
    const jobs = [];
    const ids = new Set();
    const operations = new Map();
    const services = new Map();
    const hooks = new Map();
    for (const { id, feature } of features) {
        loading?.(id);
        if (!id || id.includes(":") || ids.has(id))
            throw new Error(`Invalid or duplicate feature ID: ${id}`);
        ids.add(id);
        for (const [name, operation] of Object.entries(feature.operations ?? {})) {
            if (operations.has(name))
                throw new Error(`Duplicate operation: ${name}`);
            if (typeof operation?.validate !== "function" || typeof operation.execute !== "function") {
                throw new Error(`Invalid operation ${name} from ${id}: expected validate and execute`);
            }
            operations.set(name, { id, operation });
            if (operation.schedule) {
                const { everyMs, input } = operation.schedule;
                if (!Number.isSafeInteger(everyMs) || everyMs <= 0)
                    throw new Error(`Invalid schedule for ${name}`);
                jobs.push({ owner: id, operation: name, everyMs, input });
            }
        }
        for (const [name, handler] of Object.entries(feature.services ?? {})) {
            if (services.has(name))
                throw new Error(`Duplicate service: ${name}`);
            if (typeof handler !== "function")
                throw new Error(`Invalid service ${name} from ${id}`);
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
function freeze(value) {
    if (value !== null && typeof value === "object") {
        for (const child of Object.values(value))
            freeze(child);
        Object.freeze(value);
    }
    return value;
}
/** One registry per worker. The caller serializes dispatches and persists successful checkpoint changes. */
export class ModuleHost {
    #registry;
    #active = [];
    /** Report the active plugin before running its code, including setup that may never return. */
    async start(features, loading) {
        if (this.#registry)
            throw new Error("Module host already started");
        const registry = register(features, loading);
        try {
            for (const { id, feature } of features) {
                loading?.(id);
                this.#active.push(feature);
                await feature.setup?.();
            }
            this.#registry = registry;
            return registry.jobs;
        }
        catch (error) {
            try {
                await this.close();
            }
            catch (cleanup) {
                throw new AggregateError([error, cleanup], `Feature setup failed: ${String(error)}`, { cause: error });
            }
            throw error;
        }
    }
    async execute(owner, operation, input, state, signal) {
        signal.throwIfAborted();
        const registry = this.#registry;
        if (!registry)
            throw new Error("Module host is not running");
        const entry = registry.operations.get(operation);
        if (!entry || entry.id !== owner)
            throw new Error(`Unknown operation or wrong owner: ${owner} / ${operation}`);
        const definition = entry.operation;
        const hooks = registry.hooks.get(operation) ?? [];
        for (const id of definition.requiredGuards ?? []) {
            if (!hooks.some((entry) => entry.id === id && entry.guard)) {
                throw new Error(`Missing guard for ${operation}: ${id}`);
            }
        }
        for (const name of definition.requiredServices ?? []) {
            if (!registry.services.has(name))
                throw new Error(`Missing service for ${operation}: ${name}`);
        }
        let changes = {};
        const context = (id, draft = changes) => ({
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
                if (!service)
                    throw new Error(`Missing service: ${name}`);
                return service.handler(input, context(service.id, draft));
            },
        });
        await definition.validate(input);
        let current = input;
        for (const { id, hook } of hooks) {
            if (!hook.transform)
                continue;
            signal.throwIfAborted();
            current = await hook.transform(current, context(id));
        }
        // Keep references held by transforms from changing the approved value during an await.
        const final = freeze(structuredClone(current));
        await definition.validate(final);
        for (const { id, guard } of hooks) {
            if (!guard)
                continue;
            signal.throwIfAborted();
            const decision = await guard(final, context(id));
            if (decision !== true) {
                const reason = typeof decision === "string" ? decision : "approval required";
                throw new Error(`${operation} denied by ${id}: ${reason}`);
            }
        }
        signal.throwIfAborted();
        const value = await definition.execute(final, context(owner));
        const warnings = [];
        for (const { id, hook } of hooks) {
            if (!hook.after)
                continue;
            const draft = { ...changes };
            try {
                await hook.after(final, structuredClone(value), context(id, draft));
                changes = draft;
            }
            catch (error) {
                warnings.push(`${id} after ${operation}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return { value, changes, warnings };
    }
    async close() {
        this.#registry = undefined;
        const errors = [];
        for (const feature of this.#active.splice(0).reverse()) {
            try {
                await feature.dispose?.();
            }
            catch (error) {
                errors.push(error);
            }
        }
        if (errors.length)
            throw new AggregateError(errors, "Feature disposal failed");
    }
}
