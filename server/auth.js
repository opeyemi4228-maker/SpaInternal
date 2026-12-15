/**
 * Staff sign-in: scrypt password and PIN hashes, server-side sessions in an HttpOnly cookie,
 * and attempt limits for passwords and manager PINs.
 *
 * Sessions and attempt counts live in the database, so they hold across every server
 * instance (on Vercel each request may land on a different one).
 */
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const COOKIE = 'rjv_session';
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

let dummy;
const DUMMY = () => (dummy ||= hashSecret(randomBytes(12).toString('hex')));
const sha = (t) => createHash('sha256').update(t).digest('hex');

/** Counts failures per key inside a sliding window, stored in the database. */
export class Limiter {
  constructor(db, prefix, max, windowMs) { Object.assign(this, { db, prefix, max, windowMs }); }
  async blocked(key) { return (await this.db.hits.count(`${this.prefix}:${key}`, Date.now() - this.windowMs)) >= this.max; }
  fail(key) { return this.db.hits.add(`${this.prefix}:${key}`, Date.now()); }
  clear(key) { return this.db.hits.clear(`${this.prefix}:${key}`); }
}

/**
 * req: { cookie(name) -> value, ip, secure, agent }   res: { setCookie(header) }
 * getState: () -> the engine's current state (for staff records).
 */
export function createAuth(db, getState) {
  const loginByIp = new Limiter(db, 'login-ip', 20, 15 * 60000);
  const loginByEmail = new Limiter(db, 'login-email', 6, 15 * 60000);
  const pinByUser = new Limiter(db, 'pin', 5, 10 * 60000);

  /** maxAgeSec null = a browser-session cookie, removed when the browser closes. */
  const cookie = (res, value, maxAgeSec, secure) =>
    res.setCookie(`${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${maxAgeSec == null ? '' : `; Max-Age=${maxAgeSec}`}${secure ? '; Secure' : ''}`);
  // A remembered session is the only kind whose expiry is more than SESSION_HOURS ahead.
  const hoursFor = (row) => (row.expires - row.last_seen > (SESSION_HOURS + 1) * 3600000 ? REMEMBER_HOURS : SESSION_HOURS);

  return {
    async login(req, res, email, password, remember = false) {
      const key = String(email || '').trim().toLowerCase();
      if ((await loginByIp.blocked(req.ip)) || (await loginByEmail.blocked(key))) return { status: 429, error: 'Too many attempts. Wait 15 minutes and try again.' };
      const staff = getState().staff.find((s) => s.email.toLowerCase() === key);
      // Verify against a dummy hash when the email is unknown so timing does not reveal accounts.
      const ok = verifySecret(String(password || ''), staff?.passwordHash || DUMMY());
      if (!staff || !ok) { await loginByIp.fail(req.ip); await loginByEmail.fail(key); return { status: 401, error: 'Email or password is incorrect.' }; }
      if (!staff.active) return { status: 403, error: 'This account is disabled. Ask the owner to re-activate it.' };
      await loginByEmail.clear(key);
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      const hours = remember ? REMEMBER_HOURS : SESSION_HOURS;
      await db.sessions.insert({ tokenHash: sha(token), staffId: staff.id, created: now, expires: now + hours * 3600000, lastSeen: now, ip: req.ip, agent: req.agent.slice(0, 200) });
      cookie(res, token, remember ? hours * 3600 : null, req.secure);
      return { staff };
    },
    async logout(req, res) {
      const t = req.cookie(COOKIE);
      if (t) await db.sessions.del(sha(t));
      cookie(res, '', 0, req.secure);
    },
    /** Resolve the signed-in staff member, sliding the session's expiry. */
    async session(req) {
      const t = req.cookie(COOKIE);
      if (!t) return null;
      const row = await db.sessions.get(sha(t));
      const now = Date.now();
      if (!row || row.expires < now) { if (row) await db.sessions.del(row.token_hash); return null; }
      const staff = getState().staff.find((s) => s.id === row.staff_id);
      if (!staff || !staff.active) return null;
      if (now - row.last_seen > 60000) await db.sessions.touch(row.token_hash, now, now + hoursFor(row) * 3600000);
      return { staff, tokenHash: row.token_hash };
    },
    revokeSessions: (staffId, exceptTokenHash) => db.sessions.delStaff(staffId, exceptTokenHash),
    purge: async () => { await db.sessions.purge(Date.now()); await db.hits.purge(Date.now() - 24 * 3600000); },
    /** Check a manager or owner PIN. Returns the approver's staff id, or an error. */
    async approve(user, pin) {
      if (await pinByUser.blocked(user.id)) return { error: 'Too many wrong PINs. Wait 10 minutes.' };
      const pinStr = String(pin || '');
      if (!/^\d{4}$/.test(pinStr)) { await pinByUser.fail(user.id); return { error: 'Wrong PIN.' }; }
      const approver = getState().staff.find((s) => s.active && (s.role === 'manager' || s.role === 'owner') && s.pinHash && verifySecret(pinStr, s.pinHash));
      if (!approver) { await pinByUser.fail(user.id); return { error: 'Wrong PIN.' }; }
      await pinByUser.clear(user.id);
      return { approvedBy: approver.id };
    },
  };
}
