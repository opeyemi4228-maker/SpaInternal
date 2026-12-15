/**
 * The data engine: keeps the whole state in memory, saves every change to the database,
 * and records what changed (ops) for live updates.
 *
 * Built to run on serverless (Vercel) as well as on one machine:
 *  - Any number of server instances can run at once. Each keeps a copy of the state in memory
 *    and catches up from the `changes` table when another instance has written.
 *  - Writes are serialised by a row lock on `head` (Postgres) or an exclusive transaction
 *    (SQLite): an action always runs against the latest state, so two requests can never
 *    interleave (no double bookings), even on different instances.
 *
 * Storage: one row per entity (collection + id) ordered by seq, plus one row per top-level
 * setting object; `head` holds the revision and the next free seq numbers at both ends.
 */
import { applyOps } from '../src/store/patch.js';

export class Engine {
  constructor(db) {
    this.db = db;
    this.state = null;
    this.rev = 0;
    this.cache = new Map(); // coll -> Map(id -> json)   |  '$meta' -> Map(key -> json)
    this.queue = Promise.resolve(); // serialises this instance's writes
  }

  /* ---------------- Loading and catching up ---------------- */

  load({ head, meta, rows }) {
    const state = {};
    const metaCache = new Map();
    for (const r of meta) { state[r.key] = JSON.parse(r.data); metaCache.set(r.key, r.data); }
    const collections = state.$collections || [];
    delete state.$collections;
    metaCache.delete('$collections');
    this.cache = new Map([['$meta', metaCache]]);
    for (const c of collections) { state[c] = []; this.cache.set(c, new Map()); }
    for (const r of rows) {
      if (!state[r.coll]) { state[r.coll] = []; this.cache.set(r.coll, new Map()); }
      state[r.coll].push(JSON.parse(r.data));
      this.cache.get(r.coll).set(r.id, r.data);
    }
    this.state = state;
    this.rev = head?.rev ?? 0;
  }

  /** Apply a committed change (from this or another instance) to memory. */
  absorb(ops) {
    this.state = applyOps(this.state, ops);
    for (const op of ops) {
      if (op.meta) { this.cache.get('$meta').set(op.meta, JSON.stringify(op.value)); continue; }
      if (!this.cache.has(op.coll)) this.cache.set(op.coll, new Map());
      const c = this.cache.get(op.coll);
      for (const e of [...op.start, ...op.end, ...op.update]) c.set(e.id, JSON.stringify(e));
      for (const id of op.del) c.delete(id);
    }
  }

  /** Bring memory up to `target` using the change log, or reload everything if that is not possible. */
  async catchUp(src, target) {
    if (this.state && target > this.rev) {
      const list = await src.changesSince(this.rev);
      const usable = list.length && list[0].rev === this.rev + 1 && list.at(-1).rev >= target && !list.some((c) => c.ops === '"reset"');
      if (usable) {
        for (const c of list) { this.absorb(JSON.parse(c.ops)); this.rev = c.rev; }
        return;
      }
    }
    if (!this.state || target !== this.rev) this.load(await src.loadAll());
  }

  /** Cheap check (one small query) that memory matches the database. */
  async sync() {
    const rev = await this.db.headRev();
    if (rev == null) throw new Error('The database is empty.');
    if (!this.state || rev !== this.rev) await this.catchUp(this.db, rev);
  }

  /* ---------------- Writing ---------------- */

  /** Run writes one at a time on this instance (the database lock covers other instances). */
  serial(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * Work out what changed between memory and a draft.
   * ops: [{ coll, start: [..], end: [..], update: [..], del: [ids] }] and [{ meta: key, value }]
   */
  diff(next) {
    const ops = [];
    const writes = [];
    let newColl = false;
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) {
        const old = this.cache.get(k) || new Map();
        if (!this.cache.has(k)) newColl = true;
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
            const place = leading && old.size > 0 ? 'start' : 'end';
            op[place].push(e);
            writes.push({ k, id: e.id, j, place });
          } else {
            leading = false;
            if (prev !== j) { op.update.push(e); writes.push({ k, id: e.id, j, place: 'keep' }); }
          }
        }
        for (const id of old.keys()) if (!seen.has(id)) { op.del.push(id); writes.push({ k, id, place: 'del' }); }
        if (op.start.length || op.end.length || op.update.length || op.del.length) ops.push(op);
      } else {
        const j = JSON.stringify(v);
        if (this.cache.get('$meta').get(k) !== j) { ops.push({ meta: k, value: v }); writes.push({ k, j, place: 'meta' }); }
      }
    }
    return { ops, writes, newColl };
  }

  /**
   * Run `fn(draft)` against the latest state and save what it changed.
   * fn returns anything; { abort: true } means "change nothing".
   * Resolves to { out, change } where change is { rev, ops } or null when nothing changed.
   */
  mutate(fn) {
    return this.serial(() => this.db.tx(async (t) => {
      const head = await t.lockHead();
      if (!head) throw new Error('The database is empty.');
      if (!this.state || head.rev !== this.rev) await this.catchUp(t, head.rev);
      const draft = structuredClone(this.state);
      const out = await fn(draft);
      if (out?.abort) return { out, change: null };
      const { ops, writes, newColl } = this.diff(draft);
      if (!ops.length) return { out, change: null };

      let { lo, hi } = head;
      const startCount = {};
      for (const w of writes) if (w.place === 'start') startCount[w.k] = (startCount[w.k] || 0) + 1;
      const startSeq = {};
      for (const [k, n] of Object.entries(startCount)) { startSeq[k] = lo - n + 1; lo -= n; }
      const rows = [];
      const dels = [];
      for (const w of writes) {
        if (w.place === 'meta') await t.meta(w.k, w.j);
        else if (w.place === 'del') dels.push({ coll: w.k, id: w.id });
        else rows.push({ coll: w.k, id: w.id, seq: w.place === 'start' ? startSeq[w.k]++ : w.place === 'end' ? hi++ : 0, data: w.j });
      }
      await t.upsertMany(rows); // seq is ignored on update (the old one is kept)
      await t.delMany(dels);
      if (newColl) await t.meta('$collections', JSON.stringify(Object.keys(draft).filter((k) => Array.isArray(draft[k]))));
      const rev = head.rev + 1;
      await t.setHead(rev, lo, hi);
      await t.addChange(rev, JSON.stringify(ops));
      return { out, change: { rev, ops }, draft, writes };
    }).then((r) => {
      // Only after the transaction committed: memory follows the database.
      if (r.change) {
        this.state = r.draft;
        for (const w of r.writes) {
          if (w.place === 'meta') { this.cache.get('$meta').set(w.k, w.j); continue; }
          if (!this.cache.has(w.k)) this.cache.set(w.k, new Map());
          if (w.place === 'del') this.cache.get(w.k).delete(w.id); else this.cache.get(w.k).set(w.id, w.j);
        }
        this.rev = r.change.rev;
      }
      return { out: r.out, change: r.change };
    }));
  }

  /** Replace everything: first run on an empty database, or an owner's demo reset. */
  replaceAll(state) {
    return this.serial(() => this.db.tx(async (t) => {
      await t.lockEmpty();
      const head = await t.lockHead();
      const rev = (head?.rev ?? 0) + 1;
      const collections = Object.keys(state).filter((k) => Array.isArray(state[k]));
      await t.clearAll();
      await t.meta('$collections', JSON.stringify(collections));
      const rows = [];
      let hi = 0;
      for (const [k, v] of Object.entries(state)) {
        if (Array.isArray(v)) { v.forEach((e, i) => rows.push({ coll: k, id: e.id, seq: i, data: JSON.stringify(e) })); hi = Math.max(hi, v.length); }
        else await t.meta(k, JSON.stringify(v));
      }
      await t.upsertMany(rows);
      await t.setHead(rev, -1, hi + 1);
      await t.addChange(rev, '"reset"'); // tells other instances and browsers to reload
      return t.loadAll();
    }).then((all) => { this.load(all); return this.rev; }));
  }

  /** Seed an empty database exactly once, even when several instances start together. */
  seedIfEmpty(build) {
    return this.serial(() => this.db.tx(async (t) => {
      await t.lockEmpty();
      if (!(await t.isEmpty())) return false;
      return true;
    })).then(async (empty) => {
      if (!empty) return false;
      const state = await build();
      // Check again inside the write: another instance may have seeded meanwhile.
      return this.serial(() => this.db.tx(async (t) => {
        await t.lockEmpty();
        if (!(await t.isEmpty())) return false;
        const collections = Object.keys(state).filter((k) => Array.isArray(state[k]));
        await t.clearAll();
        await t.meta('$collections', JSON.stringify(collections));
        const rows = [];
        let hi = 0;
        for (const [k, v] of Object.entries(state)) {
          if (Array.isArray(v)) { v.forEach((e, i) => rows.push({ coll: k, id: e.id, seq: i, data: JSON.stringify(e) })); hi = Math.max(hi, v.length); }
          else await t.meta(k, JSON.stringify(v));
        }
        await t.upsertMany(rows);
        await t.setHead(1, -1, hi + 1);
        return true;
      }));
    });
  }
}
