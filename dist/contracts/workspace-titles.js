import { isRecord } from "../index.js";
/** The owner returns the title to save. The adapter still owns the Paseo write. */
export const SET_WORKSPACE_TITLE = {
    name: "workspace.title.set",
    isInput(value) {
        return isRecord(value) && typeof value.topic === "string" && (value.prefix === null || typeof value.prefix === "string");
    },
    isResult(value) {
        return typeof value === "string" && value.trim().length > 0;
    },
};
