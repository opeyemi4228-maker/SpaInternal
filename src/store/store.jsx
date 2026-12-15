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
  const [phase, setPhase] = useState('loading'); // loading | login | ready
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
  const esRef = useRef(null);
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
    esRef.current?.close();
    esRef.current = null;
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

  // Keep the signed-in user's own record (name, role) in step with live changes.
  useEffect(() => {
    if (!state || !user) return;
    const me = state.staff.find((s) => s.id === user.id);
    if (me && me !== user && (me.name !== user.name || me.role !== user.role || me.email !== user.email)) setUser(me);
  }, [state, user]);

  /** Live updates. */
  const connect = useCallback(() => {
    // Open the stream after the page has loaded, so it never holds the browser's loading state.
    if (document.readyState !== 'complete') { window.addEventListener('load', () => connect(), { once: true }); return; }
    esRef.current?.close();
    const es = new EventSource('/api/stream');
    esRef.current = es;
    es.addEventListener('hello', (e) => {
      setConn('live');
      if (JSON.parse(e.data).rev !== revRef.current) loadState(); // missed changes while offline
    });
    es.addEventListener('patch', (e) => { const d = JSON.parse(e.data); received(d.rev, d.ops); });
    es.addEventListener('reset', () => loadState());
    es.addEventListener('revoked', () => { es.close(); signedOut('You were signed out (password changed or account disabled).'); });
    es.onerror = async () => {
      setConn('offline');
      const { status } = await api('me');
      if (status === 401) { es.close(); signedOut('Your session ended. Please sign in again.'); }
    };
  }, [loadState, received, signedOut]);

  // Boot: are we signed in?
  useEffect(() => {
    (async () => {
      const { status } = await api('me');
      if (status === 401) return setPhase('login');
      await loadState();
      connect();
    })();
    // Close the stream when the page is hidden (navigation, back/forward cache) so connections
    // never pile up; reconnect and catch up if the page is restored.
    const hide = () => { esRef.current?.close(); esRef.current = null; };
    const show = (e) => { if (e.persisted && stateRef.current) { loadState(); connect(); } };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => { hide(); window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', show); };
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
