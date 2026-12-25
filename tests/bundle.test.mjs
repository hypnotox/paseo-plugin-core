import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { bundleHooks } from "paseo-plugin-core/bundle";

test("the bundle check detects a stale command without overwriting it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hook-bundle-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = pathToFileURL(`${dir}/`);
  const hooks = [{ entry: "hook.ts", output: "dist/command.mjs", command: true }];
  writeFileSync(join(dir, "hook.ts"), "export const version = 1;");
  await bundleHooks(build, root, hooks, "write");
  const file = join(dir, "dist/command.mjs");
  const generated = readFileSync(file, "utf8");
  assert.ok(generated.startsWith("#!/usr/bin/env node\n"));
  await bundleHooks(build, root, hooks, "check");
  writeFileSync(join(dir, "hook.ts"), "export const version = 2;");
  await assert.rejects(bundleHooks(build, root, hooks, "check"), /dist\/command.mjs is stale/);
  assert.equal(readFileSync(file, "utf8"), generated);
});
