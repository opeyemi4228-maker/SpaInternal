'use client';
import { useState } from 'react';
import { useSearchParams } from '../lib/router';
import { Check, Database, Download, KeyRound, Pencil, Plug, RotateCcw, Save, ShieldCheck, UserPlus, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Modal, Tabs } from '../components/ui';
import { ago, fmtDateTime, naira } from '../lib/format';
import { access, can, ROLES } from '../lib/permissions';

const RULES = [
  ['Booking', [
    ['minNoticeMins', 'Minimum notice for online booking', 'min'], ['maxAdvanceDays', 'Maximum advance booking', 'days'], ['bufferMins', 'Default buffer after each service', 'min'],
    ['slotInterval', 'Online slot interval', 'min'], ['holdMins', 'Slot hold during payment', 'min'], ['maxTreatmentMins', 'Max therapist treatment time per day', 'min'], ['noShowAfterMins', 'No-show marked after', 'min'],
  ]],
  ['Deposits & cancellation', [
    ['depositPct', 'Deposit for online bookings', '%'], ['freeCancelHours', 'Free cancellation window', 'hours'], ['noShowsForPrepay', 'No-shows before full prepayment', 'count'],
  ]],
  ['Discounts & refunds', [['frontDeskDiscountLimit', 'Front-desk discount limit', '%'], ['refundWithoutManager', 'Refund without manager', '₦']]],
  ['Loyalty & tax', [['pointsPerThousand', 'Points per ₦1,000 spent', 'pts'], ['pointValue', 'Value of 1 point', '₦'], ['vatPct', 'VAT rate', '%']]],
  ['Loyalty tiers & bonuses', [
    ['tierGold', 'Gold from (12-month spend) · ×1.25 points', '₦'], ['tierPlatinum', 'Platinum from (12-month spend) · ×1.5 points', '₦'],
    ['bonusTenthVisit', 'Bonus on every 10th visit', 'pts'], ['bonusReferral', 'Bonus for referring a new client', 'pts'], ['bonusNewBranch', 'Bonus for trying a new branch', 'pts'],
  ]],
  ['Client rhythm & follow-ups', [
    ['rhythmDefaultDays', 'Usual gap assumed until a 2nd visit', 'days'], ['atRiskFactor', '“At risk” after this × their usual gap', '×'],
    ['birthdayLeadDays', 'Birthday message, days before', 'days'], ['callListSize', 'Clients on the daily call list', 'max'], ['callCooldownDays', 'Don’t call the same client again for', 'days'],
  ]],
];

const MATRIX = [
  ['View calendar', 'calendar'], ['Create / edit bookings', 'bookings'], ['Client profiles', 'clients'], ['Health / intake data', 'health'], ['Take payments', 'payments'],
  ['Approve discounts & refunds above limit', 'approve'], ['Edit prices / services', 'prices'], ['Rosters', 'rosters'], ['Commissions', 'commissions'], ['Run & approve commissions', 'commissionRun'],
  ['Leads & pipeline', 'leads'], ['Assign clients to advisors', 'ownership'], ['Procedures', 'procedures'], ['Client progress & photos', 'progress'], ['HR records', 'hr'], ['Attendance', 'attendance'], ['Tasks', 'tasks'],
  ['Inventory', 'inventory'], ['Room & facility logs', 'rooms'], ['Finance reports', 'finance'], ['Users & settings', 'settings'], ['Audit log', 'audit'],
];
const SYM = { full: '✅', view: '👁', own: '🔸', flags: '🔸', none: '—' };

const TEMPLATES = [
  ['Booking confirmed', 'Hi {{first_name}}, your {{service}} ({{duration}} min) is confirmed for {{date}}, {{time}} with {{therapist}}. Please arrive 15 min early. Manage booking: {{link}}', 'Example'],
  ['Reminder 24 h', 'Reminder: your appointment is tomorrow at {{time}}. Reply 1 to confirm, 2 to reschedule.', 'Example'],
  ['Reminder 2 h', 'See you at {{time}} today! Directions: {{map_link}}', 'Example'],
  ['Aftercare', 'Thank you for visiting! Drink plenty of water today. Products used in your treatment: {{link}}', 'Example'],
  ['Review request', 'How was your visit? Tap to rate us: {{link}}', 'Example'],
  ['Birthday', 'Happy early birthday! Enjoy 15% off any treatment this month: {{code}}', 'Example'],
  ['Win-back', 'We miss you, {{first_name}}! Here’s ₦5,000 off your next visit.', 'Example'],
  ['Gift card delivered', '{{buyer}} sent you a {{amount}} Rejuvenating Spa gift card! Code: {{code}}. Book: {{link}}', 'Example'],
  ['Order dispatched', 'Your order is on the way! Track: {{link}}', 'Example'],
];
const INTEGRATIONS = [
  ['Paystack', 'Online payments, payment links, membership subscriptions', 'Not connected · needs API keys'],
  ['Flutterwave', 'Backup gateway (card, transfer, USSD)', 'Not connected'],
  ['WhatsApp Business Platform', 'Official number · templates · shared inbox', 'Not connected · staff press send in WhatsApp themselves'],
  ['Termii', 'SMS fallback for reminders', 'Not connected'],
  ['Amazon SES', 'Receipts and email campaigns', 'Not connected'],
  ['Moniepoint POS', 'Card terminal linked to sales', 'Manual · enter card totals at cash-up'],
  ['GIG Logistics / Kwik', 'Delivery for online orders', 'Manual · courier name on dispatch'],
  ['QuickBooks / Zoho Books', 'Accounting sync', 'CSV export from Reports'],
  ['Google Business Profile', 'Booking link and reviews', 'Not connected'],
];

function integrations(state) {
  const m = state.messagingStatus || {};
  return INTEGRATIONS.map(([n, d, st]) => {
    if (n === 'Termii') return [n, 'SMS for follow-ups and reminders', m.sms ? 'Connected · follow-up SMS are sent' : 'Not connected · set TERMII_API_KEY on the server'];
    if (n === 'Amazon SES') return ['Resend (email)', 'Follow-up emails and receipts', m.email ? 'Connected · follow-up emails are sent' : 'Not connected · set RESEND_API_KEY and EMAIL_FROM'];
    return [n, d, st];
  });
}

export default function Settings() {
  const { role, state } = useStore();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const want = params.get('tab'); // alerts link straight to a tab, e.g. ?tab=roles
    if (want && (can(role, 'settings') || want === 'audit')) return want;
    return role === 'owner' ? 'rules' : 'audit';
  });
  if (!can(role, 'audit')) return <Locked what="settings" />;
  const owner = can(role, 'settings');
  const tabs = [...(owner ? [{ id: 'rules', label: 'Business rules' }, { id: 'roles', label: 'Users & roles' }, { id: 'templates', label: 'Message templates' }, { id: 'integrations', label: 'Integrations' }] : []), { id: 'audit', label: 'Audit log' }, ...(owner ? [{ id: 'data', label: 'Data & privacy' }] : [])];
  return (
    <>
      <div className="page-head"><div><h1 className="page-title">Settings</h1><p className="page-sub">Rules are defaults from the spec — confirm each with the owner</p></div></div>
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'rules' && <Rules />}
      {tab === 'roles' && <Roles />}
      {tab === 'templates' && <Templates />}
      {tab === 'integrations' && <div className="grid g-3">{integrations(state).map(([n, d, s]) => <div key={n} className="card" style={{ padding: 18 }}><div className="row between"><span className="strong"><Plug size={14} style={{ verticalAlign: -2 }} /> {n}</span><Badge tone={s.startsWith('Not') ? '' : 'info'}>{s.split(' ·')[0]}</Badge></div><div className="small muted mt-8">{d}</div><div className="xs muted mt-8">{s}</div></div>)}</div>}
      {tab === 'audit' && <Audit />}
      {tab === 'data' && <Data />}
    </>
  );
}

function Rules() {
  const { state, run, toast } = useStore();
  const [f, setF] = useState(state.settings);
  const changed = Object.keys(f).filter((k) => f[k] !== state.settings[k]);
  const save = async () => {
    const r = await run('settings.save', { changes: Object.fromEntries(changed.map((k) => [k, f[k]])) });
    if (r.abort) return toast(r.error, 'error');
    toast(`${changed.length} setting${changed.length > 1 ? 's' : ''} saved`);
  };
  return (
    <>
      <div className="grid g-2">
        {RULES.map(([group, items]) => (
          <div key={group} className="card">
            <div className="card-head"><div className="card-title">{group}</div></div>
            <div className="card-body stack" style={{ gap: 10 }}>
              {items.map(([k, label, unit]) => (
                <div key={k} className="row between">
                  <label className="small" htmlFor={k}>{label}</label>
                  <div className="row" style={{ gap: 6 }}><input id={k} className="input sm num" type="number" step={k === 'atRiskFactor' ? 0.1 : 1} style={{ width: 110, textAlign: 'right' }} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /><span className="xs muted" style={{ width: 40 }}>{unit}</span></div>
                </div>
              ))}
              {group === 'Loyalty & tax' && <label className="check small"><input type="checkbox" checked={f.vatEnabled} onChange={(e) => setF({ ...f, vatEnabled: e.target.checked })} />Charge VAT at checkout</label>}
              {group === 'Booking' && <label className="check small"><input type="checkbox" checked={!!f.autoNoShow} onChange={(e) => setF({ ...f, autoNoShow: e.target.checked })} />Mark no-shows automatically after the grace period</label>}
              {group === 'Discounts & refunds' && <div className="hint">Approvals use each manager’s or the owner’s personal PIN, set under Users & roles.</div>}
            </div>
          </div>
        ))}
      </div>
      <div className="row mt-16" style={{ justifyContent: 'flex-end' }}>
        {changed.length > 0 && <span className="small muted">{changed.length} unsaved change{changed.length > 1 ? 's' : ''}</span>}
        <button className="btn" disabled={!changed.length} onClick={() => setF(state.settings)}>Discard</button>
        <button className="btn primary" disabled={!changed.length} onClick={save}><Save size={16} />Save rules</button>
      </div>
    </>
  );
}

function Roles() {
  const { state } = useStore();
  const roles = Object.keys(ROLES);
  return (
    <div className="stack">
      <AccessRequests />
      <div className="card">
        <div className="card-head"><div><div className="card-title">Permission matrix</div><div className="card-sub">✅ full · 👁 view only · 🔸 own records / limited · — none</div></div></div>
        <div className="table-wrap mt-12">
          <table className="table">
            <thead><tr><th>Capability</th>{roles.map((r) => <th key={r} style={{ textAlign: 'center' }}>{ROLES[r].label}</th>)}</tr></thead>
            <tbody>{MATRIX.map(([label, cap]) => <tr key={cap}><td className="small strong">{label}</td>{roles.map((r) => <td key={r} style={{ textAlign: 'center' }}>{SYM[access(r, cap)]}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </div>
      <Users />
    </div>
  );
}

/** Requests from the sign-in page: new staff asking for an account, and forgotten passwords. */
function AccessRequests() {
  const { state, run, toast, now } = useStore();
  const all = state.accessRequests || [];
  const pending = all.filter((r) => r.status === 'pending');
  const recent = all.filter((r) => r.status !== 'pending').slice(0, 5);
  if (!all.length) return null;
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Access requests {pending.length > 0 && <Badge tone="warn">{pending.length} waiting</Badge>}</div>
          <div className="card-sub">From the sign-in page. Nobody can sign in until you approve them, and you decide their rank.</div>
        </div>
      </div>
      <div className="list mt-8">
        {pending.map((r) => <RequestRow key={r.id} r={r} run={run} toast={toast} nowTs={now.ts} />)}
        {!pending.length && <div className="list-item small muted">No requests waiting.</div>}
      </div>
      {recent.length > 0 && (
        <div className="card-body" style={{ paddingTop: 8 }}>
          <div className="section-title" style={{ marginTop: 4 }}>Recently handled</div>
          {recent.map((r) => (
            <div key={r.id} className="row small" style={{ padding: '4px 0' }}>
              <Badge tone={r.status === 'approved' ? 'good' : ''}>{r.status === 'approved' ? (r.kind === 'reset' ? 'Password set' : 'Approved') : 'Declined'}</Badge>
              <span className="strong">{r.name}</span>
              <span className="muted">{r.kind === 'reset' ? 'password reset' : `as ${ROLES[r.grantedRole ?? r.role]?.label ?? r.role}`} · {r.decidedAt ? ago(r.decidedAt, now.ts) : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RequestRow({ r, run, toast, nowTs }) {
  const [role, setRole] = useState(r.role);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const act = async (name, args, done) => {
    setBusy(true); setErr('');
    const res = await run(name, { id: r.id, ...args });
    setBusy(false);
    if (res?.abort) return setErr(res.error || 'Could not save.');
    toast(done);
  };
  const signup = r.kind === 'signup';
  return (
    <div className="list-item" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <div className="row"><span className="strong">{r.name}</span><Badge tone={signup ? 'info' : 'warn'}>{signup ? 'New account' : 'Forgot password'}</Badge><span className="xs muted">{ago(r.createdAt, nowTs)}</span></div>
        <div className="small muted">{r.email}{r.phone ? ` · ${r.phone}` : ''}{signup ? ` · asked for ${ROLES[r.role]?.label ?? r.role}` : ` · ${ROLES[r.role]?.label ?? ''}`}</div>
        {r.note && <div className="small mt-8" style={{ marginTop: 4 }}>“{r.note}”</div>}
        {err && <div className="callout critical mt-8" role="alert">{err}</div>}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        {signup ? (
          <select className="select sm" style={{ width: 170 }} value={role} onChange={(e) => setRole(e.target.value)} aria-label={`Rank for ${r.name}`}>
            {Object.entries(ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) : (
          <input className="input sm" style={{ width: 200 }} type="text" placeholder="Temporary password (8+)" value={pw} onChange={(e) => setPw(e.target.value)} aria-label={`Temporary password for ${r.name}`} autoComplete="off" />
        )}
        <button className="btn sm primary" disabled={busy || (!signup && pw.length < 8)}
          onClick={() => (signup
            ? act('access.approve', { role }, `${r.name} can now sign in as ${ROLES[role].label}`)
            : act('access.approve', { password: pw }, `New password set for ${r.name}. Tell them in person or by phone.`))}>
          <Check size={14} />{signup ? 'Approve' : 'Set password'}
        </button>
        <button className="btn sm" disabled={busy} onClick={() => act('access.decline', {}, signup ? `Declined ${r.name}` : 'Request dismissed')}><X size={14} />{signup ? 'Decline' : 'Dismiss'}</button>
      </div>
    </div>
  );
}

function Users() {
  const { state, user } = useStore();
  const [edit, setEdit] = useState(null);
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Users</div><div className="card-sub">Each person signs in with their own email and password. Disabling a user signs them out everywhere at once.</div></div>
        <button className="btn sm primary" onClick={() => setEdit('new')}><UserPlus size={15} />Add user</button>
      </div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Approval PIN</th><th>Status</th><th /></tr></thead>
          <tbody>{state.staff.map((s) => (
            <tr key={s.id}>
              <td className="small strong">{s.name}{s.id === user.id && <span className="xs muted"> (you)</span>}</td>
              <td><Badge>{ROLES[s.role].label}</Badge></td>
              <td className="small muted">{s.email}</td>
              <td className="small">{['owner', 'manager'].includes(s.role) ? (s.hasPin ? <Badge tone="good"><KeyRound size={11} />Set</Badge> : <Badge tone="warn">Not set</Badge>) : <span className="muted">—</span>}</td>
              <td><Badge tone={s.active ? 'good' : ''} dot>{s.active ? 'Active' : 'Disabled'}</Badge></td>
              <td className="r"><button className="btn xs" onClick={() => setEdit(s)}><Pencil size={12} />Edit</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {edit && <UserModal u={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

const SKILLS = { massage: 'Massage', prenatal: 'Prenatal', facial: 'Facial', body: 'Body', nails: 'Nails', waxing: 'Waxing', mens: "Men's", iv: 'IV & injections (Derma)', derma: 'Skin clinic', dental: 'Dental' };

function UserModal({ u, onClose }) {
  const { run, toast, user } = useStore();
  const [f, setF] = useState({ name: u?.name ?? '', email: u?.email ?? '', role: u?.role ?? 'frontdesk', title: u?.title ?? '', phone: u?.phone ?? '', active: u?.active ?? true, skills: u?.skills ?? [], level: u?.level ?? 'Junior', password: '', pin: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setErr(''); };
  const self = u?.id === user.id;
  const save = async () => {
    setBusy(true);
    const r = await run('staff.save', { id: u?.id, fields: { ...f, password: f.password || undefined, pin: f.pin || undefined } });
    setBusy(false);
    if (r.abort) return setErr(r.error);
    toast(r.released ? `${f.name} updated · ${r.released} clients now wait for a new advisor in Sales → Unassigned` : u ? `${f.name} updated${f.password ? ' · new password set' : ''}` : `${f.name} can now sign in`);
    onClose();
  };
  return (
    <Modal title={u ? `Edit ${u.name}` : 'Add user'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim() || !f.email.trim()} onClick={save}>{u ? 'Save' : 'Create user'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="u-n">Full name</label><input id="u-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="u-e">Work email (sign-in)</label><input id="u-e" className="input" type="email" value={f.email} onChange={set('email')} autoComplete="off" /></div>
        <div className="field"><label htmlFor="u-r">Role</label><select id="u-r" className="select" value={f.role} onChange={set('role')} disabled={self}>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></div>
        <div className="field"><label htmlFor="u-t">Job title</label><input id="u-t" className="input" value={f.title} onChange={set('title')} /></div>
        <div className="field"><label htmlFor="u-p">Phone</label><input id="u-p" className="input" value={f.phone} onChange={set('phone')} /></div>
        {f.role === 'therapist' && <div className="field"><label htmlFor="u-l">Level</label><select id="u-l" className="select" value={f.level} onChange={set('level')}><option>Junior</option><option>Senior</option></select></div>}
        {f.role === 'therapist' && <div className="field full"><label>Skills (what they may be booked for)</label>
          <div className="quick">{Object.entries(SKILLS).map(([k, v]) => <button key={k} type="button" className={`chip ${f.skills.includes(k) ? 'on' : ''}`} aria-pressed={f.skills.includes(k)} onClick={() => setF({ ...f, skills: f.skills.includes(k) ? f.skills.filter((x) => x !== k) : [...f.skills, k] })}>{v}</button>)}</div></div>}
        <div className="field"><label htmlFor="u-pw">{u ? 'New password (leave blank to keep)' : 'Password (8+ characters)'}</label><input id="u-pw" className="input" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
        {['owner', 'manager'].includes(f.role) && <div className="field"><label htmlFor="u-pin">{u?.hasPin ? 'New approval PIN (4 digits, blank keeps it)' : 'Approval PIN (4 digits)'}</label><input id="u-pin" className="input" type="password" inputMode="numeric" maxLength={4} value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} autoComplete="off" /></div>}
        <label className="check full"><input type="checkbox" checked={f.active} onChange={set('active')} disabled={self} />Active (can sign in)</label>
      </div>
      {u && f.password && !self && <div className="callout warn mt-12">{u.name.split(' ')[0]} will be signed out on every device and must use the new password.</div>}
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}

function Templates() {
  const [preview, setPreview] = useState(null);
  return (
    <div className="card">
      <div className="list">
        {TEMPLATES.map(([n, t, s]) => (
          <div key={n} className="list-item clickable" onClick={() => setPreview([n, t])}>
            <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{n}</div><div className="xs muted truncate">{t}</div></div>
            <Badge tone={s === 'Approved' ? 'good' : 'warn'}>Meta: {s}</Badge>
          </div>
        ))}
      </div>
      {preview && (
        <Modal size="sm" title={preview[0]} onClose={() => setPreview(null)}>
          <div className="thread-msgs" style={{ borderRadius: 12 }}>
            <div className="bubble out">{preview[1].replace('{{first_name}}', 'Ada').replace('{{service}}', 'Deep Tissue Massage').replace('{{duration}}', '60').replace('{{date}}', 'Sat 14 Dec').replace(/\{\{time\}\}/g, '3:00 pm').replace('{{therapist}}', 'Tolu').replace(/\{\{[a-z_]+\}\}/g, (m) => `[${m.slice(2, -2)}]`)}<div className="meta">now ✓✓</div></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Audit() {
  const { state } = useStore();
  const L = useLookups();
  const [q, setQ] = useState('');
  const list = state.audit.filter((a) => `${a.action} ${a.entity} ${L.staff[a.userId]?.name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">Audit log</div><div className="card-sub">Refunds, discounts, price changes, stock adjustments, voids and exports — with before and after values</div></div><input className="input sm" style={{ width: 220 }} placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{list.slice(0, 200).map((a) => <tr key={a.id}><td className="small nowrap">{fmtDateTime(a.ts)}</td><td className="small">{L.staff[a.userId]?.name ?? (a.userId === 'system' ? 'System' : '—')}</td><td><Badge>{a.action}</Badge></td><td className="small strong">{a.entity}</td><td className="small muted">{a.before}</td><td className="small">{a.after}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function Data() {
  const { reset } = useStore();
  const [confirm, setConfirm] = useState(false);
  const exportAll = () => {
    const a = document.createElement('a'); a.href = '/api/admin/export'; a.click();
  };
  return (
    <div className="grid g-2">
      <div className="card" style={{ padding: 20 }}>
        <div className="strong"><Database size={15} style={{ verticalAlign: -2 }} /> Export all data</div>
        <p className="small muted mt-8">Download everything as JSON. Exports are written to the audit log. Clients can request their own data from the website account.</p>
        <button className="btn mt-12" onClick={exportAll}><Download size={16} />Export JSON</button>
      </div>
      <div className="card" style={{ padding: 20 }}>
        <div className="strong"><RotateCcw size={15} style={{ verticalAlign: -2 }} /> Reset demo data</div>
        <p className="small muted mt-8">Demo mode only. Replaces everything in the database with fresh sample bookings, sales and stock for today, for every signed-in user. Demo passwords and PINs are restored.</p>
        <button className="btn danger mt-12" onClick={() => setConfirm(true)}>Reset demo data</button>
      </div>
      <div className="card" style={{ padding: 20, gridColumn: '1 / -1' }}>
        <div className="strong"><ShieldCheck size={15} style={{ verticalAlign: -2 }} /> NDPA 2023 compliance</div>
        <ul className="small ink-2 mt-8" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Health and intake data is sensitive: only the treating therapist, managers and the owner receive it; other roles never get it from the server.</li>
          <li>Marketing consent is stored per channel; opt-outs are excluded from every campaign.</li>
          <li>Card data is never stored. Payments go through PCI-DSS gateways.</li>
          <li>Staff accounts: disabling a user signs them out everywhere immediately. Every sign-in, export and sensitive change is in the audit log.</li>
          <li>Before go-live: run behind HTTPS, encrypt the server disk, and take a daily off-site backup of the database file (data/spa.db) with 30-day retention.</li>
        </ul>
      </div>
      {confirm && <Modal size="sm" title="Reset demo data?" onClose={() => setConfirm(false)} footer={<><button className="btn" onClick={() => setConfirm(false)}>Cancel</button><button className="btn danger solid" onClick={() => { reset(); setConfirm(false); }}>Reset</button></>}><p className="small">Every change made by every user will be replaced with fresh sample data. This can’t be undone.</p></Modal>}
    </div>
  );
}
