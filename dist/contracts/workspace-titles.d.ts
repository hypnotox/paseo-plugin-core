export type WorkspaceTitleInput = {
    topic: string;
    prefix: string | null;
};
/** The owner returns the title to save. The adapter still owns the Paseo write. */
export declare const SET_WORKSPACE_TITLE: {
    readonly name: "workspace.title.set";
    readonly isInput: (value: unknown) => value is WorkspaceTitleInput;
    readonly isResult: (value: unknown) => value is string;
};
