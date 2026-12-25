import { Worker } from "node:worker_threads";
import type { Job } from "./modules.js";
import type { Installation, Reply, Result, Work } from "./worker.js";

// One call at a time per worker. Replacing the whole worker discards the module cache too.
export class Host {
  readonly generation: number;
  readonly #worker: Worker;
  #failure: Error | undefined;
  #pending: ((reply: Reply) => void) | undefined;
  #stopping: Promise<void> | undefined;
  readonly ready: Promise<void>;
  jobs: readonly Job[] = [];
  rejected: string | undefined;

  constructor(entry: string, generation: number, features: Installation[]) {
    this.generation = generation;
    this.#worker = new Worker(entry, { execArgv: [], workerData: features });
    this.#worker.on("error", (error) => this.#fail(error instanceof Error ? error : new Error(String(error))));
    this.#worker.on("exit", () => this.#fail(new Error("Runtime worker exited")));
    this.#worker.on("message", (message: Reply) => {
      if (message.type === "loading") this.rejected = message.id;
      else this.#pending?.(message);
    });
    this.ready = this.#exchange(null, AbortSignal.timeout(8000))
      .then((reply) => {
        if (reply.type !== "ready") throw new Error("Unexpected worker startup reply");
        this.rejected = undefined;
        this.jobs = reply.jobs;
      })
      .catch((error) => {
        this.#fail(error);
        if (this.rejected) throw new Error(`Failed to start ${this.rejected}: ${error.message}`, { cause: error });
        throw error;
      });
  }
  get failed() {
    return this.#failure !== undefined;
  }
  #fail(error: Error) {
    this.#failure ??= error;
    this.#pending?.({ type: "error", message: error.message });
  }
  #exchange(message: Work | "close" | null, signal: AbortSignal): Promise<Reply> {
    signal.throwIfAborted();
    if (this.#failure) return Promise.reject(this.#failure);
    if (this.#pending) return Promise.reject(new Error("Worker already busy"));
    return new Promise<Reply>((resolve, reject) => {
      const abort = () => {
        this.#worker.postMessage("abort");
        this.#fail(new Error("Runtime work cancelled"));
        void this.#worker.terminate();
      };
      this.#pending = (reply) => {
        this.#pending = undefined;
        signal.removeEventListener("abort", abort);
        if (reply.type === "error") {
          reject(new Error(reply.message));
        } else resolve(reply);
      };
      signal.addEventListener("abort", abort, { once: true });
      if (message !== null) this.#worker.postMessage(message);
    });
  }
  async execute(work: Work, signal: AbortSignal): Promise<Result> {
    const reply = await this.#exchange(work, signal);
    if (reply.type !== "result") throw new Error("Unexpected worker reply");
    return reply.result;
  }
  close(): Promise<void> {
    this.#stopping ??= this.#dispose();
    return this.#stopping;
  }
  async #dispose() {
    try {
      if (!this.failed && !this.#pending) await this.#exchange("close", AbortSignal.timeout(750));
    } finally {
      this.#fail(new Error("Runtime worker stopped"));
      await this.#worker.terminate();
    }
  }
}
