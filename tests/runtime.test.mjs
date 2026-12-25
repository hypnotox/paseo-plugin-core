import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectRuntime, createAdapter } from "paseo-plugin-core/runtime";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "paseo-runtime-"));
  const plugins = {};
  const cleanups = [];
  t.after(async () => {
    await Promise.all(cleanups.map((cleanup) => cleanup()));
    rmSync(root, { recursive: true, force: true });
  });
  const directory = join(root, "data");
  const paseo = {
    hosts: { list: async () => ({ self: { serverId: "simulated-daemon" } }) },
    config: { get: async () => ({ config: { plugins } }) },
  };
  function install(id, source, version) {
    const path = join(root, id);
    plugins[id] = { source: "directory", path };
    const pkg = join(path, "node_modules/paseo-plugin-core");
    mkdirSync(join(path, "server"), { recursive: true });
    cpSync("dist", join(pkg, "dist"), { recursive: true });
    copyFileSync("package.json", join(pkg, "package.json"));
    if (version) writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "paseo-plugin-core", type: "module", version }));
    writeFileSync(join(path, "server/core.mjs"), source);
  }
  async function start(id, options = {}) {
    const client = await connectRuntime({ paseo, id, directory, ...options });
    cleanups.push(client.close);
    return client;
  }
  return { install, start, directory, paseo, plugins, cleanups };
}

const titles = `
import {threadId} from 'node:worker_threads';
export default {operations:{
 "title.set": {validate(topic){if(typeof topic!=="string") throw Error("missing topic")},execute(topic,ctx) {
    const count = Number(ctx.get("count") ?? 0)+1;
    ctx.set("count",String(count));
    return {topic,count,threadId};
 }},
 "title.locked": {validate(){},requiredGuards:["projects"],execute:topic=>topic},
 "title.wait": {validate(){},async execute(input){await new Promise(r=>setTimeout(r,input));return "done"}},
}};`;
const projects = `
export default {hooks:{
 "title.set": {transform:topic=>"PP - "+topic},
 "title.locked": {guard:()=> "locked"}
}};`;

test("membership changes replace one shared worker, newest release wins, checkpoints survive fallback", async (t) => {
  const f = fixture(t);
  f.install("titles", titles, "1.9.0");
  f.install("projects", projects, "1.10.0");
  const a = await f.start("titles");
  const one = await a.invoke("title.set", "Solo");
  assert.equal(one.topic, "Solo");
  assert.equal(one.count, 1);
  assert.ok(one.threadId > 0);
  await assert.rejects(a.invoke("title.locked", "demo"), /projects/);
  const b = await f.start("projects");
  assert.equal(a.status().leader, "projects");
  const two = await a.invoke("title.set", "Together");
  assert.equal(two.topic, "PP - Together");
  assert.notEqual(two.threadId, one.threadId);
  assert.equal(two.count, 2);
  await assert.rejects(a.invoke("title.locked", "demo"), /locked/);
  await assert.rejects(b.invoke("title.set", "Hijack"));
  await b.close();
  assert.equal(a.status().leader, "titles");
  const three = await a.invoke("title.set", "Restored");
  assert.equal(three.topic, "Restored");
  assert.equal(three.count, 3);
  await a.close();
  const recovered = await f.start("titles");
  assert.equal((await recovered.invoke("title.set", "Restart")).count, 4);
});

test("the leader executes peer modules in its process, then returns ownership on shutdown", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  f.install("other", `export default {hooks:{"title.set": {transform:()=>String(process.pid)}}}`, "1.0.0");
  const a = await f.start("titles");
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {connectRuntime} from "paseo-plugin-core/runtime";
    process.on("message",async ({plugins,directory})=>{
      const config={get:async()=>({config:{plugins}})};
      const hosts={list:async()=>({self:{serverId:"simulated-daemon"}})};
      const runtime=await connectRuntime({id:"other",paseo:{hosts,config},directory});
      process.once("disconnect",()=>void runtime.close());
      process.send("joined");
    });
  `,
    ],
    { stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  t.after(() => {
    if (child.connected) child.disconnect();
  });
  const ready = once(child, "message", { signal: AbortSignal.timeout(10000) });
  child.send({ plugins: f.plugins, directory: f.directory });
  await ready;
  assert.equal((await a.invoke("title.set", "Before")).topic, String(child.pid));
  const exited = once(child, "exit");
  child.disconnect();
  await exited;
  assert.equal(a.status().leader, "titles");
  const reply = await a.invoke("title.set", "After");
  assert.equal(reply.topic, "After");
  assert.equal(reply.count, 2);
});

test("a reply from an old membership cannot authorize the caller's next effect", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  f.install("projects", projects, "1.0.0");
  const a = await f.start("titles");
  await a.invoke("title.set", "Warm");
  const delayed = a.invoke("title.wait", 250);
  const failure = assert.rejects(delayed);
  await new Promise((r) => setTimeout(r, 40));
  const b = await f.start("projects");
  await failure;
  assert.equal(b.status().leader, "projects");
  assert.equal((await a.invoke("title.set", "Current")).topic, "PP - Current");
});

test("startup failure withdraws an unusable newer worker instead of renewing its lease", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  f.install("projects", projects, "2.0.0");
  writeFileSync(join(f.plugins.projects.path, "node_modules/paseo-plugin-core/dist/runtime/worker.js"), "throw Error('failure')");
  const a = await f.start("titles");
  await f.start("projects");
  await assert.rejects(a.invoke("title.set", "aborted"));
  assert.equal(a.status().leader, "titles");
  assert.equal((await a.invoke("title.set", "recovered")).count, 1);
});

test("a feature entry must be a regular file before it is read", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  const path = join(f.plugins.titles.path, "server/core.mjs");
  rmSync(path);
  mkdirSync(path);
  await assert.rejects(f.start("titles"), /regular file/);
});

test("a broken follower is withdrawn without displacing the healthy leader", async (t) => {
  const f = fixture(t);
  f.install("titles", titles, "2.0.0");
  const a = await f.start("titles");
  for (const source of [
    "export default {setup(){throw Error('offline')}}",
    "export default {operations:{invalid:{}}}",
    "export default {operations:{bad:{validate(){},execute(){},schedule:{everyMs:0}}}}",
    "export default undefined",
  ]) {
    f.install("projects", source, "1.0.0");
    const b = await f.start("projects");
    await assert.rejects(a.invoke("title.set", "aborted"), /projects/);
    assert.deepEqual(a.status().participants, ["titles"]);
    assert.equal((await a.invoke("title.set", "OK")).topic, "OK");
    await b.close();
  }
});

test("a leader with a stalled configuration channel loses its lease, then recovers", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  f.install("projects", projects, "2.0.0");
  const a = await f.start("titles");
  const config = { ...f.paseo.config };
  const failures = [];
  await f.start("projects", { paseo: { ...f.paseo, config }, report: (error) => failures.push(error) });
  assert.equal((await a.invoke("title.set", "One")).topic, "PP - One");
  const stalled = Promise.withResolvers();
  config.get = () => stalled.promise;
  try {
    await new Promise((resolve) => setTimeout(resolve, 9500));
    assert.ok(failures.some((error) => error.name === "TimeoutError"));
    assert.equal(a.status().leader, "titles");
    assert.equal((await a.invoke("title.set", "Two")).topic, "Two");
  } finally {
    config.get = f.paseo.config.get;
    stalled.resolve(await config.get());
  }
  await new Promise((resolve) => setTimeout(resolve, 3200));
  assert.equal(a.status().leader, "projects");
  assert.equal((await a.invoke("title.set", "Three")).count, 3);
});

test("abort interrupts pending discovery and does not strand shutdown", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  const a = await f.start("titles");
  const pending = Promise.withResolvers();
  f.paseo.config.get = () => pending.promise;
  const wait = assert.rejects(a.invoke("title.set", "Hang"));
  const second = assert.rejects(a.invoke("title.set", "Cancel", AbortSignal.timeout(10)));
  const timeout = setTimeout(() => pending.resolve({ config: { plugins: f.plugins } }), 1000);
  const start = Date.now();
  try {
    await second;
    await a.close();
    await wait;
    assert.ok(Date.now() - start < 800);
  } finally {
    clearTimeout(timeout);
  }
});

test("disabled participants cannot keep intercepting a warmed operation", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  f.install("projects", projects);
  const a = await f.start("titles");
  await f.start("projects");
  await a.invoke("title.set", "Warm");
  f.plugins.projects.enabled = false;
  await assert.rejects(a.invoke("title.set", "unavailable"));
  assert.equal((await a.invoke("title.set", "Without")).topic, "Without");
});

test("the elected host runs scheduled operations and persists the next due time across replacement", async (t) => {
  const f = fixture(t);
  f.install(
    "counter",
    `export default {operations:{
    tick:{schedule:{everyMs:60000,input:"x"},validate(){},execute(v,c){c.set("ticks",(c.get("ticks")??"")+v);return null}},
    read:{validate(){},execute(v,c){return c.get("ticks")??""}}
  }}`,
  );
  const a = await f.start("counter");
  const wait = () => new Promise((resolve) => setTimeout(resolve, 3400));
  await wait();
  assert.equal(await a.invoke("read", null), "x");
  f.install("peer", "export default {}", "1.1.0");
  await f.start("peer");
  await wait();
  assert.equal(await a.invoke("read", null), "x");
});

test("one crashing scheduled operation cannot starve the next job forever", async (t) => {
  const f = fixture(t);
  f.install(
    "jobs",
    `export default {operations:{
    bad:{schedule:{everyMs:60000,input:null},validate(){},execute(){process.exit(1)}},
    good:{schedule:{everyMs:60000,input:null},validate(){},execute(v,c){c.set("done","yes");return null}},
    read:{validate(){},execute(v,c){return c.get("done")??null}}
  }}`,
  );
  const failures = [];
  const a = await f.start("jobs", { report: (error) => failures.push(error) });
  await new Promise((resolve) => setTimeout(resolve, 6800));
  assert.ok(failures.length > 0);
  assert.equal(await a.invoke("read", null), "yes");
});

test("cancelling one adapter call during discovery leaves shared startup intact", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  const hosts = Promise.withResolvers();
  const original = f.paseo.hosts.list();
  f.paseo.hosts.list = () => hosts.promise;
  let adapter;
  const cleanup = createAdapter({ id: "titles", directory: f.directory }, (_, api) => {
    adapter = api;
    return () => {};
  })({ addHook: () => () => {} });
  f.cleanups.push(cleanup);
  const controller = new AbortController();
  const cancelled = adapter.invoke(f.paseo, "title.set", "cancelled", controller.signal);
  const valid = adapter.invoke(f.paseo, "title.set", "valid");
  controller.abort(new Error("cancelled call"));
  const timeout = setTimeout(() => hosts.reject(new Error("discovery blocked")), 500);
  try {
    await assert.rejects(cancelled, /cancelled call/);
  } finally {
    clearTimeout(timeout);
    hosts.resolve(original);
    await valid.catch(() => {});
  }
  assert.equal((await valid).topic, "valid");
});

test("adapter registers synchronously, starts at a hook, forwards work and cleans up", async (t) => {
  const f = fixture(t);
  f.install("titles", titles);
  const hooks = new Map();
  const server = {
    addHook(name, fn) {
      hooks.set(name, fn);
      return () => hooks.delete(name);
    },
  };
  let invoke;
  const cleanup = createAdapter({ id: "titles", directory: f.directory }, (host, runtime) => {
    assert.equal(host, server);
    invoke = runtime.invoke;
    return () => {};
  })(server);
  f.cleanups.push(cleanup);
  await hooks.get("agent.open.before")({}, { paseo: f.paseo });
  assert.equal((await invoke(f.paseo, "title.set", "Test")).topic, "Test");
  await cleanup();
  assert.equal(hooks.size, 0);
  await assert.rejects(invoke(f.paseo, "title.set", "late"));
});
