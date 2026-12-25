import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { isRecord } from "../index.js";
function root(config, id) {
    const source = config.plugins?.[id];
    if (config.pluginsEnabled === false || !source || source.enabled === false || !isAbsolute(source.path))
        throw new Error(`No enabled local installation for ${id}`);
    return realpathSync(source.path);
}
function featurePath(dir) {
    const path = join(dir, "server", "core.mjs");
    if (realpathSync(path) !== path || !lstatSync(path).isFile())
        throw new Error("Runtime features must be regular files inside the installation");
    return path;
}
// Registration is synchronous in Paseo. Resolve code only once an actual handler has a local daemon context.
export async function installation(paseo, { id, directory }) {
    const [{ self }, { config }] = await Promise.all([paseo.hosts.list(), paseo.config.get()]);
    if (!self.serverId)
        throw new Error("Missing local Paseo daemon ID");
    const dir = root(config, id);
    const feature = featurePath(dir);
    const digest = createHash("sha256").update(readFileSync(feature)).digest("hex");
    const core = join(dir, "node_modules", "paseo-plugin-core");
    const pkg = JSON.parse(readFileSync(join(core, "package.json"), "utf8"));
    if (!isRecord(pkg) || pkg.name !== "paseo-plugin-core" || typeof pkg.version !== "string")
        throw new Error("Invalid core package");
    const worker = realpathSync(join(core, "dist", "runtime", "worker.js"));
    const scope = createHash("sha256").update(self.serverId).digest("hex");
    const data = join(directory ?? join(homedir(), ".paseo-plugin-core"), scope);
    mkdirSync(data, { recursive: true, mode: 0o700 });
    const stat = lstatSync(data);
    if (!stat.isDirectory() || (process.platform !== "win32" && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())))
        throw new Error("Core runtime requires a private daemon directory");
    return { feature, digest, worker, version: pkg.version, file: join(data, "runtime.sqlite") };
}
export class Inactive extends Error {
    instance;
    constructor(member, cause) {
        super(`Runtime installation changed or disabled for ${member.id}`, { cause });
        this.instance = member.instance;
    }
}
// A database entry cannot independently select a file to execute.
export async function activeFeatures(paseo, members) {
    const { config } = await paseo.config.get();
    return members.map((member) => {
        try {
            const { id, feature, digest } = member;
            const expected = featurePath(root(config, id));
            if (feature !== expected)
                throw new Error("Installation path changed");
            return { id, feature: expected, digest };
        }
        catch (error) {
            throw new Inactive(member, error);
        }
    });
}
