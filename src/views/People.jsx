'use client';
import { useMemo, useState } from 'react';
import { AlarmClock, BadgeCheck, Building2, CalendarCheck, Clock, FileWarning, LogIn, LogOut, Plus, BookOpenCheck, Coins, ListTodo, CalendarDays, ShieldCheck, Trash2, UserCheck, Users } from 'lucide-react';
import { useSearchParams } from '../lib/router';
import SystemHero from '../components/SystemHero';
import { useStore, useLookups } from '../store/store';
import { Avatar, Drawer, Locked } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Pills, SearchBox } from '../components/commerce';
import { addDays, diffDays, fmtDate, fmtTimeShort } from '../lib/format';
import { ROLES, access, can } from '../lib/permissions';
import { shiftRecord } from '../lib/availability';
import { GRACE_MINS, hrAlerts, validCert } from '../lib/sales';
import { DEPARTMENTS, EMPLOYMENT_TYPES } from '../data/esb2';

const clock = (ts) => new Date(ts).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' });
const ATT = { ok: ['On time', 'good'], late: ['Late', 'warn'], excused: ['Late · excused', ''], unexcused: ['Late · not excused', 'bad'], unscheduled: ['Not rostered', 'info'] };


export default function People() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  if (!can(role, 'attendance') && !can(role, 'hr')) return <Locked what="people" />;
  const team = can(role, 'hr');
  const watch = ['owner', 'manager', 'hr'].includes(role);
  const tab = params.get('tab') || (role === 'hr' ? 'overview' : 'me');
  const tabs = [
    { id: 'me', label: 'Me' },
    ...(role === 'hr' || role === 'owner' ? [{ id: 'overview', label: 'Overview' }] : []),
    ...(team ? [{ id: 'staff', label: 'Staff records' }] : []),
    ...(watch ? [{ id: 'attendance', label: 'Attendance' }] : []),
  ];
  return (
    <div className="cx">
      <ErmHero tab={tab} go={(t) => setParams({ tab: t })} tabs={tabs.map((t) => t.id)} />
      {tab === 'me' && <Me />}
      {tab === 'overview' && <Overview onOpen={(id) => setParams({ tab: 'staff', id })} />}
      {tab === 'staff' && team && <StaffRecords />}
      {tab === 'attendance' && watch && <Attendance />}
    </div>
  );
}

/* ---------------- ERM header ---------------- */
function ErmHero({ tab, go, tabs }) {
  const { state, role, user, now } = useStore();
  const staff = state.staff.filter((s) => s.active !== false);
  const T = (id, icon, label, sub) => ({ icon, label, sub, on: tab === id, onClick: () => go(id) });
  const mods = [
    T('me', LogIn, 'Clock in & my record', 'Attendance, documents, certificates'),
    tabs.includes('overview') && T('overview', FileWarning, 'Compliance', `${hrAlerts(state, now.today).length} certificates & documents to watch`),
    tabs.includes('staff') && T('staff', Users, 'Employee records', `${staff.length} people · departments · probation`),
    tabs.includes('attendance') && T('attendance', AlarmClock, 'Attendance', 'Who is in, who is late, exceptions'),
    can(role, 'procedures') && { to: '/procedures', icon: BookOpenCheck, label: 'Procedures & training', sub: 'Protocols, certification, read-and-sign' },
    can(role, 'tasks') && { to: '/tasks', icon: ListTodo, label: 'Tasks & deadlines', sub: 'Work given, due dates, sign-off' },
    can(role, 'rosters') && { to: '/staff', icon: CalendarDays, label: 'Rosters & leave', sub: 'Shifts, leave requests, swaps' },
    (can(role, 'commissions') || can(role, 'commissionRun')) && { to: '/commissions', icon: Coins, label: 'Commissions', sub: 'Earnings, targets, monthly run' },
  ].filter(Boolean);
  return <SystemHero kicker="ERM System" title="Employee Relationship Management" text={`Every ESB Brand employee in one place: their file, their time, their certificates, their training and what they earn. ${user.name.split(' ')[0]}, you see what your role allows.`} mods={mods} />;
}

/* ---------------- Me ---------------- */
function Me() {
  const { state, user, run, toast, now } = useStore();
  const L = useLookups();
  const [note, setNote] = useState({});
  const me = state.staff.find((s) => s.id === user.id) || user;
  const today = (state.attendance || []).find((a) => a.staffId === user.id && a.date === now.today);
  const sh = shiftRecord(state, user.id, now.today);
  const mine = (state.attendance || []).filter((a) => a.staffId === user.id).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 14);
  const onTime = mine.length ? Math.round((mine.filter((a) => a.status === 'ok').length / mine.length) * 100) : null;
  const doClock = async () => { const r = await run('attendance.clock', {}); if (r.abort) return toast(r.error, 'error'); toast(r.out ? 'Clocked out. Have a good evening.' : r.unscheduled ? 'Clocked in. You’re not on the roster today, so your manager will check it.' : r.late ? `Clocked in ${r.late} min late. Add a reason below.` : 'Clocked in. Have a good day.', r.late ? 'error' : 'ok'); };
  const explain = async (id) => { const r = await run('attendance.explain', { id, note: note[id] }); if (r.abort) return toast(r.error, 'error'); toast('Sent to your manager'); };
  const hr = me.hr || {};
  return (
    <div className="pe-me">
      <div className="dx-card pe-clock">
        <p className="cx-section-label">{fmtDate(now.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <b className="pe-time">{clock(now.ts)}</b>
        <span className="muted small">{sh?.type === 'work' ? `Your shift: ${fmtTimeShort(sh.start)}–${fmtTimeShort(sh.end)}` : 'You’re not on the roster today'}</span>
        {today?.out ? <span className="cx-tag good">Done for today · {clock(today.in)}–{clock(today.out)}</span>
          : <button className={`btn ${today ? '' : 'primary'} lg`} onClick={doClock}>{today ? <><LogOut size={16} />Clock out</> : <><LogIn size={16} />Clock in</>}</button>}
        {today && !today.out && <span className={`cx-tag ${ATT[today.status]?.[1]}`}>In at {clock(today.in)} · {ATT[today.status]?.[0]}{today.lateMins ? ` (${today.lateMins} min)` : ''}</span>}
        <small className="muted">Clock in on the branch tablet or on your phone at work. {GRACE_MINS} minutes’ grace.</small>
      </div>
      <div className="stack" style={{ gap: 'var(--dx-gap)' }}>
        <div className="dx-card" style={{ padding: 18 }}>
          <div className="row between"><p className="cx-section-label">My attendance · last 14 working days</p>{onTime != null && <span className="cx-tag">{onTime}% on time</span>}</div>
          <div className="cx-rows mt-8">
            {mine.map((a) => (
              <div key={a.id} className="cx-row" style={{ flexWrap: 'wrap' }}>
                <div className="grow"><b>{fmtDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>{clock(a.in)}{a.out ? `–${clock(a.out)}` : ' · still in'}{a.note ? ` · “${a.note}”` : ''}</small></div>
                <span className={`cx-tag ${ATT[a.status]?.[1]}`}>{ATT[a.status]?.[0]}{a.lateMins ? ` ${a.lateMins}m` : ''}</span>
                {['late', 'unscheduled'].includes(a.status) && !a.explained && <div className="row" style={{ gap: 6, width: '100%' }}><input className="input sm" style={{ flex: 1 }} placeholder="Why? (your manager sees this)" value={note[a.id] || ''} onChange={(e) => setNote({ ...note, [a.id]: e.target.value })} /><button className="btn sm" disabled={!note[a.id]} onClick={() => explain(a.id)}>Send</button></div>}
              </div>
            ))}
            {!mine.length && <small className="muted">No clock-ins yet.</small>}
          </div>
        </div>
        <div className="dx-card" style={{ padding: 18 }}>
          <p className="cx-section-label">My record</p>
          <dl className="kv mt-12" style={{ gridTemplateColumns: '130px 1fr', fontSize: 13 }}>
            <dt>Position</dt><dd>{me.title} · {ROLES[me.role]?.label}</dd>
            <dt>Department</dt><dd>{hr.department || '—'}</dd>
            <dt>Branch</dt><dd>{state.branches?.find((b) => b.id === hr.branchId)?.short ?? '—'}</dd>
            <dt>Reports to</dt><dd>{L.staff[hr.managerId]?.name ?? '—'}</dd>
            <dt>Started</dt><dd>{hr.startDate ? fmtDate(hr.startDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</dd>
            <dt>Status</dt><dd>{hr.confirmedOn ? `Confirmed ${fmtDate(hr.confirmedOn, { day: 'numeric', month: 'short', year: 'numeric' })}` : hr.probationEnd ? `On probation until ${fmtDate(hr.probationEnd, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Confirmed'}</dd>
          </dl>
          <p className="cx-section-label mt-12">Certifications & documents</p>
          <div className="cx-rows mt-8">
            {(me.certifications || []).map((c) => <div key={c.name} className="cx-row"><ShieldCheck size={15} /><div className="grow"><b>{c.name}</b><small>{c.expires ? `${validCert(c, now.today) ? 'valid until' : 'expired'} ${fmtDate(c.expires, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no expiry'}</small></div></div>)}
            {(hr.documents || []).map((d) => <div key={d.id} className="cx-row"><FileWarning size={15} /><div className="grow"><b>{d.name}</b><small>{d.expires ? `expires ${fmtDate(d.expires, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'on file'}</small></div></div>)}
            {!(me.certifications || []).length && !(hr.documents || []).length && <small className="muted">Nothing on file yet. Give HR copies of your certificates.</small>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- HR overview ---------------- */
function Overview({ onOpen }) {
  const { state, now } = useStore();
  const staff = state.staff.filter((s) => s.active !== false);
  const alerts = hrAlerts(state, now.today);
  const byDept = DEPARTMENTS.map((d) => [d, staff.filter((s) => s.hr?.department === d).length]).filter(([, n]) => n);
  const att = (state.attendance || []).filter((a) => diffDays(now.today, a.date) <= 14);
  const punct = att.length ? Math.round((att.filter((a) => a.status === 'ok').length / att.length) * 100) : null;
  return (
    <>
      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Headcount" value={staff.length} sub={`${byDept.length} departments · ${new Set(staff.map((s) => s.hr?.branchId)).size} branches`} icon={Users} />
        <KpiCard label="On probation" value={staff.filter((s) => s.hr && !s.hr.confirmedOn && s.hr.probationEnd >= now.today).length} sub={`${alerts.filter((a) => a.kind === 'probation').length} ending within 30 days`} icon={UserCheck} />
        <KpiCard label="Expiring in 60 days" value={alerts.filter((a) => a.kind !== 'probation').length} sub="licences, documents, certifications" icon={FileWarning} />
        <KpiCard label="Punctuality · 14 days" value={punct == null ? '—' : `${punct}%`} sub={`${att.filter((a) => a.status === 'late').length} late arrivals to review`} icon={AlarmClock} />
      </section>
      <div className="grid g-2">
        <div className="dx-card" style={{ padding: 18 }}>
          <p className="cx-section-label">Needs attention</p>
          <div className="cx-rows mt-8">
            {alerts.map((a, i) => {
              const late = a.date < now.today;
              return <div key={i} className="cx-row" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => onOpen(a.s.id)}><Avatar name={a.s.name} size="sm" /><div className="grow"><b>{a.s.name} · {a.label}</b><small>{a.kind === 'probation' ? 'Confirm or extend' : a.kind === 'cert' ? 'Certification' : 'Document'}</small></div><span className={`cx-tag ${late ? 'bad' : diffDays(a.date, now.today) <= 30 ? 'warn' : ''}`}>{late ? `${a.kind === 'probation' ? 'ended' : 'expired'} ${fmtDate(a.date, { day: 'numeric', month: 'short' })}` : `${fmtDate(a.date, { day: 'numeric', month: 'short' })} · ${diffDays(a.date, now.today)}d`}</span></div>;
            })}
            {!alerts.length && <small className="muted">Nothing due.</small>}
          </div>
        </div>
        <div className="dx-card" style={{ padding: 18 }}>
          <p className="cx-section-label"><Building2 size={12} /> Headcount by department</p>
          <div className="cx-rows mt-8">{byDept.map(([d, n]) => <div key={d} className="cx-row"><div className="grow"><b>{d}</b></div><b className="cx-num">{n}</b></div>)}</div>
        </div>
      </div>
    </>
  );
}

/* ---------------- Staff records ---------------- */
function StaffRecords() {
  const { state, now } = useStore();
  const L = useLookups();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('all');
  const open = params.get('id');
  const needle = q.trim().toLowerCase();
  const list = state.staff.filter((s) => (dept === 'all' || s.hr?.department === dept) && (!needle || `${s.name} ${s.title} ${s.email}`.toLowerCase().includes(needle)));
  const depts = [...new Set(state.staff.map((s) => s.hr?.department).filter(Boolean))];
  return (
    <>
      <div className="cx-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search staff" /><Pills label="Department" value={dept} onChange={setDept} options={[{ value: 'all', label: 'Everyone' }, ...depts.map((d) => ({ value: d, label: d.split(' ')[0] }))]} /></div>
      <div className="dx-card cx-prods">
        <div className="pe-row head" aria-hidden><span>Person</span><span className="hide-s">Department · branch</span><span className="hide-m">Reports to</span><span className="hide-m">Started</span><span>Status</span></div>
        {list.map((s) => {
          const exp = (s.certifications || []).filter((c) => c.expires && c.expires < now.today).length + (s.hr?.documents || []).filter((d) => d.expires && d.expires < now.today).length;
          const prob = s.hr && !s.hr.confirmedOn && s.hr.probationEnd >= now.today;
          return (
            <div key={s.id} className="pe-row" role="button" tabIndex={0} onClick={() => setParams({ tab: 'staff', id: s.id })} onKeyDown={(e) => e.key === 'Enter' && setParams({ tab: 'staff', id: s.id })}>
              <div className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={s.name} /><div style={{ minWidth: 0 }}><b className="truncate" style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{s.name}</b><small className="muted">{s.title}</small></div></div>
              <div className="cx-cell hide-s"><b>{s.hr?.department ?? '—'}</b><small>{state.branches?.find((b) => b.id === s.hr?.branchId)?.short ?? ''} · {s.hr?.type}</small></div>
              <div className="cx-cell hide-m"><b>{L.staff[s.hr?.managerId]?.name ?? '—'}</b></div>
              <div className="cx-cell hide-m"><b>{s.hr?.startDate ? fmtDate(s.hr.startDate, { month: 'short', year: 'numeric' }) : '—'}</b></div>
              <div className="cx-cell">{s.active === false ? <span className="cx-tag">Left</span> : exp ? <span className="cx-tag bad">{exp} expired</span> : prob ? <span className="cx-tag warn">Probation</span> : <span className="cx-tag good">Active</span>}</div>
            </div>
          );
        })}
      </div>
      {open && <RecordDrawer id={open} onClose={() => setParams({ tab: 'staff' })} />}
    </>
  );
}

function RecordDrawer({ id, onClose }) {
  const { state, role, run, toast, now } = useStore();
  const s = state.staff.find((x) => x.id === id);
  const edit = access(role, 'hr') === 'full';
  const hr = s?.hr || {};
  const [f, setF] = useState(() => ({ title: s?.title ?? '', department: hr.department ?? '', branchId: hr.branchId ?? '', managerId: hr.managerId ?? '', type: hr.type ?? 'Full-time', grade: hr.grade ?? '', startDate: hr.startDate ?? '', probationEnd: hr.probationEnd ?? '', emergencyName: hr.emergency?.name ?? '', emergencyPhone: hr.emergency?.phone ?? '' }));
  const [doc, setDoc] = useState({ name: '', expires: '' });
  const [cert, setCert] = useState({ name: '', expires: '' });
  if (!s) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const act = async (name, args, ok) => { const r = await run(name, { id: s.id, ...args }); if (r.abort) { toast(r.error, 'error'); return false; } toast(ok); return true; };
  const att = (state.attendance || []).filter((a) => a.staffId === s.id && diffDays(now.today, a.date) <= 30);
  return (
    <Drawer title={s.name} onClose={onClose} head={<div className="row" style={{ gap: 12 }}><Avatar name={s.name} size="lg" /><div><div className="modal-title">{s.name}</div><div className="muted small">{s.title} · {ROLES[s.role]?.label}</div></div></div>}
      footer={edit && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => act('staff.hr', { fields: f }, 'Record saved')}>Save record</button>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="cx-stats">
          <div className="cx-stat"><span>Attendance · 30 days</span><b>{att.length ? `${Math.round((att.filter((a) => a.status === 'ok').length / att.length) * 100)}%` : '—'}</b><small>{att.filter((a) => a.status !== 'ok').length} late</small></div>
          <div className="cx-stat"><span>Status</span><b>{hr.confirmedOn ? 'Confirmed' : 'Probation'}</b><small>{hr.confirmedOn ? fmtDate(hr.confirmedOn, { day: 'numeric', month: 'short', year: 'numeric' }) : hr.probationEnd ? `until ${fmtDate(hr.probationEnd, { day: 'numeric', month: 'short' })}` : ''}</small></div>
          <div className="cx-stat"><span>Contact</span><b className="truncate">{s.phone}</b><small className="truncate">{s.email}</small></div>
        </div>
        {edit && !hr.confirmedOn && <div className="callout warn tk-callout"><b>Probation {hr.probationEnd < now.today ? 'ended' : 'ends'} {fmtDate(hr.probationEnd, { day: 'numeric', month: 'long' })}</b><div className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => act('staff.probation', { outcome: 'confirm' }, `${s.name.split(' ')[0]} confirmed`)}><BadgeCheck size={14} />Confirm</button>{!hr.probationExtended && <button className="btn sm" onClick={() => act('staff.probation', { outcome: 'extend' }, 'Probation extended by 3 months')}>Extend 3 months</button>}</div></div>}
        <fieldset disabled={!edit} className="form-grid" style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="field"><label htmlFor="hr-t">Position</label><input id="hr-t" className="input" value={f.title} onChange={set('title')} /></div>
          <div className="field"><label htmlFor="hr-d">Department</label><select id="hr-d" className="select" value={f.department} onChange={set('department')}>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select></div>
          <div className="field"><label htmlFor="hr-b">Home branch</label><select id="hr-b" className="select" value={f.branchId} onChange={set('branchId')}>{(state.branches || []).map((b) => <option key={b.id} value={b.id}>{b.short}</option>)}</select></div>
          <div className="field"><label htmlFor="hr-m">Reports to</label><select id="hr-m" className="select" value={f.managerId ?? ''} onChange={set('managerId')}><option value="">Nobody</option>{state.staff.filter((x) => x.id !== s.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <div className="field"><label htmlFor="hr-y">Employment type</label><select id="hr-y" className="select" value={f.type} onChange={set('type')}>{EMPLOYMENT_TYPES.map((d) => <option key={d}>{d}</option>)}</select></div>
          <div className="field"><label htmlFor="hr-g">Grade</label><input id="hr-g" className="input" value={f.grade} onChange={set('grade')} /></div>
          <div className="field"><label htmlFor="hr-s">Start date</label><input id="hr-s" className="input" type="date" value={f.startDate} onChange={set('startDate')} /></div>
          <div className="field"><label htmlFor="hr-p">Probation ends</label><input id="hr-p" className="input" type="date" value={f.probationEnd} onChange={set('probationEnd')} /></div>
          <div className="field"><label htmlFor="hr-en">Emergency contact</label><input id="hr-en" className="input" value={f.emergencyName} onChange={set('emergencyName')} /></div>
          <div className="field"><label htmlFor="hr-ep">Their phone</label><input id="hr-ep" className="input" value={f.emergencyPhone} onChange={set('emergencyPhone')} /></div>
        </fieldset>
        <div>
          <p className="cx-section-label">Certifications (decide what they can be booked for)</p>
          <div className="cx-rows mt-8">
            {(s.certifications || []).map((c) => <div key={c.name} className="cx-row"><ShieldCheck size={15} /><div className="grow"><b>{c.name}</b><small>{c.expires ? `${validCert(c, now.today) ? 'valid until' : 'EXPIRED'} ${fmtDate(c.expires, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no expiry'}</small></div>{['owner', 'hr', 'manager'].includes(role) && <button className="btn ghost icon xs" aria-label={`Remove ${c.name}`} onClick={() => act('staff.cert', { remove: c.name }, 'Removed')}><Trash2 size={13} /></button>}</div>)}
          </div>
          {['owner', 'hr', 'manager'].includes(role) && <div className="row wrap mt-8" style={{ gap: 6 }}><input className="input sm" style={{ flex: 1, minWidth: 160 }} placeholder="Certificate (e.g. HydraFacial Certified)" value={cert.name} onChange={(e) => setCert({ ...cert, name: e.target.value })} list="cert-names" /><datalist id="cert-names">{[...new Set((state.procedures || []).map((p) => p.certification).filter(Boolean))].map((n) => <option key={n} value={n} />)}</datalist><input className="input sm" type="date" value={cert.expires} onChange={(e) => setCert({ ...cert, expires: e.target.value })} aria-label="Expires" /><button className="btn sm" disabled={!cert.name.trim()} onClick={async () => { if (await act('staff.cert', cert, 'Certification saved')) setCert({ name: '', expires: '' }); }}><Plus size={13} />Add</button></div>}
        </div>
        <div>
          <p className="cx-section-label">Documents</p>
          <div className="cx-rows mt-8">
            {(hr.documents || []).map((d) => <div key={d.id} className="cx-row"><FileWarning size={15} /><div className="grow"><b>{d.name}</b><small>{d.expires ? `expires ${fmtDate(d.expires, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no expiry'}</small></div>{edit && <button className="btn ghost icon xs" aria-label={`Remove ${d.name}`} onClick={() => act('staff.doc', { remove: d.id }, 'Removed')}><Trash2 size={13} /></button>}</div>)}
            {!(hr.documents || []).length && <small className="muted">No documents recorded.</small>}
          </div>
          {edit && <div className="row wrap mt-8" style={{ gap: 6 }}><input className="input sm" style={{ flex: 1, minWidth: 160 }} placeholder="Document (e.g. Guarantor form, NIN, licence)" value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} /><input className="input sm" type="date" value={doc.expires} onChange={(e) => setDoc({ ...doc, expires: e.target.value })} aria-label="Expires" /><button className="btn sm" disabled={!doc.name.trim()} onClick={async () => { if (await act('staff.doc', doc, 'Document recorded')) setDoc({ name: '', expires: '' }); }}><Plus size={13} />Add</button></div>}
        </div>
      </div>
    </Drawer>
  );
}

/* ---------------- Attendance ---------------- */
function Attendance() {
  const { state, run, toast, now } = useStore();
  const today = now.today;
  const rows = useMemo(() => state.staff.filter((s) => s.active !== false && s.role !== 'owner').map((s) => {
    const sh = shiftRecord(state, s.id, today);
    const rec = (state.attendance || []).find((a) => a.staffId === s.id && a.date === today);
    const start = sh?.type === 'work' ? sh.start : null;
    const missing = start != null && !rec && now.mins > start + GRACE_MINS;
    const recent = (state.attendance || []).filter((a) => a.staffId === s.id && diffDays(today, a.date) <= 14);
    return { s, sh, rec, start, missing, punct: recent.length ? recent.filter((a) => a.status === 'ok').length / recent.length : null };
  }), [state, today, now.mins]);
  const exceptions = (state.attendance || []).filter((a) => ['late', 'unscheduled'].includes(a.status) && diffDays(today, a.date) <= 14).sort((a, b) => (a.date < b.date ? 1 : -1));
  const decide = async (a, approve) => { const r = await run('attendance.decide', { id: a.id, approve }); if (r.abort) return toast(r.error, 'error'); toast(approve ? 'Excused' : 'Marked not excused'); };
  const L = useLookups();
  const on = rows.filter((r) => r.start != null);
  return (
    <>
      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Rostered today" value={on.length} sub={`${rows.length - on.length} off or on leave`} icon={CalendarCheck} />
        <KpiCard label="Clocked in" value={on.filter((r) => r.rec).length} sub={`${on.filter((r) => r.rec && !r.rec.out).length} still at work`} icon={LogIn} />
        <KpiCard label="Not in yet" value={on.filter((r) => r.missing).length} sub="past their start time" icon={AlarmClock} />
        <KpiCard label="Lateness to review" value={exceptions.length} sub="last 14 days" icon={Clock} />
      </section>
      <div className="grid g-2">
        <div className="dx-card cx-prods">
          <p className="cx-section-label" style={{ padding: '10px 12px 4px' }}>Today</p>
          {on.sort((a, b) => a.start - b.start).map((r) => (
            <div key={r.s.id} className="cx-row" style={{ padding: '8px 12px' }}>
              <Avatar name={r.s.name} size="sm" /><div className="grow"><b>{r.s.name}</b><small>Shift {fmtTimeShort(r.start)}–{fmtTimeShort(r.sh.end)}{r.punct != null ? ` · ${Math.round(r.punct * 100)}% on time` : ''}</small></div>
              {r.rec ? <span className={`cx-tag ${ATT[r.rec.status]?.[1]}`}>In {clock(r.rec.in)}{r.rec.lateMins ? ` · ${r.rec.lateMins}m late` : ''}{r.rec.out ? ` · out ${clock(r.rec.out)}` : ''}</span> : r.missing ? <span className="cx-tag bad">Not in</span> : <span className="cx-tag">Starts {fmtTimeShort(r.start)}</span>}
            </div>
          ))}
        </div>
        <div className="dx-card cx-prods">
          <p className="cx-section-label" style={{ padding: '10px 12px 4px' }}>Late arrivals to review</p>
          {exceptions.map((a) => (
            <div key={a.id} className="cx-row" style={{ padding: '8px 12px', flexWrap: 'wrap' }}>
              <div className="grow"><b>{L.staff[a.staffId]?.name} · {fmtDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>{a.status === 'unscheduled' ? 'Not on the roster' : `${a.lateMins} min late`}{a.note ? ` · “${a.note}”` : ' · no reason given yet'}</small></div>
              <button className="btn xs primary" onClick={() => decide(a, true)}>Excuse</button><button className="btn xs" onClick={() => decide(a, false)}>Not excused</button>
            </div>
          ))}
          {!exceptions.length && <div className="cx-empty"><UserCheck size={28} strokeWidth={1.5} /><b>Nothing to review</b></div>}
        </div>
      </div>
    </>
  );
}
