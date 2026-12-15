'use client';
import { useMemo, useState } from 'react';
import { CalendarDays, Coffee, HandCoins, Plane, Sparkles } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Modal, Stat, StatusBadge } from '../components/ui';
import { BookingDrawer, ClientFlags } from '../components/booking';
import { shiftRecord } from '../lib/availability';
import { addDays, fmtDate, fmtDuration, fmtTime, naira } from '../lib/format';
import { commissionFor } from './Staff';

export default function MyDay() {
  const { state, now, user, run, toast } = useStore();
  const L = useLookups();
  const [open, setOpen] = useState(null);
  const [leave, setLeave] = useState(false);
  const mine = state.bookings.filter((b) => b.staffId === user.id && b.date === now.today && !['cancelled'].includes(b.status)).sort((a, b) => a.start - b.start);
  const shift = shiftRecord(state, user.id, now.today);
  const monthStart = `${now.today.slice(0, 8)}01`;
  const earn = useMemo(() => commissionFor(state, user.id, monthStart, now.today), [state, user.id, monthStart, now.today]);
  const week = state.bookings.filter((b) => b.staffId === user.id && b.date > now.today && b.date <= addDays(now.today, 7) && !['cancelled', 'no_show'].includes(b.status));
  const treatMins = mine.filter((b) => b.status !== 'no_show').reduce((a, b) => a + b.duration, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">My day</h1>
          <p className="page-sub">{fmtDate(now.today, { weekday: 'long', day: 'numeric', month: 'long' })} · {shift?.type === 'work' ? `Shift ${fmtTime(shift.start)} – ${fmtTime(shift.end)}` : 'Not rostered today'}</p>
        </div>
        <div className="page-actions"><button className="btn" onClick={() => setLeave(true)}><Plane size={16} />Request leave</button></div>
      </div>
      <div className="grid g-4">
        <Stat label="Clients today" icon={Sparkles} value={mine.length} foot={`${mine.filter((b) => b.status === 'completed').length} done`} />
        <Stat label="Treatment time" icon={Coffee} value={fmtDuration(treatMins)} foot={`Limit ${state.settings.maxTreatmentMins / 60}h massage per day`} />
        <Stat label="My earnings this month" icon={HandCoins} value={naira(earn.total)} foot={`Services ${naira(earn.service)} · Retail ${naira(earn.retail)} · Tips ${naira(earn.tips)}`} />
        <Stat label="Next 7 days" icon={CalendarDays} value={week.length} foot="bookings assigned to you" />
      </div>

      <div className="card mt-16">
        <div className="card-head"><div className="card-title">Today’s clients</div><div className="card-sub">Health details are visible only for your own clients</div></div>
        <div className="list mt-8">
          {mine.map((b) => {
            const c = L.client[b.clientId];
            const s = L.service[b.serviceId];
            return (
              <div key={b.id} className="list-item clickable" onClick={() => setOpen(b.id)} style={{ alignItems: 'flex-start', opacity: b.status === 'completed' ? 0.65 : 1 }}>
                <div style={{ width: 70 }}><div className="strong num">{fmtTime(b.start)}</div><div className="xs muted">{fmtDuration(b.duration)}</div></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row wrap"><span className="strong">{c.name}</span><StatusBadge status={b.status} /></div>
                  <div className="small muted">{s.name} · {L.room[b.roomId].name}{b.addOns.length ? ` · + ${b.addOns.map((a) => L.addOn[a].name).join(', ')}` : ''}</div>
                  <div className="mt-8"><ClientFlags client={c} service={s} role="therapist" /></div>
                  {(c.conditions.length > 0 || c.allergies.length > 0) && <div className="small mt-8" style={{ color: 'var(--critical)' }}>Health: {[...c.conditions, ...c.allergies.map((a) => `allergic to ${a}`)].join(' · ')}</div>}
                  <div className="xs muted mt-8">Prefers {c.preferences?.pressure?.toLowerCase() ?? '—'} pressure · {c.preferences?.music ?? '—'} · {c.preferences?.temperature ?? '—'} room{b.notes ? ` · Note: ${b.notes}` : ''}</div>
                </div>
              </div>
            );
          })}
          {!mine.length && <Empty icon={CalendarDays} title="No clients booked for you today" />}
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head"><div className="card-title">My leave & swaps</div></div>
        <div className="list mt-8">
          {state.leaveRequests.filter((l) => l.staffId === user.id).map((l) => (
            <div key={l.id} className="list-item"><div style={{ flex: 1 }}><div className="small strong">{fmtDate(l.from)} – {fmtDate(l.to)}</div><div className="xs muted">{l.reason}</div></div><Badge tone={l.status === 'approved' ? 'good' : l.status === 'rejected' ? 'critical' : 'warn'}>{l.status}</Badge></div>
          ))}
          {!state.leaveRequests.some((l) => l.staffId === user.id) && <div className="empty small">No leave requests.</div>}
        </div>
      </div>

      {open && <BookingDrawer id={open} onClose={() => setOpen(null)} />}
      {leave && <LeaveModal onClose={() => setLeave(false)} onSubmit={async (f) => {
        const r = await run('leave.request', f);
        if (r.abort) return toast(r.error, 'error');
        toast('Leave request sent to the manager'); setLeave(false);
      }} />}
    </>
  );
}

function LeaveModal({ onClose, onSubmit }) {
  const { now } = useStore();
  const [f, setF] = useState({ from: addDays(now.today, 7), to: addDays(now.today, 7), reason: '' });
  return (
    <Modal size="sm" title="Request leave" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.reason || f.to < f.from} onClick={() => onSubmit(f)}>Send request</button></>}>
      <div className="form-grid">
        <div className="field"><label>From</label><input type="date" className="input" value={f.from} min={now.today} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
        <div className="field"><label>To</label><input type="date" className="input" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
        <div className="field full"><label>Reason</label><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
      </div>
    </Modal>
  );
}
