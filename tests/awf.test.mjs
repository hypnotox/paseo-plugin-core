import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAwfVersion } from "paseo-plugin-core/awf";

test("reads only the selected project's AWF renderer record without executing its launcher", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "awf-projects-"));
  t.after(() => rm(parent, { recursive: true }));
  const repo = join(parent, "repo");
  const metadata = join(repo, ".awf");
  await mkdir(metadata, { recursive: true });
  await mkdir(join(repo, "src"));
  assert.equal(await readAwfVersion(repo), null);
  await writeFile(join(metadata, "VERSION"), "0.70.0\n");
  assert.equal(await readAwfVersion(repo), "0.70.0");
  assert.equal(await readAwfVersion(parent), null);
  assert.equal(await readAwfVersion(join(repo, "src")), null);
  await writeFile(join(metadata, "VERSION"), "0.71.0\n");
  assert.equal(await readAwfVersion(repo), "0.71.0");
  await writeFile(join(metadata, "VERSION"), "unrelated text\n");
  await assert.rejects(readAwfVersion(repo), /VERSION/);
  await writeFile(join(metadata, "VERSION"), "0.71.0\n");
  await symlink(metadata, join(parent, ".awf"), "dir");
  await assert.rejects(readAwfVersion(parent), /\.awf/);
});
