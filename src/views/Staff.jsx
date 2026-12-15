'use client';
import { useMemo, useState } from 'react';
import { useSearchParams } from '../lib/router';
import { Check, ChevronLeft, ChevronRight, Copy, Download, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Locked, Person, Tabs } from '../components/ui';
import { addDays, fmtDate, fmtTimeShort, naira, sum } from '../lib/format';
import { access, can } from '../lib/permissions';
import { ROLES } from '../lib/permissions';
import { shiftRecord } from '../lib/availability';

/** Commission engine (Section 9.3): % of net service, % of net retail, 100% tips, refunds reversed. */
export function commissionFor(state, staffId, from, to) {
  const st = state.settings;
  let service = 0, retail = 0, tips = 0, serviceRev = 0, retailRev = 0, count = 0;
  for (const s of state.sales) {
    if (s.date < from || s.date > to) continue;
    const discRatio = s.subtotal ? 1 - s.discount / s.subtotal : 1;
    const refundRatio = s.total ? 1 - (s.refunded || 0) / s.total : 1;
    for (const i of s.items) {
      if (i.staffId !== staffId) continue;
      const net = i.price * i.qty * discRatio * refundRatio;
      if (i.kind === 'service') { serviceRev += net; service += (net * st.serviceCommission) / 100; count += 1; }
      if (i.kind === 'product') { retailRev += net; retail += (net * st.retailCommission) / 100; }
    }
    if (s.tipStaffId === staffId) tips += s.tip;
  }
  return { service, retail, tips, serviceRev, retailRev, count, total: service + retail + tips };
}

const TEMPLATES = { early: [540, 1020], mid: [600, 1140], late: [750, 1260] };
const CYCLE = ['early', 'mid', 'late', 'off', 'leave'];

export default function Staff() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'roster';
  if (!can(role, 'rosters') && !can(role, 'commissions')) return <Locked what="staff" />;
  const tabs = [
    { id: 'roster', label: 'Roster' },
    ...(can(role, 'approve') ? [{ id: 'requests', label: 'Leave & swaps' }] : []),
    ...(can(role, 'commissions') ? [{ id: 'commissions', label: 'Commissions' }] : []),
    { id: 'team', label: 'Team' },
  ];
  return (
    <>
      <div className="page-head"><div><h1 className="page-title">Staff & rosters</h1><p className="page-sub">Shifts, leave and swaps replace the WhatsApp staff group</p></div></div>
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={tabs} />
      {tab === 'roster' && <Roster />}
      {tab === 'requests' && <Requests />}
      {tab === 'commissions' && <Commissions />}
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

function Commissions() {
  const { state, now, role, user } = useStore();
  const [period, setPeriod] = useState('this');
  const first = `${now.today.slice(0, 8)}01`;
  const prevFirst = `${addDays(first, -1).slice(0, 8)}01`;
  const [from, to] = period === 'this' ? [first, now.today] : period === 'last' ? [prevFirst, addDays(first, -1)] : [addDays(now.today, -29), now.today];
  let th = state.staff.filter((s) => s.role === 'therapist');
  if (access(role, 'commissions') === 'own') th = th.filter((s) => s.id === user.id);
  const rows = useMemo(() => th.map((t) => ({ t, ...commissionFor(state, t.id, from, to) })).sort((a, b) => b.total - a.total), [state, from, to, th.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = () => {
    const csv = [['Therapist', 'Treatments', 'Service revenue', 'Service commission', 'Retail revenue', 'Retail commission', 'Tips', 'Total payable'],
      ...rows.map((r) => [r.t.name, r.count, Math.round(r.serviceRev), Math.round(r.service), Math.round(r.retailRev), Math.round(r.retail), r.tips, Math.round(r.total)])].map((r) => r.join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `commissions-${from}-to-${to}.csv`; a.click();
  };
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Commission & tips</div><div className="card-sub">{state.settings.serviceCommission}% of net service · {state.settings.retailCommission}% of net retail · tips 100% · refunds reversed · {fmtDate(from)} – {fmtDate(to)}</div></div>
        <div className="row">
          <select className="select sm" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period"><option value="this">This month</option><option value="last">Last month</option><option value="30">Last 30 days</option></select>
          {can(role, 'finance') && <button className="btn sm" onClick={exportCsv}><Download size={14} />Payroll export</button>}
        </div>
      </div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>Therapist</th><th className="r">Treatments</th><th className="r">Service revenue</th><th className="r">Service comm.</th><th className="r">Retail comm.</th><th className="r">Tips</th><th className="r">Total payable</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t.id}>
                <td><Person name={r.t.name} sub={`${r.t.level} · ${r.t.title}`} size="sm" /></td>
                <td className="r num">{r.count}</td>
                <td className="r num">{naira(r.serviceRev)}</td>
                <td className="r num">{naira(r.service)}</td>
                <td className="r num">{naira(r.retail)}</td>
                <td className="r num">{naira(r.tips)}</td>
                <td className="r num strong">{naira(r.total)}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && <tfoot><tr><td className="strong" style={{ padding: '12px 20px' }}>Total</td><td className="r num strong">{sum(rows, (r) => r.count)}</td><td className="r num strong">{naira(sum(rows, (r) => r.serviceRev))}</td><td className="r num strong">{naira(sum(rows, (r) => r.service))}</td><td className="r num strong">{naira(sum(rows, (r) => r.retail))}</td><td className="r num strong">{naira(sum(rows, (r) => r.tips))}</td><td className="r num strong" style={{ paddingRight: 20 }}>{naira(sum(rows, (r) => r.total))}</td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}

function Team() {
  const { state, role } = useStore();
  const SKILL = { massage: 'Massage', prenatal: 'Prenatal', facial: 'Facials', body: 'Body', nails: 'Nails', waxing: 'Waxing', mens: "Men's grooming" };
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
