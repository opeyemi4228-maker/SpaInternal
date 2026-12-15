import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getNow } from '../lib/clock';
import { uid } from '../lib/format';
import { applyOps } from './patch';

/**
 * Client store. The server owns the data: this loads what the signed-in user may see,
 * keeps it current with live patches (Server-Sent Events), and sends every change as a
 * named action. Manager approvals (PIN) are asked for here, once, for every action.
 */
const PREFS = 'rjv-ops-prefs';
const Ctx = createContext(null);

async function api(path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, body === undefined
      ? { credentials: 'same-origin' }
      : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return { status: 0, data: { error: 'Can’t reach the server. Check the connection and try again.' } };
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  return { status: res.status, data };
}

export function StoreProvider({ children }) {
  const [phase, setPhase] = useState('loading'); // loading | login | ready | error
  const [state, setState] = useState(null);
  const [user, setUser] = useState(null);
  const [conn, setConn] = useState('live'); // live | offline
  const [notice, setNotice] = useState('');
  const [prefs, setPrefs] = useState(() => {
    try { return { theme: 'light', ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { theme: 'light' }; }
  });
  const [toasts, setToasts] = useState([]);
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

  useEffect(() => {
    localStorage.setItem(PREFS, JSON.stringify({ theme: prefs.theme }));
    document.documentElement.dataset.theme = prefs.theme;
  }, [prefs]);
  useEffect(() => {
    const t = setInterval(() => setNow(getNow()), 30000);
    return () => clearInterval(t);
  }, []);

  const toast = useCallback((text, type = 'ok') => {
    if (!text) return;
    const id = uid('t');
    setToasts((t) => [...t, { id, text, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 5200 : 3600);
  }, []);

  const settle = useCallback(() => {
    waiters.current = waiters.current.filter((w) => (revRef.current >= w.rev ? (w.resolve(), false) : true));
  }, []);

  const signedOut = useCallback((message = '') => {
    stopRef.current?.();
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
    if (status !== 200) { setConn('offline'); return; }
    pending.current.clear();
    revRef.current = data.rev;
    stateRef.current = data.state;
    setState(data.state);
    setUser(data.user);
    setConn('live');
    setPhase('ready');
    settle();
  }, [settle, signedOut]);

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
    const tick = async () => {
      if (!alive || !stateRef.current) return;
      if (document.visibilityState === 'visible') {
        const role = userRef.current?.role ?? '';
        const { status, data } = await api(`changes?since=${revRef.current}&role=${encodeURIComponent(role)}`);
        if (!alive) return;
        if (status === 401) { alive = false; signedOut('Your session ended. Please sign in again.'); return; }
        if (status !== 200) setConn('offline');
        else {
          setConn('live');
          if (data.reset) await loadState();
          else for (const c of data.changes) received(c.rev, c.ops);
        }
      }
      if (alive) esRef.current = setTimeout(tick, document.visibilityState === 'visible' ? 3000 : 15000);
    };
    esRef.current = setTimeout(tick, 3000);
    stopRef.current = () => { alive = false; clearTimeout(esRef.current); };
  }, [loadState, received, signedOut]);

  // Boot: are we signed in?
  useEffect(() => {
    (async () => {
      const { status, data } = await api('me');
      if (status === 401) return setPhase('login');
      if (status !== 200) { setNotice(data.error || 'Can’t reach the server.'); return setPhase('error'); }
      await loadState();
      connect();
    })();
    // Check for missed changes as soon as the tab comes back into view.
    const visible = () => { if (document.visibilityState === 'visible' && stateRef.current) connect(); };
    document.addEventListener('visibilitychange', visible);
    return () => { stopRef.current?.(); document.removeEventListener('visibilitychange', visible); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback(async (email, password, remember = false) => {
    const { status, data } = await api('login', { email, password, remember });
    if (status !== 200) return data.error || 'Sign-in failed.';
    setNotice('');
    await loadState();
    connect();
    return null;
  }, [connect, loadState]);

  const logout = useCallback(async () => {
    await api('logout', {});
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
    const p = (async () => {
      let approval;
      for (;;) {
        const { status, data } = await api(`actions/${name}`, { args, approval });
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
    p.finally(() => inflight.current.delete(key));
    return p;
  }, [received, signedOut, toast]);

  const reset = useCallback(async () => {
    const { status, data } = await api('admin/reset', {});
    if (status !== 200) return toast(data.error, 'error');
    await loadState();
    toast('Sample data reset');
  }, [loadState, toast]);

  const changePassword = useCallback(async (current, next) => {
    const { status, data } = await api('account/password', { current, next });
    return status === 200 ? null : data.error;
  }, []);

  const value = useMemo(() => ({
    state, run, reset, toast, toasts, now, user, conn, login, logout, changePassword,
    role: user?.role,
    theme: prefs.theme, toggleTheme: () => setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
    pinAsk, phase, notice,
  }), [state, run, reset, toast, toasts, now, user, conn, login, logout, changePassword, prefs, pinAsk, phase, notice]);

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
