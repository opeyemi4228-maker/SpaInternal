/**
 * What the device keeps so the app works without a connection (IndexedDB):
 *
 *  - `cache`: the last data this person saw, encrypted. The key is random and is itself locked
 *    with their password, so signing in offline means unlocking it.
 *  - `open`: that key, unlocked, while they are signed in on this device (it cannot be read out).
 *  - `queue`: work done offline, in order, until the server has saved it or someone has dealt
 *    with the reason it was refused. Not encrypted: losing a sale would be worse.
 */
import { ACTIONS, permissionError } from './actions.js';
import { getNow, nowTs } from '../lib/clock.js';
import { uid } from '../lib/format.js';
import { replay } from '../lib/replay.js';

const DB = 'esb-offline';
const MAX_AGE = 7 * 86400000; // after a week without the server, the saved copy no longer opens
const ROUNDS = 310000;

/** Actions that only make sense with the server: accounts, sending messages, final approvals. */
const ONLINE_ONLY = new Set([
  'staff.save', 'access.approve', 'access.decline', 'settings.save', 'branch.open', 'campaign.send', 'followups.run',
  'outbox.retry', 'outbox.cancel', 'credit.retry', 'commission.rules', 'commission.close', 'commission.approve', 'commission.reopen',
  'price.decide', 'client.autoAssign',
]);

export const supported = () => typeof indexedDB !== 'undefined' && !!globalThis.crypto?.subtle;

let opening;
function open() {
  opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('cache', { keyPath: 'userId' });
      r.result.createObjectStore('open', { keyPath: 'id' });
      r.result.createObjectStore('queue', { keyPath: 'n', autoIncrement: true });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  });
  return opening;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const all = (store) => tx(store, 'readonly', (s) => s.getAll());
const get = (store, k) => tx(store, 'readonly', (s) => s.get(k));
const put = (store, v) => tx(store, 'readwrite', (s) => s.put(v));
const del = (store, k) => tx(store, 'readwrite', (s) => s.delete(k));

/* ---------------- Encryption ---------------- */
const enc = new TextEncoder();
const dec = new TextDecoder();
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

async function lockWith(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const importData = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

let session = null; // { userId, key, lock? } for the person signed in on this page

/** After signing in with the server: make a fresh data key, locked with the password just used. */
export async function startSession(user, password, remember) {
  if (!supported()) return;
  const raw = rnd(32);
  const key = await importData(raw);
  let lock = null;
  if (password) {
    const salt = rnd(16);
    const iv = rnd(12);
    lock = { email: user.email.toLowerCase(), salt, iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockWith(password, salt), raw) };
  }
  session = { userId: user.id, key, lock };
  await put('open', { id: 'me', userId: user.id, key, lock, remember: !!remember });
  sessionStorage.setItem('esb-open', '1');
}

/** Pick up the key again after a reload; make one if this sign-in is older than offline support. */
export async function resumeSession(user) {
  if (!supported()) return;
  const o = await get('open', 'me');
  if (o && (!user || o.userId === user.id) && (user || o.remember || sessionStorage.getItem('esb-open'))) {
    session = { userId: o.userId, key: o.key, lock: o.lock };
    sessionStorage.setItem('esb-open', '1');
  } else if (user) await startSession(user, null, false);
}

export async function endSession() {
  if (!supported()) return;
  const id = session?.userId;
  session = null;
  sessionStorage.removeItem('esb-open');
  await del('open', 'me').catch(() => {});
  // The saved copy stays, locked with their password, so they can sign in here during an outage.
  // One with no password lock could never be opened again: remove it.
  if (id) { const row = await get('cache', id).catch(() => null); if (row && !row.lock) await del('cache', id).catch(() => {}); }
}

/* ---------------- Saved copy ---------------- */
/** Save what is on screen. `applied` lists the queued work it already includes. */
export async function saveCache({ state, user, rev, applied, seenAt }) {
  if (!session || session.userId !== user.id) return;
  const { key, lock } = session;
  const iv = rnd(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ state, user, rev, applied })));
  if (session?.key !== key) return; // signed out meanwhile
  await put('cache', { userId: user.id, lock, iv, ct, seenAt });
}

async function readCache(row, key) {
  if (!row || Date.now() - row.seenAt > MAX_AGE) return null;
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, key, row.ct);
  return { ...JSON.parse(dec.decode(raw)), seenAt: row.seenAt };
}

/** The saved copy for whoever is still signed in on this device, or null. */
export async function openCache() {
  try {
    await resumeSession(null);
    return session ? await readCache(await get('cache', session.userId), session.key) : null;
  } catch { return null; }
}

/** Sign in without the server: unlock the copy this person left on this device. */
export async function unlockCache(email, password, remember) {
  if (!supported()) return { error: 'You need a connection to sign in on this device.' };
  const mail = String(email).trim().toLowerCase();
  const row = (await all('cache')).find((r) => r.lock?.email === mail);
  if (!row) return { error: 'There’s no connection, and this account hasn’t been used on this device yet. Connect once to sign in.' };
  if (Date.now() - row.seenAt > MAX_AGE) return { error: 'This device has been offline for more than 7 days. Connect to sign in.' };
  try {
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.lock.iv }, await lockWith(password, row.lock.salt), row.lock.ct);
    const key = await importData(raw);
    const data = await readCache(row, key);
    session = { userId: row.userId, key, lock: row.lock };
    await put('open', { id: 'me', userId: row.userId, key, lock: row.lock, remember: !!remember });
    sessionStorage.setItem('esb-open', '1');
    return { data };
  } catch { return { error: 'Email or password is incorrect.' }; }
}

/* ---------------- Queue ---------------- */
export const queueFor = async (userId) => (supported() ? (await all('queue')).filter((q) => q.userId === userId) : []);
export const enqueue = (item) => put('queue', item);
export const dequeue = (n) => del('queue', n);
export const updateQueued = (item) => put('queue', item);

/* ---------------- Running an action on the device ---------------- */
export function runLocal(state, user, { name, args, key, at }) {
  const def = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  if (!def || ONLINE_ONLY.has(name)) return { error: 'This needs a connection. Everything else keeps working, so try this again once you’re back online.' };
  try {
    const denied = permissionError(def, state, user, args);
    if (denied) return { error: denied };
    const reason = def.approval?.(state, user, args);
    if (reason) return { error: `${reason}. The PIN is checked online, so ask a manager to sign in here or try again when you’re connected.` };
    const draft = structuredClone(state);
    draft.audit ||= [];
    const result = replay({ key, at }, () => {
      const me = draft.staff.find((s) => s.id === user.id) ?? user;
      const audit = (action, entity, before = '—', after = '—') => draft.audit.unshift({ id: uid('au'), ts: nowTs(), userId: user.id, action, entity: String(entity ?? '—'), before: String(before), after: String(after), offline: true });
      return def.run(draft, { user: me, now: getNow(), approvedBy: null, audit }, args) ?? {};
    });
    if (result.abort) return { error: result.error || 'That didn’t work.', errors: result.errors };
    // Parts that did not change keep their identity, so screens only redraw what they need to.
    const next = { ...state };
    for (const k of Object.keys(draft)) if (JSON.stringify(draft[k]) !== JSON.stringify(state[k])) next[k] = draft[k];
    if (!state.audit) delete next.audit;
    return { state: next, result };
  } catch (e) {
    console.warn(`[offline] ${name}`, e);
    return { error: 'This can’t be done without a connection. Try again once you’re back online.' };
  }
}
