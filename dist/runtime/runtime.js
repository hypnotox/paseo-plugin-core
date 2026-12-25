import { randomUUID } from "node:crypto";
import { isRecord } from "../index.js";
import { Host } from "./host.js";
import { activeFeatures, Inactive, installation } from "./installation.js";
import { RuntimeStore, Superseded } from "./store.js";
import { listen, request } from "./transport.js";
const LEASE = 9000;
const DEADLINE = 15000;
const PROTOCOL = 1;
function data(value) {
    if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)))
        return true;
    if (Array.isArray(value))
        return value.every(data);
    return isRecord(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Object.values(value).every(data);
}
/** Bound uninterruptible SDK lookups as well as time spent waiting in the queue. */
export function bounded(pending, signal) {
    return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason);
        if (signal.aborted)
            abort();
        else
            signal.addEventListener("abort", abort, { once: true });
        pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    });
}
export async function connectRuntime(options) {
    const { paseo, id, report = console.error } = options;
    const deadline = AbortSignal.timeout(DEADLINE);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    const { worker, feature, digest, version, file } = await bounded(installation(paseo, options), signal);
    const instance = randomUUID();
    const store = new RuntimeStore(file);
    let host;
    let ticking = false;
    let closed = false;
    let closing;
    let queue = Promise.resolve();
    const shutdown = new AbortController();
    const check = () => {
        if (closed)
            throw new Error("Runtime adapter closed");
        return store.snapshot(Date.now());
    };
    // Serialize checkpoint read, module dispatch, and commit. No SQLite lock is held across an await.
    function enqueue(job) {
        const result = queue.then(job);
        queue = result.then(() => { }, () => { });
        return result;
    }
    async function retire() {
        const previous = host;
        host = undefined;
        if (previous)
            await previous.close().catch(report);
    }
    function assertLeader(snapshot, generation) {
        if (snapshot.generation !== generation || snapshot.leader?.instance !== instance)
            throw new Error("Runtime leadership changed");
    }
    async function ensureHost(snapshot, signal) {
        const { generation, members } = snapshot;
        assertLeader(snapshot, generation);
        const features = await bounded(activeFeatures(paseo, members), signal).catch((error) => {
            if (error instanceof Inactive)
                store.leave(error.instance, Date.now());
            throw error;
        });
        if (host?.generation === generation && !host.failed)
            return host;
        await retire();
        signal.throwIfAborted();
        assertLeader(check(), generation);
        try {
            host = new Host(worker, generation, features);
            await bounded(host.ready, signal);
            return host;
        }
        catch (error) {
            // A broken candidate must not indefinitely renew leadership. A failed
            // feature load can also be attributed to an individual registration.
            if (!signal.aborted && check().generation === generation) {
                const bad = host?.rejected;
                store.leave(members.find((m) => m.id === bad)?.instance ?? instance, Date.now());
            }
            await retire();
            throw error;
        }
    }
    async function run(runner, owner, operation, input, signal, schedule) {
        const { generation } = runner;
        const state = store.read(generation, instance);
        if (schedule && Number(state[schedule.key]) > Date.now())
            return null;
        const result = await runner.execute({ owner, operation, input, state }, signal);
        signal.throwIfAborted();
        if (!data(result.value))
            throw new Error("Runtime operations must return JSON");
        if (schedule)
            result.changes[schedule.key] = String(Date.now() + schedule.everyMs);
        store.commit(generation, instance, result.changes);
        for (const warning of result.warnings)
            report(new Error(warning));
        return result.value;
    }
    async function serve(message, signal) {
        signal.throwIfAborted();
        if (!isRecord(message) ||
            message.protocol !== PROTOCOL ||
            typeof message.generation !== "number" ||
            typeof message.operation !== "string" ||
            !data(message.input))
            throw new Error("Unsupported runtime request");
        const { generation, operation, input } = message;
        const snapshot = check();
        assertLeader(snapshot, generation);
        const sender = snapshot.members.find((member) => member.instance === message.sender);
        if (!sender)
            throw new Error("Runtime sender is no longer active");
        const runner = await ensureHost(snapshot, signal);
        return run(runner, sender.id, operation, input, signal);
    }
    let nextJob = 0;
    async function tick() {
        const snapshot = check();
        if (snapshot.leader?.instance !== instance) {
            await retire();
            return;
        }
        const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(DEADLINE)]);
        const runner = await ensureHost(snapshot, signal);
        // Resume after a crashed or timed-out job, including when its worker was replaced.
        for (let remaining = runner.jobs.length; remaining > 0; remaining--) {
            const job = runner.jobs[nextJob % runner.jobs.length];
            nextJob = (nextJob + 1) % runner.jobs.length;
            if (!job)
                continue;
            const { owner, operation, input, everyMs } = job;
            // A job and its next due time share one commit. Missed intervals coalesce.
            const key = JSON.stringify([owner, operation]);
            try {
                await run(runner, owner, operation, input, signal, { key: `:due:${key}`, everyMs });
            }
            catch (error) {
                if (signal.aborted || runner.failed)
                    throw error;
                report(error instanceof Error ? error : new Error(String(error)));
            }
        }
    }
    function dispatch(message, external) {
        const signal = AbortSignal.any([external, shutdown.signal, AbortSignal.timeout(DEADLINE)]);
        return bounded(enqueue(() => serve(message, signal)), signal);
    }
    const endpoint = await listen(dispatch).catch((error) => {
        store.close();
        throw error;
    });
    const member = { id, instance, feature, digest, version, port: endpoint.port, secret: endpoint.secret };
    try {
        signal.throwIfAborted();
        store.join(member, Date.now(), LEASE);
    }
    catch (error) {
        await endpoint.close();
        store.close();
        throw error;
    }
    function close() {
        closing ??= stop();
        return closing;
    }
    let renewing = false;
    const renew = setInterval(async () => {
        if (renewing)
            return;
        renewing = true;
        try {
            // Only a responsive adapter can renew. A stalled daemon connection must
            // not keep the other plugins waiting for an unavailable leader forever.
            const health = AbortSignal.any([shutdown.signal, AbortSignal.timeout(LEASE / 3)]);
            await bounded(activeFeatures(paseo, [member]), health);
            if (closed)
                return;
            store.recover(member, Date.now(), LEASE);
            if (!ticking) {
                ticking = true;
                void enqueue(tick)
                    .catch((error) => {
                    if (!closed)
                        report(error);
                })
                    .finally(() => {
                    ticking = false;
                });
            }
        }
        catch (error) {
            if (closed)
                return;
            if (error instanceof Superseded || error instanceof Inactive)
                void close().catch(report);
            else {
                report(error instanceof Error ? error : new Error(String(error)));
                void enqueue(retire).catch(report);
            }
        }
        finally {
            renewing = false;
        }
    }, LEASE / 3);
    renew.unref();
    async function stop() {
        closed = true;
        clearInterval(renew);
        shutdown.abort();
        try {
            store.leave(instance, Date.now());
        }
        finally {
            await endpoint.close();
            await queue;
            await retire();
            store.close();
        }
    }
    return {
        status() {
            const { generation, leader, members } = check();
            return { generation, leader: leader?.id ?? null, version: leader?.version ?? null, participants: members.map((m) => m.id) };
        },
        async invoke(operation, input, external = shutdown.signal) {
            const signal = AbortSignal.any([external, shutdown.signal, AbortSignal.timeout(DEADLINE)]);
            signal.throwIfAborted();
            if (!data(input))
                throw new Error("Runtime operations require JSON input");
            const { generation, leader, members } = check();
            if (!leader || !members.some((member) => member.instance === instance))
                throw new Error("Runtime registration unavailable");
            const message = { protocol: PROTOCOL, generation, sender: instance, operation, input };
            const value = leader.instance === instance ? await dispatch(message, signal) : await request(leader, message, signal);
            signal.throwIfAborted();
            if (check().generation !== generation)
                throw new Error("Runtime generation changed during operation");
            if (!data(value))
                throw new Error("Invalid runtime response");
            return value;
        },
        close,
    };
}
