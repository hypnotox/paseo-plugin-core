import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { providerCommand, usesProviderCommand, withLaunch } from "paseo-plugin-core/launch";

test("the entire persisted command identifies the protocol and provider", () => {
  const installed = JSON.parse(readFileSync(new URL("./fixtures/launch-v1.json", import.meta.url), "utf8"));
  for (const provider of ["codex", "antigravity"]) {
    const cmd = providerCommand(provider);
    assert.ok(usesProviderCommand(provider, installed[provider]));
    assert.ok(usesProviderCommand(provider, cmd));
    assert.equal(usesProviderCommand(provider, undefined), false);
    assert.equal(usesProviderCommand(provider, ["node", "custom.js"]), false);
    assert.throws(() => usesProviderCommand(provider, [...cmd, "--bad"]), /launcher/);
    assert.throws(() => usesProviderCommand(provider, providerCommand(provider === "codex" ? "antigravity" : "codex")), /launcher/);
  }
});

test("launch contributions compose in either order, are consumed once, and leave probes alone", {
  skip: process.platform !== "linux",
}, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "provider launch "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const binary of ["codex", "agy"]) {
    const path = join(dir, binary);
    writeFileSync(
      path,
      `#!/bin/sh
env | grep 'PASEO_CORE_LAUNCH' && exit 99
printf '%s\\n' "$OUTER" "$INNER" "$REMOVE" "$@"
cat
exit 17`,
    );
    chmodSync(path, 0o755);
  }
  const base = { PATH: dir + ":" + process.env.PATH, REMOVE: "yes" };
  const a = (env) =>
    withLaunch(env, "example-a", {
      prefix: ["/bin/sh", "-c", 'export INNER="$OUTER/inner"; exec "$@"', "inner"],
      args: ["a' $*"],
      unset: ["REMOVE"],
    });
  const b = (env) => withLaunch(env, "example-b", { prefix: ["/usr/bin/env", "OUTER=outer"], order: -100 });
  function launch(provider, env, extra) {
    const [bin, ...args] = providerCommand(provider);
    const child = spawnSync(bin, [...args, ...extra], { env, encoding: "utf8", input: "stdin", timeout: 5000 });
    assert.equal(child.status, 17, child.stderr);
    assert.equal(child.stderr, "");
    return child.stdout;
  }
  for (const env of [a(b(base)), b(a(base)), a(a(b(base)))]) {
    assert.equal(launch("antigravity", env, []), "outer\nouter/inner\n\na' $*\nacp\nstdin");
    assert.equal(launch("codex", env, ["app-server"]), "outer\nouter/inner\n\na' $*\napp-server\nstdin");
    assert.equal(launch("codex", withLaunch(env, "example-a"), ["--version"]), "outer\n\nyes\n--version\nstdin");
    assert.deepEqual(withLaunch(withLaunch(env, "example-a"), "example-b"), base);
  }
  assert.equal(launch("codex", base, ["--version"]), "\n\nyes\n--version\nstdin");
});
