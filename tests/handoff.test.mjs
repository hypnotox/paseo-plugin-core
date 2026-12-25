import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffMetadata, PREDECESSOR_KEY, predecessorOf } from "paseo-plugin-core";

test("reads the key stored on existing Continuity successors", () => {
  const agent = { metadata: { "paseo-continuity.predecessor": "previous", codexAccount: "2" } };
  assert.equal(predecessorOf(agent), "previous");
});

test("each handoff names the immediate predecessor and preserves carried metadata", () => {
  const carried = Object.freeze({ [PREDECESSOR_KEY]: "first", codexAccount: "2" });
  const metadata = handoffMetadata("second", carried);
  assert.deepEqual(metadata, { "paseo-continuity.predecessor": "second", codexAccount: "2" });
  assert.equal(predecessorOf({ metadata }), "second");
  assert.deepEqual(handoffMetadata("first", {}), { "paseo-continuity.predecessor": "first" });
});

test("unrelated and malformed metadata yield no predecessor", () => {
  for (const metadata of [undefined, null, {}, { predecessor: "other" }, { [PREDECESSOR_KEY]: 7 }, { [PREDECESSOR_KEY]: ["other"] }]) {
    assert.equal(predecessorOf({ metadata }), null);
  }
  assert.equal(predecessorOf({}), null);
});
