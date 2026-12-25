import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
/** Read the renderer version at this exact project root. No record means no version. */
export async function readAwfVersion(root) {
    const directory = join(root, ".awf");
    const record = join(directory, "VERSION");
    try {
        if (!(await lstat(directory)).isDirectory())
            throw new Error("Expected a regular .awf directory.");
        const stat = await lstat(record);
        if (!stat.isFile() || stat.size > 256)
            throw new Error("Expected a small, regular .awf/VERSION file.");
        const version = (await readFile(record, "utf8")).trim();
        if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version))
            throw new Error("Invalid version in .awf/VERSION.");
        return version;
    }
    catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT")
            return null;
        throw error;
    }
}
