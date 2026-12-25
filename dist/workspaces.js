import { planWorkspacePrefixSync, planWorkspaceTopicWrite, WORKSPACE_PREFIX_KEY, } from "./index.js";
const PAGE_LIMIT = 200;
/**
 * Write a clean workspace topic while preserving any active project prefix
 * recorded on the workspace. Returns null without writing if the topic is empty.
 */
export async function writeWorkspaceTopic(handle, workspace, rawTopic) {
    const plan = planWorkspaceTopicWrite(workspace, rawTopic);
    if (plan === null)
        return null;
    await handle.setTitle(plan.savedTitle);
    return plan;
}
/**
 * Reconcile a workspace's title and prefix metadata against a desired project key.
 * Writes title before metadata so a partial failure or restart self-heals on retry
 * without losing the prior prefix or double-prefixing.
 */
export async function syncWorkspacePrefix(handle, workspace, desiredKey) {
    const plan = planWorkspacePrefixSync(workspace, desiredKey);
    await applyWorkspacePrefixPlan(handle, plan);
    return plan;
}
/** Apply a validated plan in the Paseo session that owns the write. */
export async function applyWorkspacePrefixPlan(handle, plan) {
    if (plan.nextTitle !== undefined) {
        await handle.setTitle(plan.nextTitle);
    }
    if (plan.nextMetadata !== undefined) {
        await handle.setMetadata({ [WORKSPACE_PREFIX_KEY]: plan.nextMetadata });
    }
}
/**
 * One live workspace subscription per plugin with paged startup seeding,
 * reconnect snapshot resync, and error recovery.
 */
export class WorkspaceFeed {
    #listeners;
    #options;
    #starting;
    #release;
    #stopped = false;
    // Each snapshot gets a fresh set; old page requests lose ownership on reconnect or stop.
    #seen;
    constructor(listeners, options) {
        this.#listeners = listeners;
        this.#options = options;
    }
    get seeding() {
        return this.#seen !== undefined;
    }
    /** An external event, e.g. an archive hook, supersedes any outstanding page for this id. */
    invalidate(workspaceId) {
        this.#seen?.add(workspaceId);
    }
    /** Concurrent callers share the in-flight start. A failed or lost stream can be retried. */
    start(paseo) {
        if (this.#starting)
            return this.#starting;
        if (this.#stopped || this.#release)
            return Promise.resolve();
        const run = this.#subscribe(paseo)
            .catch((error) => {
            if (this.#starting === run)
                this.#close();
            throw error;
        })
            .finally(() => {
            if (this.#starting === run)
                this.#starting = undefined;
        });
        this.#starting = run;
        return run;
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
        this.invalidate(update.kind === "remove" ? update.id : update.workspace.id);
        for (const listener of this.#listeners)
            listener(update);
    }
    async #subscribe(paseo) {
        const seen = new Set();
        this.#seen = seen;
        const options = this.#options;
        // Buffer early events only for fallback hosts/mocks without subscription.subscribe.
        let early = [];
        const unsubscribeFallback = paseo.workspaces.subscribe?.((update) => {
            if (early)
                early.push(update);
            else
                this.#emit(update);
        });
        this.#release = unsubscribeFallback;
        const first = await paseo.workspaces.list({
            subscribe: {},
            page: { limit: PAGE_LIMIT },
        });
        const { subscription } = first;
        const release = () => void subscription?.release().catch((error) => options?.report?.(error));
        if (this.#stopped)
            return release();
        let unsubscribe = unsubscribeFallback;
        let replay;
        let streamFailure;
        const closeThis = () => {
            unsubscribe?.();
            release();
        };
        if (typeof subscription?.subscribe === "function") {
            unsubscribeFallback?.();
            this.#release = undefined;
            early = undefined;
            // The SDK replays the first snapshot and buffered updates synchronously.
            let bootstrap = { seen };
            unsubscribe = subscription.subscribe({
                snapshot: (page) => {
                    if (this.#stopped || streamFailure)
                        return;
                    const current = bootstrap?.seen ?? new Set();
                    this.#seen = current;
                    options?.reset?.();
                    this.#seed(page, current);
                    if (bootstrap)
                        bootstrap.replay = page;
                    else
                        void this.#complete(paseo, page, current).catch((error) => options?.report?.(error));
                },
                update: (message) => {
                    if (this.#stopped || streamFailure)
                        return;
                    if (message.type === "workspace_update")
                        this.#emit(message.payload);
                },
                error: (error) => {
                    if (this.#stopped || streamFailure)
                        return;
                    // Paseo releases a failed list subscription. Tear down so the next start() recovers.
                    streamFailure = { error };
                    if (this.#release === closeThis)
                        this.#close();
                    else
                        this.#seen = undefined;
                    if (options?.disconnect)
                        options.disconnect(error);
                    else
                        options?.report?.(error);
                },
            });
            replay = bootstrap.replay;
            bootstrap = undefined;
            if (streamFailure || this.#stopped) {
                closeThis();
                if (streamFailure)
                    throw streamFailure.error;
                return;
            }
            this.#release = closeThis;
            if (!replay) {
                options?.reset?.();
                this.#seed(first, seen);
            }
        }
        else {
            this.#release = closeThis;
            // Reset before replaying buffered early updates so live events are preserved and supersede stale page items.
            options?.reset?.();
            const buffered = early;
            early = undefined;
            for (const update of buffered)
                this.#emit(update);
            this.#seed(first, seen);
        }
        await this.#complete(paseo, replay ?? first, seen);
        if (streamFailure)
            throw streamFailure.error;
    }
    #seed(page, seen) {
        for (const workspace of page.entries) {
            if (!seen.has(workspace.id))
                this.#emit({ kind: "upsert", workspace });
        }
    }
    async #complete(paseo, page, seen) {
        const limit = this.#options?.maxExtraPages ?? Number.POSITIVE_INFINITY;
        for (let count = 0; count < limit && this.#seen === seen; count++) {
            const cursor = page.pageInfo?.hasMore ? page.pageInfo.nextCursor : null;
            if (!cursor)
                break;
            try {
                page = await paseo.workspaces.list({
                    page: { limit: PAGE_LIMIT, cursor },
                });
            }
            catch (error) {
                if (!this.#options?.report)
                    throw error;
                this.#options.report(error);
                break;
            }
            if (this.#seen === seen)
                this.#seed(page, seen);
        }
        if (this.#seen !== seen)
            return;
        this.#seen = undefined;
        this.#options?.publish?.();
    }
}
