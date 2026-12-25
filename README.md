# paseo-plugin-core

TypeScript utilities and an optional shared server runtime for [Paseo](https://paseo.sh) plugins. Each plugin can run alone. Participating plugins elect one of their bundled copies of core to run their backend modules together. There is no separate install or background service.

Shared foundation for the plugins in [paseo-plugins](https://github.com/hypnotox/paseo-plugins).

## Use it in a plugin

Choose a release tag in the consuming plugin. Commit both `package.json` and `package-lock.json` so subsequent installs use the same Git commit.

```sh
npm install --package-lock --ignore-scripts 'git+https://github.com/hypnotox/paseo-plugin-core.git#v0.5.0'
```

For a plugin distributed through Git, include this [preparation step](https://paseo.sh/docs/plugins/publishing) in its `paseo-plugin.json`. If it already has a `build` list, put the install command before any steps that use the library.

```json
{
  "build": [["npm", "ci", "--omit=dev", "--ignore-scripts"]]
}
```

Paseo runs the commands on the daemon host during Git installation and updates. The host needs npm and access to the dependency sources. The library ships JavaScript and type declarations in `dist/`, so installing it requires no compilation step.

## Choosing an import

The root, `/contracts/*` and `/context` work in shared code. Keep the server SDK out of those entry points, including type-only imports. Paseo 0.22.4 checks declarations while compiling the shared bundle.

| Import from | Use for |
|---|---|
| `paseo-plugin-core` | `isRecord`, `errorMessage` and subscription cleanup |
| `paseo-plugin-core/context` | `insertedContext(source, body)` with a plugin-owned label and an unchanged body |
| `paseo-plugin-core/sdk` | Server types derived from the plugin's own `@getpaseo/plugin` and `appendSessionTools` for interactive opens |
| `paseo-plugin-core/runtime` | Server entry adapter and connections to the [elected worker](runtime.md) |
| `paseo-plugin-core/runtime/modules` | Worker feature types, operation hooks, services and the in-memory registry |
| `paseo-plugin-core/permissions` | `ownToolApproval` for structured Paseo MCP requests and native omp questions. Choose `compatibleToolApproval` only for plugins that also support legacy provider prompts. Both take the plugin's own tool names. |
| `paseo-plugin-core/agents` | `parentOf`, `PARENT_LABEL` and an `AgentFeed` per plugin, including background agents |
| `paseo-plugin-core/workspaces` | `WorkspaceFeed` (paged, reconnect-safe, error-recovering) |
| `paseo-plugin-core/harness` | Node hook stdin and atomic file replacement |
| `paseo-plugin-core/launch` | [Shared provider commands](#shared-provider-commands) for Codex and Antigravity on Linux |
| `paseo-plugin-core/codex` | Codex user hook registration and trust via the app-server. The plugin supplies its events, script identity and command matcher. |
| `paseo-plugin-core/bundle` | Committed hook bundles and freshness checks using the caller's esbuild version |

`subscription(signal, start)` keeps a handler pending until abort or failure. Register listeners in `start(fail)`, return a cleanup function and call `fail(error)` only if the stream must close. A signal already aborted skips setup.

`AgentFeed.start(paseo)` shares one start among callers. The default feed subscribes before listing and retries a failed start on the next call. A consumer that needs replacement snapshots supplies reset, publish and error callbacks and a page limit. It receives ordered SDK replay and can publish available entries after a later page fails. Stop each plugin's feed on disposal.

Codex trust keys include group and handler positions. Removing an installer-managed hook can leave an empty group to preserve later groups' positions. If you manually combine handlers into one group, review handlers after the removed one. Removal also deletes the plugin's script, so keep custom commands independent of that file.

## Shared provider commands

Paseo accepts a single launch wrapper and skips Antigravity subagent observation when a wrapper is set. On Linux, cooperating plugins can instead contribute arguments to the same provider command. Each plugin can be enabled or disabled independently.

Use Node.js 22.18 or newer on the daemon's `PATH`, alongside `codex` or `agy`. From a participating plugin's installed directory, select one or both providers.

```bash
node node_modules/paseo-plugin-core/dist/setup-launch.js install codex antigravity
paseo daemon reload
```

Add `--home <daemon-directory>` to both commands for a home other than `~/.paseo`. Avoid concurrent configuration edits. Setup updates the selected command fields in `config.json` together. An existing custom command stops the whole update. Use `remove` instead of `install` and reload to restore provider defaults. The installed commands are self-contained and still start the original CLIs after the plugins are removed.

In an `agent.open.before` adapter, check `usesProviderCommand(provider, config.providers[provider]?.command)` before contributing. For example, a plugin can return a new request with `env: withLaunch(request.env, pluginId, { prefix: [executable, option], order: -100 })`. Calling `withLaunch(request.env, pluginId)` withdraws just that contribution. Use lowercase kebab-case plugin IDs.

Trusted adapters pass their launch settings through per-session environment variables. The launcher consumes them in ascending order (default 0, ties by environment key), prepends each `prefix`, inserts `args` immediately after the CLI name and drops variables listed in `unset` before executing. The original CLI arguments follow. Keep each argument separate. Never put credentials in the plan. This works on the first open regardless of shared worker membership and keeps account choices out of shared operations and checkpoints.

## Cross-plugin contracts

Import public names, data shapes and readers from `paseo-plugin-core/contracts/<plugin>`. These entry points work in shared, client and server bundles. The runtime has no built-in list of plugins. Importing a contract does not install its provider or register handlers.

| Contract | Shared interface | Implemented by the plugin |
|---|---|---|
| `awf` | `AWF.version`, `AWF.counts`, `AWF.update` and the per-host `awfVersionsDirectory()` | AWF reads project files, checks releases and registers its version loader in the app. |
| `better-projects` | `PLAN_WORKSPACE_PREFIX`, prefix format readers, `PROJECT_TREE_KEY` and `readTree` | Better Projects publishes the tree, reconciles keys and guards title changes. |
| `workspace-titles` | `SET_WORKSPACE_TITLE` with a topic and nullable prefix as input and a saved title as output | Workspace Titles composes the title and checks the current workspace before saving it. |
| `continuity` | `PREDECESSOR_KEY` and `predecessorOf(agent)` | Continuity selects carried metadata and records the immediate predecessor on the successor. |

The persisted keys `paseo-continuity.predecessor` and `paseo-better-projects.workspacePrefix` remain readable when their writers are offline. `readWorkspaceTopic(workspace)` reports the clean topic and active prefix. A manual rename that removes the prefix makes the stored key inactive on that titled workspace.

### Migrating from 0.3

Move imports of the metadata and workspace readers from the root to the contract paths above. The root keeps generic utilities. The old `/awf` reader, handoff writer, prefix planners and workspace write helpers moved out of the library. Use AWF's optional loader for project versions. The owning plugins handle mutations.

Owners register operations under the descriptor's `.name` and validate messages with `.isInput`. Call `invokeOperation` from the owner's adapter to check the input and result at runtime, even when plugins have installed different core versions.

```ts
import { SET_WORKSPACE_TITLE } from "paseo-plugin-core/contracts/workspace-titles";
import { invokeOperation } from "paseo-plugin-core/runtime";

// Inside the Workspace Titles adapter
const title = await invokeOperation(adapter, paseo, SET_WORKSPACE_TITLE, {
  topic: "Design", prefix: "PP"
});
```

A peer can register a hook under the same name. The owner still decides when to write the returned title. See [runtime registration and dispatch](runtime.md) for private operations and services.

## Development

Use Node.js 22.18 or newer. Run `npm install` and `npm run check`. After editing `src/`, run `npm run build` and commit the updated `dist/` alongside the source. Checks cover formatting, lint, compilation, generated files, the exported runtime API and a TypeScript consumer.

To publish a release tag, bump `version` in `package.json`, build and verify `npm run check`, commit, and push an annotated `v<version>` tag. The release workflow validates the tag against `package.json`, re-runs `npm run check`, and publishes the GitHub release.

Consumers can extend `paseo-plugin-core/config/tsconfig.json` and `paseo-plugin-core/config/biome-base.json` and import `paseo-plugin-core/config/vitest.json` as their test defaults. Keep file lists and project-specific rules in the consumer. The [reusable GitHub workflow](.github/workflows/plugin-ci.yml) runs `npm ci` and `npm run check`. Set `awf` for AWF repositories and `harnesses` to run `check:ci` when local validators need harness CLIs. Pin the workflow to the same commit as the package.

For local integration tests, install a tarball from `npm pack` in a disposable copy of each plugin. A symlink can resolve core's development SDK instead of the consumer's version. Check a fresh Git install with Paseo's compiler before updating the consumer pin.

## Publishing a plugin

Each plugin can call [plugin-release.yml](.github/workflows/plugin-release.yml) from its own CI workflow. Add a job that depends on the plugin's checks, names the release workflow by full commit SHA and grants only that job `contents: write`. Pin release automation independently of the bundled library.

Push an annotated `vX.Y.Z` tag on the plugin's release commit. The workflow checks the tag against the plugin version in `package.json` and both root version fields in `package-lock.json`. It publishes the tag message as the GitHub release notes. The plugin's own checks remain responsible for any harness-specific version files.

## License

[AGPL-3.0-only](LICENSE). See [NOTICE](NOTICE).
