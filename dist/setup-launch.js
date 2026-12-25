import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { errorMessage, isRecord } from "./index.js";
import { providerCommand, usesProviderCommand } from "./launch.js";
const help = `Usage: node node_modules/paseo-plugin-core/dist/setup-launch.js install|remove codex|antigravity [codex|antigravity] [--home PATH]
Edit the selected provider commands in PATH/config.json (default ~/.paseo).
Install only over defaults. Remove only Core commands. Run paseo daemon reload afterward.`;
function section(parent, key) {
    const value = parent[key] === undefined ? {} : parent[key];
    if (!isRecord(value))
        throw new Error(`Invalid config section ${key}`);
    parent[key] = value;
    return value;
}
function main() {
    const { values, positionals } = parseArgs({
        options: { home: { type: "string" }, help: { type: "boolean", short: "h" } },
        allowPositionals: true,
    });
    if (values.help)
        return console.log(help);
    const [action, ...names] = positionals;
    if ((action !== "install" && action !== "remove") || !names.length || !names.every((n) => n === "codex" || n === "antigravity")) {
        throw new Error(help);
    }
    if (action === "install" && (process.platform !== "linux" || !process.execve))
        throw new Error("Install on Linux with Node 22.18 or newer.");
    const home = values.home ?? join(homedir(), ".paseo");
    const file = realpathSync(join(home, "config.json"));
    const before = readFileSync(file, "utf8");
    let config;
    try {
        config = JSON.parse(before);
    }
    catch {
        throw new Error(`Invalid JSON in ${file}`);
    }
    if (!isRecord(config))
        throw new Error(`Invalid config in ${file}`);
    const providers = section(section(config, "agents"), "providers");
    const changes = [];
    for (const name of new Set(names)) {
        const entry = section(providers, name);
        const managed = usesProviderCommand(name, entry.command);
        if (!managed && entry.command !== undefined) {
            throw new Error(`Custom ${name} command in ${file}. No changes written. Omit ${name} to change only the other provider.`);
        }
        if (managed === (action === "install"))
            continue;
        if (managed)
            delete entry.command;
        else
            entry.command = providerCommand(name);
        changes.push(name);
    }
    if (!changes.length)
        return console.log(`No changes needed in ${file}.`);
    // config.json can contain secrets. Stage a private file alongside the resolved target.
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
        writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx", mode: 0o600 });
        if (readFileSync(file, "utf8") !== before)
            throw new Error(`${file} changed during setup. Retry when configuration edits are finished.`);
        renameSync(temp, file);
    }
    finally {
        rmSync(temp, { force: true });
    }
    const option = values.home ? ` --home '${home.replaceAll("'", "'\\''")}'` : "";
    console.log(`${action === "install" ? "Installed" : "Removed"} Core launcher for ${changes.join(", ")} in ${file}. Run paseo daemon reload${option}.`);
}
try {
    main();
}
catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
}
