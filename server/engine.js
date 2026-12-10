/**
 * The data engine: holds the live state in memory, persists every change to SQLite,
 * and produces patches (what changed) for live updates.
 *
 * Storage: one row per entity (collection + id), plus one row per top-level setting object.
 * Every action runs synchronously against a copy of the state, so two requests can never
 * interleave: the second one always sees the first one's result (no double bookings).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS entities (coll TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (coll, id));
    CREATE INDEX IF NOT EXISTS entities_order ON entities (coll, seq);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, last_seen INTEGER NOT NULL, ip TEXT, agent TEXT);
    CREATE INDEX IF NOT EXISTS sessions_staff ON sessions (staff_id);
  `);
  return db;
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export class Engine {
  constructor(db) {
    this.db = db;
    this.state = null;
    this.rev = 0;
    this.cache = new Map(); // coll -> Map(id -> json)   |  '$meta' -> Map(key -> json)
    this.lo = 0; // next seq for items added at the start of a collection
    this.hi = 0; // next seq for items added at the end
    this.listeners = new Set();
    this.q = {
      upsert: db.prepare('INSERT INTO entities (coll, id, seq, data) VALUES (?, ?, ?, ?) ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data'),
      del: db.prepare('DELETE FROM entities WHERE coll = ? AND id = ?'),
      meta: db.prepare('INSERT INTO meta (key, data) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data'),
    };
  }

  /** Load from disk. Returns false when the database is empty. */
  load() {
    const metaRows = this.db.prepare('SELECT key, data FROM meta').all();
    if (!metaRows.length) return false;
    const state = {};
    const metaCache = new Map();
    for (const r of metaRows) { state[r.key] = JSON.parse(r.data); metaCache.set(r.key, r.data); }
    const collections = state.$collections || [];
    delete state.$collections;
    metaCache.delete('$collections');
    this.cache = new Map([['$meta', metaCache]]);
    for (const c of collections) { state[c] = []; this.cache.set(c, new Map()); }
    let lo = 0, hi = 0;
    for (const r of this.db.prepare('SELECT coll, id, seq, data FROM entities ORDER BY coll, seq').iterate()) {
      if (!state[r.coll]) { state[r.coll] = []; this.cache.set(r.coll, new Map()); }
      state[r.coll].push(JSON.parse(r.data));
      this.cache.get(r.coll).set(r.id, r.data);
      lo = Math.min(lo, r.seq); hi = Math.max(hi, r.seq);
    }
    this.lo = lo - 1; this.hi = hi + 1;
    this.state = state;
    return true;
  }

  /** Replace everything (first run, or an owner reset). */
  replaceAll(state) {
    const collections = Object.keys(state).filter((k) => Array.isArray(state[k]));
    this.cache = new Map([['$meta', new Map()]]);
    tx(this.db, () => {
      this.db.exec('DELETE FROM entities; DELETE FROM meta;');
      this.q.meta.run('$collections', JSON.stringify(collections));
      for (const [k, v] of Object.entries(state)) {
        if (Array.isArray(v)) {
          const m = new Map();
          v.forEach((e, i) => { const j = JSON.stringify(e); this.q.upsert.run(k, e.id, i, j); m.set(e.id, j); });
          this.cache.set(k, m);
        } else {
          const j = JSON.stringify(v);
          this.q.meta.run(k, j);
          this.cache.get('$meta').set(k, j);
        }
      }
    });
    this.lo = -1;
    this.hi = Math.max(0, ...collections.map((c) => state[c].length)) + 1;
    this.state = state;
    this.rev += 1;
    for (const l of this.listeners) l({ type: 'reset', rev: this.rev });
  }

  /**
   * Work out what changed between the live state and a draft.
   * ops: [{ coll, start: [..], end: [..], update: [..], del: [ids] }] and [{ meta: key, value }]
   */
  diff(next) {
    const ops = [];
    const writes = [];
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) {
        const old = this.cache.get(k) || new Map();
        const seen = new Set();
        const op = { coll: k, start: [], end: [], update: [], del: [] };
        let leading = true;
        for (const e of v) {
          if (!e || typeof e.id !== 'string') throw new Error(`Entity without id in ${k}`);
          if (seen.has(e.id)) throw new Error(`Duplicate id ${e.id} in ${k}`);
          seen.add(e.id);
          const j = JSON.stringify(e);
          const prev = old.get(e.id);
          if (prev === undefined) {
            (leading && old.size > 0 ? op.start : op.end).push(e);
            writes.push({ k, e, j, place: leading && old.size > 0 ? 'start' : 'end' });
          } else {
            leading = false;
            if (prev !== j) { op.update.push(e); writes.push({ k, e, j, place: 'keep' }); }
          }
        }
        for (const id of old.keys()) if (!seen.has(id)) { op.del.push(id); writes.push({ k, id, place: 'del' }); }
        if (op.start.length || op.end.length || op.update.length || op.del.length) ops.push(op);
        if (!this.cache.has(k)) writes.push({ k, place: 'newColl' });
      } else {
        const j = JSON.stringify(v);
        if (this.cache.get('$meta').get(k) !== j) { ops.push({ meta: k, value: v }); writes.push({ k, j, place: 'meta' }); }
      }
    }
    return { ops, writes };
  }

  /** Persist a draft as the new state. Returns the change, or null when nothing changed. */
  commit(next, info = {}) {
    const { ops, writes } = this.diff(next);
    if (!ops.length) { this.state = next; return null; }
    tx(this.db, () => {
      const startCount = {};
      for (const w of writes) if (w.place === 'start') startCount[w.k] = (startCount[w.k] || 0) + 1;
      const startSeq = {};
      for (const [k, n] of Object.entries(startCount)) { startSeq[k] = this.lo - n + 1; this.lo -= n; }
      let newColl = false;
      for (const w of writes) {
        if (w.place === 'meta') { this.q.meta.run(w.k, w.j); this.cache.get('$meta').set(w.k, w.j); continue; }
        if (w.place === 'newColl') { newColl = true; continue; }
        if (!this.cache.has(w.k)) this.cache.set(w.k, new Map());
        const c = this.cache.get(w.k);
        if (w.place === 'del') { this.q.del.run(w.k, w.id); c.delete(w.id); continue; }
        const seq = w.place === 'start' ? startSeq[w.k]++ : w.place === 'end' ? this.hi++ : 0;
        this.q.upsert.run(w.k, w.e.id, seq, w.j); // seq is ignored on update (ON CONFLICT keeps the old one)
        c.set(w.e.id, w.j);
      }
      if (newColl) this.q.meta.run('$collections', JSON.stringify(Object.keys(next).filter((k) => Array.isArray(next[k]))));
    });
    this.state = next;
    this.rev += 1;
    const change = { type: 'patch', rev: this.rev, ops, ...info };
    for (const l of this.listeners) l(change);
    return change;
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

/** Apply ops to a state object without mutating it (same code runs in the browser). */
export { applyOps } from '../src/store/patch.js';
