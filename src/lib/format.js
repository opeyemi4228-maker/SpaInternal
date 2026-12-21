export const naira = (n, opts = {}) => {
  const v = Math.round(Number(n) || 0);
  if (opts.compact && Math.abs(v) >= 1000) {
    if (Math.abs(v) >= 1_000_000) return `₦${(v / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}m`;
    return `₦${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1).replace(/\.0$/, '')}k`;
  }
  return `₦${v.toLocaleString('en-NG')}`;
};

export const num = (n) => (Number(n) || 0).toLocaleString('en-NG');
export const pct = (n, d = 0) => `${(Number(n) || 0).toFixed(d)}%`;

/** Minutes from midnight → "3:00 pm" */
export const fmtTime = (mins) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h >= 12 ? 'pm' : 'am';
  const hh = ((h + 11) % 12) + 1;
  return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
};
export const fmtTimeShort = (mins) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hh = ((h + 11) % 12) + 1;
  return m ? `${hh}:${String(m).padStart(2, '0')}` : `${hh}${h >= 12 ? 'pm' : 'am'}`;
};
export const fmtDuration = (mins) => (mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}` : `${mins}m`);

/** Local ISO date (YYYY-MM-DD), not UTC. */
export const isoDate = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const parseDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (iso, n) => {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};
export const diffDays = (a, b) => Math.round((parseDate(a) - parseDate(b)) / 86400000);
export const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parseDate(iso).toLocaleDateString('en-GB', opts);
export const fmtDateLong = (iso) => fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateTime = (ts) =>
  new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const relDay = (iso, today) => {
  const d = diffDays(iso, today);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  if (d < 0 && d > -7) return `${-d} days ago`;
  return fmtDate(iso);
};
export const ago = (ts, nowTs) => {
  const s = Math.max(0, Math.round((nowTs - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export const initials = (name = '') =>
  name.replace(/^(Mrs?\.?|Ms\.?|Dr\.?)\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

const AV = ['#2b6458', '#8a5a2b', '#3f5f8f', '#7a4b6e', '#5c6b2e', '#9a4a3a', '#2f6f7a', '#6b5b95'];
export const avatarColor = (s = '') => AV[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];

let idSource = null; // { key, n: {}, r } while an action with a key runs (see lib/replay.js)
export const setIdSource = (key) => { idSource = key ? { key, n: {}, r: 0 } : null; };

export const uid = (p = 'id') => {
  if (idSource) { idSource.n[p] = (idSource.n[p] || 0) + 1; return `${p}_${idSource.key}-${idSource.n[p]}`; }
  return `${p}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
};

/** A random-looking upper-case code. With an action key it comes out the same on the device and the server. */
export const randomCode = (len = 4) => {
  let out = '';
  if (!idSource) { while (out.length < len) out += Math.random().toString(36).slice(2); return out.slice(0, len).toUpperCase(); }
  let h = 2166136261;
  for (const c of `${idSource.key}#${(idSource.r += 1)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  while (out.length < len) { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; out += (h % 36).toString(36); }
  return out.toUpperCase();
};
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
export const groupBy = (arr, f) => arr.reduce((m, x) => ((m[f(x)] ||= []).push(x), m), {});
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
