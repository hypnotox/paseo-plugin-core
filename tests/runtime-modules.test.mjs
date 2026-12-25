import assert from "node:assert/strict";
import { test } from "node:test";
import { ModuleHost } from "paseo-plugin-core/runtime/modules";

const operation = "workspace.title.set";
const signal = new AbortController().signal;
const owner = (definition) => ({ id: "owner", feature: { operations: { [operation]: definition } } });
const hook = (id, definition) => ({ id, feature: { hooks: { [operation]: definition } } });
const echo = { validate() {}, execute: (input) => input };

test("hooks sort by order and ID, then all guards see the same validated final input", async () => {
  const host = new ModuleHost();
  const steps = [];
  function append(id, order) {
    return hook(id, {
      order,
      async transform(input) {
        return { title: input.title + id };
      },
      guard(input) {
        steps.push(`guard ${id} ${input.title}`);
        return true;
      },
      after(input, value) {
        steps.push(`after ${id} ${input.title} ${value}`);
      },
    });
  }
  await host.start([
    append("b", 1),
    append("a", 1),
    append("c", 0),
    owner({
      requiredGuards: ["b"],
      validate(input) {
        steps.push(`validate ${input.title}`);
      },
      execute(input) {
        steps.push("execute");
        return input.title.toUpperCase();
      },
    }),
  ]);
  const result = await host.execute("owner", operation, { title: "." }, {}, signal);
  assert.deepEqual(result, { value: ".CAB", changes: {}, warnings: [] });
  assert.deepEqual(steps, [
    "validate .",
    "validate .cab",
    "guard c .cab",
    "guard a .cab",
    "guard b .cab",
    "execute",
    "after c .cab .CAB",
    "after a .cab .CAB",
    "after b .cab .CAB",
  ]);
});

test("invalid inputs stop before transforms and invalid transforms stop before guards", async () => {
  const host = new ModuleHost();
  const steps = [];
  await host.start([
    owner({
      validate(input) {
        if (typeof input !== "string") throw new Error("expected title");
      },
      execute: () => steps.push("execute"),
    }),
    hook("edit", {
      transform(input) {
        steps.push(input);
        return null;
      },
      guard: () => steps.push("guard"),
    }),
  ]);
  for (const input of [null, "good"]) await assert.rejects(host.execute("owner", operation, input, {}, signal), /expected title/);
  assert.deepEqual(steps, ["good"]);
});

test("missing capabilities, wrong owner, absent approval and explicit denial all fail closed", async () => {
  let executions = 0;
  for (const [requirements, guard, error] of [
    [{ requiredGuards: ["missing"] }, () => true, /missing/],
    [{ requiredGuards: ["policy"] }, undefined, /policy/],
    [{ requiredServices: ["lookup"] }, () => true, /lookup/],
    [{}, () => undefined, /policy/],
    [{}, () => "protected", /protected/],
    [
      {},
      () => {
        throw new Error("offline");
      },
      /offline/,
    ],
  ]) {
    const host = new ModuleHost();
    await host.start([owner({ ...echo, ...requirements, execute: () => executions++ }), hook("policy", { guard })]);
    await assert.rejects(host.execute("policy", operation, null, {}, signal), /owner/);
    await assert.rejects(host.execute("owner", operation, null, {}, signal), error);
  }
  assert.equal(executions, 0);
});

test("guard methods on feature instances retain their receiver", async () => {
  class Policy {
    reason = "protected";
    guard() {
      return this.reason;
    }
  }
  const host = new ModuleHost();
  await host.start([owner(echo), hook("policy", new Policy())]);
  await assert.rejects(host.execute("owner", operation, "title", {}, signal), /protected/);
});

test("a required guard cannot disappear during a transform", async () => {
  const host = new ModuleHost();
  const policy = {
    transform(input) {
      delete policy.guard;
      return input;
    },
    guard: () => "protected",
  };
  await host.start([owner({ ...echo, requiredGuards: ["policy"] }), hook("policy", policy)]);
  await assert.rejects(host.execute("owner", operation, "title", {}, signal), /policy/);
});

test("a later guard cannot change nested data after approval", async () => {
  const host = new ModuleHost();
  await host.start([
    owner(echo),
    hook("first", { guard: (input) => input.titles[0] === "allowed" }),
    hook("last", {
      guard(input) {
        input.titles[0] = "forbidden";
        return true;
      },
    }),
  ]);
  await assert.rejects(host.execute("owner", operation, { titles: ["allowed"] }, {}, signal), TypeError);
});

test("services use provider checkpoints, see staged changes, and leave the supplied state alone", async () => {
  const host = new ModuleHost();
  const state = { "owner:last": "before", "lookup:last": "other" };
  await host.start([
    {
      id: "lookup",
      feature: {
        services: {
          remember(value, ctx) {
            const last = ctx.get("last");
            ctx.set("last", value);
            return last;
          },
        },
      },
    },
    owner({
      ...echo,
      requiredServices: ["remember"],
      async execute(input, ctx) {
        const before = ctx.get("last");
        ctx.set("last", null);
        assert.equal(ctx.get("last"), undefined);
        const previous = await ctx.call("remember", input);
        const staged = await ctx.call("remember", "final");
        if (!input) await ctx.call("absent", null);
        return [before, previous, staged];
      },
    }),
  ]);
  await assert.rejects(host.execute("owner", operation, "", state, signal), /absent/);
  const result = await host.execute("owner", operation, "new", state, signal);
  assert.deepEqual(result.value, ["before", "other", "new"]);
  assert.deepEqual(result.changes, { "owner:last": null, "lookup:last": "final" });
  assert.deepEqual(state, { "owner:last": "before", "lookup:last": "other" });
});

test("failed observers report warnings, discard their writes and allow later observers without replay", async () => {
  const host = new ModuleHost();
  let executions = 0;
  await host.start([
    owner({ ...echo, execute: () => ++executions }),
    hook("a", {
      async after(_input, _value, ctx) {
        ctx.set("partial", "bad");
        throw new Error("unreachable");
      },
    }),
    hook("b", { after: (_input, value, ctx) => ctx.set("observed", String(value)) }),
  ]);
  const result = await host.execute("owner", operation, null, {}, signal);
  assert.equal(executions, 1);
  assert.equal(result.value, 1);
  assert.deepEqual(result.changes, { "b:observed": "1" });
  assert.match(result.warnings[0], /a.*unreachable/);
});

test("late service writes from a failed observer stay discarded", async () => {
  const host = new ModuleHost();
  const resume = Promise.withResolvers();
  let pending;
  await host.start([
    owner(echo),
    {
      id: "provider",
      feature: {
        services: {
          async update(_, ctx) {
            await resume.promise;
            ctx.set("failed", "late");
          },
        },
      },
    },
    hook("a", {
      after(_input, _value, ctx) {
        pending = ctx.call("update", null);
        throw new Error("offline");
      },
    }),
    hook("b", {
      async after(_input, _value, ctx) {
        resume.resolve();
        await pending;
        ctx.set("observed", "yes");
      },
    }),
  ]);
  const result = await host.execute("owner", operation, null, {}, signal);
  assert.deepEqual(result.changes, { "b:observed": "yes" });
});

test("cancellation during an asynchronous guard stops execution", async () => {
  const controller = new AbortController();
  const host = new ModuleHost();
  await host.start([
    owner(echo),
    hook("policy", {
      async guard(_input, ctx) {
        assert.equal(ctx.signal, controller.signal);
        controller.abort();
        return true;
      },
    }),
  ]);
  await assert.rejects(host.execute("owner", operation, null, {}, controller.signal), { name: "AbortError" });
});

test("invalid service and operation exports cannot register as available capabilities", async () => {
  await assert.rejects(new ModuleHost().start([{ id: "lookup", feature: { services: { search: null } } }]), /search/);
  await assert.rejects(new ModuleHost().start([owner({ validate() {} })]), /workspace.title.set/);
});

test("startup reports the setup error even if cleanup also fails", async () => {
  const broken = {
    setup() {
      throw new Error("setup failed");
    },
    dispose() {
      throw new Error("cleanup failed");
    },
  };
  await assert.rejects(new ModuleHost().start([{ id: "broken", feature: broken }]), /setup failed/);
});

test("duplicate plugin IDs, operations and services are rejected", async () => {
  await assert.rejects(new ModuleHost().start([owner(echo), owner(echo)]), /owner/);
  await assert.rejects(new ModuleHost().start([owner(echo), { ...owner(echo), id: "other" }]), /workspace.title.set/);
  const feature = { services: { search: () => null } };
  await assert.rejects(
    new ModuleHost().start([
      { id: "one", feature },
      { id: "two", feature },
    ]),
    /search/,
  );
});

test("setup failure unwinds resources, and closing an active host releases each feature once", async () => {
  const host = new ModuleHost();
  const steps = [];
  const a = { id: "a", feature: { setup: () => steps.push("setup"), dispose: () => steps.push("dispose") } };
  await assert.rejects(
    host.start([
      a,
      {
        id: "b",
        feature: {
          setup() {
            throw new Error("broken");
          },
        },
      },
    ]),
    /broken/,
  );
  assert.deepEqual(steps, ["setup", "dispose"]);
  const next = new ModuleHost();
  await next.start([a, owner(echo)]);
  await next.close();
  await next.close();
  assert.deepEqual(steps, ["setup", "dispose", "setup", "dispose"]);
  await assert.rejects(next.execute("owner", operation, null, {}, signal));
});
