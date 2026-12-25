import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("the JavaScript and declarations shipped to Git consumers match the TypeScript source", (t) => {
  const output = mkdtempSync(join(tmpdir(), "paseo-plugin-core-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
  execFileSync(process.execPath, [tsc, "--outDir", output], { stdio: "inherit" });

  const files = (root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
      .sort();
  const expected = files(output);
  assert.deepEqual(files("dist"), expected, "Check the files in dist/ and run npm run build");
  for (const file of expected) {
    assert.equal(readFileSync(join("dist", file), "utf8"), readFileSync(join(output, file), "utf8"), `Run npm run build to update ${file}`);
  }
});

test("Paseo shared entry points keep server modules out of JavaScript and type declarations", async () => {
  const { build } = await import("esbuild");
  for (const module of [
    "paseo-plugin-core",
    "paseo-plugin-core/context",
    ...["awf", "better-projects", "continuity", "workspace-titles"].map((name) => `paseo-plugin-core/contracts/${name}`),
  ]) {
    const file = fileURLToPath(import.meta.resolve(module));
    // Paseo also checks type-only imports when it follows shared code.
    for (const entry of [file, file.replace(/\.js$/, ".d.ts")]) {
      assert.doesNotMatch(readFileSync(entry, "utf8"), /["'](?:node:|@getpaseo\/plugin\/server)/);
    }
    await build({ entryPoints: [file], platform: "browser", bundle: true, write: false });
  }
});
