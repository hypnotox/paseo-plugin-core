/** Use a plugin-owned source label. The body, including agent-written text, stays intact. */
export function insertedContext(source, body) {
    return `<inserted-context source="${source}">\n${body}\n</inserted-context>`;
}
