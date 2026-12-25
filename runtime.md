# A shared server runtime for independent Paseo plugins

A participating plugin ships a regular Paseo entry and one self-contained server module. The adapter registers hooks, tools, settings and RPCs under the plugin's own ID. Its module runs in a worker thread with the other active modules. They can call each other directly, share objects and intercept operations before a plugin changes anything in Paseo. Client code stays in the app.

## Register an operation

Install a [tagged release of core](README.md#use-it-in-a-plugin) as a production dependency. Keep the installation's `node_modules/paseo-plugin-core` directory intact. The adapter reads the installed package version and worker entry there. The examples below use the plugin ID `hypnotox-example` and Paseo 0.22.4.

In `index.server.ts`, forward a JSON value from a Paseo handler. Keep SDK objects, cancellation and writes on the adapter side.

```ts
import { createAdapter } from "paseo-plugin-core/runtime";

export default createAdapter({ id: "hypnotox-example" }, (server, runtime) =>
  server.addHook("workspace.create.before", async ({ request }, { paseo }) => {
    if (!request.title) return;
    const title = await runtime.invoke(paseo, "example.title", request.title);
    if (typeof title !== "string" || !title.trim()) throw new Error("Invalid title");
    return { ...request, title };
  }),
);
```

Ship this as `server/core.mjs`. Write plain JavaScript or bundle a TypeScript default export satisfying `Feature` from `paseo-plugin-core/runtime/modules`. The shipped file must be a regular file. It runs from verified bytes as a data URL, so bundle relative imports and npm dependencies. Node built-ins may use `node:` imports. The package's `bundleHooks` helper can build the file with the plugin's development copy of esbuild.

```js
export default {
  operations: {
    "example.title": {
      validate(title) {
        if (typeof title !== "string" || !title.trim()) throw new Error("Missing title");
      },
      execute(title, ctx) {
        ctx.set("lastTopic", title);
        return title.trim();
      },
    },
  },
};
```

A second plugin can register an interceptor by shipping its own `createAdapter({ id })` entry and this feature.

```js
export default {
  hooks: {
    "example.title": {
      order: 10,
      transform: title => title.replace(/\s+/g, " "),
      guard: title => title.length <= 100 || "Title exceeds 100 characters",
    },
  },
};
```

Only calls routed through `runtime.invoke` run this pipeline. A manual rename in Paseo does not go through the example operation.

## Execution and failure

- Each operation has one owning plugin. Core validates the input, applies transforms in ascending order and then plugin ID, validates the frozen result, and runs guards on that result. Only an explicit `true` passes a guard. Declare mandatory guard plugin IDs on the operation in `requiredGuards`. A missing required guard stops the operation.
- Modules can provide named `services`. Use `await ctx.call(name, input)` inside the worker. List mandatory service names in `requiredServices`. Names must be unique within each registry.
- Core runs `after(input, value, ctx)` observers after the operation returns, before committing its checkpoint and returning to the adapter. An observer failure discards that observer's changes and reports a warning. A completed plan says nothing about a subsequent Paseo write.
- Use `ctx.get(key)` and `ctx.set(key, stringOrNull)` for small, plugin-owned checkpoints. Null removes a key. Other modules see these values only through services. Keep large domain data in the plugin's store.
- An operation with `schedule: { everyMs: 60000, input: null }` runs on the first scheduler tick and then when due. The leader checks about every three seconds. Successful checkpoints include the next due time. Missed intervals coalesce and unsuccessful jobs can run again. Use idempotent jobs.
- Keep operations short. Dispatch is serialized with a 15-second deadline. Messages over loopback are limited to 8 MiB including framing. A timeout, cancellation or lost reply can leave completion uncertain. Avoid automatic retries of external writes. Perform them at the owning adapter after checking that the target and request are still current.

## Election and recovery

Paseo 0.22.4 supplies the daemon API in handlers. Each adapter joins on an agent open, a call to `runtime.ready(paseo)` or its first invocation. A plugin that has yet to join contributes no hooks. Use `(await runtime.ready(paseo)).status()` to inspect participants, leader, version and generation.

The newest registered core by SemVer leads. Equal versions retain the incumbent. Membership changes advance the generation. The leader loads the current features into one worker and replaces it on membership changes. A feature can define `setup()` and `dispose()` for resources belonging to one worker. Cleanup is best effort during a crash. While a call is in flight, a membership change invalidates its outstanding checkpoint or reply. The original caller decides how to reconcile any external effects.

Adapters renew a nine-second lease every three seconds while they can read their installation from Paseo. After an abrupt loss, calls may fail until expiry. A responsive adapter rejoins unless it was superseded or withdrawn. If a feature fails to load or start, core withdraws that registration. Fix the module and reload the plugin to rejoin.

The next eligible leader may run an older release. Keep protocol 1 and database version 1 backwards compatible. Make new fields additive, preserve unknown state, and version your own checkpoint values. Core refuses an unsupported database schema. Removing the last plugin stops the runtime and leaves its data on disk.

## Trust and storage

All participating plugins run as trusted code under the daemon user's account. A worker isolates module lifetimes and shares a failure boundary across features. Adapters use authenticated, unencrypted TCP on 127.0.0.1. SQLite stores membership, temporary endpoint secrets, generations and checkpoints in `~/.paseo-plugin-core/<digest of daemon ID>/runtime.sqlite`. Keep that directory private on local disk. The optional `directory` setting selects a common parent for all adapters on that daemon. Use a fresh directory in tests.

On membership changes and after upgrading, verify single-plugin operation, a mixed-version election, leader removal, and restart against the oldest supported reader. Run `npm run check` with loopback available.
