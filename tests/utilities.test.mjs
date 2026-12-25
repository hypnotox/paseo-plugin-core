import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { errorMessage, isRecord, subscription } from "paseo-plugin-core";
import { insertedContext } from "paseo-plugin-core/context";
import { writeAtomically, writeJsonSync } from "paseo-plugin-core/harness";
import { appendSessionTools } from "paseo-plugin-core/sdk";

test("session contributions preserve existing tools, instructions, launch settings and message bodies", () => {
  const request = Object.freeze({ tools: Object.freeze(["old"]), appendSystemPrompt: Object.freeze(["first"]), env: { KEY: "ok" } });
  assert.deepEqual(appendSessionTools(request, ["new"], ["second"]), {
    tools: ["old", "new"],
    appendSystemPrompt: ["first", "second"],
    env: request.env,
  });
  assert.deepEqual(appendSessionTools({ tools: [] }, [], ["only"]).appendSystemPrompt, ["only"]);
  assert.equal(
    insertedContext("paseo-continuity/handoff", "  <task>\nend"),
    '<inserted-context source="paseo-continuity/handoff">\n  <task>\nend\n</inserted-context>',
  );
});

test("unknown values at JSON and error boundaries", () => {
  assert.equal(isRecord({}), true);
  for (const value of [[], null, false, 1, ""]) assert.equal(isRecord(value), false);
  assert.equal(errorMessage(new Error("broken")), "broken");
  assert.equal(errorMessage("details"), "details");
});

test("an aborted subscription skips setup or releases synchronously and exactly once", async () => {
  const controller = new AbortController();
  let stops = 0;
  let fail;
  const done = subscription(controller.signal, (reject) => {
    fail = reject;
    return () => stops++;
  });
  assert.equal(stops, 0);
  controller.abort();
  assert.equal(stops, 1);
  fail(new Error("late"));
  await done;
  await subscription(controller.signal, () => assert.fail("already aborted"));
  assert.equal(stops, 1);
});

test("abort or failure during setup still releases once", async () => {
  for (const outcome of ["abort", "fail"]) {
    const controller = new AbortController();
    let stops = 0;
    const done = subscription(controller.signal, (fail) => {
      if (outcome === "abort") controller.abort();
      else fail(new Error("bad snapshot"));
      return () => stops++;
    });
    if (outcome === "abort") await done;
    else await assert.rejects(done, /bad snapshot/);
    controller.abort();
    assert.equal(stops, 1);
  }
});

test("hook stdin parses JSON and ignores malformed payloads", () => {
  const read = (input) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import { readStdin } from "paseo-plugin-core/harness"; console.log(JSON.stringify(await readStdin()))',
      ],
      { input, encoding: "utf8" },
    ).trim();
  assert.equal(read('{"name":"ä"}'), '{"name":"ä"}');
  assert.equal(read('{"name":'), "undefined");
});

test("synchronous registry and asynchronous state writes publish complete files", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-state-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "nested", "state.json");
  writeJsonSync(file, { first: true });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { first: true });
  await Promise.all(["a", "b"].map((id) => writeAtomically(file, JSON.stringify({ id }))));
  assert.ok(["a", "b"].includes(JSON.parse(readFileSync(file, "utf8")).id));
  assert.deepEqual(readdirSync(join(dir, "nested")), ["state.json"]);
});

test("cleanup errors reject the subscription instead of leaving it pending", async () => {
  const controller = new AbortController();
  const done = subscription(controller.signal, () => () => {
    throw new Error("cleanup failed");
  });
  controller.abort();
  await assert.rejects(done, /cleanup failed/);
});
