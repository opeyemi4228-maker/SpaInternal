/**
 * Rejuvenating Spa — Operations Platform API.
 *
 *   POST /api/login            { email, password }        -> sets an HttpOnly session cookie
 *   POST /api/logout
 *   GET  /api/config                                       -> demo accounts (demo mode only)
 *   GET  /api/state                                        -> everything this user may see, plus the revision
 *   GET  /api/stream                                       -> Server-Sent Events: live patches for this user
 *   POST /api/actions/:name    { args, approval?: { pin } } -> run one domain action (src/store/actions.js)
 *   POST /api/account/password { current, next }
 *   GET  /api/admin/export                                 -> owner: full JSON export (no secrets)
 *   POST /api/admin/reset                                  -> owner, demo mode: fresh sample data
 *
 * Environment: PORT (8787), DB_FILE (data/spa.db), DEMO (1 = sample data and demo logins),
 *              OWNER_EMAIL / OWNER_PASSWORD (first run with DEMO=0), SERVE_DIST (1 = serve the built app).
 */
import express from 'express';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openDb, Engine } from './engine.js';
import { createAuth, hashSecret, verifySecret } from './auth.js';
import { viewState, viewOps, viewEntity, viewContext } from './redact.js';
import { buildSeed } from '../src/data/seed.js';
import { ACTIONS, permissionError, setBookingStatus } from '../src/store/actions.js';
import { getNow, nowTs } from '../src/lib/clock.js';
import { uid } from '../src/lib/format.js';
import { can } from '../src/lib/permissions.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);
const DEMO = process.env.DEMO !== '0';
const DEMO_PASSWORD = 'spa-demo-2026';
const DEMO_PINS = { owner: '1357', manager: '2468' };
const DB_FILE = process.env.DB_FILE || join(ROOT, 'data', 'spa.db');

const db = openDb(DB_FILE);
const engine = new Engine(db);
const auth = createAuth(db, engine);
const SYSTEM = { id: 'system', name: 'System', role: 'owner' };

/* ---------------- Seeding ---------------- */
function prepareSeed() {
  const s = buildSeed();
  const ownerPassword = process.env.OWNER_PASSWORD;
  if (!DEMO && (!ownerPassword || ownerPassword.length < 10)) {
    console.error('First run with DEMO=0 needs OWNER_PASSWORD (10+ characters) and optionally OWNER_EMAIL.');
    process.exit(1);
  }
  for (const st of s.staff) {
    const pw = DEMO ? DEMO_PASSWORD : st.role === 'owner' ? ownerPassword : randomBytes(18).toString('base64url');
    st.passwordHash = hashSecret(pw);
    if (DEMO && DEMO_PINS[st.role]) st.pinHash = hashSecret(DEMO_PINS[st.role]);
    if (!DEMO && st.role === 'owner' && process.env.OWNER_EMAIL) st.email = process.env.OWNER_EMAIL.toLowerCase();
    delete st.pin;
  }
  delete s.settings.managerPin;
  s.settings.autoNoShow ??= false;
  s.messageLog ||= [];
  s.proposals ||= [];
  s.campaigns ||= [];
  s.stockMoves ||= [];
  return s;
}

if (!engine.load()) {
  console.log('Empty database: creating sample data…');
  engine.replaceAll(prepareSeed());
}
console.log(`Loaded ${engine.state.bookings.length} bookings, ${engine.state.clients.length} clients from ${DB_FILE}`);

/* ---------------- Running actions ---------------- */
function execute(user, name, args, approvedBy = null) {
  const draft = structuredClone(engine.state);
  const h = {
    user, now: getNow(), approvedBy, hashSecret,
    revokeSessions: (staffId) => pendingRevokes.push(staffId),
    audit: (action, entity, before = '—', after = '—') =>
      draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: user.id, action, entity: String(entity ?? '—'), before: String(before), after: String(after) }),
  };
  const pendingRevokes = [];
  const result = ACTIONS[name].run(draft, h, args) ?? {};
  if (result.abort) return { result };
  const change = engine.commit(draft, { by: user.id, action: name });
  for (const id of pendingRevokes) auth.revokeSessions(id);
  return { result, change };
}

/* ---------------- Live updates (SSE) ---------------- */
const streams = new Set(); // { res, staffId, role, tokenHash }
const send = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

engine.subscribe((change) => {
  for (const c of streams) {
    if (change.type === 'reset') { send(c.res, 'reset', { rev: change.rev }); continue; }
    const user = engine.state.staff.find((s) => s.id === c.staffId);
    if (!user || !user.active) { send(c.res, 'revoked', {}); c.res.end(); streams.delete(c); continue; }
    if (user.role !== c.role) { c.role = user.role; send(c.res, 'reset', { rev: change.rev }); continue; }
    send(c.res, 'patch', { rev: change.rev, ops: viewOps(change.ops, engine.state, user) ?? [] });
  }
});
auth.onRevoke((staffId, exceptTokenHash) => {
  for (const c of streams) if (staffId === null || (c.staffId === staffId && c.tokenHash !== exceptTokenHash)) { send(c.res, 'revoked', {}); c.res.end(); streams.delete(c); }
});

/* ---------------- Background jobs ---------------- */
function runSystem(fn, label) {
  const draft = structuredClone(engine.state);
  const h = {
    user: SYSTEM, now: getNow(), approvedBy: null,
    audit: (action, entity, before = '—', after = '—') => draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: 'system', action, entity: String(entity), before: String(before), after: String(after) }),
  };
  const n = fn(draft, h);
  if (n) { engine.commit(draft, { by: 'system', action: label }); console.log(`[job] ${label}: ${n}`); }
}

function jobs() {
  try {
    const now = getNow();
    // 1. Release payment holds that expired (online deposits not paid in time).
    runSystem((s, h) => {
      let n = 0;
      for (const b of s.bookings) if (b.status === 'pending' && b.holdUntil && b.holdUntil < now.ts) { if (!setBookingStatus(s, h, b.id, 'cancelled', { reason: 'Payment timeout', system: true }).abort) n++; }
      return n;
    }, 'hold-expiry');
    // 2. Optional: mark no-shows automatically once the grace period passes.
    if (engine.state.settings.autoNoShow) runSystem((s, h) => {
      let n = 0;
      for (const b of s.bookings) if (b.date === now.today && ['booked', 'confirmed'].includes(b.status) && b.start + s.settings.noShowAfterMins < now.mins) { if (!setBookingStatus(s, h, b.id, 'no_show', { system: true }).abort) n++; }
      return n;
    }, 'auto-no-show');
    // 3. Demo only: start a fresh sample day when the date changes (DEMO_ROLLOVER=1).
    if (DEMO && process.env.DEMO_ROLLOVER === '1' && engine.state.seededFor !== now.today) engine.replaceAll(prepareSeed());
    auth.purge();
  } catch (e) { console.error('[job] failed', e); }
}
setInterval(jobs, 20000).unref();
jobs();

/* ---------------- HTTP ---------------- */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use('/api', express.json({ limit: '1mb' }));
// Only JSON posts: a cross-site form can't send this content type without a CORS preflight.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'Send JSON.' });
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const requireUser = (req, res, next) => {
  const s = auth.session(req);
  if (!s) return res.status(401).json({ error: 'Please sign in.' });
  req.user = s.staff;
  req.tokenHash = s.tokenHash;
  next();
};
const me = (user) => viewEntity('staff', user, viewContext(engine.state, user));

app.get('/api/config', (req, res) => {
  res.json({
    demo: DEMO,
    branch: engine.state.branch?.name,
    demoAccounts: DEMO ? engine.state.staff.filter((s) => s.active).map((s) => ({ name: s.name, role: s.role, title: s.title, email: s.email })) : [],
    demoPassword: DEMO ? DEMO_PASSWORD : null,
    demoPins: DEMO ? DEMO_PINS : null,
  });
});

app.post('/api/login', (req, res) => {
  const r = auth.login(req, res, req.body?.email, req.body?.password);
  if (r.error) return res.status(r.status).json({ error: r.error });
  runSystem((s, h) => { h.audit('user.login', r.staff.name); s.audit[0].userId = r.staff.id; return 1; }, 'login');
  res.json({ user: me(r.staff) });
});

app.post('/api/logout', (req, res) => { auth.logout(req, res); res.json({ ok: true }); });

app.get('/api/me', requireUser, (req, res) => res.json({ user: me(req.user) }));

app.get('/api/state', requireUser, (req, res) => {
  const body = JSON.stringify({ rev: engine.rev, user: me(req.user), state: viewState(engine.state, req.user) });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    res.setHeader('Content-Encoding', 'gzip');
    return res.end(gzipSync(body, { level: 6 }));
  }
  res.end(body);
});

app.get('/api/stream', requireUser, (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const c = { res, staffId: req.user.id, role: req.user.role, tokenHash: req.tokenHash };
  streams.add(c);
  send(res, 'hello', { rev: engine.rev });
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  res.on('close', () => { clearInterval(ping); streams.delete(c); });
});

app.post('/api/actions/:name', requireUser, (req, res) => {
  const name = req.params.name;
  const def = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  const args = req.body?.args && typeof req.body.args === 'object' ? req.body.args : {};
  const user = req.user;
  const denied = permissionError(def, engine.state, user, args);
  if (denied) return res.status(def ? 403 : 404).json({ error: denied });

  let approvedBy = null;
  const reason = def.approval?.(engine.state, user, args);
  if (reason) {
    const pin = req.body?.approval?.pin;
    if (!pin) return res.status(409).json({ needApproval: reason });
    const a = auth.approve(user, pin);
    if (a.error) return res.status(409).json({ needApproval: reason, error: a.error });
    approvedBy = a.approvedBy;
  }

  try {
    const { result, change } = execute(user, name, args, approvedBy);
    if (result.abort) return res.status(422).json({ error: result.error, errors: result.errors });
    const ops = change ? viewOps(change.ops, engine.state, engine.state.staff.find((s) => s.id === user.id) ?? user) ?? [] : null;
    res.json({ ok: true, result, rev: change?.rev ?? null, ops });
  } catch (e) {
    console.error(`[action ${name}]`, e);
    res.status(500).json({ error: 'Something went wrong on the server. Nothing was saved.' });
  }
});

app.post('/api/account/password', requireUser, (req, res) => {
  const { current, next } = req.body || {};
  const user = req.user;
  if (!verifySecret(String(current || ''), user.passwordHash)) return res.status(400).json({ error: 'Your current password is incorrect.' });
  if (String(next || '').length < 8) return res.status(400).json({ error: 'Use at least 8 characters.' });
  const draft = structuredClone(engine.state);
  draft.staff.find((s) => s.id === user.id).passwordHash = hashSecret(String(next));
  draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: user.id, action: 'user.password', entity: user.name, before: '—', after: 'changed' });
  engine.commit(draft, { by: user.id, action: 'password' });
  auth.revokeSessions(user.id, req.tokenHash); // sign out other devices
  res.json({ ok: true });
});

app.get('/api/admin/export', requireUser, (req, res) => {
  if (!can(req.user.role, 'settings')) return res.status(403).json({ error: 'Only the owner can export all data.' });
  runSystem((st, h) => { h.audit('data.export', 'Full JSON export'); st.audit[0].userId = req.user.id; return 1; }, 'export');
  res.setHeader('Content-Disposition', `attachment; filename="rejuvenating-spa-${getNow().today}.json"`);
  res.json(viewState(engine.state, req.user));
});

app.post('/api/admin/reset', requireUser, (req, res) => {
  if (!can(req.user.role, 'settings')) return res.status(403).json({ error: 'Only the owner can reset data.' });
  if (!DEMO) return res.status(400).json({ error: 'Reset is only available in demo mode.' });
  engine.replaceAll(prepareSeed());
  res.json({ ok: true, rev: engine.rev });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

/* ---------------- The built app (production) ---------------- */
const DIST = join(ROOT, 'dist');
if (process.env.SERVE_DIST === '1' && existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
  app.get('/{*path}', (req, res) => res.sendFile(join(DIST, 'index.html')));
}

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

const server = app.listen(PORT, () => console.log(`Spa Operations API on http://localhost:${PORT}${DEMO ? '  (demo mode)' : ''}`));
const shutdown = () => { for (const c of streams) c.res.end(); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 2000).unref(); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
