/**
 * Apply a server patch to a state object. Returns a new state; collections that did not change
 * keep their identity, so React memos that depend on them stay valid.
 */
export function applyOps(state, ops) {
  const next = { ...state };
  for (const op of ops) {
    if (op.meta) { next[op.meta] = op.value; continue; }
    const arr = next[op.coll] || [];
    const del = new Set(op.del);
    const upd = new Map(op.update.map((e) => [e.id, e]));
    // An entity the user could not see before may arrive as an update: add it at the end.
    const known = new Set();
    const middle = [];
    for (const e of arr) {
      if (del.has(e.id)) continue;
      known.add(e.id);
      middle.push(upd.get(e.id) ?? e);
    }
    const extra = op.update.filter((e) => !known.has(e.id));
    const start = op.start.filter((e) => !known.has(e.id));
    const end = op.end.filter((e) => !known.has(e.id));
    next[op.coll] = [...start, ...middle, ...end, ...extra];
  }
  return next;
}
