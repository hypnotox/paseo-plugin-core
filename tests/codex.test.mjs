import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hookCommand, planInstallation, planRemoval } from "paseo-plugin-core/codex";

const continuity = { id: "paseo-continuity", events: ["PostToolUse", "Stop"] };
const peers = { id: "paseo-peers", events: ["PostToolUse", "UserPromptSubmit"] };

test("reinstalling one hook while another stays active preserves all existing empty groups", () => {
  const spec = { events: ["PostToolUse"], runsScript: (command, script) => command === hookCommand(script) };
  const original = { hooks: { PostToolUse: [{ hooks: [] }] } };
  const first = planInstallation(original, "/one", spec);
  const both = planInstallation(first.document, "/two", spec);
  const second = planRemoval(both.document, "/one", spec);
  const again = planInstallation(second.document, "/one", spec);
  assert.equal(again.actions[0].group, 3);
  assert.deepEqual(planRemoval(again.document, "/one", spec).document, second.document);
  assert.deepEqual(planRemoval(second.document, "/two", spec).document, { hooks: { PostToolUse: [{ hooks: [] }, { hooks: [] }] } });
});

test("malformed hook containers cannot be replaced with a fresh installation", () => {
  for (const hooks of [null, [], { Stop: {} }]) {
    const spec = { ...continuity, runsScript: () => false };
    assert.throws(() => planInstallation({ hooks }, "/script", spec), /hooks/);
    assert.throws(() => planRemoval({ hooks }, "/script", spec), /hooks/);
  }
});

// Supply Codex's positional keys and record exactly which trust entries the installers change.
const server = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const home = process.env.CODEX_HOME;
const file = path.join(home, "hooks.json");
const state = path.join(home, "trust.json");
const trust = JSON.parse(fs.readFileSync(state, "utf8"));
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  let result = {};
  if (method === "hooks/list") {
    const doc = JSON.parse(fs.readFileSync(file, "utf8"));
    const hooks = [];
    for (const [event, groups] of Object.entries(doc.hooks)) {
      const snake = event.replace(/[A-Z]/g, c => "_" + c.toLowerCase()).slice(1);
      groups.forEach((g, i) => g.hooks.forEach((h, j) => {
        const key = [file, snake, i, j].join(":");
        const currentHash = JSON.stringify(h);
        const trustStatus = trust[key]?.trusted_hash === currentHash ? "trusted" : "untrusted";
        hooks.push({ source: "user", key, command: h.command, currentHash, trustStatus });
      }));
    }
    result = { data: [{ hooks }] };
  } else if (method === "config/batchWrite") {
    Object.assign(trust, params.edits[0].value);
  } else if (method === "config/value/write") {
    delete trust[JSON.parse(params.keyPath.slice("hooks.state.".length))];
  }
  fs.writeFileSync(state, JSON.stringify(trust));
  console.log(JSON.stringify({ id, result }));
});
`;

for (const [first, second] of [
  [continuity, peers],
  [peers, continuity],
]) {
  test(`updating and removing ${first.id} leaves ${second.id} trusted at its original positions`, (t) => {
    const home = mkdtempSync(join(tmpdir(), "paseo-codex-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const hooks = join(home, "hooks.json");
    const state = join(home, "trust.json");
    const bundle = join(home, "codex-hook.mjs");
    const read = (file) => JSON.parse(readFileSync(file, "utf8"));
    const run = (spec, remove = false) => {
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
        import { hookCommand, runCodexInstaller } from "paseo-plugin-core/codex";
        await runCodexInstaller({
          ...${JSON.stringify(spec)}, bundle: ${JSON.stringify(bundle)}, description: "Test hook",
          runsScript: (command, script) => command === hookCommand(script)
        }, ${JSON.stringify(remove ? ["--yes", "--remove"] : ["--yes"])});
      `,
        ],
        { env: { HOME: home, CODEX_HOME: home, PATH: `${home}:${process.env.PATH}` } },
      );
    };
    writeFileSync(join(home, "codex"), server, { mode: 0o755 });
    writeFileSync(bundle, "// bundle");
    symlinkSync("real-hooks.json", hooks);
    writeFileSync(state, "{}");
    run(first);
    run(second);
    const saved = read(state);
    const secondKey = `${hooks}:post_tool_use:1:0`;
    const secondCommand = hookCommand(join(home, "hooks", `${second.id}.mjs`));
    assert.equal(JSON.parse(saved[secondKey].trusted_hash).command, secondCommand);
    assert.equal(Object.keys(saved).length, 4);

    const document = read(hooks);
    document.hooks.PostToolUse[0].hooks[0].timeout = 5;
    // Another event running the same command belongs to neither installer.
    document.hooks.PreToolUse = [document.hooks.PostToolUse[0]];
    const foreign = `${hooks}:pre_tool_use:0:0`;
    writeFileSync(hooks, JSON.stringify(document));
    run(first);
    assert.equal(read(hooks).hooks.PostToolUse[0].hooks[0].timeout, 10);
    assert.deepEqual(read(state), saved);
    writeFileSync(state, JSON.stringify({ ...saved, [foreign]: { trusted_hash: "foreign" } }));
    run(first, true);
    assert.ok(lstatSync(hooks).isSymbolicLink());
    assert.deepEqual(read(hooks).hooks.PostToolUse[0].hooks, []);
    assert.equal(read(hooks).hooks.PostToolUse[1].hooks[0].command, secondCommand);
    assert.deepEqual(read(hooks).hooks.PreToolUse, document.hooks.PreToolUse);
    const remaining = read(state);
    assert.deepEqual(remaining[secondKey], saved[secondKey]);
    assert.deepEqual(remaining[foreign], { trusted_hash: "foreign" });
    assert.equal(Object.keys(remaining).length, 3);
    run(second, true);
    assert.deepEqual(read(state), { [foreign]: { trusted_hash: "foreign" } });
  });
}
