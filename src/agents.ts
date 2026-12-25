import type { PaseoAgentUpdate, PaseoApi } from "./sdk.js";

/** Paseo labels children created through create_agent with their parent's agent ID. */
export const PARENT_LABEL = "paseo.parent-agent-id";

export function parentOf(agent: { labels?: Readonly<Record<string, unknown>> | null | undefined }): string | null {
  const id = agent.labels?.[PARENT_LABEL];
  return typeof id === "string" && id !== "" ? id : null;
}

type Listener = (update: PaseoAgentUpdate) => void;
type Page = Awaited<ReturnType<PaseoApi["agents"]["list"]>>;
const PAGE_LIMIT = 200;

/**
 * For consumers that replace their view on reconnect. Reset before each snapshot
 * and publish after paging, including partial results on a reported page error.
 */
export interface AgentSnapshots {
  reset(): void;
  publish(): void;
  report(error: unknown): void;
  maxExtraPages: number;
}

/**
 * One subscription per plugin, including background agents. By default listen
 * before the initial list, treating a failed page as a failed start. A snapshot
 * consumer instead uses the listed subscription's ordered replay and resyncs.
 */
export class AgentFeed {
  readonly #listeners: readonly Listener[];
  readonly #snapshots: AgentSnapshots | undefined;
  #starting: Promise<void> | undefined;
  #release: (() => void) | undefined;
  #stopped = false;
  // Each snapshot gets a fresh set. Old page requests lose ownership on reconnect or stop.
  #seen: Set<string> | undefined;

  constructor(listeners: readonly Listener[], snapshots?: AgentSnapshots) {
    this.#listeners = listeners;
    this.#snapshots = snapshots;
  }

  get seeding(): boolean {
    return this.#seen !== undefined;
  }

  /** An external event, e.g. an archive hook, supersedes any outstanding page for this id. */
  invalidate(agentId: string): void {
    this.#seen?.add(agentId);
  }

  /** Concurrent callers share the in-flight start. A rejected start can be retried. */
  start(paseo: PaseoApi): Promise<void> {
    if (this.#starting) return this.#starting;
    if (this.#stopped || this.#release) return Promise.resolve();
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

  stop(): void {
    this.#stopped = true;
    this.#close();
  }

  #close(): void {
    this.#seen = undefined;
    this.#release?.();
    this.#release = undefined;
  }

  #emit(update: PaseoAgentUpdate): void {
    if (this.#stopped) return;
    this.invalidate(update.kind === "remove" ? update.agentId : update.agent.id);
    for (const listener of this.#listeners) listener(update);
  }

  async #subscribe(paseo: PaseoApi): Promise<void> {
    const seen = new Set<string>();
    this.#seen = seen;
    const snapshots = this.#snapshots;
    let unsubscribe = snapshots ? undefined : paseo.agents.subscribe((update) => this.#emit(update));
    this.#release = unsubscribe;

    const first = await paseo.agents.list({ subscribe: {}, includeBackground: true, page: { limit: PAGE_LIMIT } });
    const { subscription } = first;
    const release = () => void subscription?.release().catch((error) => snapshots?.report(error));
    if (this.#stopped) return release();
    this.#release = () => {
      unsubscribe?.();
      release();
    };

    let replay: Page | undefined;
    if (snapshots) {
      // The SDK replays the first snapshot and buffered updates synchronously.
      // Publish only after subscribe returns so those updates land in the first write.
      let bootstrap: { seen: Set<string>; replay?: Page } | undefined = { seen };
      unsubscribe = subscription?.subscribe({
        snapshot: (page) => {
          if (this.#stopped) return;
          const current = bootstrap?.seen ?? new Set<string>();
          this.#seen = current;
          snapshots.reset();
          this.#seed(page, current);
          if (bootstrap) bootstrap.replay = page;
          else void this.#complete(paseo, page, current).catch((error) => snapshots.report(error));
        },
        update: (message) => {
          if (message.type === "agent_update") this.#emit(message.payload);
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

  #seed(page: Page, seen: Set<string>): void {
    for (const { agent } of page.entries) {
      if (!seen.has(agent.id)) this.#emit({ kind: "upsert", agent });
    }
  }

  async #complete(paseo: PaseoApi, page: Page, seen: Set<string>): Promise<void> {
    const limit = this.#snapshots?.maxExtraPages ?? Infinity;
    for (let count = 0; count < limit && this.#seen === seen; count++) {
      const cursor = page.pageInfo?.hasMore ? page.pageInfo.nextCursor : null;
      if (!cursor) break;
      try {
        page = await paseo.agents.list({ includeBackground: true, page: { limit: PAGE_LIMIT, cursor } });
      } catch (error) {
        if (!this.#snapshots) throw error;
        this.#snapshots.report(error);
        break;
      }
      if (this.#seen === seen) this.#seed(page, seen);
    }
    if (this.#seen !== seen) return;
    this.#seen = undefined;
    this.#snapshots?.publish();
  }
}
