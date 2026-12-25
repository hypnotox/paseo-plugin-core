import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import { ModuleHost } from "./modules.js";
const port = parentPort;
if (!port)
    throw new Error("Missing runtime worker channel");
const registry = new ModuleHost();
const reply = (response) => port.postMessage(response);
const fail = (error) => reply({ type: "error", message: error instanceof Error ? error.message : String(error) });
const controller = new AbortController();
async function load({ id, feature, digest }) {
    // Import exactly the bytes that were registered, even if a checkout is updated mid-read.
    const source = await readFile(feature);
    if (createHash("sha256").update(source).digest("hex") !== digest)
        throw new Error(`Feature changed, reload ${id}`);
    const url = `data:text/javascript;base64,${source.toString("base64")}#${id}`;
    const mod = await import(url);
    return { id, feature: mod.default };
}
async function start() {
    const installations = workerData;
    const features = [];
    const loading = (id) => reply({ type: "loading", id });
    for (const installation of installations) {
        loading(installation.id);
        features.push(await load(installation));
    }
    const jobs = await registry.start(features, loading);
    port?.on("message", async (work) => {
        try {
            if (work === "abort") {
                controller.abort();
                return;
            }
            if (work === "close") {
                await registry.close();
                reply({ type: "closed" });
            }
            else {
                const result = await registry.execute(work.owner, work.operation, work.input, work.state, controller.signal);
                reply({ type: "result", result });
            }
        }
        catch (error) {
            fail(error);
        }
    });
    reply({ type: "ready", jobs });
}
void start().catch(fail);
