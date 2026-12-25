# paseo-plugin-core

Shared TypeScript contracts and utilities for [Paseo](https://paseo.sh) plugins. This library has no runtime dependencies. Each plugin bundles the version it installs and runs independently.

## Use it in a plugin

Install from Git in the consuming plugin and commit its `package.json` and `package-lock.json`. The lockfile records the resolved commit.

```sh
npm install --package-lock --ignore-scripts git+https://github.com/hypnotox/paseo-plugin-core.git
```

For a plugin distributed through Git, include this [preparation step](https://paseo.sh/docs/plugins/publishing) in its `paseo-plugin.json`. If it already has a `build` list, put the install command before any steps that use the library.

```json
{
  "build": [["npm", "ci", "--omit=dev", "--ignore-scripts"]]
}
```

Paseo runs the commands on the daemon host during Git installation and updates. The host needs npm and access to the dependency sources. The library ships JavaScript and type declarations in `dist/`, so installing it requires no compilation step.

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

## License

[AGPL-3.0-only](LICENSE). See [NOTICE](NOTICE).
