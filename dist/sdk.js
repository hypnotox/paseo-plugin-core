/** Append a plugin's contribution after the caller has selected an interactive open. */
export function appendSessionTools(request, tools, guidance) {
    return {
        ...request,
        tools: [...request.tools, ...tools],
        appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ...guidance],
    };
}
