import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getNow } from '../lib/clock';
import { uid } from '../lib/format';
import { applyOps } from './patch';
import { newKey } from '../lib/replay';
import * as offline from './offline';

/**
 * Client store. The server owns the data: this loads what the signed-in user may see,
 * keeps it current with live patches (Server-Sent Events), and sends every change as a
 * named action. Manager approvals (PIN) are asked for here, once, for every action.
 *
 * Without a connection it carries on: actions run on the saved copy on this device, wait in a
 * queue, and are sent in order when the connection is back (see offline.js and lib/replay.js).
 */
const PREFS = 'rjv-ops-prefs';
const Ctx = createContext(null);

const OFFLINE = 'Can’t reach the server. Check the connection and try again.';

/** status 0 = no answer (no network, too slow, or the server can't reach its database). */
async function api(path, body, wait = 20000) {
  let res;
  const signal = AbortSignal.timeout(wait);
  try {
    res = await fetch(`/api/${path}`, body === undefined
      ? { credentials: 'same-origin', signal }
      : { signal, method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return { status: 0, data: { error: OFFLINE } };
  }
  let data = {};
  try { data = await res.json(); } catch { if (res.ok) return { status: 0, data: { error: OFFLINE } }; }
  if ([502, 503, 504].includes(res.status) && !data.setup) return { status: 0, data: { error: data.error || OFFLINE } };
  return { status: res.status, data };
}

export function StoreProvider({ children }) {
  const [phase, setPhase] = useState('loading'); // loading | login | ready | error
  const [state, setState] = useState(null);
  const [user, setUser] = useState(null);
  const [conn, setConn] = useState('live'); // live | offline | syncing
  const [queue, setQueue] = useState([]); // work done offline: waiting, or refused by the server ({ error })
  const [notice, setNotice] = useState('');
  const [prefs, setPrefs] = useState(() => {
    try { return { theme: 'light', ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { theme: 'light' }; }
  });
  const [toasts, setToasts] = useState([]);
  const [busy, setBusy] = useState(0); // actions waiting for an answer
  const [now, setNow] = useState(getNow);
  const [pinAsk, setPinAsk] = useState(null); // { reason, error, resolve }

  const stateRef = useRef(null);
  const revRef = useRef(0);
  const pending = useRef(new Map()); // rev -> ops, waiting for earlier revisions
  const waiters = useRef([]); // { rev, resolve }
  const gapTimer = useRef();
  const esRef = useRef(null); // poll timer
  const stopRef = useRef(null);
  const userRef = useRef(null);
  const inflight = useRef(new Map());
  const connRef = useRef('live');
  const canQueue = useRef(false); // the server understands action keys, so offline work is safe
  const applied = useRef([]); // keys of queued work already in the state on screen
  const seenAt = useRef(0); // last time the server answered
  const flushing = useRef(null);
  const link = useCallback((c) => { connRef.current = c; setConn(c); }, []);

  useEffect(() => {
    localStorage.setItem(PREFS, JSON.stringify({ theme: prefs.theme }));
    document.documentElement.dataset.theme = prefs.theme;
  }, [prefs]);
  useEffect(() => {
    const t = setInterval(() => setNow(getNow()), 30000);
    return () => clearInterval(t);
  }, []);

  const toast = useCallback((text, type = 'ok', action) => {
    if (!text) return;
    const id = uid('t');
    const close = () => setToasts((t) => t.filter((x) => x.id !== id));
    setToasts((t) => [...t.slice(-3), { id, text, type, close, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 12000 : type === 'error' ? 6000 : 3600);
  }, []);

  const settle = useCallback(() => {
    waiters.current = waiters.current.filter((w) => (revRef.current >= w.rev ? (w.resolve(), false) : true));
  }, []);

  const signedOut = useCallback((message = '') => {
    stopRef.current?.();
    offline.endSession();
    applied.current = [];
    setQueue([]);
    stateRef.current = null;
    setState(null);
    setUser(null);
    setNotice(message);
    setPhase('login');
  }, []);

  /** Load everything this user may see. */
  const loadState = useCallback(async () => {
    const { status, data } = await api('state');
    if (status === 401) return signedOut();
    if (status !== 200) { link('offline'); return; }
    canQueue.current = data.offline === 1 && offline.supported();
    applied.current = [];
    seenAt.current = Date.now();
    pending.current.clear();
    revRef.current = data.rev;
    stateRef.current = data.state;
    setState(data.state);
    setUser(data.user);
    userRef.current = data.user;
    link('live');
    setPhase('ready');
    settle();
  }, [settle, signedOut, link]);

  const readQueue = useCallback(async () => {
    // Marking a chat as read is sent too, but it isn't work anyone needs to know about.
    const list = userRef.current ? await offline.queueFor(userRef.current.id).catch(() => []) : [];
    setQueue(list.filter((q) => q.name !== 'convo.read'));
    return list;
  }, []);

  /** Send queued work in order, then reload what the server now has. One tab at a time. */
  const flush = useCallback(() => {
    flushing.current ||= (async () => {
      const me = userRef.current;
      const send = async () => {
        const list = (await readQueue()).filter((q) => !q.error);
        // The server must agree who this is: on a shared device its session may be the last person's.
        const again = (text) => signedOut(list.length ? `Sign in again to send ${list.length} saved change${list.length > 1 ? 's' : ''}.` : text);
        if (localStorage.getItem('esb-signout')) {
          if ((await api('logout', {}, 6000)).status !== 200) { link('offline'); return; }
          localStorage.removeItem('esb-signout');
        }
        const who = await api('me', undefined, 8000);
        if (who.status === 401) { again('Your session ended. Please sign in again.'); return; }
        if (who.status !== 200) { link('offline'); return; }
        if (who.data.user.id !== me.id) { await api('logout', {}, 6000); again('Please sign in again.'); return; }
        if (!list.length) { await loadState(); return; }
        link('syncing');
        let refused = 0;
        for (const q of list) {
          const { status, data } = await api(`actions/${q.name}`, { args: q.args, key: q.key, at: q.at });
          if (status === 0 || status === 429) { link('offline'); return; }
          if (status === 401) { signedOut(`Your session ended. Sign in again to send ${list.length} saved change${list.length > 1 ? 's' : ''}.`); return; }
          if (status === 200) await offline.dequeue(q.n);
          else if (status >= 500 && (q.tries || 0) < 3) { await offline.updateQueued({ ...q, tries: (q.tries || 0) + 1 }); link('offline'); return; }
          else { refused += 1; await offline.updateQueued({ ...q, error: data.needApproval ? `${data.needApproval}: needs a manager PIN` : data.error || 'The server refused it.' }); }
        }
        await loadState();
        await readQueue();
        if (refused) toast(`${refused} change${refused > 1 ? 's' : ''} made offline need${refused > 1 ? '' : 's'} your attention`, 'error');
        else toast(`Back online. ${list.length} change${list.length > 1 ? 's' : ''} saved to the server.`);
      };
      if (!me) return;
      if (navigator.locks) await navigator.locks.request('esb-sync', send); else await send();
    })().catch((e) => { console.error('[sync]', e); link('offline'); }).finally(() => { flushing.current = null; });
    return flushing.current;
  }, [link, loadState, readQueue, signedOut, toast]);

  /** Show the copy saved on this device, with any queued work it was missing added back. */
  const openSaved = useCallback(async (data) => {
    let s = data.state;
    const done = [...(data.applied || [])];
    for (const q of (await offline.queueFor(data.user.id)).filter((x) => !x.error && !done.includes(x.key))) {
      const r = offline.runLocal(s, data.user, q);
      if (r.state) { s = r.state; done.push(q.key); }
    }
    canQueue.current = true;
    applied.current = done;
    seenAt.current = data.seenAt;
    revRef.current = data.rev;
    stateRef.current = s;
    userRef.current = data.user;
    setState(s);
    setUser(data.user);
    link('offline');
    setPhase('ready');
    await readQueue();
  }, [link, readQueue]);

  // Keep the saved copy current.
  useEffect(() => {
    if (!state || !user) return undefined;
    const t = setTimeout(() => {
      offline.saveCache({ state, user, rev: revRef.current, applied: applied.current, seenAt: seenAt.current }).catch((e) => console.warn('[offline] could not save', e));
    }, 1200);
    return () => clearTimeout(t);
  }, [state, user]);

  /** Apply patches strictly in order; if one goes missing, reload. */
  const received = useCallback((rev, ops) => {
    if (rev <= revRef.current) return;
    pending.current.set(rev, ops);
    let s = stateRef.current;
    let changed = false;
    while (pending.current.has(revRef.current + 1)) {
      const next = revRef.current + 1;
      const o = pending.current.get(next);
      pending.current.delete(next);
      if (o && o.length) { s = applyOps(s, o); changed = true; }
      revRef.current = next;
    }
    if (changed) { stateRef.current = s; setState(s); }
    settle();
    clearTimeout(gapTimer.current);
    if (pending.current.size) gapTimer.current = setTimeout(loadState, 1500);
  }, [loadState, settle]);

  useEffect(() => { userRef.current = user; }, [user]);

  // Keep the signed-in user's own record (name, role) in step with live changes.
  useEffect(() => {
    if (!state || !user) return;
    const me = state.staff.find((s) => s.id === user.id);
    if (me && me !== user && (me.name !== user.name || me.role !== user.role || me.email !== user.email)) setUser(me);
  }, [state, user]);

  /**
   * Live updates: ask the server what changed since our revision every few seconds while the
   * page is visible (serverless hosts such as Vercel can't keep a stream open).
   */
  const connect = useCallback(() => {
    stopRef.current?.(); // only one polling loop at a time
    let alive = true;
    let missed = 0;
    const tick = async () => {
      if (!alive || !stateRef.current) return;
      if (document.visibilityState === 'visible') {
        const role = userRef.current?.role ?? '';
        const { status, data } = await api(`changes?since=${revRef.current}&role=${encodeURIComponent(role)}`, undefined, 10000);
        if (!alive) return;
        if (status === 401 && !applied.current.length) { alive = false; signedOut('Your session ended. Please sign in again.'); return; }
        missed = status === 200 || status === 401 ? 0 : missed + 1;
        if (missed) { if (missed > 1) link('offline'); } // one slow answer is not an outage
        else if (connRef.current !== 'live' || applied.current.length) await flush(); // back after an outage
        else {
          seenAt.current = Date.now();
          if (data.reset) await loadState();
          else for (const c of data.changes) received(c.rev, c.ops);
        }
      }
      if (alive) esRef.current = setTimeout(tick, document.visibilityState === 'visible' ? 3000 : 15000);
    };
    esRef.current = setTimeout(tick, 3000);
    stopRef.current = () => { alive = false; clearTimeout(esRef.current); };
  }, [flush, link, loadState, received, signedOut]);

  // Say where an exported file went.
  useEffect(() => {
    const h = (e) => toast(`${e.detail} saved to your Downloads folder`);
    window.addEventListener('esb:file', h);
    return () => window.removeEventListener('esb:file', h);
  }, [toast]);

  // Boot: are we signed in?
  useEffect(() => {
    (async () => {
      // Signed out while offline: the server still has to be told.
      if (localStorage.getItem('esb-signout')) {
        if (navigator.onLine && (await api('logout', {}, 6000)).status === 200) localStorage.removeItem('esb-signout');
        else {
          const saved = await offline.openCache(); // someone has signed in here since, offline
          if (!saved) return setPhase('login');
          await openSaved(saved);
          return connect();
        }
      }
      const { status, data } = navigator.onLine ? await api('me', undefined, 8000) : { status: 0, data: { error: OFFLINE } };
      if (status === 401) return setPhase('login');
      if (status === 0) {
        const saved = await offline.openCache();
        if (saved) { await openSaved(saved); return connect(); }
        return setPhase('login'); // they can still unlock their saved copy with a password
      }
      if (status !== 200) { setNotice(data.error || 'Can’t reach the server.'); return setPhase('error'); }
      userRef.current = data.user;
      await offline.resumeSession(data.user).catch(() => {});
      await flush();
      if (stateRef.current) connect();
      else { setNotice(OFFLINE); setPhase('error'); }
    })();
    // Check for missed changes as soon as the tab comes back into view.
    const visible = () => { if (document.visibilityState === 'visible' && stateRef.current) connect(); };
    document.addEventListener('visibilitychange', visible);
    const online = () => { if (stateRef.current) flush(); };
    const lost = () => { if (stateRef.current) link('offline'); };
    window.addEventListener('online', online);
    window.addEventListener('offline', lost);
    return () => { stopRef.current?.(); window.removeEventListener('online', online); window.removeEventListener('offline', lost); document.removeEventListener('visibilitychange', visible); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback(async (email, password, remember = false) => {
    const { status, data } = await api('login', { email, password, remember }, 12000);
    if (status === 0) {
      const r = await offline.unlockCache(email, password, remember);
      if (r.error) return r.error;
      if (localStorage.getItem('esb-signout') === r.data?.user.id) localStorage.removeItem('esb-signout'); // same person: the server session is still theirs
      if (!r.data) return 'The copy saved on this device is too old. Connect to sign in.';
      setNotice('');
      await openSaved(r.data);
      connect();
      return null;
    }
    if (status !== 200) return data.error || 'Sign-in failed.';
    localStorage.removeItem('esb-signout');
    setNotice('');
    userRef.current = data.user;
    await offline.startSession(data.user, password, remember).catch(() => {});
    await flush();
    connect();
    return null;
  }, [connect, flush, openSaved]);

  const logout = useCallback(async () => {
    const { status } = await api('logout', {}, 6000);
    if (status !== 200) localStorage.setItem('esb-signout', userRef.current?.id ?? '1');
    signedOut();
  }, [signedOut]);

  const askPin = (reason, error) => new Promise((resolve) => setPinAsk({ id: uid('pin'), reason, error, resolve }));

  /**
   * Run a named action on the server. Resolves to the action's result, or
   * { abort: true, error } when it was refused (error is empty when the user cancelled).
   */
  const run = useCallback((name, args = {}) => {
    const key = `${name}:${JSON.stringify(args)}`;
    if (inflight.current.has(key)) return inflight.current.get(key); // ignore double clicks
    const actionKey = newKey();
    /** No connection: do it here, on this device, and queue it for the server. */
    const locally = async (at = Date.now()) => {
      if (!canQueue.current) return { abort: true, error: OFFLINE };
      const r = offline.runLocal(stateRef.current, userRef.current, { name, args, key: actionKey, at });
      if (r.error) return { abort: true, error: r.error, errors: r.errors };
      try {
        await offline.enqueue({ userId: userRef.current.id, key: actionKey, name, args, at });
      } catch { return { abort: true, error: 'This device couldn’t save the change (its storage may be full). Nothing was recorded.' }; }
      applied.current = [...applied.current, actionKey];
      stateRef.current = r.state;
      setState(r.state);
      readQueue();
      return r.result;
    };
    const p = (async () => {
      let approval;
      if (flushing.current) await flushing.current;
      if (connRef.current === 'offline' || applied.current.length) return locally();
      for (;;) {
        const { status, data } = await api(`actions/${name}`, { args, approval, key: actionKey });
        if (status === 0) { link('offline'); return locally(); }
        if (status === 409 && data.needApproval) {
          const pin = await askPin(data.needApproval, approval ? data.error : '');
          setPinAsk(null);
          if (!pin) return { abort: true, error: '', cancelled: true };
          approval = { pin };
          continue;
        }
        if (status === 401) { signedOut('Your session ended. Please sign in again.'); return { abort: true, error: 'Please sign in again.' }; }
        if (status !== 200) return { abort: true, error: data.error || 'That didn’t work.', errors: data.errors };
        if (data.rev) {
          received(data.rev, data.ops);
          if (revRef.current < data.rev) await new Promise((resolve) => waiters.current.push({ rev: data.rev, resolve }));
        }
        if (approval) toast('Approved with manager PIN');
        return data.result ?? {};
      }
    })();
    inflight.current.set(key, p);
    setBusy((n) => n + 1);
    p.finally(() => { inflight.current.delete(key); setBusy((n) => n - 1); });
    return p;
  }, [link, readQueue, received, signedOut, toast]);

  /** Send a refused change again, asking for a manager PIN if that is what it needs. */
  const retryQueued = useCallback(async (q) => {
    let approval;
    for (;;) {
      const { status, data } = await api(`actions/${q.name}`, { args: q.args, key: q.key, at: q.at, approval });
      if (status === 409 && data.needApproval) {
        const pin = await askPin(data.needApproval, approval ? data.error : '');
        setPinAsk(null);
        if (!pin) return;
        approval = { pin };
        continue;
      }
      if (status === 200) { await offline.dequeue(q.n); await loadState(); toast('Saved to the server'); } else {
        if (status !== 0) await offline.updateQueued({ ...q, error: data.error || q.error });
        toast(data.error || 'That didn’t work.', 'error');
      }
      await readQueue();
      return;
    }
  }, [loadState, readQueue, toast]);
  const discardQueued = useCallback(async (q) => { await offline.dequeue(q.n); await readQueue(); }, [readQueue]);

  const reset = useCallback(async () => {
    const { status, data } = await api('admin/reset', {});
    if (status !== 200) return toast(data.error, 'error');
    await loadState();
    toast('Sample data reset');
  }, [loadState, toast]);

  const changePassword = useCallback(async (current, next) => {
    const { status, data } = await api('account/password', { current, next });
    if (status !== 200) return data.error;
    await offline.startSession(userRef.current, next, false).catch(() => {});
    if (stateRef.current) setState({ ...stateRef.current }); // save the copy again under the new password
    return null;
  }, []);

  const value = useMemo(() => ({
    state, run, reset, toast, toasts, now, user, conn, login, logout, changePassword, queue, busy: busy > 0, syncNow: flush, retryQueued, discardQueued,
    role: user?.role,
    theme: prefs.theme, toggleTheme: () => setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
    pinAsk, phase, notice,
  }), [state, run, reset, toast, toasts, busy, now, user, conn, queue, flush, retryQueued, discardQueued, login, logout, changePassword, prefs, pinAsk, phase, notice]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** Memoised lookups by id. */
export function useLookups() {
  const { state } = useStore();
  return useMemo(() => {
    const idx = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
    return {
      client: idx(state.clients), staff: idx(state.staff), service: idx(state.services), room: idx(state.rooms),
      product: idx(state.products), plan: idx(state.plans), supplier: idx(state.suppliers), addOn: idx(state.addOns),
    };
  }, [state.clients, state.staff, state.services, state.rooms, state.products, state.plans, state.suppliers, state.addOns]);
}
