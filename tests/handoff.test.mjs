import assert from "node:assert/strict";
import { test } from "node:test";
import { PREDECESSOR_KEY, predecessorOf } from "paseo-plugin-core/contracts/continuity";

test("reads the key stored on existing Continuity successors", () => {
  const agent = { metadata: { "paseo-continuity.predecessor": "previous", codexAccount: "2" } };
  assert.equal(predecessorOf(agent), "previous");
});

test("unrelated and malformed metadata yield no predecessor", () => {
  for (const metadata of [undefined, null, {}, { predecessor: "other" }, { [PREDECESSOR_KEY]: 7 }, { [PREDECESSOR_KEY]: ["other"] }]) {
    assert.equal(predecessorOf({ metadata }), null);
  }
  assert.equal(predecessorOf({}), null);
});
