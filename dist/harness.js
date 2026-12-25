import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
/** Parse a command hook's stdin. Empty or malformed JSON has no payload. */
export async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(chunk);
    try {
        return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    }
    catch {
        return undefined;
    }
}
/** Replace a file by rename. Callers that preserve symlinks supply the resolved target. */
export async function writeAtomically(file, content) {
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        await writeFile(temporary, content);
        await rename(temporary, file);
    }
    catch (error) {
        await rm(temporary, { force: true }).catch(() => { });
        throw error;
    }
}
/** Publish a complete snapshot before a synchronous hook returns. */
export function writeJsonSync(file, value) {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        writeFileSync(temporary, JSON.stringify(value));
        renameSync(temporary, file);
    }
    catch (error) {
        try {
            rmSync(temporary, { force: true });
        }
        catch {
            // Preserve the write failure.
        }
        throw error;
    }
}
