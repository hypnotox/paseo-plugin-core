/** Use a plugin-owned source label. The body, including agent-written text, stays intact. */
export function insertedContext(source: string, body: string): string {
  return `<inserted-context source="${source}">\n${body}\n</inserted-context>`;
}
