'use client';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, matches, useLocation, useNavigate } from '../lib/router';
import { TrendingUp,
  LayoutDashboard, CalendarDays, ConciergeBell, MessageCircle, Users, Package, ShoppingBag, UserCog, DoorOpen,
  Sparkles, CircleHelp, Gift, Megaphone, ListTodo, Handshake, Coins, BookOpenCheck, IdCard, Building2, Syringe, FlaskConical, Smile, GraduationCap, BarChart3, Settings, Search, Moon, Sun, Bell, Menu, ChevronDown, ChevronRight, Clock, KeyRound, LogOut,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { can } from '../lib/permissions';
import { ROLES } from '../lib/permissions';
import { Avatar, Modal, Toasts } from './ui';
import { fmtTime, fmtDateLong } from '../lib/format';
import { useAlerts } from '../lib/selectors';
import HelpGuide from './HelpGuide';
import QuickNew, { quickActions } from './QuickNew';
import SyncStatus from './SyncStatus';

export const NAV = [
  { group: 'ESB Brand', items: [
    { to: '/brand', label: 'Brand Overview', icon: Building2, cap: 'brand' },
    { to: '/derma', label: 'Derma Aesthetics', icon: Syringe, cap: 'derma' },
    { to: '/kitchen', label: 'Skincare Kitchen', icon: FlaskConical, cap: 'production' },
    { to: '/dental', label: 'Dental Clinic', icon: Smile, cap: 'dental', alt: 'dentalRecords', soon: true },
    { to: '/institute', label: 'Skin Institute', icon: GraduationCap, cap: 'institute' },
  ] },
  { group: 'Rejuvenating Spa', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, cap: null, end: true },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays, cap: 'calendar' },
    { to: '/front-desk', label: 'Front Desk', icon: ConciergeBell, cap: 'payments' },
  ] },
  { group: 'CRM System', items: [
    { to: '/sales', label: 'Sales Pipeline', icon: Handshake, cap: 'leads' },
    { to: '/clients', label: 'Clients & Loyalty', icon: Users, cap: 'clients' },
    { to: '/progress', label: 'Client Progress', icon: TrendingUp, cap: 'progress' },
    { to: '/inbox', label: 'WhatsApp Inbox', icon: MessageCircle, cap: 'inbox', badge: 'inbox' },
    { to: '/marketing', label: 'Follow-ups & Ads', icon: Megaphone, cap: 'marketing' },
    { to: '/memberships', label: 'Memberships & Gifts', icon: Gift, cap: 'memberships' },
    { to: '/orders', label: 'Online Orders', icon: ShoppingBag, cap: 'orders', badge: 'orders' },
  ] },
  { group: 'Staff Management', items: [
    { to: '/tasks', label: 'Tasks & Deadlines', icon: ListTodo, cap: 'tasks', badge: 'tasks' },
    { to: '/staff', label: 'Staff & Rosters', icon: UserCog, cap: 'rosters', badge: 'staff' },
    { to: '/commissions', label: 'Commissions', icon: Coins, cap: 'commissions', alt: 'commissionRun' },
  ] },
  { group: 'ERM System', items: [
    { to: '/people', label: 'ERM · People', icon: IdCard, cap: 'attendance', badge: 'hr' },
    { to: '/procedures', label: 'Procedures', icon: BookOpenCheck, cap: 'procedures', badge: 'protocols' },
  ] },
  { group: 'Operations', items: [
    { to: '/rooms', label: 'Rooms & Facilities', icon: DoorOpen, cap: 'rooms', badge: 'rooms' },
    { to: '/inventory', label: 'Inventory', icon: Package, cap: 'inventory', badge: 'stock' },
    { to: '/catalog', label: 'Services & Pricing', icon: Sparkles, cap: 'catalog' },
  ] },
  { group: 'Business', items: [
    { to: '/reports', label: 'Reports', icon: BarChart3, cap: 'finance' },
    { to: '/settings', label: 'Settings', icon: Settings, cap: 'audit' },
  ] },
];

export default function Layout({ children }) {
  const { role, user, theme, toggleTheme, now, conn, state, busy } = useStore();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [welcome, setWelcome] = useState(() => !localStorage.getItem('esb-welcomed'));
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem('esb-nav-closed')) || {}; } catch { return {}; } });
  const fold = (g) => setClosed((c) => { const n = { ...c, [g]: !c[g] }; localStorage.setItem('esb-nav-closed', JSON.stringify(n)); return n; });
  const welcomed = () => { localStorage.setItem('esb-welcomed', '1'); setWelcome(false); };
  const loc = useLocation();
  const alerts = useAlerts();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const counts = alerts.counts;
  return (
    <div className={`app ${busy ? 'saving' : ''}`} aria-busy={busy}>
      {busy && <div className="busy-bar" role="progressbar" aria-label="Saving" />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="brand">
          <img src="/favicon.svg" className="brand-mark" alt="" />
          <div>
            <div className="brand-name">ESB Brand</div>
            <div className="brand-sub">Internal · {(state.branches || []).length} branches</div>
          </div>
        </div>
        {NAV.map((g) => {
          const items = g.items.filter((i) => !i.cap || can(role, i.cap) || (i.alt && can(role, i.alt) && (role !== 'therapist' || (user.skills || []).includes('dental'))));
          if (!items.length) return null;
          return (
            <nav key={g.group} className="nav-group" aria-label={g.group}>
              <button type="button" className="nav-label" onClick={() => fold(g.group)} aria-expanded={!closed[g.group]}>{g.group}<ChevronDown size={13} /></button>
              {items.filter((i) => !closed[g.group] || matches(loc.pathname, i.to, i.end)).map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  <i.icon size={18} strokeWidth={1.8} />{i.label}
                  {i.soon && state.branches?.find((b) => b.path === i.to)?.status === 'setup' && <span className="nav-count soft" title="Opening soon">Soon</span>}
                  {i.badge && counts[i.badge] > 0 && (i.badge !== 'staff' || can(role, 'approve')) && <span className={`nav-count ${i.badge === 'staff' || i.badge === 'orders' ? 'soft' : ''}`}>{counts[i.badge]}</span>}
                  <ChevronRight size={15} className="nav-arrow" aria-hidden />
                </NavLink>
              ))}
            </nav>
          );
        })}
        <div className="sidebar-foot">
          <div className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
            <div className="row small"><Clock size={14} className="muted" /><span className="strong">{fmtTime(now.mins)}</span>
            </div>
            <div className="xs muted mt-8" style={{ marginTop: 4 }}>{fmtDateLong(now.today)}</div>
          </div>
        </div>
      </aside>
      {open && <div className="overlay" style={{ zIndex: 45 }} onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button className="btn ghost icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <button className="search" onClick={() => setPalette(true)} aria-label="Search">
            <Search size={16} /><span>Search clients, bookings, products…</span><kbd>⌘K</kbd>
          </button>
          <div className="topbar-right">
            <QuickNew />
            <SyncStatus />
            <button className="btn ghost icon hide-xs" onClick={() => { setHelp(true); welcomed(); }} aria-label="Help: how do I…?" title="How do I…?"><CircleHelp size={18} /></button>
            <Notifications alerts={alerts.list} />
            <button className="btn ghost icon" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <UserMenu user={user} role={role} />
          </div>
        </header>
        {conn === 'offline' && <div className="conn-banner" role="status">You’re offline. Keep working: everything is saved on this device and sent when the connection is back.</div>}
        {welcome && <div className="welcome-bar"><span><b>Welcome, {user.name.split(' ')[0]}.</b> Use <b>New</b> to book, sell or add anything. Short guides show you how each job is done.</span><span className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => { setHelp(true); welcomed(); }}>Show me how</button><button className="btn sm ghost" onClick={welcomed}>Got it</button></span></div>}
        <main className="content">{children}</main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {help && <HelpGuide onClose={() => setHelp(false)} />}
      <Toasts />
    </div>
  );
}

function UserMenu({ user, role }) {
  const { logout } = useStore();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn ghost" style={{ height: 42, paddingLeft: 6 }} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={user.name} size="sm" />
        <span style={{ textAlign: 'left', lineHeight: 1.2 }} className="hide-sm">
          <span className="strong" style={{ display: 'block', fontSize: 13 }}>{user.name}</span>
          <span className="xs muted">{ROLES[role].label}</span>
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 29 }} onClick={() => setOpen(false)} />
          <div className="card" role="menu" style={{ position: 'absolute', right: 0, top: 48, width: 270, zIndex: 30, padding: 6, boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ padding: '10px 10px 8px' }}>
              <div className="strong small">{user.name}</div>
              <div className="xs muted">{user.email}</div>
              <div className="xs muted" style={{ marginTop: 4 }}>{ROLES[role].label} — {ROLES[role].desc}</div>
            </div>
            <button role="menuitem" className="palette-item" style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left' }} onClick={() => { setOpen(false); setPw(true); }}><KeyRound size={16} />Change password</button>
            <button role="menuitem" className="palette-item" style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left' }} onClick={() => { setOpen(false); logout(); }}><LogOut size={16} />Sign out</button>
          </div>
        </>
      )}
      {pw && <PasswordModal onClose={() => setPw(false)} />}
    </div>
  );
}

function PasswordModal({ onClose }) {
  const { changePassword, toast } = useStore();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.next.length < 8) return setErr('Use at least 8 characters.');
    if (f.next !== f.again) return setErr('The new passwords don’t match.');
    setBusy(true);
    const e = await changePassword(f.current, f.next);
    setBusy(false);
    if (e) return setErr(e);
    toast('Password changed. Other devices were signed out.');
    onClose();
  };
  const field = (k, label, auto) => (
    <div className="field"><label htmlFor={`pw-${k}`}>{label}</label>
      <input id={`pw-${k}`} className="input" type="password" autoComplete={auto} value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setErr(''); }} /></div>
  );
  return (
    <Modal size="sm" title="Change password" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.current || !f.next} onClick={save}>Save password</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        {field('current', 'Current password', 'current-password')}
        {field('next', 'New password (8+ characters)', 'new-password')}
        {field('again', 'New password again', 'new-password')}
        {err && <div className="callout critical" role="alert">{err}</div>}
      </div>
    </Modal>
  );
}

function Notifications({ alerts }) {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const urgent = alerts.filter((a) => a.tone === 'critical').length;
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn ghost icon" onClick={() => setOpen((o) => !o)} aria-label={`Alerts (${alerts.length})`} style={{ position: 'relative' }}>
        <Bell size={18} />
        {alerts.length > 0 && <span style={{ position: 'absolute', top: 5, right: 5, minWidth: 16, height: 16, borderRadius: 99, background: urgent ? 'var(--critical)' : 'var(--warn)', color: '#fff', fontSize: 10, fontWeight: 700, display: 'grid', placeItems: 'center', padding: '0 4px' }}>{alerts.length}</span>}
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 29 }} onClick={() => setOpen(false)} />
          <div className="card" style={{ position: 'absolute', right: 0, top: 46, width: 380, maxHeight: 480, overflowY: 'auto', zIndex: 30, boxShadow: 'var(--shadow-lg)' }}>
            <div className="card-head" style={{ paddingBottom: 10 }}><span className="card-title">Alerts</span><span className="badge">{alerts.length}</span></div>
            <div className="list">
              {alerts.map((a) => (
                <div key={a.id} className="list-item clickable" onClick={() => { setOpen(false); nav(a.to); }}>
                  <span className={`badge ${a.tone}`} style={{ width: 8, height: 8, padding: 0, background: `var(--${a.tone})` }} />
                  <div style={{ minWidth: 0 }}><div className="small strong">{a.title}</div><div className="xs muted">{a.detail}</div></div>
                </div>
              ))}
              {!alerts.length && <div className="empty small">All clear.</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CommandPalette({ onClose }) {
  const { state, role } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    const pages = NAV.flatMap((g) => g.items).filter((p) => (!p.cap || can(role, p.cap)) && (!t || p.label.toLowerCase().includes(t)))
      .map((p) => ({ group: 'Pages', label: p.label, icon: p.icon, go: p.to }));
    const doing = quickActions(role).filter((a) => !t || a.label.toLowerCase().includes(t)).map((a) => ({ group: 'Do something', label: a.label, sub: a.sub, icon: a.icon, go: a.go, event: a.go ? null : 'esb:new-booking' }));
    if (!t) return [...doing, ...pages];
    const clients = can(role, 'clients') ? state.clients.filter((c) => c.name.toLowerCase().includes(t) || c.phone.replace(/\s/g, '').includes(t.replace(/\s/g, ''))).slice(0, 6)
      .map((c) => ({ group: 'Clients', label: c.name, sub: c.phone, go: `/clients?id=${c.id}` })) : [];
    const bookings = can(role, 'calendar') ? state.bookings.filter((b) => b.ref.toLowerCase().includes(t)).slice(0, 5)
      .map((b) => ({ group: 'Bookings', label: `${b.ref} · ${L.client[b.clientId]?.name}`, sub: `${L.service[b.serviceId]?.name} · ${b.date} ${fmtTime(b.start)}`, go: `/calendar?date=${b.date}&booking=${b.id}` })) : [];
    const products = can(role, 'inventory') ? state.products.filter((p) => p.name.toLowerCase().includes(t)).slice(0, 5)
      .map((p) => ({ group: 'Products', label: p.name, sub: `${p.stock} ${p.unit} in stock`, go: `/inventory?q=${encodeURIComponent(p.name)}` })) : [];
    return [...doing, ...clients, ...bookings, ...products, ...pages];
  }, [q, state, role, L]);
  useEffect(() => setI(0), [q]);
  const go = (r) => { onClose(); if (r.event) window.dispatchEvent(new Event(r.event)); else nav(r.go); };
  let lastGroup = '';
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="palette" role="dialog" aria-label="Search">
        <input autoFocus placeholder="Search clients, phone numbers, booking refs, products, pages…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(results.length - 1, x + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            if (e.key === 'Enter' && results[i]) go(results[i]);
          }} />
        <div className="palette-list">
          {results.map((r, idx) => {
            const showGroup = r.group !== lastGroup; lastGroup = r.group;
            return (
              <div key={`${r.group}-${r.label}-${idx}`}>
                {showGroup && <div className="palette-group">{r.group}</div>}
                <div className={`palette-item ${idx === i ? 'on' : ''}`} onMouseEnter={() => setI(idx)} onClick={() => go(r)}>
                  {r.icon ? <r.icon size={16} /> : <Avatar name={r.label} size="sm" />}
                  <div style={{ minWidth: 0 }}><div className="small strong truncate">{r.label}</div>{r.sub && <div className="xs muted truncate">{r.sub}</div>}</div>
                </div>
              </div>
            );
          })}
          {!results.length && <div className="empty small">No matches for “{q}”.</div>}
        </div>
      </div>
    </>
  );
}
