/** Linux provider commands supported by the shared launcher. */
export type LaunchProvider = "codex" | "antigravity";

/** Lower orders wrap higher orders. Insert provider arguments before the original arguments. */
export interface LaunchContribution {
  readonly order?: number;
  readonly prefix?: readonly string[];
  readonly args?: readonly string[];
  /** Variables used by Paseo's observers but not by the CLI itself. */
  readonly unset?: readonly string[];
}

const marker = "PASEO_CORE_LAUNCH_V1_";
const signature = "// paseo-plugin-core/launch@";

// Persisted verbatim in daemon config. Keep v1 stable across releases and bundlers.
// No installation path, shell parsing, registry lookup or worker round trip on the exec path.
const launcher = `${signature}1
const [binary, ...tail] = process.argv.slice(1);
const env = process.env;
const layers = Object.keys(env).filter(key => key.startsWith("${marker}")).sort().map(key => {
  const part = JSON.parse(env[key]);
  delete env[key];
  return part;
}).sort((a,b) => (a.order ?? 0) - (b.order ?? 0));
const prefix = [], args = [];
for (const part of layers) {
  prefix.push(...(part.prefix ?? []));
  args.push(...(part.args ?? []));
  for (const key of part.unset ?? []) delete env[key];
}
process.execve("/usr/bin/env", ["env", "--", ...prefix, binary, ...args, ...tail], env);`;

/** Keep acp separate so Paseo can substitute its version and usage probes. */
export function providerCommand(provider: LaunchProvider): string[] {
  return ["node", "-e", launcher, "--", ...(provider === "codex" ? ["codex"] : ["agy", "acp"])];
}

/** Reject modified or incompatible launchers before applying any provider-specific fallback. */
export function usesProviderCommand(provider: LaunchProvider, command: unknown): boolean {
  if (!Array.isArray(command) || !command.some((arg) => typeof arg === "string" && arg.startsWith(signature))) return false;
  const expected = providerCommand(provider);
  if (command.length !== expected.length || !expected.every((arg, i) => command[i] === arg)) {
    throw new Error(`Unsupported Core launcher for ${provider}. Check the installed plugin versions and provider command.`);
  }
  return true;
}

/** Replace or withdraw one trusted adapter's contribution without exposing it to the shared worker. */
export function withLaunch(
  env: Readonly<Record<string, string>>,
  owner: string,
  contribution?: LaunchContribution,
): Record<string, string> {
  if (!/^[a-z][a-z0-9-]*$/.test(owner)) throw new Error("Expected a lowercase kebab-case launcher owner");
  const key = marker + owner.toUpperCase().replaceAll("-", "_");
  const next = { ...env };
  if (contribution) next[key] = JSON.stringify(contribution);
  else delete next[key];
  return next;
}
