/**
 * Staff sign-in: scrypt password and PIN hashes, server-side sessions in an HttpOnly cookie,
 * and attempt limits for passwords and manager PINs.
 */
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const COOKIE = 'rjv_session';
const SESSION_HOURS = 12;
/** "Remember me": the cookie survives closing the browser and the session lasts 30 days. */
const REMEMBER_HOURS = 24 * 30;

export function hashSecret(secret) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(secret), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifySecret(secret, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(String(secret), Buffer.from(salt, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(expected, actual);
}

const DUMMY = hashSecret(randomBytes(12).toString('hex'));
const sha = (t) => createHash('sha256').update(t).digest('hex');

/** Counts failures per key inside a sliding window. */
export class Limiter {
  constructor(max, windowMs) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  blocked(key) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    return list.length >= this.max;
  }
  fail(key) { const l = this.hits.get(key) || []; l.push(Date.now()); this.hits.set(key, l); }
  clear(key) { this.hits.delete(key); }
}

export function createAuth(db, engine) {
  const q = {
    insert: db.prepare('INSERT INTO sessions (token_hash, staff_id, created, expires, last_seen, ip, agent) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    touch: db.prepare('UPDATE sessions SET last_seen = ?, expires = ? WHERE token_hash = ?'),
    del: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    delStaff: db.prepare('DELETE FROM sessions WHERE staff_id = ?'),
    delStaffExcept: db.prepare('DELETE FROM sessions WHERE staff_id = ? AND token_hash != ?'),
    purge: db.prepare('DELETE FROM sessions WHERE expires < ?'),
    all: db.prepare('DELETE FROM sessions'),
  };
  const loginByIp = new Limiter(20, 15 * 60000);
  const loginByEmail = new Limiter(6, 15 * 60000);
  const pinByUser = new Limiter(5, 10 * 60000);
  const revokeListeners = new Set();

  function readToken(req) {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return decodeURIComponent(v.join('='));
    }
    return null;
  }

  /** maxAgeSec null = a browser-session cookie, removed when the browser closes. */
  function cookie(res, value, maxAgeSec, secure) {
    res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${maxAgeSec == null ? '' : `; Max-Age=${maxAgeSec}`}${secure ? '; Secure' : ''}`);
  }
  // A remembered session is the only kind whose expiry is more than SESSION_HOURS ahead.
  const hoursFor = (row) => (row.expires - row.last_seen > (SESSION_HOURS + 1) * 3600000 ? REMEMBER_HOURS : SESSION_HOURS);

  return {
    hashSecret,
    login(req, res, email, password, remember = false) {
      const ip = req.ip || 'local';
      const key = String(email || '').trim().toLowerCase();
      if (loginByIp.blocked(ip) || loginByEmail.blocked(key)) return { status: 429, error: 'Too many attempts. Wait 15 minutes and try again.' };
      const staff = engine.state.staff.find((s) => s.email.toLowerCase() === key);
      // Verify against a dummy hash when the email is unknown so timing does not reveal accounts.
      const ok = verifySecret(String(password || ''), staff?.passwordHash || DUMMY);
      if (!staff || !ok) { loginByIp.fail(ip); loginByEmail.fail(key); return { status: 401, error: 'Email or password is incorrect.' }; }
      if (!staff.active) return { status: 403, error: 'This account is disabled. Ask the owner to re-activate it.' };
      loginByEmail.clear(key);
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      const hours = remember ? REMEMBER_HOURS : SESSION_HOURS;
      q.insert.run(sha(token), staff.id, now, now + hours * 3600000, now, ip, String(req.headers['user-agent'] || '').slice(0, 200));
      cookie(res, token, remember ? hours * 3600 : null, req.secure);
      return { staff };
    },
    logout(req, res) {
      const t = readToken(req);
      if (t) q.del.run(sha(t));
      cookie(res, '', 0, req.secure);
    },
    /** Resolve the signed-in staff member, sliding the session's expiry. */
    session(req) {
      const t = readToken(req);
      if (!t) return null;
      const row = q.get.get(sha(t));
      const now = Date.now();
      if (!row || row.expires < now) { if (row) q.del.run(row.token_hash); return null; }
      const staff = engine.state.staff.find((s) => s.id === row.staff_id);
      if (!staff || !staff.active) return null;
      if (now - row.last_seen > 60000) q.touch.run(now, now + hoursFor(row) * 3600000, row.token_hash);
      return { staff, tokenHash: row.token_hash };
    },
    revokeSessions(staffId, exceptTokenHash) {
      if (exceptTokenHash) q.delStaffExcept.run(staffId, exceptTokenHash); else q.delStaff.run(staffId);
      for (const l of revokeListeners) l(staffId, exceptTokenHash);
    },
    revokeAll() { q.all.run(); for (const l of revokeListeners) l(null); },
    onRevoke(fn) { revokeListeners.add(fn); },
    purge() { q.purge.run(Date.now()); },
    /** Check a manager or owner PIN. Returns the approver's staff id, or an error. */
    approve(user, pin) {
      if (pinByUser.blocked(user.id)) return { error: 'Too many wrong PINs. Wait 10 minutes.' };
      const pinStr = String(pin || '');
      if (!/^\d{4}$/.test(pinStr)) { pinByUser.fail(user.id); return { error: 'Wrong PIN.' }; }
      const approver = engine.state.staff.find((s) => s.active && (s.role === 'manager' || s.role === 'owner') && s.pinHash && verifySecret(pinStr, s.pinHash));
      if (!approver) { pinByUser.fail(user.id); return { error: 'Wrong PIN.' }; }
      pinByUser.clear(user.id);
      return { approvedBy: approver.id };
    },
  };
}
