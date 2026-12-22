import {Database} from 'bun:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {cacheMatches} from './match.js';

// Preserve the original first-party key. A JSON array can never collide
// with a validated serialized origin.
const storageKey=(origin,partition)=>partition==='default'?origin:JSON.stringify([partition,origin]);
const nameBytes = name => {
  if (typeof name !== 'string') throw new TypeError('Expected a cache name');
  return Buffer.from(name, 'utf16le');
};

/** Controller-owned CacheStorage. Origins and filenames come from the host.
 * SQLite transactions serialize batches across clients. References preserve
 * an opened Cache after its name is deleted, including across controllers.
 */
export class CacheStorageStore {
  #db;
  get usage() {
    return this.#db.query('SELECT coalesce(sum(length(request)+length(response)+coalesce(length(body),0)),0) AS size FROM entries').get().size;
  }
  usageFor(origin,partition='default') {
    return this.#db.query('SELECT coalesce(sum(length(request)+length(response)+coalesce(length(body),0)),0) AS size FROM entries JOIN caches ON cache_id=caches.id WHERE origin=?').get(storageKey(origin,partition)).size;
  }
  #beforeCommit;
  constructor(directory = null,beforeCommit=null) {
    this.#beforeCommit=beforeCommit;
    if (directory !== null) mkdirSync(directory, {recursive:true, mode:0o700});
    this.#db = new Database(directory === null ? ':memory:' : join(directory, 'cache-storage.sqlite'));
    this.#db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS caches (
        id INTEGER PRIMARY KEY, origin TEXT NOT NULL, name BLOB,
        UNIQUE(origin,name)
      );
      CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY, cache_id INTEGER NOT NULL REFERENCES caches(id) ON DELETE CASCADE,
        request TEXT NOT NULL, response TEXT NOT NULL, body BLOB
      );
      CREATE INDEX IF NOT EXISTS entries_cache ON entries(cache_id);
      CREATE TABLE IF NOT EXISTS owners (id TEXT PRIMARY KEY, pid INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS refs (
        owner TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
        cache_id INTEGER NOT NULL REFERENCES caches(id) ON DELETE CASCADE,
        PRIMARY KEY(owner,cache_id)
      );
    `);
    this.#db.transaction(() => {
      for (const owner of this.#db.query('SELECT id,pid FROM owners').all()) {
        try { process.kill(owner.pid, 0); }
        catch (error) {
          if (error.code === 'ESRCH') this.#db.query('DELETE FROM owners WHERE id=?').run(owner.id);
        }
      }
      this.#collect();
    }).immediate();
  }

  #collect() {
    this.#db.exec('DELETE FROM caches WHERE name IS NULL AND id NOT IN (SELECT cache_id FROM refs)');
  }

  bind(origin,partition='default') {
    if (typeof origin !== 'string' || origin === 'null' || new URL(origin).origin !== origin)
      throw new DOMException('Opaque or invalid cache origin', 'SecurityError');
    origin=storageKey(origin,partition);
    const owner = crypto.randomUUID(), handles = new Map();
    let closed = false;
    this.#db.query('INSERT INTO owners(id,pid) VALUES (?,?)').run(owner, process.pid);
    const entries = cacheId => this.#db.query('SELECT * FROM entries WHERE cache_id=? ORDER BY id').all(cacheId).map(row => ({
      id:row.id, request:JSON.parse(row.request), response:{...JSON.parse(row.response), body:row.body},
    }));
    const cacheIds = name => name === undefined
      ? this.#db.query('SELECT id FROM caches WHERE origin=? AND name IS NOT NULL ORDER BY id').all(origin)
      : this.#db.query('SELECT id FROM caches WHERE origin=? AND name=?').all(origin, nameBytes(name));
    const requireHandle = handle => {
      const id = handles.get(handle);
      if (id === undefined) throw new DOMException('Unknown Cache handle', 'InvalidStateError');
      return id;
    };
    const batch = (cacheId, incoming) => {
      if (!Array.isArray(incoming)) throw new TypeError('Invalid cache batch');
      const pending = [];
      for (const entry of incoming) {
        if (!entry?.request || !entry.response || entry.request.method !== 'GET'
          || !['http:', 'https:'].includes(new URL(entry.request.url).protocol)
          || !Array.isArray(entry.request.headers) || !Array.isArray(entry.response.headers)
          || (entry.response.body !== null && !(entry.response.body instanceof Uint8Array))
          || entry.response.status === 206 || new Headers(entry.response.headers).get('vary')?.split(',').some(v => v.trim() === '*'))
          throw new TypeError('Invalid cache entry');
        if (pending.some(previous => cacheMatches(previous, entry.request)))
          throw new DOMException('Duplicate request in cache batch', 'InvalidStateError');
        pending.push(entry);
      }
      for (const entry of pending) {
        for (const previous of entries(cacheId)) {
          if (cacheMatches(previous, entry.request)) this.#db.query('DELETE FROM entries WHERE id=?').run(previous.id);
        }
        const {body, ...response} = entry.response;
        this.#db.query('INSERT INTO entries(cache_id,request,response,body) VALUES (?,?,?,?)')
          .run(cacheId, JSON.stringify(entry.request), JSON.stringify(response), body);
      }
      this.#beforeCommit?.();
      return null;
    };
    const handle = message => {
      if (closed) throw new DOMException('Cache scope closed', 'AbortError');
      if (!message || typeof message !== 'object') throw new TypeError('Invalid cache operation');
      const {action, name, request, options = {}} = message;
      switch (action) {
        case 'open': {
          const bytes = nameBytes(name);
          this.#db.query('INSERT OR IGNORE INTO caches(origin,name) VALUES (?,?)').run(origin, bytes);
          const {id} = this.#db.query('SELECT id FROM caches WHERE origin=? AND name=?').get(origin, bytes);
          this.#db.query('INSERT OR IGNORE INTO refs(owner,cache_id) VALUES (?,?)').run(owner, id);
          return id;
        }
        case 'has': nameBytes(name); return cacheIds(name).length > 0;
        case 'storage-keys':
          return this.#db.query('SELECT name FROM caches WHERE origin=? AND name IS NOT NULL ORDER BY id')
            .all(origin).map(row => Buffer.from(row.name).toString('utf16le'));
        case 'storage-delete': {
          const result = this.#db.query('UPDATE caches SET name=NULL WHERE origin=? AND name=?').run(origin, nameBytes(name));
          this.#collect();
          return result.changes > 0;
        }
        case 'storage-match':
          for (const cache of cacheIds(options.cacheName)) {
            const match = entries(cache.id).find(entry => cacheMatches(entry, request, options));
            if (match) return match.response;
          }
          return null;
        case 'put': return batch(requireHandle(message.cache), message.entries);
        case 'match-all': return entries(requireHandle(message.cache))
          .filter(entry => cacheMatches(entry, request, options)).map(entry => entry.response);
        case 'keys': return entries(requireHandle(message.cache))
          .filter(entry => cacheMatches(entry, request, options)).map(entry => entry.request);
        case 'delete': {
          const matching = entries(requireHandle(message.cache)).filter(entry => cacheMatches(entry, request, options));
          for (const entry of matching) this.#db.query('DELETE FROM entries WHERE id=?').run(entry.id);
          return matching.length > 0;
        }
        default: throw new TypeError('Unknown cache operation');
      }
    };
    return {
      handle:message => {
        const result = this.#db.transaction(() => handle(message)).immediate();
        if (message.action !== 'open') return result;
        const token = crypto.randomUUID();
        handles.set(token, result);
        return token;
      },
      close:() => {
        if (closed) return;
        closed = true;
        handles.clear();
        this.#db.transaction(() => {
          this.#db.query('DELETE FROM owners WHERE id=?').run(owner);
          this.#collect();
        }).immediate();
      },
    };
  }

  close() { this.#db.close(); }
}
