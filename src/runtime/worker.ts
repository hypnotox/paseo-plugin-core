import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import { type Feature, type Job, type Json, ModuleHost } from "./modules.js";

export type Installation = { id: string; feature: string; digest: string };
export type Work = { owner: string; operation: string; input: Json; state: Record<string, string> };
export type Result = Awaited<ReturnType<ModuleHost["execute"]>>;
export type Reply =
  | { type: "loading"; id: string }
  | { type: "ready"; jobs: Job[] }
  | { type: "closed" }
  | { type: "result"; result: Result }
  | { type: "error"; message: string };

const port = parentPort;
if (!port) throw new Error("Missing runtime worker channel");
const registry = new ModuleHost();
const reply = (response: Reply) => port.postMessage(response);
const fail = (error: unknown) => reply({ type: "error", message: error instanceof Error ? error.message : String(error) });
const controller = new AbortController();

async function load({ id, feature, digest }: Installation) {
  // Import exactly the bytes that were registered, even if a checkout is updated mid-read.
  const source = await readFile(feature);
  if (createHash("sha256").update(source).digest("hex") !== digest) throw new Error(`Feature changed, reload ${id}`);
  const url = `data:text/javascript;base64,${source.toString("base64")}#${id}`;
  const mod: { default: Feature } = await import(url);
  return { id, feature: mod.default };
}

async function start() {
  const installations: Installation[] = workerData;
  const features = [];
  const loading = (id: string) => reply({ type: "loading", id });
  for (const installation of installations) {
    loading(installation.id);
    features.push(await load(installation));
  }
  const jobs = await registry.start(features, loading);
  port?.on("message", async (work: Work | "close" | "abort") => {
    try {
      if (work === "abort") {
        controller.abort();
        return;
      }
      if (work === "close") {
        await registry.close();
        reply({ type: "closed" });
      } else {
        const result = await registry.execute(work.owner, work.operation, work.input, work.state, controller.signal);
        reply({ type: "result", result });
      }
    } catch (error) {
      fail(error);
    }
  });
  reply({ type: "ready", jobs });
}
void start().catch(fail);
