/**
 * ESB Brand: internal operations API (Derma, Skincare Kitchen, Rejuvenating Spa, Dental Clinic).
 * Served by Next.js from app/api/[...path]/route.js, so it runs on Vercel as well as with `next dev`/`next start`.
 *
 *   POST /api/login            { email, password, remember? } -> sets an HttpOnly session cookie
 *   POST /api/signup           { name, email, phone, role, password, note } -> access request for the owner
 *   POST /api/forgot           { email }                  -> password-reset request for the owner
 *   POST /api/logout
 *   GET  /api/config                                       -> demo accounts (demo mode only)
 *   GET  /api/me
 *   GET  /api/state                                        -> everything this user may see, plus the revision
 *   GET  /api/changes?since=REV&role=ROLE                  -> what changed since REV (the browser polls this)
 *   POST /api/actions/:name    { args, approval?: { pin } } -> run one domain action (src/store/actions.js)
 *   POST /api/account/password { current, next }
 *   GET  /api/admin/export                                 -> owner: full JSON export (no secrets)
 *   POST /api/admin/reset                                  -> owner, demo mode: fresh sample data
 *   GET  /api/cron                                         -> Vercel Cron (Authorization: Bearer CRON_SECRET): daily follow-ups
 *
 * Environment: DATABASE_URL or POSTGRES_URL (Postgres; required on Vercel), DB_FILE (local SQLite,
 *              default data/spa.db), DEMO (1 = sample data and demo logins), OWNER_EMAIL / OWNER_PASSWORD
 *              (first run with DEMO=0), DEMO_ROLLOVER (1 = fresh sample data each day), CRON_SECRET,
 *              ESB_SERVER_URL (desktop app only: pass every request on to this server),
 *              TERMII_API_KEY / TERMII_SENDER_ID (SMS), RESEND_API_KEY / EMAIL_FROM (email). See server/messaging.js.
 */
import { randomBytes } from 'node:crypto';
import { openDb } from './db.js';
import { Engine } from './engine.js';
import { createAuth, hashSecret, verifySecret, Limiter } from './auth.js';
import { viewState, viewOps, viewEntity, viewContext } from './redact.js';
import { buildSeed } from '../src/data/seed.js';
import { migrateEsb } from '../src/data/esb.js';
import { PHOTO_VIEWS } from '../src/lib/progress.js';
import { migrateSystem1 } from '../src/data/system1.js';
import { ACTIONS, clinicalError, permissionError, setBookingStatus, queueFollowUps, logMessage } from '../src/store/actions.js';
import { providers, deliver } from './messaging.js';
import { getNow, nowTs } from '../src/lib/clock.js';
import { uid } from '../src/lib/format.js';
import { can, REQUEST_ROLES } from '../src/lib/permissions.js';
import { replay, validKey } from '../src/lib/replay.js';

const DEMO = process.env.DEMO !== '0';
const DEMO_PASSWORD = 'spa-demo-2026';
const DEMO_PINS = { owner: '1357', manager: '2468' };
const SYSTEM = { id: 'system', name: 'System', role: 'owner' };

/* ---------------- Seeding ---------------- */
function prepareSeed() {
  const s = buildSeed();
  migrateEsb(s, { today: getNow().today, demo: DEMO });
  migrateSystem1(s, { today: getNow().today, demo: DEMO });
  s.messagingStatus = providers();
  const ownerPassword = process.env.OWNER_PASSWORD;
  if (!DEMO && (!ownerPassword || ownerPassword.length < 10)) {
    throw Object.assign(new Error('First run with DEMO=0 needs OWNER_PASSWORD (10+ characters) and optionally OWNER_EMAIL.'), { setup: true });
  }
  for (const st of s.staff) {
    const pw = DEMO ? DEMO_PASSWORD : st.role === 'owner' ? ownerPassword : randomBytes(18).toString('base64url');
    st.passwordHash = hashSecret(pw);
    if (DEMO && DEMO_PINS[st.role]) st.pinHash = hashSecret(DEMO_PINS[st.role]);
    if (!DEMO && st.role === 'owner' && process.env.OWNER_EMAIL) st.email = process.env.OWNER_EMAIL.toLowerCase();
    delete st.pin;
  }
  s.loginMode = DEMO ? 'demo' : 'live';
  delete s.settings.managerPin;
  s.settings.autoNoShow ??= false;
  s.messageLog ||= [];
  s.proposals ||= [];
  s.campaigns ||= [];
  s.stockMoves ||= [];
  s.accessRequests ||= [];
  return s;
}

/* ---------------- One engine per server instance ---------------- */
// Kept on globalThis so hot reloads in development reuse the same connection.
const G = (globalThis.__esbApi ||= {});

async function boot() {
  const db = await openDb();
  await db.init();
  const engine = new Engine(db);
  if (await engine.seedIfEmpty(prepareSeed)) console.log('Empty database: created sample data.');
  await engine.sync();
  // Older databases: add anything newer code expects (ESB Brand, access requests). Idempotent.
  const staffSecret = () => ({ passwordHash: hashSecret(DEMO ? DEMO_PASSWORD : randomBytes(18).toString('base64url')) });
  const { change } = await engine.mutate((s) => {
    s.accessRequests ||= [];
    migrateEsb(s, { today: getNow().today, demo: DEMO, staffSecret });
    migrateSystem1(s, { today: getNow().today, demo: DEMO });
    const m = providers();
    if (s.messagingStatus?.sms !== m.sms || s.messagingStatus?.email !== m.email) s.messagingStatus = m;
    // Demo mode lists every login on the sign-in page, so they must all work. A database
    // first set up with DEMO=0 has private passwords: switch it to the demo ones, once.
    if (DEMO && s.loginMode !== 'demo') {
      for (const st of s.staff) {
        st.passwordHash = hashSecret(DEMO_PASSWORD);
        if (DEMO_PINS[st.role]) st.pinHash = hashSecret(DEMO_PINS[st.role]);
      }
      s.loginMode = 'demo';
    }
  });
  if (change) console.log('Upgraded the database (ESB Brand, demo logins).');
  const auth = createAuth(db, () => engine.state);
  return { db, engine, auth };
}

function core() {
  if (!G.core) G.core = boot().catch((e) => { G.core = null; throw e; });
  return G.core;
}

/* ---------------- Helpers ---------------- */
const BASE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

class Res {
  constructor() { this.cookies = []; }
  setCookie(c) { this.cookies.push(c); }
  json(status, body, extra = {}) {
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS, ...extra });
    for (const c of this.cookies) headers.append('Set-Cookie', c);
    return new Response(JSON.stringify(body), { status, headers });
  }
}

function makeReq(request) {
  const h = request.headers;
  const url = new URL(request.url);
  const proto = h.get('x-forwarded-proto') || url.protocol.replace(':', '');
  const cookies = {};
  for (const part of (h.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) cookies[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return {
    method: request.method,
    url,
    ip: (h.get('x-real-ip') || h.get('x-forwarded-for')?.split(',')[0] || 'local').trim(),
    secure: proto === 'https',
    agent: h.get('user-agent') || '',
    header: (name) => h.get(name),
    cookie: (name) => cookies[name] ?? null,
  };
}

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_ROLES = REQUEST_ROLES;

function hooks(draft, user, extra = {}) {
  return {
    user, now: getNow(), approvedBy: null, hashSecret,
    audit: (action, entity, before = '—', after = '—') =>
      draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: user.id, action, entity: String(entity ?? '—'), before: String(before), after: String(after) }),
    ...extra,
  };
}

/** Run a system change (no signed-in user). fn returns how many things it changed. */
async function runSystem({ engine }, fn) {
  const { out } = await engine.mutate((draft) => { const n = fn(draft, hooks(draft, SYSTEM)); return n ? n : { abort: true }; });
  return out;
}

/* ---------------- Follow-ups and message delivery ---------------- */
/** Queue today's follow-ups once a day. */
async function runFollowUps(c, today) {
  const { out } = await c.engine.mutate((d) => (d.followupsRunFor === today ? { abort: true } : queueFollowUps(d, hooks(d, SYSTEM), today)));
  return out?.abort ? null : out;
}

/** Send up to 20 queued messages. They are claimed first so two server instances never send the same one. */
async function deliverOutbox(c) {
  const t = Date.now();
  const stale = (m) => m.status === 'sending' && t - (m.claimedAt || 0) > 10 * 60000;
  if (!(c.engine.state.outbox || []).some((m) => m.status === 'queued' || stale(m))) return 0;
  const { out } = await c.engine.mutate((d) => {
    const ids = [];
    for (const m of d.outbox || []) {
      if (stale(m)) { m.status = 'failed'; m.error = 'Interrupted while sending. Retry to send it again.'; continue; }
      if (m.status === 'queued' && ids.length < 20) { m.status = 'sending'; m.claimedAt = t; m.attempts = (m.attempts || 0) + 1; ids.push(m.id); }
    }
    return { ids };
  });
  const batch = (out?.ids || []).map((id) => c.engine.state.outbox.find((m) => m.id === id)).filter(Boolean);
  if (!batch.length) return 0;
  const results = await Promise.all(batch.map((m) => deliver(m).then((r) => [m.id, r])));
  await c.engine.mutate((d) => {
    for (const [id, r] of results) {
      const m = d.outbox.find((x) => x.id === id);
      if (!m || m.status !== 'sending') continue;
      Object.assign(m, { status: r.status, error: r.error ?? null, providerId: r.providerId ?? null, sentAt: r.status === 'failed' ? null : nowTs() });
      if (r.status !== 'failed') logMessage(d, d.clients.find((x) => x.id === m.clientId), m.channel, `${r.status === 'logged' ? '(Recorded, not sent: no provider connected) ' : ''}${m.text}`);
    }
    return {};
  });
  return batch.length;
}

/* ---------------- Background jobs (run on requests, at most every 20 s per instance) ---------------- */
async function jobs(c) {
  const t = Date.now();
  if (G.jobsAt && t - G.jobsAt < 20000) return;
  G.jobsAt = t;
  try {
    const now = getNow();
    const s = c.engine.state;
    // 1. Release payment holds that expired (online deposits not paid in time).
    if (s.bookings.some((b) => b.status === 'pending' && b.holdUntil && b.holdUntil < now.ts)) {
      await runSystem(c, (d, h) => {
        let n = 0;
        for (const b of d.bookings) if (b.status === 'pending' && b.holdUntil && b.holdUntil < now.ts) { if (!setBookingStatus(d, h, b.id, 'cancelled', { reason: 'Payment timeout', system: true }).abort) n++; }
        return n;
      });
    }
    // 2. Optional: mark no-shows automatically once the grace period passes.
    const late = (b, d) => b.date === now.today && ['booked', 'confirmed'].includes(b.status) && b.start + d.settings.noShowAfterMins < now.mins;
    if (s.settings.autoNoShow && s.bookings.some((b) => late(b, s))) {
      await runSystem(c, (d, h) => {
        let n = 0;
        for (const b of d.bookings) if (late(b, d)) { if (!setBookingStatus(d, h, b.id, 'no_show', { system: true }).abort) n++; }
        return n;
      });
    }
    // 3. Demo only: start a fresh sample day when the date changes (DEMO_ROLLOVER=1).
    if (DEMO && process.env.DEMO_ROLLOVER === '1' && s.seededFor !== now.today) await c.engine.replaceAll(prepareSeed());
    // 4. Follow-ups: once a day from 8 am Lagos time (Vercel Cron also calls /api/cron at 8 am).
    if (c.engine.state.followupsRunFor !== now.today && now.mins >= 8 * 60) await runFollowUps(c, now.today);
    // 5. Deliver queued SMS and email.
    await deliverOutbox(c);
    if (!G.purgedAt || t - G.purgedAt > 10 * 60000) { G.purgedAt = t; await c.auth.purge(); }
  } catch (e) { console.error('[jobs] failed', e); }
}

/* ---------------- Routes ---------------- */
async function route(c, req, res, path, body) {
  const { engine, auth, db } = c;
  const me = (user) => viewEntity('staff', user, viewContext(engine.state, user));
  const requestsByIp = new Limiter(db, 'requests', 8, 60 * 60000);
  const key = `${req.method} ${path}`;

  // Routes that need no sign-in.
  if (key === 'GET config') {
    return res.json(200, {
      demo: DEMO,
      offline: 1, // understands action keys, so offline work can be sent safely
      branch: engine.state.branch?.name,
      demoAccounts: DEMO ? engine.state.staff.filter((s) => s.active).map((s) => ({ name: s.name, role: s.role, title: s.title, email: s.email })) : [],
      demoPassword: DEMO ? DEMO_PASSWORD : null,
      demoPins: DEMO ? DEMO_PINS : null,
    });
  }
  if (key === 'POST login') {
    const r = await auth.login(req, res, body?.email, body?.password, body?.remember === true);
    if (r.error) return res.json(r.status, { error: r.error });
    await runSystem(c, (s, h) => { h.audit('user.login', r.staff.name); s.audit[0].userId = r.staff.id; return 1; });
    return res.json(200, { user: me(r.staff) });
  }
  if (key === 'GET cron') {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.header('authorization') !== `Bearer ${secret}`) return res.json(401, { error: 'Not allowed.' });
    const today = getNow().today;
    const queued = await runFollowUps(c, today);
    let sent = 0;
    for (let i = 0; i < 10; i++) { const n = await deliverOutbox(c); sent += n; if (!n) break; }
    return res.json(200, { ok: true, today, queued: queued?.queued ?? 0, processed: sent });
  }
  if (key === 'POST logout') { await auth.logout(req, res); return res.json(200, { ok: true }); }

  /* Access requests: nobody can create their own account; a request waits for the owner, who
   * confirms the rank. Both answer the same way whether or not the email already has an account,
   * so they can't be used to find out who works here. */
  if (key === 'POST signup') {
    if (await requestsByIp.blocked(req.ip)) return res.json(429, { error: 'Too many requests from this device. Try again in an hour.' });
    const b = body || {};
    const name = clean(b.name, 80);
    const email = clean(b.email, 120).toLowerCase();
    const phone = clean(b.phone, 30);
    const note = clean(b.note, 300);
    const password = String(b.password ?? '');
    const errors = {};
    if (name.length < 2) errors.name = 'Enter your full name.';
    if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
    if (phone && !/^[+\d][\d\s()-]{6,}$/.test(phone)) errors.phone = 'Enter a valid phone number.';
    if (!SIGNUP_ROLES.includes(b.role)) errors.role = 'Choose the role you work in.';
    if (password.length < 8) errors.password = 'Use at least 8 characters.';
    else if (password.length > 200) errors.password = 'That password is too long.';
    if (Object.keys(errors).length) return res.json(400, { error: 'Check the highlighted fields.', errors });
    await requestsByIp.fail(req.ip);
    if (!engine.state.staff.some((s) => s.email.toLowerCase() === email)) {
      const passwordHash = hashSecret(password);
      await runSystem(c, (s, h) => {
        const fields = { name, email, phone, role: b.role, note, passwordHash, createdAt: nowTs() };
        const prev = s.accessRequests.find((r) => r.kind === 'signup' && r.status === 'pending' && r.email === email);
        if (prev) Object.assign(prev, fields); // a second request replaces the first
        else s.accessRequests.unshift({ id: uid('ar'), kind: 'signup', status: 'pending', ...fields });
        h.audit('access.request', `${name} (${b.role})`, '—', email);
        return 1;
      });
    }
    return res.json(200, { ok: true });
  }
  if (key === 'POST forgot') {
    if (await requestsByIp.blocked(req.ip)) return res.json(429, { error: 'Too many requests from this device. Try again in an hour.' });
    const email = clean(body?.email, 120).toLowerCase();
    if (!EMAIL_RE.test(email)) return res.json(400, { error: 'Enter a valid email address.', errors: { email: 'Enter a valid email address.' } });
    await requestsByIp.fail(req.ip);
    const st = engine.state.staff.find((s) => s.active && s.email.toLowerCase() === email);
    if (st && !engine.state.accessRequests.some((r) => r.kind === 'reset' && r.status === 'pending' && r.staffId === st.id)) {
      await runSystem(c, (s, h) => {
        if (s.accessRequests.some((r) => r.kind === 'reset' && r.status === 'pending' && r.staffId === st.id)) return 0;
        s.accessRequests.unshift({ id: uid('ar'), kind: 'reset', status: 'pending', staffId: st.id, name: st.name, email: st.email, role: st.role, createdAt: nowTs() });
        h.audit('access.reset-request', st.name, '—', 'Password reset requested');
        return 1;
      });
    }
    return res.json(200, { ok: true });
  }

  // Everything else needs a signed-in user.
  const session = await auth.session(req);
  if (!session) return res.json(401, { error: 'Please sign in.' });
  const user = session.staff;

  if (key === 'GET me') return res.json(200, { user: me(user) });

  if (key === 'GET state') {
    await jobs(c);
    // Next.js and Vercel compress the response (about 2 MB of JSON becomes ~250 KB).
    return res.json(200, { rev: engine.rev, user: me(user), offline: 1, state: viewState(engine.state, user) });
  }

  if (key === 'GET changes') {
    await jobs(c);
    const since = Number(req.url.searchParams.get('since'));
    const role = req.url.searchParams.get('role');
    if (role && role !== user.role) return res.json(200, { reset: true, rev: engine.rev });
    if (!Number.isFinite(since) || since > engine.rev) return res.json(200, { reset: true, rev: engine.rev });
    if (since === engine.rev) return res.json(200, { rev: engine.rev, changes: [] });
    const list = await db.changesSince(since);
    if (!list.length || list[0].rev !== since + 1 || list.some((x) => x.ops === '"reset"')) return res.json(200, { reset: true, rev: engine.rev });
    const changes = list.filter((x) => x.rev <= engine.rev).map((x) => ({ rev: x.rev, ops: viewOps(JSON.parse(x.ops), engine.state, user) ?? [] }));
    return res.json(200, { rev: engine.rev, changes });
  }

  // Progress photos: only the people treating the client and managers, checked on every request.
  if (key === 'POST photos') {
    const denied = can(user.role, 'progress') ? clinicalError(engine.state, user, clean(body?.clientId, 60)) : 'Only the clinical team and managers keep photos.';
    if (denied) return res.json(403, { error: denied });
    if (body.agreed !== true) return res.json(422, { error: 'The client must agree to the photo first.' });
    const image = String(body.image || '');
    if (!/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)) return res.json(422, { error: 'That photo can’t be read. Try another one.' });
    if (image.length > 900000) return res.json(413, { error: 'That photo is too large.' });
    const today = getNow().today;
    const id = uid('ph');
    await db.files.put(id, image);
    let done = false;
    try {
      const { out } = await engine.mutate((d) => {
        const client = d.clients.find((x) => x.id === body.clientId);
        if (!client) return { abort: true, error: 'Client not found.' };
        const plan = body.planId ? d.treatmentPlans.find((x) => x.id === body.planId && x.clientId === client.id) : null;
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) && body.date <= today ? body.date : today;
        d.photos.unshift({ id, clientId: client.id, planId: plan?.id ?? null, date, view: Object.hasOwn(PHOTO_VIEWS, body.view) ? body.view : 'area', by: user.id, ts: nowTs() });
        hooks(d, user).audit('photo.add', `Progress photo · ${client.name}`, '—', 'client agreed');
        return {};
      });
      if (out?.abort) return res.json(422, { error: out.error });
      done = true;
    } finally { if (!done) await db.files.del(id); }
    return res.json(200, { ok: true, id });
  }
  const photo = path.match(/^photos\/([\w-]+)(\/remove)?$/);
  if (photo) {
    const meta = (engine.state.photos || []).find((x) => x.id === photo[1]);
    if (!meta || !can(user.role, 'progress') || !viewEntity('photos', meta, viewContext(engine.state, user))) return res.json(404, { error: 'Photo not found.' });
    if (req.method === 'GET' && !photo[2]) {
      const data = await db.files.get(meta.id);
      return data ? new Response(Buffer.from(data, 'base64'), { headers: { ...BASE_HEADERS, 'Content-Type': 'image/jpeg' } }) : res.json(404, { error: 'Photo not found.' });
    }
    if (req.method === 'POST' && photo[2]) {
      if (meta.by !== user.id && !['owner', 'manager'].includes(user.role)) return res.json(403, { error: 'Only the person who took it or a manager can delete a photo.' });
      await engine.mutate((d) => { d.photos = d.photos.filter((x) => x.id !== meta.id); hooks(d, user).audit('photo.remove', `Progress photo · ${d.clients.find((x) => x.id === meta.clientId)?.name}`, meta.date, 'deleted'); return {}; });
      await db.files.del(meta.id);
      return res.json(200, { ok: true });
    }
  }

  const action = path.match(/^actions\/([\w.-]+)$/);
  if (req.method === 'POST' && action) {
    const name = action[1];
    const def = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
    const args = body?.args && typeof body.args === 'object' ? body.args : {};
    // Every action carries a key, so sending it twice (a lost reply, work synced after an outage) saves it once.
    const key = validKey(body?.key) ? body.key : null;
    // Work done offline also says when it was done: accepted up to 7 days back, never in the future.
    const at = Number(body?.at);
    const doneAt = key && Number.isFinite(at) && at < Date.now() && at > Date.now() - 7 * 86400000 ? at : null;
    const before = key && engine.state.syncLog?.find((x) => x.id === key);
    if (before) return before.userId === user.id ? res.json(200, { ok: true, result: {}, duplicate: true, rev: null, ops: null }) : res.json(409, { error: 'That change belongs to someone else.' });
    const denied = permissionError(def, engine.state, user, args);
    if (denied) return res.json(def ? 403 : 404, { error: denied });

    let approvedBy = null;
    const reason = def.approval?.(engine.state, user, args);
    if (reason) {
      const pin = body?.approval?.pin;
      if (!pin) return res.json(409, { needApproval: reason });
      const a = await auth.approve(user, pin);
      if (a.error) return res.json(409, { needApproval: reason, error: a.error });
      approvedBy = a.approvedBy;
    }

    const revokes = [];
    const { out: result, change } = await engine.mutate((draft) => {
      // Re-check against the latest state: another request may have changed it meanwhile.
      const latestUser = draft.staff.find((s) => s.id === user.id) ?? user;
      const again = permissionError(def, draft, latestUser, args);
      if (again) return { abort: true, error: again, denied: true };
      if (key && draft.syncLog?.some((x) => x.id === key)) return { abort: true, duplicate: true };
      const out = replay({ key, at: doneAt }, () => {
        const h = hooks(draft, latestUser, { approvedBy, revokeSessions: (id) => revokes.push(id) });
        if (doneAt) { const log = h.audit; h.audit = (...a) => { log(...a); draft.audit[0].offline = true; draft.audit[0].syncedAt = Date.now(); }; }
        return ACTIONS[name].run(draft, h, args) ?? {};
      });
      if (key && !out.abort) draft.syncLog = [{ id: key, userId: latestUser.id, name, ts: Date.now() }, ...(draft.syncLog || [])].slice(0, 5000);
      return out;
    });
    if (result?.duplicate) return res.json(200, { ok: true, result: {}, duplicate: true, rev: null, ops: null });
    if (result?.abort) return res.json(result.denied ? 403 : 422, { error: result.error, errors: result.errors });
    for (const id of revokes) await auth.revokeSessions(id);
    const ops = change ? viewOps(change.ops, engine.state, engine.state.staff.find((s) => s.id === user.id) ?? user) ?? [] : null;
    return res.json(200, { ok: true, result, rev: change?.rev ?? null, ops });
  }

  if (key === 'POST account/password') {
    const { current, next } = body || {};
    if (!verifySecret(String(current || ''), user.passwordHash)) return res.json(400, { error: 'Your current password is incorrect.' });
    if (String(next || '').length < 8) return res.json(400, { error: 'Use at least 8 characters.' });
    const passwordHash = hashSecret(String(next));
    await engine.mutate((draft) => {
      draft.staff.find((s) => s.id === user.id).passwordHash = passwordHash;
      draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: user.id, action: 'user.password', entity: user.name, before: '—', after: 'changed' });
    });
    await auth.revokeSessions(user.id, session.tokenHash); // sign out other devices
    return res.json(200, { ok: true });
  }

  if (key === 'GET admin/export') {
    if (!can(user.role, 'settings')) return res.json(403, { error: 'Only the owner can export all data.' });
    await runSystem(c, (s, h) => { h.audit('data.export', 'Full JSON export'); s.audit[0].userId = user.id; return 1; });
    return res.json(200, viewState(engine.state, user), { 'Content-Disposition': `attachment; filename="esb-brand-${getNow().today}.json"` });
  }

  if (key === 'POST admin/reset') {
    if (!can(user.role, 'settings')) return res.json(403, { error: 'Only the owner can reset data.' });
    if (!DEMO) return res.json(400, { error: 'Reset is only available in demo mode.' });
    const rev = await engine.replaceAll(prepareSeed());
    return res.json(200, { ok: true, rev });
  }

  return res.json(404, { error: 'Not found.' });
}

/**
 * Desktop app connected to the ESB server: this computer only passes requests on. When the server
 * can't be reached it says so (503), and the app carries on offline.
 */
async function passOn(request, base) {
  const { pathname, search } = new URL(request.url);
  const headers = { 'content-type': request.headers.get('content-type') || 'application/json' };
  for (const h of ['cookie', 'user-agent']) if (request.headers.get(h)) headers[h] = request.headers.get(h);
  try {
    const r = await fetch(new URL(pathname + search, base), {
      method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(18000),
      body: request.method === 'GET' ? undefined : await request.text(),
    });
    const out = new Headers({ ...BASE_HEADERS, 'Content-Type': r.headers.get('content-type') || 'application/json' });
    if (r.headers.get('content-disposition')) out.set('Content-Disposition', r.headers.get('content-disposition'));
    for (const c of r.headers.getSetCookie()) out.append('Set-Cookie', c.replace(/;\s*Secure/i, '')); // this window is http://127.0.0.1
    return new Response(await r.arrayBuffer(), { status: r.status, headers: out });
  } catch {
    return new Response(JSON.stringify({ error: 'Can’t reach the ESB server. Check the internet connection.' }), { status: 503, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' } });
  }
}

/** Entry point: a standard Request in, a Response out. */
export async function handle(request) {
  if (process.env.ESB_SERVER_URL) return passOn(request, process.env.ESB_SERVER_URL);
  const res = new Res();
  const req = makeReq(request);
  const path = req.url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // Only JSON posts: a cross-site form can't send this content type without a CORS preflight.
    if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return res.json(415, { error: 'Send JSON.' });
    const text = await request.text();
    if (text.length > 1024 * 1024) return res.json(413, { error: 'Too large.' });
    try { body = text ? JSON.parse(text) : {}; } catch { return res.json(400, { error: 'Invalid JSON.' }); }
  }
  let c;
  try {
    c = await core();
    await c.engine.sync(); // pick up writes made by other instances
  } catch (e) {
    console.error('[api] not ready', e);
    return res.json(503, { error: e.setup ? e.message : 'The server can’t reach its database right now. Try again in a moment.', setup: !!e.setup });
  }
  try {
    return await route(c, req, res, path, body);
  } catch (e) {
    console.error(`[api ${req.method} ${path}]`, e);
    return res.json(500, { error: 'Something went wrong on the server. Nothing was saved.' });
  }
}
