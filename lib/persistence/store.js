// Only the storage worker opens these files. SQLite releases the writer
// reservation on process death, so a crash cannot leave a stale PID lock.
import { Database } from "bun:sqlite";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

const encode = text => Buffer.from(text, "utf16le");
const decode = bytes => Buffer.from(bytes).toString("utf16le");

export class ProfileStore {
  #files = [];
  #areas = new Map();
  #session;
  #tab;
  #lock;
  #cookies;
  #directory;

  #open(name,version=1) {
    const file = join(this.#directory, name + ".sqlite");
    closeSync(openSync(file, "a", 0o600));
    const db = new Database(file);
    this.#files.push(db);
    db.run("PRAGMA busy_timeout=0");
    if (db.query("PRAGMA user_version").get().user_version > version) throw Error("Unsupported profile version");
    return db;
  }

  #database(name, schema,version=1,migrate=null) {
    const db = this.#open(name,version);
    if (db.query("PRAGMA journal_mode=WAL").get().journal_mode !== "wal") throw Error("Profile requires SQLite WAL");
    db.run("PRAGMA synchronous=FULL");
    db.transaction(() => {
      const previous = db.query("PRAGMA user_version").get().user_version;
      if (migrate && previous && previous < version) migrate(db, schema);
      else db.exec(schema);
      db.run("PRAGMA user_version=" + version);
    })();
    return db;
  }

  open({ directory, restore, tab }) {
    this.#directory = directory;
    mkdirSync(directory, { recursive:true, mode:0o700 });
    this.#lock = this.#open("profile-lock");
    try { this.#lock.run("BEGIN IMMEDIATE"); }
    catch (error) {
      if (error.code === "SQLITE_BUSY") throw Error("Profile already in use");
      throw error;
    }
    const db = this.#cookies = this.#database("cookies", `
      CREATE TABLE IF NOT EXISTS cookies(
        name TEXT, domain TEXT, path TEXT, value TEXT, host_only INTEGER,
        secure INTEGER, http_only INTEGER, same_site TEXT, expires INTEGER,
        creation_time INTEGER, session_id TEXT, partition_key TEXT NOT NULL DEFAULT '',
        PRIMARY KEY(name,domain,host_only,path,partition_key));
      CREATE TABLE IF NOT EXISTS restore(id TEXT PRIMARY KEY, tab TEXT)`, 2, (db,schema)=>{
      // The old primary key cannot distinguish a host cookie from a
      // Domain cookie. Preserve existing rows as unpartitioned, in order.
      db.run("ALTER TABLE cookies RENAME TO cookies_v1");
      db.exec(schema);
      db.run("INSERT INTO cookies SELECT *, '' FROM cookies_v1 ORDER BY rowid");
      db.run("DROP TABLE cookies_v1");
    });
    // Consume the clean-shutdown marker before letting the browser write.
    // A crash can never cause a later launch to accept a partial snapshot.
    const prior = db.query("SELECT id,tab FROM restore").get();
    const resume = restore && prior?.id;
    this.#session = restore ? resume || crypto.randomUUID() : null;
    this.#tab = restore && tab ? tab : null;
    db.transaction(() => {
      db.run("DELETE FROM restore");
      db.run("DELETE FROM cookies WHERE expires<=? OR (session_id IS NOT NULL AND session_id IS NOT ?)", [Date.now(), resume || null]);
    })();
    if (this.#tab || prior?.tab) {
      const area = this.#area("session");
      if (!resume || prior.tab !== this.#tab || area.db.query("SELECT id FROM generation").get()?.id !== resume) {
        area.db.transaction(() => {
          area.db.run("DELETE FROM items");
          area.db.run("DELETE FROM generation");
          if (this.#tab) area.db.run("INSERT INTO generation VALUES(?)", [this.#session]);
        })();
      }
    }
    this.putCookie = db.query("INSERT OR REPLACE INTO cookies VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
    this.deleteCookie = db.query("DELETE FROM cookies WHERE name=? AND domain=? AND path=? AND host_only=? AND partition_key=?");
    return db.query("SELECT * FROM cookies ORDER BY creation_time,rowid").all().map(row => ({
      name:row.name, domain:row.domain, path:row.path, value:row.value,
      partitionKey:row.partition_key || undefined,
      hostOnly:!!row.host_only, secure:!!row.secure, httpOnly:!!row.http_only,
      sameSite:row.same_site, expires:row.expires ?? Infinity, created:row.creation_time,
    }));
  }

  #area(kind) {
    let area = this.#areas.get(kind);
    if (area) return area;
    // The shell owns one top-level tab. A generation is bound to its
    // frontend-supplied restore ID in cookies.sqlite, never to a URL.
    const db = this.#database(kind + "-storage", `
      CREATE TABLE IF NOT EXISTS items(
        partition TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL, key BLOB NOT NULL,
        value BLOB NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(partition,origin,key));
      CREATE INDEX IF NOT EXISTS item_order ON items(partition,origin,position);
      ${kind === "session" ? "CREATE TABLE IF NOT EXISTS generation(id TEXT)" : ""}`);
    area = {
      db,
      read: db.query("SELECT key,value,position FROM items WHERE partition='' AND origin=? ORDER BY position"),
      clear: db.query("DELETE FROM items WHERE partition='' AND origin=?"),
      remove: db.query("DELETE FROM items WHERE partition='' AND origin=? AND key=?"),
      put: db.query("INSERT OR REPLACE INTO items(origin,key,value,position) VALUES(?,?,?,?)"),
    };
    this.#areas.set(kind, area);
    return area;
  }

  read({ kind, origin }) {
    return this.#area(kind).read.all(origin).map(row => [decode(row.key), decode(row.value), row.position]);
  }

  write({ kind, changes }) {
    const area = kind === "cookie" ? null : this.#area(kind);
    const start = performance.now();
    (area?.db ?? this.#cookies).transaction(() => {
      for (const change of changes) {
        if (area) {
          const { origin, key, value, position } = change;
          if (key === null) area.clear.run(origin);
          else if (value === null) area.remove.run(origin, encode(key));
          else area.put.run(origin, encode(key), encode(value), position);
        } else {
          const { name, domain, path, value, hostOnly, secure, httpOnly, sameSite, expires, created } = change;
          const session = expires === Infinity;
          if (expires <= Date.now() || (session && !this.#session)) this.deleteCookie.run(name, domain, path, +hostOnly, change.partitionKey??"");
          else this.putCookie.run(name, domain, path, value, +hostOnly, +secure, +httpOnly, sameSite,
            session ? null : expires, created, session ? this.#session : null, change.partitionKey??"");
        }
      }
    })();
    return performance.now() - start;
  }

  clearTab() {
    if (this.#tab) this.#area("session").db.run("DELETE FROM items");
  }

  close({ clean = false } = {}) {
    try {
      if (clean && this.#session) this.#cookies.run("INSERT INTO restore VALUES(?,?)", [this.#session, this.#tab]);
    } finally {
      for (const db of this.#files.reverse()) db.close();
      this.#files.length = 0;
    }
  }
}
