# Agent guide

This repository is a library consumed by independent Paseo plugins. Keep the root exports in `src/index.ts` usable in shared, client and server bundles without Node, React or daemon state. Test against the public package name so the tests exercise the files a plugin receives.

Persisted keys can outlive a plugin upgrade. When changing a contract, check existing producers and readers and add fixtures for stored data. Keep plugin-specific behavior in the owning plugin.

Run `npm install` with Node.js 22.18 or newer. Generate `dist/` with `npm run build` after source edits. Git consumers install with lifecycle scripts disabled and depend on the committed output. Run `npm run check` and review the full diff before committing. Use Conventional Commits with the existing Git identity and signing configuration.
