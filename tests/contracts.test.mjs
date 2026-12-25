import assert from "node:assert/strict";
import { test } from "node:test";
import { AWF, awfVersionsDirectory, isAwfProjectVersions } from "paseo-plugin-core/contracts/awf";
import { PLAN_WORKSPACE_PREFIX, readTopicInput, readTree } from "paseo-plugin-core/contracts/better-projects";
import { SET_WORKSPACE_TITLE } from "paseo-plugin-core/contracts/workspace-titles";
import { invokeOperation } from "paseo-plugin-core/runtime";

test("the typed adapter validates both sides of the JSON boundary and forwards cancellation", async () => {
  const signal = new AbortController().signal;
  const input = { topic: "Topic", prefix: null };
  const adapter = {
    invoke: async (...args) => {
      assert.deepEqual(args, [{}, "workspace.title.set", input, signal]);
      return "Topic";
    },
  };
  assert.equal(await invokeOperation(adapter, {}, SET_WORKSPACE_TITLE, input, signal), "Topic");
  await assert.rejects(invokeOperation(adapter, {}, SET_WORKSPACE_TITLE, { topic: 2 }, signal), /input/);
  await assert.rejects(invokeOperation(adapter, {}, PLAN_WORKSPACE_PREFIX, input), /input/);
  await assert.rejects(
    invokeOperation({ invoke: async () => ({ nextTitle: 42 }) }, {}, PLAN_WORKSPACE_PREFIX, { title: null, prefix: null, key: "P" }),
    /result/,
  );
  assert.equal(readTopicInput("P - P - Topic", "P"), "P - Topic");
  assert.equal(readTopicInput("P -", "P"), null);
  assert.equal(readTopicInput("  Clean   title ", null), "Clean title");
});

test("AWF contracts distinguish missing data from malformed responses", () => {
  const counts = { version: "1.2.3", efforts: 1, topics: null, worktrees: 0, pending: 4 };
  assert.ok(AWF.counts.isResult(counts));
  assert.ok(AWF.counts.isInput(null));
  assert.ok(!AWF.counts.isResult({ ...counts, pending: -1 }));
  assert.ok(!AWF.version.isResult(""));
  assert.ok(!AWF.update.isInput({ version: "1", tag: null }));
  assert.ok(isAwfProjectVersions([{ projectId: "abc", version: null }]));
  assert.ok(!isAwfProjectVersions([{ projectId: "abc", version: 42 }]));
});

test("client copies share loader snapshots, including late installs and replacement", async () => {
  const directory = awfVersionsDirectory();
  const { awfVersionsDirectory: otherCopy } = await import(`${import.meta.resolve("paseo-plugin-core/contracts/awf")}?client`);
  const before = directory.read();
  let changes = 0;
  const stop = directory.subscribe(() => changes++);
  const close = otherCopy().register("first", async () => []);
  const load = async () => [{ projectId: "a", version: "0.70.0" }];
  const replace = otherCopy().register("first", load);
  const second = directory.register("second", load);
  close();
  assert.equal(before.size, 0);
  assert.equal(directory.read().get("first"), load);
  assert.equal(changes, 3);
  replace();
  assert.equal(directory.read().size, 1);
  stop();
  second();
  assert.equal(changes, 4);
  assert.equal(directory.read().size, 0);
});

test("project tree reader exposes only the public fields of available hosts", () => {
  const org = { folders: { f: {} }, projects: { p: { parent: "f:f", key: "P", hidden: true } } };
  const hosts = new Map([["h", { org, unavailable: false }]]);
  assert.deepEqual(readTree(hosts, "h"), { folders: { f: {} }, projects: { p: { parent: "f:f", key: "P" } } });
  assert.equal(readTree(hosts, "other"), null);
  hosts.set("h", { org, unavailable: true });
  assert.equal(readTree(hosts, "h"), null);
  hosts.set("h", { org: { ...org, folders: { bad: { parent: 1 } } }, unavailable: false });
  assert.equal(readTree(hosts, "h"), null);
});
