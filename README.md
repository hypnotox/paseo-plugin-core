# paseo-plugin-core

Shared TypeScript contracts and utilities for [Paseo](https://paseo.sh) plugins. This library has no runtime dependencies. Each plugin bundles the version it installs and runs independently.

Shared foundation for the plugins in [paseo-plugins](https://github.com/hypnotox/paseo-plugins).

## Use it in a plugin

Choose a published commit and install its GitHub archive in the consuming plugin. Replace `COMMIT` with the full commit ID. Commit both `package.json` and `package-lock.json` so npm verifies the archive on each fresh install.

```sh
npm install --package-lock --ignore-scripts https://codeload.github.com/hypnotox/paseo-plugin-core/tar.gz/COMMIT
```

For a plugin distributed through Git, include this [preparation step](https://paseo.sh/docs/plugins/publishing) in its `paseo-plugin.json`. If it already has a `build` list, put the install command before any steps that use the library.

```json
{
  "build": [["npm", "ci", "--omit=dev", "--ignore-scripts"]]
}
```

Paseo runs the commands on the daemon host during Git installation and updates. The host needs npm and access to the dependency sources. The library ships JavaScript and type declarations in `dist/`, so installing it requires no compilation step.

## Choosing an import

The root and `/context` work in shared code. Keep the server SDK out of those entry points, including type-only imports. Paseo 0.22.4 checks declarations while compiling the shared bundle.

| Import from | Use for |
|---|---|
| `paseo-plugin-core` | Handoffs, `isRecord`, `errorMessage` and subscription cleanup |
| `paseo-plugin-core/context` | `insertedContext(source, body)` with a plugin-owned label and an unchanged body |
| `paseo-plugin-core/sdk` | Server types derived from the plugin's own `@getpaseo/plugin` and `appendSessionTools` for interactive opens |
| `paseo-plugin-core/permissions` | `ownToolApproval` for structured Paseo MCP requests and native omp questions. Choose `compatibleToolApproval` only for plugins that also support legacy provider prompts. Both take the plugin's own tool names. |
| `paseo-plugin-core/agents` | `parentOf`, `PARENT_LABEL` and an `AgentFeed` per plugin, including background agents |
| `paseo-plugin-core/awf` | Server-side `readAwfVersion(root)` reads the exact project's `.awf/VERSION` renderer record without running repository code. It returns `null` for a missing record and rejects unreadable or malformed records. |
| `paseo-plugin-core/harness` | Node hook stdin and atomic file replacement |
| `paseo-plugin-core/codex` | Codex user hook registration and trust via the app-server. The plugin supplies its events, script identity and command matcher. |
| `paseo-plugin-core/bundle` | Committed hook bundles and freshness checks using the caller's esbuild version |

`subscription(signal, start)` keeps a handler pending until abort or failure. Register listeners in `start(fail)`, return a cleanup function and call `fail(error)` only if the stream must close. A signal already aborted skips setup.

`AgentFeed.start(paseo)` shares one start among callers. The default feed subscribes before listing and retries a failed start on the next call. A consumer that needs replacement snapshots supplies reset, publish and error callbacks and a page limit. It receives ordered SDK replay and can publish available entries after a later page fails. Stop each plugin's feed on disposal.

Codex trust keys include group and handler positions. Removing an installer-managed hook can leave an empty group to preserve later groups' positions. If you manually combine handlers into one group, review handlers after the removed one. Removal also deletes the plugin's script, so keep custom commands independent of that file.

## Continuity handoffs

[Paseo Continuity](https://github.com/hypnotox/paseo-continuity) records the previous agent's ID on the successor. A plugin that follows handoffs can read the immediate predecessor even if it missed the creation event.

```ts
import { handoffMetadata, predecessorOf } from "paseo-plugin-core";

const carried = { codexAccount: "2" };
const successor = { metadata: handoffMetadata("agent-1", carried) };

predecessorOf(successor); // "agent-1"
successor.metadata.codexAccount; // "2"
predecessorOf({ metadata: carried }); // null
```

- `PREDECESSOR_KEY` is the persisted key `paseo-continuity.predecessor`.
- `handoffMetadata(id, carried)` returns a shallow copy with that key set to `id`, replacing any previous link. Pass only the fields you intend to carry over, or `{}` for none.
- `predecessorOf(agent)` returns the stored string or `null` when the field is absent or has another type. It does not look up the agent.

## Development

Use Node.js 22.18 or newer. Run `npm install` and `npm run check`. After editing `src/`, run `npm run build` and commit the updated `dist/` alongside the source. Checks cover formatting, lint, compilation, generated files, the exported runtime API and a TypeScript consumer.

Consumers can extend `paseo-plugin-core/config/tsconfig.json` and `paseo-plugin-core/config/biome-base.json` and import `paseo-plugin-core/config/vitest.json` as their test defaults. Keep file lists and project-specific rules in the consumer. The [reusable GitHub workflow](.github/workflows/plugin-ci.yml) runs `npm ci` and `npm run check`. Set `awf` for AWF repositories and `harnesses` to run `check:ci` when local validators need harness CLIs. Pin the workflow to the same commit as the package.

For local integration tests, install a tarball from `npm pack` in a disposable copy of each plugin. A symlink can resolve core's development SDK instead of the consumer's version. Check a fresh Git install with Paseo's compiler before updating the consumer pin.

## License

[AGPL-3.0-only](LICENSE). See [NOTICE](NOTICE).
