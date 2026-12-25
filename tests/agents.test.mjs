import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentFeed, parentOf } from "paseo-plugin-core/agents";

const page = (ids, nextCursor = null) => ({
  entries: ids.map((id) => ({ agent: { id } })),
  pageInfo: { hasMore: nextCursor !== null, nextCursor },
});

test("reads Paseo's parent label, treating missing or empty ids as detached", () => {
  assert.equal(parentOf({ labels: { "paseo.parent-agent-id": "parent" } }), "parent");
  for (const labels of [null, {}, { "paseo.parent-agent-id": "" }, { "paseo.parent-agent-id": 1 }]) {
    assert.equal(parentOf({ labels }), null);
  }
});

test("early live events take precedence across pages and a stopped feed releases both subscriptions", async () => {
  const events = [];
  let update;
  let released = 0;
  const agents = {
    subscribe(callback) {
      update = callback;
      return () => {
        update = undefined;
      };
    },
    async list(options) {
      assert.equal(options.includeBackground, true);
      if (options.subscribe) {
        update({ kind: "remove", agentId: "gone" });
        return {
          ...page(["gone", "a"], "more"),
          subscription: {
            async release() {
              released++;
            },
          },
        };
      }
      assert.equal(options.page.cursor, "more");
      update({ kind: "upsert", agent: { id: "b", title: "fresh" } });
      return page(["a", "b", "c"]);
    },
  };
  const feed = new AgentFeed([(event) => events.push(event)]);
  await feed.start({ agents });
  feed.stop();
  assert.equal(update, undefined);
  assert.equal(released, 1);
  assert.deepEqual(events, [
    { kind: "remove", agentId: "gone" },
    { kind: "upsert", agent: { id: "a" } },
    { kind: "upsert", agent: { id: "b", title: "fresh" } },
    { kind: "upsert", agent: { id: "c" } },
  ]);
});

test("a reconnect replaces unfinished pages without publishing a stale directory", async () => {
  const snapshots = [];
  const current = new Set();
  const requested = Promise.withResolvers();
  const second = Promise.withResolvers();
  let observer;
  const agents = {
    async list(options) {
      if (!options.subscribe) {
        requested.resolve();
        return second.promise;
      }
      const first = page(["old"], "old-tail");
      return {
        ...first,
        subscription: {
          subscribe(next) {
            observer = next;
            next.snapshot(first);
            return () => {};
          },
          async release() {},
        },
      };
    },
  };
  const feed = new AgentFeed([(event) => current.add(event.agent.id)], {
    reset: () => current.clear(),
    publish: () => snapshots.push([...current]),
    report: assert.fail,
    maxExtraPages: 50,
  });
  const start = feed.start({ agents });
  await requested.promise;
  observer.snapshot(page(["fresh"]));
  second.resolve(page(["stale"]));
  await start;
  assert.deepEqual(snapshots, [["fresh"]]);
  feed.stop();
});

test("archive hooks supersede stale pages and a snapshot consumer publishes partial results on a paging error", async () => {
  const failure = new Error("failed page");
  const events = [];
  const feed = new AgentFeed([(event) => events.push(event.agent.id)], {
    reset: () => events.push("reset"),
    publish: () => events.push("publish"),
    report: (error) => events.push(error),
    maxExtraPages: 50,
  });
  const agents = {
    async list(options) {
      if (options.subscribe) return page(["first"], "second");
      if (options.page.cursor === "second") {
        feed.invalidate("archived");
        return page(["archived", "live"], "third");
      }
      throw failure;
    },
  };
  await feed.start({ agents });
  assert.deepEqual(events, ["reset", "first", "live", failure, "publish"]);
  feed.stop();
});

test("the next start replaces a list subscription lost to a reconnect error", async () => {
  let observer;
  let listed = 0;
  let released = 0;
  const reports = [];
  const agents = {
    async list() {
      listed++;
      return {
        ...page([]),
        subscription: {
          subscribe(next) {
            observer = next;
            return () => {
              observer = undefined;
            };
          },
          async release() {
            released++;
          },
        },
      };
    },
  };
  const feed = new AgentFeed([], { reset() {}, publish() {}, maxExtraPages: 1, report: (error) => reports.push(error) });
  await feed.start({ agents });
  const failure = new Error("reconnect failed");
  observer.error(failure);
  await feed.start({ agents });
  assert.equal(listed, 2);
  assert.deepEqual(reports, [failure]);
  feed.stop();
  assert.equal(released, 2);
});
