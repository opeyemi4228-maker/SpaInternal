'use client';
import { useState } from 'react';
import { LeaveModal, SwapModal } from './MyDay';
import StaffHero from '../components/StaffHero';
import { useSearchParams } from '../lib/router';
import { Repeat, Plane, Check, ChevronLeft, ChevronRight, Copy, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Locked, Person, Tabs } from '../components/ui';
import { addDays, fmtDate, fmtTimeShort, sum } from '../lib/format';
import { access, can } from '../lib/permissions';
import { ROLES } from '../lib/permissions';
import { shiftRecord } from '../lib/availability';

const TEMPLATES = { early: [540, 1020], mid: [600, 1140], late: [750, 1260] };
const CYCLE = ['early', 'mid', 'late', 'off', 'leave'];

export default function Staff() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  const [leave, setLeave] = useState(false);
  const [swap, setSwap] = useState(false);
  const tab = params.get('tab') || 'roster';
  if (!can(role, 'rosters')) return <Locked what="staff" />;
  const tabs = [
    { id: 'roster', label: 'Roster' },
    ...(can(role, 'approve') ? [{ id: 'requests', label: 'Leave & swaps' }] : []),
    { id: 'team', label: 'Team' },
  ];
  return (
    <>
      <StaffHero current="/staff" title="Staff & rosters" text="Shifts, leave and swaps for every branch, in place of the WhatsApp staff group."
        actions={role !== 'owner' && <><button className="btn" onClick={() => setSwap(true)}><Repeat size={16} />Swap a shift</button><button className="btn primary" onClick={() => setLeave(true)}><Plane size={16} />Request leave</button></>} />
      {leave && <LeaveModal onClose={() => setLeave(false)} />}
      {swap && <SwapModal onClose={() => setSwap(false)} />}
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={tabs} />
      {tab === 'roster' && <Roster />}
      {tab === 'requests' && <Requests />}
      {tab === 'team' && <Team />}
    </>
  );
}

function Roster() {
  const { state, now, run, toast, role, user } = useStore();
  const [offset, setOffset] = useState(0);
  const d = new Date(`${now.today}T00:00:00`);
  const monday = addDays(now.today, -((d.getDay() + 6) % 7) + offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const acc = access(role, 'rosters');
  const editable = acc === 'full';
  let staff = state.staff.filter((s) => s.role !== 'owner');
  if (acc === 'own') staff = staff.filter((s) => s.id === user.id);

  const cycle = async (staffId, date) => {
    if (!editable) return;
    const r = await run('roster.cycle', { staffId, date });
    if (r.abort) return toast(r.error, 'error');
    if (r.clash) toast(`${r.clash} booking(s) that day need reassigning`, 'error');
  };
  const copyLast = async () => {
    const r = await run('roster.copyWeek', { monday });
    if (r.abort) return toast(r.error, 'error');
    toast('Copied last week’s roster');
  };
  const hours = (st) => sum(days.map((x) => shiftRecord(state, st.id, x)).filter((s) => s.type === 'work'), (s) => (s.end - s.start) / 60);

  return (
    <div className="card">
      <div className="card-head">
        <div className="row">
          <button className="btn icon sm" onClick={() => setOffset((o) => o - 1)} aria-label="Previous week"><ChevronLeft size={16} /></button>
          <span className="strong">Week of {fmtDate(monday, { day: 'numeric', month: 'long' })}</span>
          <button className="btn icon sm" onClick={() => setOffset((o) => o + 1)} aria-label="Next week"><ChevronRight size={16} /></button>
          {offset !== 0 && <button className="btn xs ghost" onClick={() => setOffset(0)}>This week</button>}
        </div>
        {editable && <button className="btn sm" onClick={copyLast}><Copy size={14} />Copy last week</button>}
      </div>
      {editable && <div className="card-body" style={{ paddingBottom: 0 }}><span className="hint">Click a cell to cycle: Early 9–5 → Mid 10–7 → Late 12:30–9 → Off → Leave. Bookings already made are not moved.</span></div>}
      <div className="table-wrap mt-12">
        <table className="table roster">
          <thead><tr><th>Staff</th>{days.map((x) => <th key={x} style={{ color: x === now.today ? 'var(--brand)' : undefined }}>{fmtDate(x, { weekday: 'short', day: 'numeric' })}</th>)}<th>Hours</th></tr></thead>
          <tbody>
            {staff.map((st) => (
              <tr key={st.id}>
                <td><Person name={st.name} sub={ROLES[st.role].label} size="sm" /></td>
                {days.map((x) => {
                  const sh = shiftRecord(state, st.id, x);
                  const booked = state.bookings.filter((b) => b.staffId === st.id && b.date === x && !['cancelled', 'no_show'].includes(b.status)).length;
                  return (
                    <td key={x}>
                      {sh?.type === 'work'
                        ? <span className="shift" onClick={() => cycle(st.id, x)} title={editable ? 'Click to change' : undefined}>{fmtTimeShort(sh.start)}–{fmtTimeShort(sh.end)}{booked ? ` · ${booked}` : ''}</span>
                        : <span className={`shift ${sh?.type === 'leave' ? 'leave' : 'off'}`} onClick={() => cycle(st.id, x)}>{sh?.type === 'leave' ? 'Leave' : 'Off'}</span>}
                    </td>
                  );
                })}
                <td className="num strong">{hours(st)}h</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Requests() {
  const { state, run, toast } = useStore();
  const L = useLookups();
  const decideLeave = async (l, status) => {
    const r = await run('leave.decide', { id: l.id, status });
    if (r.abort) return toast(r.error, 'error');
    toast(status === 'approved' ? `Leave approved${r.affected ? ` · ${r.affected} booking(s) need reassigning` : ''}` : 'Leave declined', r.affected && status === 'approved' ? 'error' : 'ok');
  };
  const decideSwap = async (w, status) => {
    const r = await run('swap.decide', { id: w.id, status });
    if (r.abort) return toast(r.error, 'error');
    toast(status === 'approved' ? 'Shift swap approved · roster updated' : 'Swap declined');
  };
  return (
    <div className="grid g-2">
      <div className="card">
        <div className="card-head"><div className="card-title">Leave requests</div></div>
        <div className="list mt-8">
          {state.leaveRequests.map((l) => {
            const clash = state.bookings.filter((b) => b.staffId === l.staffId && b.date >= l.from && b.date <= l.to && ['booked', 'confirmed', 'pending'].includes(b.status)).length;
            return (
              <div key={l.id} className="list-item">
                <Person name={L.staff[l.staffId].name} sub={`${fmtDate(l.from)} – ${fmtDate(l.to)} · ${l.reason}`} size="sm" />
                <div className="row" style={{ marginLeft: 'auto' }}>
                  {clash > 0 && l.status === 'pending' && <Badge tone="warn">{clash} bookings</Badge>}
                  {l.status === 'pending' ? <><button className="btn xs primary" onClick={() => decideLeave(l, 'approved')}><Check size={12} />Approve</button><button className="btn xs" onClick={() => decideLeave(l, 'rejected')}><X size={12} /></button></>
                    : <Badge tone={l.status === 'approved' ? 'good' : 'critical'}>{l.status}</Badge>}
                </div>
              </div>
            );
          })}
          {!state.leaveRequests.length && <Empty title="No leave requests" />}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Shift swaps</div></div>
        <div className="list mt-8">
          {state.swaps.map((w) => (
            <div key={w.id} className="list-item">
              <div style={{ flex: 1 }}><div className="small strong">{L.staff[w.fromStaff].name} → {L.staff[w.toStaff].name}</div><div className="xs muted">{fmtDate(w.date)} · {w.reason}</div></div>
              {w.status === 'pending' ? <><button className="btn xs primary" onClick={() => decideSwap(w, 'approved')}><Check size={12} />Approve</button><button className="btn xs" onClick={() => decideSwap(w, 'rejected')}><X size={12} /></button></>
                : <Badge tone={w.status === 'approved' ? 'good' : 'critical'}>{w.status}</Badge>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


function Team() {
  const { state, role } = useStore();
  const SKILL = { massage: 'Massage', prenatal: 'Prenatal', facial: 'Facials', body: 'Body', nails: 'Nails', waxing: 'Waxing', mens: "Men's grooming", iv: 'IV therapy', derma: 'Derma', dental: 'Dental' };
  return (
    <div className="grid g-3">
      {state.staff.map((s) => (
        <div key={s.id} className="card" style={{ padding: 18 }}>
          <Person name={s.name} sub={s.title} />
          <div className="tag-row mt-12">{s.skills.map((k) => <Badge key={k} tone="brand">{SKILL[k]}</Badge>)}{!s.skills.length && <Badge>{ROLES[s.role].label}</Badge>}{s.level && <Badge tone="sand">{s.level}</Badge>}</div>
          <dl className="kv mt-12" style={{ gridTemplateColumns: '90px 1fr', fontSize: 12.5 }}>
            <dt>Phone</dt><dd>{s.phone}</dd>
            <dt>Email</dt><dd className="truncate">{s.email}</dd>
            <dt>Joined</dt><dd>{fmtDate(s.joined, { month: 'short', year: 'numeric' })}</dd>
            {s.certifications.length > 0 && <><dt>Certified</dt><dd>{s.certifications.map((c) => c.name).join(', ')}</dd></>}
            {role === 'owner' && <><dt>Bank details</dt><dd className="muted">•••• encrypted</dd></>}
          </dl>
        </div>
      ))}
    </div>
  );
}
