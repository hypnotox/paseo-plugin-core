import { readFile, readlink, realpath, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { CodexAppServer, type ListedHook } from "./codex/app-server.js";
import {
  type HookAction,
  type HookEvent,
  type HookPosition,
  type HookSpec,
  hookCommand,
  planInstallation,
  planRemoval,
} from "./codex/hooks-file.js";
import { writeAtomically } from "./harness.js";
import { errorMessage, isRecord } from "./index.js";

export { CodexAppServer, type ListedHook } from "./codex/app-server.js";
export {
  type HookAction,
  type HookEvent,
  type HookPosition,
  type HookSpec,
  hookCommand,
  planInstallation,
  planRemoval,
} from "./codex/hooks-file.js";

/** A user-level hook shipped beside an installer entry point. */
export interface CodexInstaller extends HookSpec {
  /** Stable filename stem inside $CODEX_HOME/hooks and app-server client name. */
  readonly id: string;
  readonly bundle: URL | string;
  /** Description shown to the user before the installer writes files or records trust. */
  readonly description: string;
}

async function readHooksFile(file: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return {};
    throw error;
  }
  const document: unknown = JSON.parse(text);
  if (!isRecord(document)) throw new Error(`${file} does not hold a JSON object`);
  return document;
}

// Dotfile managers can link to a file that has yet to be created.
// Resolve the target before atomic rename so it doesn't replace the symlink.
async function writeTarget(file: string): Promise<string> {
  try {
    return await realpath(file);
  } catch (error) {
    if (!isRecord(error) || error.code !== "ENOENT") throw error;
  }
  try {
    const link = await readlink(file);
    return writeTarget(resolve(dirname(file), link));
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return file;
    throw error;
  }
}

async function confirm(preview: string[], assumeYes: boolean): Promise<boolean> {
  console.log(["This will:", ...preview].join("\n"));
  if (assumeYes) return true;
  if (!process.stdin.isTTY) {
    throw new Error("confirmation needs a terminal; rerun with --yes to approve these changes");
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question("Proceed? [y/N] ");
    if (/^y(es)?$/i.test(answer.trim())) return true;
    console.log("Nothing changed.");
    return false;
  } finally {
    prompt.close();
  }
}

async function withAppServer(clientName: string, task: (server: CodexAppServer, hooks: ListedHook[]) => Promise<void>): Promise<void> {
  const server = await CodexAppServer.start(process.env, { clientName });
  try {
    await task(server, await server.userHooks(process.cwd()));
  } finally {
    server.close();
  }
}

function preview({ event, action }: HookAction, command: string, file: string): string {
  if (action === "added") return `- add a ${event} hook running \`${command}\` to ${file}, after any existing ones`;
  if (action === "updated") return `- update its ${event} hook in ${file} in place to run \`${command}\``;
  return `- keep its ${event} hook in ${file}`;
}

const EVENT_KEYS: Record<HookEvent, string> = {
  PostToolUse: "post_tool_use",
  UserPromptSubmit: "user_prompt_submit",
  Stop: "stop",
};

// Codex chooses the spelling of the hooks.json path, so compare only the positional suffix.
function atPosition(hook: ListedHook, { event, group, handler }: HookPosition): boolean {
  return hook.key.endsWith(`:${EVENT_KEYS[event]}:${group}:${handler}`);
}

/**
 * Run the installer's CLI with --yes and --remove. Trust only the definitions
 * previewed for this plugin. Reject failures so the plugin can report them and exit nonzero.
 */
export async function runCodexInstaller(spec: CodexInstaller, args: readonly string[] = process.argv.slice(2)): Promise<void> {
  const unknown = args.filter((arg) => arg !== "--yes" && arg !== "--remove");
  if (unknown.length > 0) throw new Error(`unknown arguments: ${unknown.join(" ")}`);
  const assumeYes = args.includes("--yes");
  const home = resolve(process.env.CODEX_HOME || join(homedir(), ".codex"));
  const file = join(home, "hooks.json");
  const script = join(home, "hooks", `${spec.id}.mjs`);
  const config = join(home, "config.toml");
  const document = await readHooksFile(file);
  if (args.includes("--remove")) {
    const removal = planRemoval(document, script, spec);
    const approved = await confirm(
      [
        `- remove ${removal.positions.length} hook(s) running ${script} from ${file}`,
        `- remove their trust entries from ${config} through Codex`,
        `- delete ${script}`,
      ],
      assumeYes,
    );
    if (!approved) return;
    if (removal.positions.length > 0) {
      // Trust goes first because its keys refer to positions in the original file.
      await withAppServer(spec.id, async (server, hooks) => {
        for (const hook of hooks) {
          if (spec.runsScript(hook.command, script) && removal.positions.some((pos) => atPosition(hook, pos))) {
            await server.forget(hook.key);
          }
        }
      });
      await writeAtomically(await writeTarget(file), `${JSON.stringify(removal.document, null, 2)}\n`);
    }
    await rm(script, { force: true });
    console.log("Removed.");
    return;
  }

  const command = hookCommand(script);
  const installation = planInstallation(document, script, spec);
  const approved = await confirm(
    [
      `- copy the ${spec.id} hook to ${script}`,
      ...installation.actions.map((action) => preview(action, command, file)),
      `- record your trust in those hooks in ${config} through Codex`,
      spec.description,
    ],
    assumeYes,
  );
  if (!approved) return;
  await writeAtomically(await writeTarget(script), await readFile(spec.bundle, "utf8"));
  if (installation.actions.some(({ action }) => action !== "kept")) {
    await writeAtomically(await writeTarget(file), `${JSON.stringify(installation.document, null, 2)}\n`);
  }
  try {
    await withAppServer(spec.id, async (server, hooks) => {
      const owned = installation.actions.map((pos) => {
        const hook = hooks.find((listed) => listed.command === command && atPosition(listed, pos));
        if (!hook) throw new Error(`Codex did not list the installed ${pos.event} hook. Check ${file} and run this command again`);
        return hook;
      });
      await server.trust(owned.filter((hook) => hook.trustStatus !== "trusted"));
    });
  } catch (error) {
    throw new Error(`the hook script and ${file} are written, but the hooks are not trusted yet (${errorMessage(error)})`, {
      cause: error,
    });
  }
  console.log("Installed. New Codex sessions run the hook.");
}
