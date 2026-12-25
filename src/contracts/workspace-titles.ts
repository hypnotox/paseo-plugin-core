import { isRecord } from "../index.js";

export type WorkspaceTitleInput = { topic: string; prefix: string | null };
/** The owner returns the title to save. The adapter still owns the Paseo write. */
export const SET_WORKSPACE_TITLE = {
  name: "workspace.title.set",
  isInput(value: unknown): value is WorkspaceTitleInput {
    return isRecord(value) && typeof value.topic === "string" && (value.prefix === null || typeof value.prefix === "string");
  },
  isResult(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
  },
} as const;
