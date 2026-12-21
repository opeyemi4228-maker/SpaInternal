/**
 * Storage for the engine, sessions and attempt limits.
 *
 *  - Postgres when DATABASE_URL (or POSTGRES_URL) is set: what runs on Vercel (Neon, Supabase, …).
 *  - A local SQLite file otherwise (DB_FILE, default data/spa.db): no setup on a laptop.
 *
 * Both expose the same async interface. Entity rows keep the exact JSON text so the engine can
 * tell what changed by comparing strings. Every committed change is also kept in `changes`
 * (revision + ops), so a server instance that is behind can catch up without reloading
 * everything, and browsers can poll for what changed since their revision.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const KEEP_CHANGES = 1000;
const BULK = 500;

export const databaseUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

export async function openDb() {
  const url = databaseUrl();
  if (url) return openPostgres(url);
  if (process.env.VERCEL) {
    const e = new Error('No database is connected. In Vercel, open Storage, add a Postgres database (for example Neon) to this project, then redeploy.');
    e.setup = true;
    throw e;
  }
  return openSqlite(process.env.DB_FILE || join(process.cwd(), 'data', 'spa.db'));
}

/* ------------------------------------------------------------------ Postgres */

async function openPostgres(url) {
  const { default: postgres } = await import('postgres');
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, {
    max: 3,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false, // works through poolers (Neon, Supabase, PgBouncer)
    ssl: local || /sslmode=disable/.test(url) ? false : 'require',
    onnotice: () => {},
  });

  const ops = (q) => ({
    async lockHead() {
      const [h] = await q`SELECT rev, lo, hi FROM head WHERE id = 1 FOR UPDATE`;
      return h ? { rev: Number(h.rev), lo: Number(h.lo), hi: Number(h.hi) } : null;
    },
    async lockEmpty() { await q`SELECT pg_advisory_xact_lock(42281)`; },
    async isEmpty() { const [r] = await q`SELECT count(*)::int AS n FROM head`; return r.n === 0; },
    async loadAll() {
      const [h] = await q`SELECT rev, lo, hi FROM head WHERE id = 1`;
      const meta = await q`SELECT key, data FROM meta`;
      const rows = await q`SELECT coll, id, data FROM entities ORDER BY coll, seq`;
      return { head: h ? { rev: Number(h.rev), lo: Number(h.lo), hi: Number(h.hi) } : null, meta, rows };
    },
    async changesSince(rev) {
      const rows = await q`SELECT rev, ops FROM changes WHERE rev > ${rev} ORDER BY rev`;
      return rows.map((r) => ({ rev: Number(r.rev), ops: r.ops }));
    },
    async upsertMany(rows) {
      for (let i = 0; i < rows.length; i += BULK) {
        const part = rows.slice(i, i + BULK);
        await q`INSERT INTO entities ${q(part, 'coll', 'id', 'seq', 'data')} ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data`;
      }
    },
    async delMany(keys) {
      for (const k of keys) await q`DELETE FROM entities WHERE coll = ${k.coll} AND id = ${k.id}`;
    },
    async meta(key, data) { await q`INSERT INTO meta (key, data) VALUES (${key}, ${data}) ON CONFLICT (key) DO UPDATE SET data = excluded.data`; },
    async clearAll() { await q`DELETE FROM entities`; await q`DELETE FROM meta`; await q`DELETE FROM changes`; await q`DELETE FROM files`; },
    async setHead(rev, lo, hi) {
      await q`INSERT INTO head (id, rev, lo, hi) VALUES (1, ${rev}, ${lo}, ${hi}) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, lo = excluded.lo, hi = excluded.hi`;
    },
    async addChange(rev, opsJson) {
      await q`INSERT INTO changes (rev, ops) VALUES (${rev}, ${opsJson})`;
      if (rev % 100 === 0) await q`DELETE FROM changes WHERE rev <= ${rev - KEEP_CHANGES}`;
    },
  });

  const db = {
    kind: 'postgres',
    async init() {
      await sql.begin(async (q) => {
        await q`SELECT pg_advisory_xact_lock(42280)`; // two cold starts must not create tables at once
        await q.unsafe(`
          CREATE TABLE IF NOT EXISTS entities (coll TEXT NOT NULL, id TEXT NOT NULL, seq BIGINT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (coll, id));
          CREATE INDEX IF NOT EXISTS entities_order ON entities (coll, seq);
          CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS head (id INT PRIMARY KEY, rev BIGINT NOT NULL, lo BIGINT NOT NULL, hi BIGINT NOT NULL);
          CREATE TABLE IF NOT EXISTS changes (rev BIGINT PRIMARY KEY, ops TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, created BIGINT NOT NULL, expires BIGINT NOT NULL, last_seen BIGINT NOT NULL, ip TEXT, agent TEXT);
          CREATE INDEX IF NOT EXISTS sessions_staff ON sessions (staff_id);
          CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, ts BIGINT NOT NULL);
          CREATE INDEX IF NOT EXISTS hits_key ON hits (key, ts);
          CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        `);
      });
    },
    async headRev() { const [h] = await sql`SELECT rev FROM head WHERE id = 1`; return h ? Number(h.rev) : null; },
    ...pick(ops(sql), ['loadAll', 'changesSince']),
    tx: (fn) => sql.begin((q) => fn(ops(q))),

    sessions: {
      async insert(r) { await sql`INSERT INTO sessions (token_hash, staff_id, created, expires, last_seen, ip, agent) VALUES (${r.tokenHash}, ${r.staffId}, ${r.created}, ${r.expires}, ${r.lastSeen}, ${r.ip}, ${r.agent})`; },
      async get(hash) { const [r] = await sql`SELECT * FROM sessions WHERE token_hash = ${hash}`; return r ? num(r) : null; },
      async touch(hash, now, expires) { await sql`UPDATE sessions SET last_seen = ${now}, expires = ${expires} WHERE token_hash = ${hash}`; },
      async del(hash) { await sql`DELETE FROM sessions WHERE token_hash = ${hash}`; },
      async delStaff(staffId, exceptHash) {
        if (exceptHash) await sql`DELETE FROM sessions WHERE staff_id = ${staffId} AND token_hash <> ${exceptHash}`;
        else await sql`DELETE FROM sessions WHERE staff_id = ${staffId}`;
      },
      async staffWithSessions() { return (await sql`SELECT DISTINCT staff_id FROM sessions`).map((r) => r.staff_id); },
      async purge(now) { await sql`DELETE FROM sessions WHERE expires < ${now}`; },
    },
    // Client photos (JPEG, base64). Kept apart from the shared data so they only travel when someone allowed opens one.
    files: {
      async put(id, data) { await sql`INSERT INTO files (id, data) VALUES (${id}, ${data})`; },
      async get(id) { const [r] = await sql`SELECT data FROM files WHERE id = ${id}`; return r?.data ?? null; },
      async del(id) { await sql`DELETE FROM files WHERE id = ${id}`; },
    },
    hits: {
      async count(key, since) { const [r] = await sql`SELECT count(*)::int AS n FROM hits WHERE key = ${key} AND ts > ${since}`; return r.n; },
      async add(key, ts) { await sql`INSERT INTO hits (key, ts) VALUES (${key}, ${ts})`; },
      async clear(key) { await sql`DELETE FROM hits WHERE key = ${key}`; },
      async purge(before) { await sql`DELETE FROM hits WHERE ts < ${before}`; },
    },
  };
  return db;
}

const num = (r) => ({ ...r, created: Number(r.created), expires: Number(r.expires), last_seen: Number(r.last_seen) });
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

/* ------------------------------------------------------------------ SQLite (local) */

async function openSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS entities (coll TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (coll, id));
    CREATE INDEX IF NOT EXISTS entities_order ON entities (coll, seq);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS head (id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, lo INTEGER NOT NULL, hi INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (rev INTEGER PRIMARY KEY, ops TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, last_seen INTEGER NOT NULL, ip TEXT, agent TEXT);
    CREATE INDEX IF NOT EXISTS sessions_staff ON sessions (staff_id);
    CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, ts INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS hits_key ON hits (key, ts);
    CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  `);
  // Databases from the old Express server have entities and meta but no head row yet.
  const hasHead = d.prepare('SELECT 1 FROM head WHERE id = 1').get();
  const hasData = d.prepare('SELECT 1 FROM meta LIMIT 1').get();
  if (!hasHead && hasData) {
    const r = d.prepare('SELECT min(seq) lo, max(seq) hi FROM entities').get();
    d.prepare('INSERT INTO head (id, rev, lo, hi) VALUES (1, 1, ?, ?)').run((r.lo ?? 0) - 1, (r.hi ?? 0) + 1);
  }
  const p = (s) => d.prepare(s);
  const q = {
    head: p('SELECT rev, lo, hi FROM head WHERE id = 1'),
    meta: p('SELECT key, data FROM meta'),
    rows: p('SELECT coll, id, data FROM entities ORDER BY coll, seq'),
    changes: p('SELECT rev, ops FROM changes WHERE rev > ? ORDER BY rev'),
    upsert: p('INSERT INTO entities (coll, id, seq, data) VALUES (?, ?, ?, ?) ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data'),
    del: p('DELETE FROM entities WHERE coll = ? AND id = ?'),
    setMeta: p('INSERT INTO meta (key, data) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data'),
    setHead: p('INSERT INTO head (id, rev, lo, hi) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, lo = excluded.lo, hi = excluded.hi'),
    addChange: p('INSERT INTO changes (rev, ops) VALUES (?, ?)'),
    prune: p('DELETE FROM changes WHERE rev <= ?'),
  };
  const head = () => { const h = q.head.get(); return h ? { rev: Number(h.rev), lo: Number(h.lo), hi: Number(h.hi) } : null; };
  const t = {
    async lockHead() { return head(); },
    async lockEmpty() {},
    async isEmpty() { return !head(); },
    async loadAll() { return { head: head(), meta: q.meta.all(), rows: q.rows.all() }; },
    async changesSince(rev) { return q.changes.all(rev).map((r) => ({ rev: Number(r.rev), ops: r.ops })); },
    async upsertMany(rows) { for (const r of rows) q.upsert.run(r.coll, r.id, r.seq, r.data); },
    async delMany(keys) { for (const k of keys) q.del.run(k.coll, k.id); },
    async meta(key, data) { q.setMeta.run(key, data); },
    async clearAll() { d.exec('DELETE FROM entities; DELETE FROM meta; DELETE FROM changes; DELETE FROM files;'); },
    async setHead(rev, lo, hi) { q.setHead.run(rev, lo, hi); },
    async addChange(rev, opsJson) { q.addChange.run(rev, opsJson); if (rev % 100 === 0) q.prune.run(rev - KEEP_CHANGES); },
  };
  const s = {
    insert: p('INSERT INTO sessions (token_hash, staff_id, created, expires, last_seen, ip, agent) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    get: p('SELECT * FROM sessions WHERE token_hash = ?'),
    touch: p('UPDATE sessions SET last_seen = ?, expires = ? WHERE token_hash = ?'),
    del: p('DELETE FROM sessions WHERE token_hash = ?'),
    delStaff: p('DELETE FROM sessions WHERE staff_id = ?'),
    delStaffExcept: p('DELETE FROM sessions WHERE staff_id = ? AND token_hash != ?'),
    staff: p('SELECT DISTINCT staff_id FROM sessions'),
    purge: p('DELETE FROM sessions WHERE expires < ?'),
    hitCount: p('SELECT count(*) n FROM hits WHERE key = ? AND ts > ?'),
    hitAdd: p('INSERT INTO hits (key, ts) VALUES (?, ?)'),
    hitClear: p('DELETE FROM hits WHERE key = ?'),
    hitPurge: p('DELETE FROM hits WHERE ts < ?'),
  };
  return {
    kind: 'sqlite',
    async init() {},
    async headRev() { return head()?.rev ?? null; },
    loadAll: t.loadAll,
    changesSince: t.changesSince,
    // node:sqlite is synchronous: nothing else can run between these statements except at awaits
    // of already-settled promises, and the engine also serialises its own writes.
    async tx(fn) {
      d.exec('BEGIN IMMEDIATE');
      try { const r = await fn(t); d.exec('COMMIT'); return r; } catch (e) { d.exec('ROLLBACK'); throw e; }
    },
    sessions: {
      async insert(r) { s.insert.run(r.tokenHash, r.staffId, r.created, r.expires, r.lastSeen, r.ip, r.agent); },
      async get(hash) { return s.get.get(hash) ?? null; },
      async touch(hash, now, expires) { s.touch.run(now, expires, hash); },
      async del(hash) { s.del.run(hash); },
      async delStaff(staffId, exceptHash) { if (exceptHash) s.delStaffExcept.run(staffId, exceptHash); else s.delStaff.run(staffId); },
      async staffWithSessions() { return s.staff.all().map((r) => r.staff_id); },
      async purge(now) { s.purge.run(now); },
    },
    files: {
      async put(id, data) { d.prepare('INSERT INTO files (id, data) VALUES (?, ?)').run(id, data); },
      async get(id) { return d.prepare('SELECT data FROM files WHERE id = ?').get(id)?.data ?? null; },
      async del(id) { d.prepare('DELETE FROM files WHERE id = ?').run(id); },
    },
    hits: {
      async count(key, since) { return Number(s.hitCount.get(key, since).n); },
      async add(key, ts) { s.hitAdd.run(key, ts); },
      async clear(key) { s.hitClear.run(key); },
      async purge(before) { s.hitPurge.run(before); },
    },
  };
}
