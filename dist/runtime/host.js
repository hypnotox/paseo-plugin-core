import { Worker } from "node:worker_threads";
// One call at a time per worker. Replacing the whole worker discards the module cache too.
export class Host {
    generation;
    #worker;
    #failure;
    #pending;
    #stopping;
    ready;
    jobs = [];
    rejected;
    constructor(entry, generation, features) {
        this.generation = generation;
        this.#worker = new Worker(entry, { execArgv: [], workerData: features });
        this.#worker.on("error", (error) => this.#fail(error instanceof Error ? error : new Error(String(error))));
        this.#worker.on("exit", () => this.#fail(new Error("Runtime worker exited")));
        this.#worker.on("message", (message) => {
            if (message.type === "loading")
                this.rejected = message.id;
            else
                this.#pending?.(message);
        });
        this.ready = this.#exchange(null, AbortSignal.timeout(8000))
            .then((reply) => {
            if (reply.type !== "ready")
                throw new Error("Unexpected worker startup reply");
            this.rejected = undefined;
            this.jobs = reply.jobs;
        })
            .catch((error) => {
            this.#fail(error);
            if (this.rejected)
                throw new Error(`Failed to start ${this.rejected}: ${error.message}`, { cause: error });
            throw error;
        });
    }
    get failed() {
        return this.#failure !== undefined;
    }
    #fail(error) {
        this.#failure ??= error;
        this.#pending?.({ type: "error", message: error.message });
    }
    #exchange(message, signal) {
        signal.throwIfAborted();
        if (this.#failure)
            return Promise.reject(this.#failure);
        if (this.#pending)
            return Promise.reject(new Error("Worker already busy"));
        return new Promise((resolve, reject) => {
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
                }
                else
                    resolve(reply);
            };
            signal.addEventListener("abort", abort, { once: true });
            if (message !== null)
                this.#worker.postMessage(message);
        });
    }
    async execute(work, signal) {
        const reply = await this.#exchange(work, signal);
        if (reply.type !== "result")
            throw new Error("Unexpected worker reply");
        return reply.result;
    }
    close() {
        this.#stopping ??= this.#dispose();
        return this.#stopping;
    }
    async #dispose() {
        try {
            if (!this.failed && !this.#pending)
                await this.#exchange("close", AbortSignal.timeout(750));
        }
        finally {
            this.#fail(new Error("Runtime worker stopped"));
            await this.#worker.terminate();
        }
    }
}
