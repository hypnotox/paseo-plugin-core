import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeWorkspaceText,
  planWorkspacePrefixSync,
  planWorkspaceTopicWrite,
  prefixWorkspaceTitle,
  readWorkspaceTopic,
  stripWorkspacePrefix,
  WORKSPACE_PREFIX_KEY,
  workspacePrefixOf,
} from "paseo-plugin-core";
import { applyWorkspacePrefixPlan, syncWorkspacePrefix, WorkspaceFeed, writeWorkspaceTopic } from "paseo-plugin-core/workspaces";

test("apply a worker's prefix plan in title-before-metadata order", async () => {
  const writes = [];
  await applyWorkspacePrefixPlan(
    { setTitle: async (title) => writes.push(title), setMetadata: async (metadata) => writes.push(metadata) },
    { nextTitle: "Project", nextMetadata: null },
  );
  assert.deepEqual(writes, ["Project", { [WORKSPACE_PREFIX_KEY]: null }]);
});

const page = (items, nextCursor = null) => ({
  entries: items,
  pageInfo: { hasMore: nextCursor !== null, nextCursor },
});

test("normalizes workspace text and reads valid prefix metadata", () => {
  assert.equal(normalizeWorkspaceText("  PBP   Core \n "), "PBP Core");
  assert.equal(normalizeWorkspaceText("   "), null);
  assert.equal(normalizeWorkspaceText(null), null);
  assert.equal(normalizeWorkspaceText(undefined), null);

  assert.equal(workspacePrefixOf({ metadata: { [WORKSPACE_PREFIX_KEY]: " PBP " } }), "PBP");
  assert.equal(workspacePrefixOf({ metadata: { [WORKSPACE_PREFIX_KEY]: "MY  KEY" } }), "MY KEY");
  for (const metadata of [
    undefined,
    null,
    {},
    { [WORKSPACE_PREFIX_KEY]: "" },
    { [WORKSPACE_PREFIX_KEY]: "   " },
    { [WORKSPACE_PREFIX_KEY]: 42 },
  ]) {
    assert.equal(workspacePrefixOf({ metadata }), null);
  }
});

test("strips at most one exact-case prefix and catches bare separators", () => {
  assert.deepEqual(stripWorkspacePrefix("PBP - Fix auth", "PBP"), { topic: "Fix auth", stripped: true });
  assert.deepEqual(stripWorkspacePrefix("PBP - PBP - Fix auth", "PBP"), { topic: "PBP - Fix auth", stripped: true });
  assert.deepEqual(stripWorkspacePrefix("  PBP  -  Fix   auth  ", " PBP "), { topic: "Fix auth", stripped: true });
  assert.deepEqual(stripWorkspacePrefix("MY  KEY - Fix auth", "MY  KEY"), { topic: "Fix auth", stripped: true });
  assert.deepEqual(stripWorkspacePrefix("PBP - ", "PBP"), { topic: null, stripped: true });
  assert.deepEqual(stripWorkspacePrefix("PBP -", "PBP"), { topic: null, stripped: true });
  assert.deepEqual(stripWorkspacePrefix("PBP -   ", "PBP"), { topic: null, stripped: true });
  assert.deepEqual(stripWorkspacePrefix("PBP", "PBP"), { topic: "PBP", stripped: false });
  assert.deepEqual(stripWorkspacePrefix("PBP2 - Fix auth", "PBP"), { topic: "PBP2 - Fix auth", stripped: false });
  assert.deepEqual(stripWorkspacePrefix("pbp - Fix auth", "PBP"), { topic: "pbp - Fix auth", stripped: false });
  assert.deepEqual(stripWorkspacePrefix("Fix auth", "PBP"), { topic: "Fix auth", stripped: false });
});

test("prefixWorkspaceTitle applies a normalized prefix idempotently", () => {
  assert.equal(prefixWorkspaceTitle("Fix auth", "PBP"), "PBP - Fix auth");
  assert.equal(prefixWorkspaceTitle("PBP - Fix auth", "PBP"), "PBP - Fix auth");
  assert.equal(prefixWorkspaceTitle("  Fix   auth ", " PBP "), "PBP - Fix auth");
  assert.equal(prefixWorkspaceTitle("Fix auth", "   "), "Fix auth");
});

test("readWorkspaceTopic exposes clean topics and drops inactive prefixes after uninstall", () => {
  assert.deepEqual(readWorkspaceTopic({ title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }), {
    rawTitle: "PBP - Fix auth",
    storedPrefix: "PBP",
    activePrefix: "PBP",
    topic: "Fix auth",
  });

  // Untitled workspace tagged with project key keeps activePrefix so first set_titles writes prefixed title.
  assert.deepEqual(readWorkspaceTopic({ title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }), {
    rawTitle: null,
    storedPrefix: "PBP",
    activePrefix: "PBP",
    topic: null,
  });

  // After Better Projects is uninstalled and user manually removes the prefix in Paseo, it is no longer active.
  assert.deepEqual(readWorkspaceTopic({ title: "Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }), {
    rawTitle: "Fix auth",
    storedPrefix: "PBP",
    activePrefix: null,
    topic: "Fix auth",
  });

  // Degenerate bare separator never produces an empty topic.
  assert.deepEqual(readWorkspaceTopic({ title: "PBP - ", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }), {
    rawTitle: "PBP -",
    storedPrefix: "PBP",
    activePrefix: null,
    topic: "PBP -",
  });
});

test("planWorkspacePrefixSync handles untitled, adoption, key change, clear, and degenerate titles", () => {
  // Untitled: never sets title, only syncs metadata.
  assert.deepEqual(planWorkspacePrefixSync({ title: null, metadata: {} }, "PBP"), { nextMetadata: "PBP" });
  assert.deepEqual(planWorkspacePrefixSync({ title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "PBP"), {});
  assert.deepEqual(planWorkspacePrefixSync({ title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, null), { nextMetadata: null });
  assert.deepEqual(planWorkspacePrefixSync({ title: null, metadata: {} }, null), {});

  // First key applied to plain title, and adoption of already-prefixed title.
  assert.deepEqual(planWorkspacePrefixSync({ title: "Fix auth", metadata: {} }, "PBP"), {
    nextTitle: "PBP - Fix auth",
    nextMetadata: "PBP",
  });
  assert.deepEqual(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: {} }, "PBP"), {
    nextMetadata: "PBP",
  });

  // Key changed OLD -> NEW strips OLD once and applies NEW.
  assert.deepEqual(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "BP"), {
    nextTitle: "BP - Fix auth",
    nextMetadata: "BP",
  });

  // Key cleared removes OLD prefix and clears metadata.
  assert.deepEqual(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, ""), {
    nextTitle: "Fix auth",
    nextMetadata: null,
  });

  // Degenerate title matching bare separator is neither doubled nor stripped to empty.
  assert.deepEqual(planWorkspacePrefixSync({ title: "PBP - ", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "PBP"), {});
  assert.deepEqual(planWorkspacePrefixSync({ title: "PBP - ", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, null), {
    nextMetadata: null,
  });
});

test("syncWorkspacePrefix writes title before metadata and self-heals after a mid-flight failure", async () => {
  const calls = [];
  const state = { title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } };
  let failMetadata = true;
  const handle = {
    async setTitle(title) {
      calls.push(["title", title]);
      state.title = title;
    },
    async setMetadata(patch) {
      calls.push(["meta", patch]);
      if (failMetadata) {
        failMetadata = false;
        throw new Error("metadata write failed");
      }
      state.metadata = { ...state.metadata, ...patch };
    },
  };

  await assert.rejects(() => syncWorkspacePrefix(handle, state, "BP"), /metadata write failed/);
  assert.deepEqual(calls, [
    ["title", "BP - Fix auth"],
    ["meta", { [WORKSPACE_PREFIX_KEY]: "BP" }],
  ]);
  // Retry sees title already updated to "BP - Fix auth", does not double-prefix, and finishes metadata.
  calls.length = 0;
  const plan = await syncWorkspacePrefix(handle, state, "BP");
  assert.deepEqual(plan, { nextMetadata: "BP" });
  assert.deepEqual(calls, [["meta", { [WORKSPACE_PREFIX_KEY]: "BP" }]]);
  assert.equal(state.title, "BP - Fix auth");
});

test("writeWorkspaceTopic writes one-shot prefixed titles, strips duplicates, and rejects empty topics", async () => {
  const written = [];
  const handle = {
    async setTitle(title) {
      written.push(title);
    },
  };
  const prefixedWs = { title: "PBP - Old", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } };

  assert.deepEqual(await writeWorkspaceTopic(handle, prefixedWs, "Fix auth"), {
    topic: "Fix auth",
    savedTitle: "PBP - Fix auth",
    prefix: "PBP",
  });
  assert.deepEqual(await writeWorkspaceTopic(handle, prefixedWs, "PBP - Fix auth"), {
    topic: "Fix auth",
    savedTitle: "PBP - Fix auth",
    prefix: "PBP",
  });
  // Round-trip holds even when the topic itself starts with `<KEY> - ` or `<KEY> -`.
  const nested = await writeWorkspaceTopic(handle, prefixedWs, "PBP - PBP - Fix auth");
  assert.deepEqual(nested, {
    topic: "PBP - Fix auth",
    savedTitle: "PBP - PBP - Fix auth",
    prefix: "PBP",
  });
  assert.equal(readWorkspaceTopic({ title: nested.savedTitle, metadata: prefixedWs.metadata }).topic, "PBP - Fix auth");

  const bareTopic = planWorkspaceTopicWrite(prefixedWs, "PBP - PBP -");
  assert.deepEqual(bareTopic, {
    topic: "PBP -",
    savedTitle: "PBP - PBP -",
    prefix: "PBP",
  });
  assert.equal(readWorkspaceTopic({ title: bareTopic.savedTitle, metadata: prefixedWs.metadata }).topic, "PBP -");

  assert.equal(await writeWorkspaceTopic(handle, prefixedWs, "PBP - "), null);
  assert.equal(await writeWorkspaceTopic(handle, prefixedWs, "   "), null);

  // Untitled tagged workspace still writes prefixed title on first topic set.
  assert.deepEqual(await writeWorkspaceTopic(handle, { title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "First"), {
    topic: "First",
    savedTitle: "PBP - First",
    prefix: "PBP",
  });

  // Post-uninstall workspace whose prefix was removed in Paseo writes plain topic.
  assert.deepEqual(await writeWorkspaceTopic(handle, { title: "Plain", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "Next"), {
    topic: "Next",
    savedTitle: "Next",
    prefix: null,
  });

  assert.deepEqual(written, ["PBP - Fix auth", "PBP - Fix auth", "PBP - PBP - Fix auth", "PBP - First", "Next"]);
});

test("WorkspaceFeed streams live updates, resyncs on reconnect, and recovers after subscription error", async () => {
  const snapshots = [];
  const current = new Map();
  const disconnects = [];
  const reports = [];
  let observer;
  let listed = 0;
  let released = 0;
  const requested = Promise.withResolvers();
  const secondPage = Promise.withResolvers();

  const workspaces = {
    async list(options) {
      if (!options?.subscribe) {
        assert.equal(options?.page?.cursor, "p2");
        requested.resolve();
        return secondPage.promise;
      }
      listed++;
      assert.equal(options.page.limit, 200);
      const first = listed === 1 ? page([{ id: "w1", title: "Old" }], "p2") : page([{ id: "w3", title: "Recovered" }]);
      return {
        ...first,
        subscription: {
          subscribe(next) {
            observer = next;
            next.snapshot(first);
            return () => {
              observer = undefined;
            };
          },
          async release() {
            released++;
            if (released === 1) throw new Error("async release failed");
          },
        },
      };
    },
  };

  const feed = new WorkspaceFeed(
    [
      (update) => {
        if (update.kind === "remove") current.delete(update.id);
        else current.set(update.workspace.id, update.workspace.title);
      },
    ],
    {
      reset: () => current.clear(),
      publish: () => snapshots.push(new Map(current)),
      disconnect: (error) => disconnects.push(error),
      report: (error) => reports.push(error),
    },
  );

  const start = feed.start({ workspaces });
  await requested.promise;
  // Reconnect snapshot supersedes unfinished second page.
  observer.snapshot(page([{ id: "w2", title: "Fresh" }]));
  secondPage.resolve(page([{ id: "stale", title: "Stale" }]));
  await start;
  assert.deepEqual(snapshots, [new Map([["w2", "Fresh"]])]);

  // Live workspace_update flows cleanly.
  observer.update({ type: "workspace_update", payload: { kind: "upsert", workspace: { id: "w2", title: "Updated" } } });
  assert.equal(current.get("w2"), "Updated");

  // Reconnect error fires disconnect (not report), tears down so next start() recovers,
  // and async release() error goes only to report (not disconnect).
  const failure = new Error("lost stream");
  observer.error(failure);
  assert.deepEqual(disconnects, [failure]);
  await feed.start({ workspaces });
  assert.equal(listed, 2);
  assert.equal(current.get("w3"), "Recovered");
  assert.equal(disconnects.length, 1);
  assert.equal(reports.length, 1);
  assert.match(reports[0].message, /async release failed/);

  feed.stop();
  assert.equal(released, 2);
});

test("WorkspaceFeed rejects start on synchronous or mid-paging stream errors and recovers on retry", async () => {
  const disconnects = [];
  let attempt = 0;
  let observer;
  const pageGate = Promise.withResolvers();

  const workspaces = {
    async list(options) {
      if (!options?.subscribe) return pageGate.promise;
      attempt++;
      const first = attempt === 2 ? page([{ id: "w1", title: "Page1" }], "p2") : page([{ id: "w2", title: "Healthy" }]);
      return {
        ...first,
        subscription: {
          subscribe(next) {
            observer = next;
            if (attempt === 1) {
              next.error(new Error("sync failure"));
            } else {
              next.snapshot(first);
            }
            return () => {
              observer = undefined;
            };
          },
          async release() {},
        },
      };
    },
  };

  const feed = new WorkspaceFeed([], { disconnect: (error) => disconnects.push(error) });
  // Attempt 1: synchronous error rejects start() cleanly.
  await assert.rejects(() => feed.start({ workspaces }), /sync failure/);
  // Attempt 2: mid-paging error rejects start() instead of resolving with a dead feed.
  const second = feed.start({ workspaces });
  await Promise.resolve();
  observer.error(new Error("mid-page failure"));
  pageGate.resolve(page([]));
  await assert.rejects(() => second, /mid-page failure/);
  // Attempt 3: recovers cleanly.
  await feed.start({ workspaces });
  assert.equal(attempt, 3);
  assert.equal(disconnects.length, 2);
  feed.stop();
});

test("WorkspaceFeed supports fallback subscribe mode with reset, preserving early live updates and archive invalidation", async () => {
  const current = new Map();
  const events = [];
  let listener;
  let released = 0;
  const workspaces = {
    subscribe(cb) {
      listener = cb;
      return () => {
        listener = undefined;
      };
    },
    async list(options) {
      if (options?.subscribe) {
        listener({ kind: "upsert", workspace: { id: "live", title: "Live" } });
        listener({ kind: "remove", id: "gone" });
        return {
          ...page([{ id: "gone" }, { id: "live", title: "Stale" }, { id: "a", title: "A" }], "next"),
          subscription: {
            async release() {
              released++;
            },
          },
        };
      }
      feed.invalidate("archived");
      return page([{ id: "archived" }, { id: "b", title: "B" }]);
    },
  };
  const feed = new WorkspaceFeed(
    [
      (event) => {
        events.push(event);
        if (event.kind === "remove") current.delete(event.id);
        else current.set(event.workspace.id, event.workspace.title);
      },
    ],
    { reset: () => current.clear() },
  );
  await feed.start({ workspaces });
  feed.stop();
  assert.equal(listener, undefined);
  assert.equal(released, 1);
  assert.deepEqual(
    [...current.entries()],
    [
      ["live", "Live"],
      ["a", "A"],
      ["b", "B"],
    ],
  );
  assert.deepEqual(events, [
    { kind: "upsert", workspace: { id: "live", title: "Live" } },
    { kind: "remove", id: "gone" },
    { kind: "upsert", workspace: { id: "a", title: "A" } },
    { kind: "upsert", workspace: { id: "b", title: "B" } },
  ]);
});
