import { handoffMetadata, PREDECESSOR_KEY, predecessorOf } from "paseo-plugin-core";
import { readAwfVersion } from "paseo-plugin-core/awf";
import { insertedContext } from "paseo-plugin-core/context";

const carried = { [PREDECESSOR_KEY]: null, codexAccount: "2", flags: [true] };
const metadata = handoffMetadata("agent-2", carried);
metadata[PREDECESSOR_KEY] satisfies string;
metadata.codexAccount satisfies string;
metadata.flags satisfies boolean[];
predecessorOf({ metadata }) satisfies string | null;
handoffMetadata("agent-1", {}) satisfies Record<string, string>;

const counts: Record<string, number> = { turns: 2 };
const mixed = handoffMetadata("agent-2", counts);
mixed[PREDECESSOR_KEY] satisfies string;
mixed satisfies Record<string, number | string>;
// @ts-expect-error The predecessor adds a string even when the input only held numbers.
mixed satisfies Record<string, number>;

insertedContext("paseo-peers", "hello") satisfies string;
readAwfVersion satisfies (root: string) => Promise<string | null>;
