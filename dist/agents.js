/** Paseo labels children created through create_agent with their parent's agent ID. */
export const PARENT_LABEL = "paseo.parent-agent-id";
export function parentOf(agent) {
    const id = agent.labels?.[PARENT_LABEL];
    return typeof id === "string" && id !== "" ? id : null;
}
const PAGE_LIMIT = 200;
/**
 * One subscription per plugin, including background agents. By default listen
 * before the initial list, treating a failed page as a failed start. A snapshot
 * consumer instead uses the listed subscription's ordered replay and resyncs.
 */
export class AgentFeed {
    #listeners;
    #snapshots;
    #starting;
    #release;
    #stopped = false;
    // Each snapshot gets a fresh set. Old page requests lose ownership on reconnect or stop.
    #seen;
    constructor(listeners, snapshots) {
        this.#listeners = listeners;
        this.#snapshots = snapshots;
    }
    get seeding() {
        return this.#seen !== undefined;
    }
    /** An external event, e.g. an archive hook, supersedes any outstanding page for this id. */
    invalidate(agentId) {
        this.#seen?.add(agentId);
    }
    /** Concurrent callers share the in-flight start. A rejected start can be retried. */
    start(paseo) {
        if (this.#starting)
            return this.#starting;
        if (this.#stopped || this.#release)
            return Promise.resolve();
        this.#starting = this.#subscribe(paseo)
            .catch((error) => {
            this.#close();
            throw error;
        })
            .finally(() => {
            this.#starting = undefined;
        });
        return this.#starting;
    }
    stop() {
        this.#stopped = true;
        this.#close();
    }
    #close() {
        this.#seen = undefined;
        this.#release?.();
        this.#release = undefined;
    }
    #emit(update) {
        if (this.#stopped)
            return;
        this.invalidate(update.kind === "remove" ? update.agentId : update.agent.id);
        for (const listener of this.#listeners)
            listener(update);
    }
    async #subscribe(paseo) {
        const seen = new Set();
        this.#seen = seen;
        const snapshots = this.#snapshots;
        let unsubscribe = snapshots ? undefined : paseo.agents.subscribe((update) => this.#emit(update));
        this.#release = unsubscribe;
        const first = await paseo.agents.list({ subscribe: {}, includeBackground: true, page: { limit: PAGE_LIMIT } });
        const { subscription } = first;
        const release = () => void subscription?.release().catch((error) => snapshots?.report(error));
        if (this.#stopped)
            return release();
        this.#release = () => {
            unsubscribe?.();
            release();
        };
        let replay;
        if (snapshots) {
            // The SDK replays the first snapshot and buffered updates synchronously.
            // Publish only after subscribe returns so those updates land in the first write.
            let bootstrap = { seen };
            unsubscribe = subscription?.subscribe({
                snapshot: (page) => {
                    if (this.#stopped)
                        return;
                    const current = bootstrap?.seen ?? new Set();
                    this.#seen = current;
                    snapshots.reset();
                    this.#seed(page, current);
                    if (bootstrap)
                        bootstrap.replay = page;
                    else
                        void this.#complete(paseo, page, current).catch((error) => snapshots.report(error));
                },
                update: (message) => {
                    if (message.type === "agent_update")
                        this.#emit(message.payload);
                },
                error: (error) => {
                    // Paseo releases a failed list subscription. The next hook can start a fresh one.
                    this.#close();
                    snapshots.report(error);
                },
            });
            replay = bootstrap.replay;
            bootstrap = undefined;
        }
        // Bootstrap overflow can suppress synchronous replay. Use the list as a fallback.
        if (!replay) {
            snapshots?.reset();
            this.#seed(first, seen);
        }
        await this.#complete(paseo, replay ?? first, seen);
    }
    #seed(page, seen) {
        for (const { agent } of page.entries) {
            if (!seen.has(agent.id))
                this.#emit({ kind: "upsert", agent });
        }
    }
    async #complete(paseo, page, seen) {
        const limit = this.#snapshots?.maxExtraPages ?? Infinity;
        for (let count = 0; count < limit && this.#seen === seen; count++) {
            const cursor = page.pageInfo?.hasMore ? page.pageInfo.nextCursor : null;
            if (!cursor)
                break;
            try {
                page = await paseo.agents.list({ includeBackground: true, page: { limit: PAGE_LIMIT, cursor } });
            }
            catch (error) {
                if (!this.#snapshots)
                    throw error;
                this.#snapshots.report(error);
                break;
            }
            if (this.#seen === seen)
                this.#seed(page, seen);
        }
        if (this.#seen !== seen)
            return;
        this.#seen = undefined;
        this.#snapshots?.publish();
    }
}
