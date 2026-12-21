'use client';
import { useMemo, useState } from 'react';
import { Repeat, CalendarDays, Coffee, HandCoins, Plane, Sparkles } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Modal, Stat, StatusBadge } from '../components/ui';
import { BookingDrawer, ClientFlags } from '../components/booking';
import { shiftRecord } from '../lib/availability';
import { addDays, fmtDate, fmtDuration, fmtTime, naira } from '../lib/format';
import { commissionLines, summarise } from '../lib/sales';
import { missingNotes } from '../lib/crm';
import { TreatmentModal } from '../components/clinical';
import { Link } from '../lib/router';

export default function MyDay() {
  const { state, now, user, run, toast } = useStore();
  const L = useLookups();
  const [open, setOpen] = useState(null);
  const [leave, setLeave] = useState(false);
  const [swap, setSwap] = useState(false);
  const mine = state.bookings.filter((b) => b.staffId === user.id && b.date === now.today && !['cancelled'].includes(b.status)).sort((a, b) => a.start - b.start);
  const shift = shiftRecord(state, user.id, now.today);
  const earn = useMemo(() => summarise(commissionLines(state, now.today.slice(0, 7)))[user.id] ?? { total: 0, performed: 0, recommended: 0, tip: 0 }, [state, user.id, now.today]);
  const toWrite = useMemo(() => missingNotes(state, { staffId: user.id, today: now.today }), [state, user.id, now.today]);
  const [note, setNote] = useState(null);
  const week = state.bookings.filter((b) => b.staffId === user.id && b.date > now.today && b.date <= addDays(now.today, 7) && !['cancelled', 'no_show'].includes(b.status));
  const treatMins = mine.filter((b) => b.status !== 'no_show').reduce((a, b) => a + b.duration, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">My day</h1>
          <p className="page-sub">{fmtDate(now.today, { weekday: 'long', day: 'numeric', month: 'long' })} · {shift?.type === 'work' ? `Shift ${fmtTime(shift.start)} – ${fmtTime(shift.end)}` : 'Not rostered today'}</p>
        </div>
        <div className="page-actions"><button className="btn" onClick={() => setLeave(true)}><Plane size={16} />Request leave</button><button className="btn" onClick={() => setSwap(true)}><Repeat size={16} />Swap a shift</button></div>
      </div>
      <div className="grid g-4">
        <Stat label="Clients today" icon={Sparkles} value={mine.length} foot={`${mine.filter((b) => b.status === 'completed').length} done`} />
        <Stat label="Treatment time" icon={Coffee} value={fmtDuration(treatMins)} foot={`Limit ${state.settings.maxTreatmentMins / 60}h massage per day`} />
        <Stat label="My earnings this month" icon={HandCoins} value={naira(earn.total)} foot={`Services ${naira(earn.performed)} · Retail ${naira(earn.recommended)} · Tips ${naira(earn.tip)}`} />
        <Stat label="Next 7 days" icon={CalendarDays} value={week.length} foot="bookings assigned to you" />
      </div>

      {toWrite.length > 0 && (
        <div className="card mt-16">
          <div className="card-head"><div><div className="card-title">Treatment notes to write</div><div className="card-sub">Finished treatments with no note in the client’s file</div></div><Badge tone="warn">{toWrite.length}</Badge></div>
          <div className="list mt-8">
            {toWrite.slice(0, 6).map((b) => (
              <div key={b.id} className="list-item">
                <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{L.client[b.clientId]?.name}</div><div className="xs muted">{L.service[b.serviceId]?.name} · {fmtDate(b.date, { day: 'numeric', month: 'short' })}</div></div>
                <Link className="btn xs" to={`/clients?id=${b.clientId}`}>Client file</Link>
                <button className="btn xs primary" onClick={() => setNote(b)}>Write note</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {note && <TreatmentModal clientId={note.clientId} booking={note} onClose={() => setNote(null)} />}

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
          {state.swaps.filter((w) => w.fromStaff === user.id || w.toStaff === user.id).map((w) => (
            <div key={w.id} className="list-item"><div style={{ flex: 1 }}><div className="small strong">Swap on {fmtDate(w.date)}</div><div className="xs muted">with {state.staff.find((x) => x.id === (w.fromStaff === user.id ? w.toStaff : w.fromStaff))?.name ?? 'a colleague'}{w.reason ? ` · ${w.reason}` : ''}</div></div><Badge tone={w.status === 'approved' ? 'good' : w.status === 'rejected' ? 'critical' : 'warn'}>{w.status}</Badge></div>
          ))}
          {!state.swaps.some((w) => w.fromStaff === user.id || w.toStaff === user.id) && !state.leaveRequests.some((l) => l.staffId === user.id) && <div className="empty small">No leave or swap requests.</div>}
        </div>
      </div>

      {open && <BookingDrawer id={open} onClose={() => setOpen(null)} />}
      {leave && <LeaveModal onClose={() => setLeave(false)} />}
      {swap && <SwapModal onClose={() => setSwap(false)} />}
    </>
  );
}

export function LeaveModal({ onClose }) {
  const { now, run, toast } = useStore();
  const [f, setF] = useState({ from: addDays(now.today, 7), to: addDays(now.today, 7), reason: '' });
  const send = async () => {
    const r = await run('leave.request', f);
    if (r.abort) return toast(r.error, 'error');
    toast('Leave request sent to the manager'); onClose();
  };
  return (
    <Modal size="sm" title="Request leave" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.reason.trim() || f.to < f.from} onClick={send}>Send request</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="lv-f">From</label><input id="lv-f" type="date" className="input" value={f.from} min={now.today} onChange={(e) => setF({ ...f, from: e.target.value, to: e.target.value > f.to ? e.target.value : f.to })} /></div>
        <div className="field"><label htmlFor="lv-t">To</label><input id="lv-t" type="date" className="input" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
        <div className="field full"><label htmlFor="lv-r">Reason</label><input id="lv-r" className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
      </div>
    </Modal>
  );
}

export function SwapModal({ onClose }) {
  const { state, user, now, run, toast } = useStore();
  const [f, setF] = useState({ date: addDays(now.today, 1), toStaff: '', reason: '' });
  const mates = state.staff.filter((s) => s.id !== user.id && s.active !== false && s.role === user.role);
  const send = async () => {
    const r = await run('swap.request', f);
    if (r.abort) return toast(r.error, 'error');
    toast('Swap request sent to the manager'); onClose();
  };
  return (
    <Modal size="sm" title="Swap a shift" sub="You take their shift that day and they take yours, once a manager approves." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.toStaff || !f.date} onClick={send}>Send request</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="sw-d">Day</label><input id="sw-d" type="date" className="input" value={f.date} min={now.today} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field"><label htmlFor="sw-w">Swap with</label><select id="sw-w" className="select" value={f.toStaff} onChange={(e) => setF({ ...f, toStaff: e.target.value })}><option value="">Choose a colleague</option>{mates.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
        {!mates.length && <p className="small muted full">Nobody else has the same job as you, so there is no one to swap with.</p>}
        <div className="field full"><label htmlFor="sw-r">Reason (optional)</label><input id="sw-r" className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
      </div>
    </Modal>
  );
}
