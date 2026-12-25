import { DatabaseSync } from "node:sqlite";
import { compareVersions, parseVersion } from "./version.js";

/** One live plugin registration. Each join uses a fresh instance identifier. */
export type Member = {
  id: string;
  instance: string;
  version: string;
  port: number;
  secret: string;
  feature: string;
  digest: string;
};

/** A generation identifies the whole membership, including followers. */
export type Snapshot = { generation: number; leader: Member | null; members: Member[] };

// Keep compatible additions at version 1. Older runtimes write only the
// columns they own, even when resuming after a newer runtime has been leader.
const schema = `
  CREATE TABLE election (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    generation INTEGER NOT NULL,
    leader TEXT
  ) STRICT;
  INSERT INTO election (singleton, generation) VALUES (1, 0);
  CREATE TABLE registrations (id TEXT PRIMARY KEY, instance TEXT NOT NULL UNIQUE) STRICT;
  CREATE TABLE members (
    id TEXT PRIMARY KEY, instance TEXT NOT NULL UNIQUE, version TEXT NOT NULL,
    port INTEGER NOT NULL, secret TEXT NOT NULL, feature TEXT NOT NULL,
    digest TEXT NOT NULL, expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX members_expiry ON members(expires);
  CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  PRAGMA user_version = 1;
`;

function elect(members: Member[], incumbent: string | null): Member | null {
  let leader: Member | null = null;
  let best: string[] | undefined;
  // Members are in id order, so only a tied incumbent can displace an equal.
  for (const candidate of members) {
    const version = parseVersion(candidate.version);
    const order = best ? compareVersions(version, best) : 1;
    if (order > 0 || (order === 0 && candidate.instance === incumbent)) {
      leader = candidate;
      best = version;
    }
  }
  return leader;
}

export class Superseded extends Error {}

/** Cross-process election and leader-owned persistent state. Lease times are in milliseconds. */
export class RuntimeStore {
  readonly #db: DatabaseSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    try {
      this.#db.exec("PRAGMA busy_timeout = 1000");
      this.#transaction(() => {});
    } catch (error) {
      this.close();
      throw error;
    }
  }

  #transaction<T>(run: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const version = this.#db.prepare("PRAGMA user_version").get()?.user_version;
      if (version === 0) this.#db.exec(schema);
      else if (version !== 1) throw new Error(`Unsupported runtime database version: ${version}`);
      const result = run();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #refresh(now: number, changed = false): Snapshot {
    const expired = this.#db.prepare("DELETE FROM members WHERE expires <= ?").run(now);
    const election = this.#db.prepare("SELECT generation, leader FROM election WHERE singleton = 1").get();
    if (!election || typeof election.generation !== "number" || (election.leader !== null && typeof election.leader !== "string")) {
      throw new Error("Invalid runtime election");
    }
    // The projected columns and STRICT table fix the shape at the SQLite boundary.
    const rows = this.#db.prepare("SELECT id, instance, version, port, secret, feature, digest FROM members ORDER BY id").all();
    const members = rows.map((row) => ({ ...row }) as Member);
    if (!changed && expired.changes === 0) {
      const leader = members.find((member) => member.instance === election.leader) ?? null;
      return { generation: election.generation, leader, members };
    }
    const leader = elect(members, election.leader);
    const generation = election.generation + 1;
    this.#db.prepare("UPDATE election SET generation = ?, leader = ? WHERE singleton = 1").run(generation, leader?.instance ?? null);
    return { generation, leader, members };
  }

  /** Replaces any earlier registration of the same plugin, including on downgrade. */
  join(member: Member, now: number, ttl: number): Snapshot {
    return this.#transaction(() => {
      // Remember the newest instance even after its lease and endpoint have been pruned.
      this.#db
        .prepare("INSERT INTO registrations (id, instance) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET instance = excluded.instance")
        .run(member.id, member.instance);
      return this.#register(member, now, ttl);
    });
  }

  #register(member: Member, now: number, ttl: number): Snapshot {
    const { id, instance, version, port, secret, feature, digest } = member;
    this.#db
      .prepare(`
        INSERT INTO members (id, instance, version, port, secret, feature, digest, expires)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET instance = excluded.instance, version = excluded.version,
          port = excluded.port, secret = excluded.secret, feature = excluded.feature,
          digest = excluded.digest, expires = excluded.expires
      `)
      .run(id, instance, version, port, secret, feature, digest, now + ttl);
    return this.#refresh(now, true);
  }

  /** Rejoin after sleeping through a lease, without displacing another instance. */
  recover(member: Member, now: number, ttl: number): Snapshot {
    return this.#transaction(() => {
      const current = this.#db
        .prepare("SELECT expires FROM registrations LEFT JOIN members USING (id, instance) WHERE id = ? AND instance = ?")
        .get(member.id, member.instance);
      if (!current) throw new Superseded("Runtime registration superseded or closed");
      if (current.expires === null || Number(current.expires) <= now) return this.#register(member, now, ttl);
      return this.#renew(member.instance, now, ttl);
    });
  }

  #renew(instance: string, now: number, ttl: number): Snapshot {
    this.#db.prepare("UPDATE members SET expires = ? WHERE instance = ? AND expires > ?").run(now + ttl, instance, now);
    return this.#refresh(now);
  }

  /** An expired or superseded registration cannot renew its lease. */
  beat(instance: string, now: number, ttl: number): Snapshot {
    const snapshot = this.#transaction(() => this.#renew(instance, now, ttl));
    if (!snapshot.members.some((member) => member.instance === instance)) throw new Error("Runtime registration expired or superseded");
    return snapshot;
  }

  leave(instance: string, now: number): Snapshot {
    return this.#transaction(() => {
      this.#db.prepare("DELETE FROM registrations WHERE instance = ?").run(instance);
      const result = this.#db.prepare("DELETE FROM members WHERE instance = ?").run(instance);
      return this.#refresh(now, result.changes > 0);
    });
  }

  snapshot(now: number): Snapshot {
    return this.#transaction(() => this.#refresh(now));
  }

  #asLeader<T>(generation: number, instance: string, run: () => T): T {
    const result = this.#transaction(() => {
      const current = this.#refresh(Date.now());
      if (current.generation !== generation || current.leader?.instance !== instance) return null;
      return { value: run() };
    });
    // Commit expiration and the resulting election even when denying access.
    if (!result) throw new Error("Stale runtime leader or generation");
    return result.value;
  }

  read(generation: number, instance: string): Record<string, string> {
    return this.#asLeader(generation, instance, () => {
      // Node 22's SQLite TEXT reader stops at an embedded NUL. Read the UTF-8 bytes intact.
      const rows = this.#db.prepare("SELECT CAST(key AS BLOB) AS key, CAST(value AS BLOB) AS value FROM state").all();
      return Object.fromEntries(
        rows.map(({ key, value }) => {
          if (!(key instanceof Uint8Array && value instanceof Uint8Array)) throw new Error("Invalid runtime state");
          return [Buffer.from(key).toString(), Buffer.from(value).toString()];
        }),
      );
    });
  }

  /** Apply all changes atomically. Null deletes a key, omitted keys are untouched. */
  commit(generation: number, instance: string, changes: Record<string, string | null>): void {
    this.#asLeader(generation, instance, () => {
      const put = this.#db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      const remove = this.#db.prepare("DELETE FROM state WHERE key = ?");
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) remove.run(key);
        else put.run(key, value);
      }
    });
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close();
  }
}
