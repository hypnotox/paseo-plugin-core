import { type Job, type Json, ModuleHost } from "./modules.js";
export type Installation = {
    id: string;
    feature: string;
    digest: string;
};
export type Work = {
    owner: string;
    operation: string;
    input: Json;
    state: Record<string, string>;
};
export type Result = Awaited<ReturnType<ModuleHost["execute"]>>;
export type Reply = {
    type: "loading";
    id: string;
} | {
    type: "ready";
    jobs: Job[];
} | {
    type: "closed";
} | {
    type: "result";
    result: Result;
} | {
    type: "error";
    message: string;
};
