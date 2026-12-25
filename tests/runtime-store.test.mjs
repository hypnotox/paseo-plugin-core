import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { RuntimeStore } from "paseo-plugin-core/runtime/store";

function database(t) {
  const dir = mkdtempSync(join(tmpdir(), "paseo-runtime-"));
  const file = join(dir, "runtime.db");
  const open = () => new RuntimeStore(file);
  const store = open();
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { file, open, store };
}

function member(id, version, instance = id) {
  return { id, version, instance, port: 4321, secret: `secret-${id}`, feature: `/${id}.js`, digest: "a".repeat(64) };
}

const ttl = 60_000;

test("elects by SemVer precedence, retains a tied incumbent and breaks fresh ties by id", (t) => {
  const { store } = database(t);
  const now = Date.now();
  for (const version of ["1.9.9", "1.10.0-beta.2", "1.10.0-beta.10", "1.10.0-beta.10.a", "1.10.0-rc", "1.10.0"]) {
    const candidate = member(version, version);
    assert.deepEqual(store.join(candidate, now, ttl).leader, candidate);
  }
  const incumbent = member("z", "2.0.0+build.1");
  store.join(incumbent, now, ttl);
  store.join(member("b", "2.0.0"), now, ttl);
  const a = member("a", "2.0.0+build.2");
  assert.deepEqual(store.join(a, now, ttl).leader, incumbent);
  assert.deepEqual(store.leave("z", now).leader, a);
  for (const version of ["2.0", "03.0.0", "3.0.0-01", "3.0.0-rc.", "3.0.0+"]) {
    assert.throws(() => store.join(member("a", version, "bad"), now, ttl), /version/i);
  }
  assert.deepEqual(store.snapshot(now).leader, a);
});

test("a same-id downgrade replaces only that instance and fences its old heartbeat and cleanup", (t) => {
  const { store, open } = database(t);
  const peer = open();
  try {
    const now = Date.now();
    const old = member("a", "3.0.0", "old");
    const other = member("b", "2.0.0");
    const current = member("a", "1.0.0", "current");
    store.join(old, now, ttl);
    const before = peer.join(other, now, ttl);
    const after = peer.join(current, now, ttl);
    assert.ok(after.generation > before.generation);
    assert.deepEqual(after.leader, other);
    assert.deepEqual(after.members, [current, other]);
    assert.throws(() => store.beat("old", now, ttl));
    assert.deepEqual(store.leave("old", now), after);
    assert.deepEqual(peer.beat("current", now + 1, ttl), after);
  } finally {
    peer.close();
  }
});

test("a lease expires at its deadline, even when the first observer is the late heartbeat", (t) => {
  const { store } = database(t);
  const now = Date.now();
  const follower = member("b", "1.0.0");
  store.join(member("a", "2.0.0"), now, 10);
  const before = store.join(follower, now, 20);
  assert.deepEqual(store.beat("b", now + 5, 20), before);
  assert.throws(() => store.beat("a", now + 10, ttl));
  const after = store.snapshot(now + 20);
  assert.ok(after.generation > before.generation);
  assert.deepEqual(after.leader, follower);
  assert.deepEqual(store.snapshot(now + 25), { generation: after.generation + 1, members: [], leader: null });
});

test("a sleeping instance may recover an expired lease without replacing a newer registration", (t) => {
  const { store } = database(t);
  const now = Date.now();
  const original = member("a", "2.0.0", "original");
  const replacement = member("a", "1.0.0", "replacement");
  const before = store.join(original, now, 10);
  assert.throws(() => store.beat("original", now + 10, ttl));
  const restored = store.recover(original, now + 10, ttl);
  assert.ok(restored.generation > before.generation);
  assert.deepEqual(restored.leader, original);
  assert.deepEqual(store.recover(original, now + 11, ttl), restored);
  const next = store.join(replacement, now + 12, ttl);
  assert.throws(() => store.recover(original, now + 13, ttl));
  assert.deepEqual(store.snapshot(now + 13), next);
  const later = now + ttl + 12;
  assert.equal(store.snapshot(later).leader, null);
  assert.throws(() => store.recover(original, later, ttl));
  assert.deepEqual(store.recover(replacement, later, ttl).leader, replacement);
  store.leave("replacement", later);
  assert.throws(() => store.recover(original, later, ttl));
  assert.throws(() => store.recover(replacement, later, ttl));
});

test("reads and commits require the live leader and current membership, including follower changes", (t) => {
  const { store } = database(t);
  const now = Date.now();
  const first = store.join(member("a", "2.0.0"), now, ttl);
  store.commit(first.generation, "a", { key: "original" });
  const next = store.join(member("b", "1.0.0"), now, ttl);
  assert.ok(next.generation > first.generation);
  for (const [generation, instance] of [
    [first.generation, "a"],
    [next.generation, "b"],
  ]) {
    assert.throws(() => store.read(generation, instance));
    assert.throws(() => store.commit(generation, instance, { key: "stale" }));
  }
  const last = store.leave("b", now);
  assert.ok(last.generation > next.generation);
  assert.deepEqual(store.read(last.generation, "a"), { key: "original" });
});

test("access checks wall-clock expiry without waiting for a heartbeat", (t) => {
  const { store } = database(t);
  const past = Date.now() - ttl;
  const leader = store.join(member("a", "1.0.0"), past, 1);
  assert.throws(() => store.commit(leader.generation, "a", { key: "stale" }));
  const next = store.join(member("b", "2.0.0"), past + 1, 1);
  assert.throws(() => store.read(next.generation, "b"));
  const fresh = store.join(member("c", "1.0.0"), Date.now(), ttl);
  assert.deepEqual(store.read(fresh.generation, "c"), {});
});

test("durable keys survive reopening, rollback and additive schema changes", (t) => {
  const { store, file, open } = database(t);
  const now = Date.now();
  const first = store.join(member("a", "2.0.0"), now, ttl);
  store.commit(first.generation, "a", { key: "old", removed: "yes", ["__proto__"]: "safe" });
  store.leave("a", now);
  store.close();
  const db = new DatabaseSync(file);
  db.exec(`
    ALTER TABLE state ADD COLUMN extra TEXT;
    UPDATE state SET extra = 'newer data' WHERE key = 'key';
    CREATE TRIGGER reject_bad BEFORE INSERT ON state WHEN NEW.key = 'bad'
    BEGIN SELECT RAISE(ABORT, 'rejected'); END;
  `);
  const reopened = open();
  try {
    const { generation } = reopened.join(member("a", "1.0.0", "new"), now, ttl);
    assert.ok(generation > first.generation);
    assert.throws(() => reopened.commit(generation, "new", { key: "partial", bad: "fail" }), /rejected/);
    assert.deepEqual(reopened.read(generation, "new"), { key: "old", removed: "yes", ["__proto__"]: "safe" });
    reopened.commit(generation, "new", { key: "updated", removed: null });
    assert.deepEqual(reopened.read(generation, "new"), { key: "updated", ["__proto__"]: "safe" });
    assert.equal(db.prepare("SELECT extra FROM state WHERE key = 'key'").get().extra, "newer data");
  } finally {
    reopened.close();
    db.close();
  }
});

test("persisted strings retain embedded nulls on supported Node versions", (t) => {
  const { store } = database(t);
  const { generation } = store.join(member("a", "1.0.0"), Date.now(), ttl);
  const values = { "key\0suffix": "a\0b", key: "distinct" };
  store.commit(generation, "a", values);
  assert.deepEqual(store.read(generation, "a"), values);
});

test("an incompatible database version blocks new and already open stores", (t) => {
  const { store, file, open } = database(t);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA user_version = 2");
    assert.throws(open, /version/i);
    assert.throws(() => store.snapshot(Date.now()), /version/i);
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
  } finally {
    db.close();
  }
});
