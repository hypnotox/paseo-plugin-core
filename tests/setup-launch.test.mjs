import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { providerCommand } from "paseo-plugin-core/launch";

test("one-time setup preserves unrelated settings, refuses custom commands as a batch, and reverses only its own changes", {
  skip: process.platform !== "linux",
}, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "launcher config "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "config.json");
  const original = {
    pluginsEnabled: true,
    agents: { providers: { codex: { enabled: true }, antigravity: { enabled: false }, other: { command: ["other"] } } },
  };
  const read = () => readFileSync(file, "utf8");
  function run(action, ...providers) {
    return spawnSync(process.execPath, ["dist/setup-launch.js", action, ...providers, "--home", dir], { encoding: "utf8" });
  }
  writeFileSync(file, JSON.stringify(original));
  const result = run("install", "codex", "antigravity");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /reload/);
  const installed = read();
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const expected = structuredClone(original);
  for (const name of ["codex", "antigravity"]) expected.agents.providers[name].command = providerCommand(name);
  assert.deepEqual(JSON.parse(installed), expected);
  assert.equal(run("install", "codex").status, 0);
  assert.equal(read(), installed);
  assert.equal(run("remove", "codex", "antigravity").status, 0);
  assert.deepEqual(JSON.parse(read()), original);
  const custom = structuredClone(original);
  custom.agents.providers.antigravity.command = ["custom", "secret"];
  const before = JSON.stringify(custom);
  writeFileSync(file, before);
  for (const action of ["install", "remove"]) {
    const fail = run(action, "codex", "antigravity");
    assert.notEqual(fail.status, 0);
    assert.match(fail.stderr, /antigravity/);
    assert.doesNotMatch(fail.stderr, /secret/);
    assert.equal(read(), before);
  }
  assert.notEqual(run("install", "unknown").status, 0);
  assert.equal(read(), before);
  writeFileSync(file, "{}");
  assert.equal(run("install", "codex").status, 0);
  assert.deepEqual(JSON.parse(read()).agents.providers.codex.command, providerCommand("codex"));
});
