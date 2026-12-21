'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from '../lib/router';
import { CalendarPlus, ChevronLeft, ChevronRight, ListOrdered, Lock, Ban, Trash2, Plus } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Modal, Person, Seg } from '../components/ui';
import { BookingDrawer, NewBookingModal } from '../components/booking';
import { STATUS, ACTIVE, shiftRecord } from '../lib/availability';
import { OPEN, CLOSE } from '../lib/clock';
import { addDays, fmtDate, fmtTime, fmtTimeShort, relDay, sum } from '../lib/format';
import { access, can } from '../lib/permissions';
import { hello, useWhatsApp } from '../lib/whatsapp';

const SLOT = 18; // px per 15 minutes
const TIME_W = 64;

export default function Calendar() {
  const { state, now, role, user, run, toast } = useStore();
  const L = useLookups();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || now.today;
  const openId = params.get('booking');
  const [view, setView] = useState(role === 'therapist' ? 'therapist' : 'therapist');
  const [newB, setNewB] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropCell, setDropCell] = useState(null);
  const [showOff, setShowOff] = useState(false);
  const [waitlist, setWaitlist] = useState(false);
  const [blockForm, setBlockForm] = useState(null);
  const [blockOpen, setBlockOpen] = useState(null);
  const scroller = useRef();
  const acc = access(role, 'calendar');
  const editable = can(role, 'bookings');

  const setDate = (d) => setParams((p) => { p.set('date', d); p.delete('booking'); return p; });
  const openBooking = (id) => setParams((p) => { id ? p.set('booking', id) : p.delete('booking'); return p; });

  // Scroll to the current time on first load
  useEffect(() => {
    if (!scroller.current) return;
    const target = date === now.today ? Math.max(0, ((now.mins - OPEN) / 15) * SLOT - 120) : 0;
    scroller.current.scrollTop = target;
  }, [date, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const dayBookings = useMemo(() => state.bookings.filter((b) => b.date === date && b.status !== 'cancelled'), [state.bookings, date]);

  const columns = useMemo(() => {
    if (view === 'rooms') return state.rooms.map((r) => ({ id: r.id, kind: 'room', title: r.name, sub: r.label, room: r }));
    let th = state.staff.filter((s) => s.role === 'therapist');
    if (acc === 'own') th = th.filter((s) => s.id === user.id);
    return th.map((s) => ({ id: s.id, kind: 'staff', title: s.name, sub: s.title, staff: s, shift: shiftRecord(state, s.id, date) }))
      .filter((c) => showOff || c.shift?.type === 'work' || dayBookings.some((b) => b.staffId === c.id));
  }, [view, state.rooms, state.staff, state.shifts, acc, user.id, date, showOff, dayBookings]);

  if (acc === 'none') return <Locked what="the calendar" />;

  const rows = (CLOSE - OPEN) / 15;
  const height = rows * SLOT;
  const colW = view === 'rooms' ? 150 : 180;
  const offCount = state.staff.filter((s) => s.role === 'therapist' && shiftRecord(state, s.id, date).type !== 'work').length;

  const { offer } = useWhatsApp();
  const onDrop = async (col, slotIdx) => {
    const b = state.bookings.find((x) => x.id === dragId);
    setDragId(null); setDropCell(null);
    if (!b) return;
    const start = OPEN + slotIdx * 15;
    const patch = { start, date, ...(col.kind === 'staff' ? { staffId: col.id } : { roomId: col.id }) };
    if (col.kind === 'staff' && col.id !== b.staffId) {
      // keep room if it is free, otherwise let validation pick up the clash
      patch.roomId = b.roomId;
    }
    const res = await run('booking.reschedule', { id: b.id, patch });
    if (res.abort) toast(`Can’t move: ${res.error}`, 'error');
    else offer(`${b.ref} moved to ${fmtTime(start)}${col.kind === 'staff' && col.id !== b.staffId ? ` with ${col.title.split(' ')[0]}` : ''}`, L.client[b.clientId], hello(L.client[b.clientId], `your ${L.service[b.serviceId].name} has moved to ${fmtTime(start)} on ${fmtDate(date)}. Please reply if that doesn’t suit you.`), { bookingId: b.id });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Calendar</h1>
          <p className="page-sub">{relDay(date, now.today)} · {fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {dayBookings.filter((b) => ACTIVE.includes(b.status)).length} bookings</p>
        </div>
        <div className="page-actions">
          <div className="row" style={{ gap: 4 }}>
            <button className="btn icon" onClick={() => setDate(addDays(date, view === 'week' ? -7 : -1))} aria-label="Previous"><ChevronLeft size={18} /></button>
            <button className="btn" onClick={() => setDate(now.today)}>Today</button>
            <button className="btn icon" onClick={() => setDate(addDays(date, view === 'week' ? 7 : 1))} aria-label="Next"><ChevronRight size={18} /></button>
            <input type="date" className="input" style={{ width: 150 }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick date" />
          </div>
          <Seg value={view} onChange={setView} options={[{ value: 'therapist', label: 'Therapists' }, ...(acc === 'own' ? [] : [{ value: 'rooms', label: 'Rooms' }]), { value: 'week', label: 'Week' }]} />
          {editable && <button className="btn" onClick={() => setWaitlist(true)}><ListOrdered size={16} />Waitlist <Badge>{state.waitlist.filter((w) => w.status === 'waiting').length}</Badge></button>}
          {editable && <button className="btn" onClick={() => setBlockForm({ date })}><Ban size={16} />Block time</button>}
          {editable && <button className="btn primary" onClick={() => setNewB({ date })}><CalendarPlus size={16} />New booking</button>}
        </div>
      </div>

      {view === 'week' ? <WeekView date={date} onPick={(d) => { setDate(d); setView('therapist'); }} /> : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="row between wrap" style={{ padding: '12px 16px' }}>
            <div className="legend">
              {['pending', 'booked', 'confirmed', 'checked_in', 'in_treatment', 'completed', 'no_show'].map((s) => <span key={s}><i style={{ background: STATUS[s].color }} />{STATUS[s].label}</span>)}
              <span><i style={{ background: 'repeating-linear-gradient(135deg, transparent 0 2px, var(--border-strong) 2px 3px)' }} />Clean-up buffer</span>
            </div>
            <div className="row">
              {view === 'therapist' && offCount > 0 && acc !== 'own' && <label className="check small"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />Show {offCount} off-duty</label>}
              {editable && <span className="hint">Click an empty slot to book · drag to move</span>}
            </div>
          </div>
          <div className="cal" ref={scroller} style={{ gridTemplateColumns: `${TIME_W}px repeat(${columns.length}, minmax(${colW}px, 1fr))` }}>
            <div className="cal-corner" />
            {columns.map((c) => (
              <div key={c.id} className="cal-head">
                {c.kind === 'staff' ? <Person name={c.title} size="sm" sub={c.shift?.type === 'work' ? `${fmtTimeShort(c.shift.start)}–${fmtTimeShort(c.shift.end)} · ${hoursBooked(dayBookings, c.id)}` : c.shift?.type === 'leave' ? 'On leave' : 'Off'} />
                  : <div><div className="small strong">{c.title}</div><div className="xs muted">{c.sub}{c.room.status === 'out_of_order' && <Badge tone="critical">Out of order</Badge>}</div></div>}
              </div>
            ))}

            <div className="cal-times" style={{ height }}>
              {Array.from({ length: rows / 4 }, (_, i) => (
                <div key={i} style={{ height: SLOT * 4 }} className="cal-time">{i === 0 ? '' : fmtTimeShort(OPEN + i * 60)}</div>
              ))}
            </div>

            {columns.map((c) => {
              const evs = dayBookings.filter((b) => (c.kind === 'staff' ? b.staffId === c.id : b.roomId === c.id));
              const blocks = state.blocks.filter((bl) => bl.date === date && (c.kind === 'staff' ? bl.staffId === c.id : bl.roomId === c.id));
              const sh = c.shift;
              const offAll = c.kind === 'staff' && sh?.type !== 'work';
              return (
                <div key={c.id} className={`cal-col ${offAll || c.room?.status === 'out_of_order' ? 'off' : ''}`} style={{ height }}>
                  {c.kind === 'staff' && sh?.type === 'work' && <>
                    <div className="cal-col off" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ((sh.start - OPEN) / 15) * SLOT, pointerEvents: 'none' }} />
                    <div className="cal-col off" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: ((CLOSE - sh.end) / 15) * SLOT, pointerEvents: 'none' }} />
                  </>}
                  {Array.from({ length: rows }, (_, i) => {
                    const isDrop = dropCell && dropCell.col === c.id && dropCell.i === i;
                    return (
                      <div key={i} className={`cal-slot ${(i + 1) % 4 === 0 ? 'hour' : ''} ${isDrop ? 'cal-drop' : ''}`} style={{ height: SLOT }}
                        title={editable ? `${fmtTime(OPEN + i * 15)} — click to book` : undefined}
                        onClick={() => editable && setNewB({ date, start: OPEN + i * 15, staffId: c.kind === 'staff' ? c.id : undefined })}
                        onDragOver={(e) => { if (dragId) { e.preventDefault(); setDropCell({ col: c.id, i }); } }}
                        onDrop={(e) => { e.preventDefault(); onDrop(c, i); }} />
                    );
                  })}
                  {blocks.map((bl) => (
                    <div key={bl.id} className="cal-block" style={{ top: ((bl.start - OPEN) / 15) * SLOT, height: ((bl.end - bl.start) / 15) * SLOT - 2, cursor: editable ? 'pointer' : undefined }}
                      title={editable ? 'Click to remove this block' : bl.label} onClick={() => editable && setBlockOpen(bl)}>
                      <Lock size={11} /> {bl.label}
                    </div>
                  ))}
                  {evs.map((b) => {
                    const top = ((b.start - OPEN) / 15) * SLOT;
                    const h = (b.duration / 15) * SLOT;
                    const c2 = L.client[b.clientId];
                    const svc = L.service[b.serviceId];
                    const alert = svc.contraindications?.some((x) => c2.conditions?.includes(x)) || c2.allergies?.length;
                    const canDrag = editable && !['completed', 'in_treatment', 'no_show'].includes(b.status);
                    return (
                      <div key={b.id}>
                        <div className={`cal-event ${dragId === b.id ? 'dragging' : ''}`} style={{ top: top + 1, height: h - 2, '--ev': STATUS[b.status].color, opacity: b.status === 'no_show' ? 0.6 : undefined }}
                          draggable={canDrag} onDragStart={(e) => { setDragId(b.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDragId(null); setDropCell(null); }}
                          onClick={(e) => { e.stopPropagation(); openBooking(b.id); }} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openBooking(b.id)}
                          aria-label={`${c2.name}, ${svc.name}, ${fmtTime(b.start)}, ${STATUS[b.status].label}`}>
                          <div className="ev-title truncate">{alert ? '⚠︎ ' : ''}{c2.tags.includes('VIP') ? '★ ' : ''}{c2.name}</div>
                          <div className="ev-sub truncate">{svc.name}{h > 50 ? '' : ` · ${fmtTimeShort(b.start)}`}</div>
                          {h > 50 && <div className="ev-sub truncate">{fmtTime(b.start)} · {view === 'rooms' ? L.staff[b.staffId].name.split(' ')[0] : L.room[b.roomId].name}</div>}
                          {h > 70 && <div className="ev-sub truncate" style={{ fontWeight: 600, color: STATUS[b.status].color }}>{STATUS[b.status].label}{b.groupId ? ' · Couples' : ''}</div>}
                        </div>
                        {b.status !== 'no_show' && <div className="cal-buffer" style={{ top: top + h, height: (b.buffer / 15) * SLOT - 1 }} />}
                      </div>
                    );
                  })}
                  {date === now.today && now.mins >= OPEN && now.mins <= CLOSE && <div className="cal-now" style={{ top: ((now.mins - OPEN) / 15) * SLOT }} />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {newB && <NewBookingModal initial={newB} onClose={() => setNewB(null)} onCreated={(b) => {
        if (newB.waitlistId) run('waitlist.set', { id: newB.waitlistId, status: 'booked' });
        if (b.date !== date) setDate(b.date);
      }} />}
      {blockForm && <BlockModal initial={blockForm} onClose={() => setBlockForm(null)} />}
      {blockOpen && (
        <Modal size="sm" title={`Remove block “${blockOpen.label}”?`} sub={`${fmtDate(blockOpen.date)} · ${fmtTime(blockOpen.start)}–${fmtTime(blockOpen.end)} · ${L.staff[blockOpen.staffId]?.name ?? L.room[blockOpen.roomId]?.name ?? ''}`} onClose={() => setBlockOpen(null)}
          footer={<><button className="btn" onClick={() => setBlockOpen(null)}>Keep</button><button className="btn danger solid" onClick={async () => {
            const r = await run('block.delete', { id: blockOpen.id });
            if (r.abort) return toast(r.error, 'error');
            toast('Block removed · the time is bookable again'); setBlockOpen(null);
          }}><Trash2 size={15} />Remove block</button></>}>
          <p className="small muted">The time becomes available for bookings straight away.</p>
        </Modal>
      )}
      {openId && <BookingDrawer id={openId} onClose={() => openBooking(null)} />}
      {waitlist && <WaitlistModal onClose={() => setWaitlist(false)} onBook={(w) => { setWaitlist(false); setNewB({ date: w.date, clientId: w.clientId, serviceId: w.serviceId, waitlistId: w.id }); }} />}
    </>
  );
}

const hoursBooked = (list, staffId) => {
  const m = sum(list.filter((b) => b.staffId === staffId && ACTIVE.includes(b.status)), (b) => b.duration);
  return `${(m / 60).toFixed(m % 60 ? 1 : 0)}h booked`;
};

function WeekView({ date, onPick }) {
  const { state, now, role, user } = useStore();
  const d = new Date(`${date}T00:00:00`);
  const monday = addDays(date, -((d.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  let th = state.staff.filter((s) => s.role === 'therapist');
  if (access(role, 'calendar') === 'own') th = th.filter((s) => s.id === user.id);
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Therapist</th>{days.map((x) => <th key={x} className="r" style={{ color: x === now.today ? 'var(--brand)' : undefined }}>{fmtDate(x, { weekday: 'short', day: 'numeric' })}</th>)}<th className="r">Week</th></tr></thead>
          <tbody>
            {th.map((t) => {
              let total = 0;
              return (
                <tr key={t.id}>
                  <td><Person name={t.name} sub={t.title} size="sm" /></td>
                  {days.map((x) => {
                    const sh = shiftRecord(state, t.id, x);
                    const list = state.bookings.filter((b) => b.staffId === t.id && b.date === x && ACTIVE.includes(b.status));
                    const mins = sum(list, (b) => b.duration);
                    total += mins;
                    const u = sh?.type === 'work' ? mins / (sh.end - sh.start) : 0;
                    return (
                      <td key={x} className="r" style={{ cursor: 'pointer' }} onClick={() => onPick(x)} title="Open day">
                        {sh?.type !== 'work' ? <span className={`shift ${sh?.type === 'leave' ? 'leave' : 'off'}`}>{sh?.type === 'leave' ? 'Leave' : 'Off'}</span> : (
                          <div>
                            <div className="strong num">{list.length} <span className="xs muted">appts</span></div>
                            <div className="meter" style={{ marginTop: 4 }}><span style={{ width: `${Math.min(100, u * 100)}%` }} /></div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="r strong num">{(total / 60).toFixed(1)}h</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function WaitlistModal({ onClose, onBook }) {
  const { write } = useWhatsApp();
  const { state, run, toast, now } = useStore();
  const L = useLookups();
  const [adding, setAdding] = useState(false);
  const list = state.waitlist.filter((w) => w.status === 'waiting' || w.status === 'notified');
  const set = async (w, status, msg) => {
    const r = await run('waitlist.set', { id: w.id, status });
    if (r.abort) return toast(r.error, 'error');
    if (msg) toast(msg);
  };
  return (
    <Modal title="Waitlist" sub="When a booking is cancelled, the next person here is marked “Slot open”. Message them, then book." onClose={onClose}>
      <div className="list">
        {list.map((w, i) => (
          <div key={w.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <span className="badge">{i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="small strong">{L.client[w.clientId].name}</div>
              <div className="xs muted">{L.service[w.serviceId].name} · {relDay(w.date, now.today)} · {w.window}</div>
            </div>
            {w.slotOpen != null && <Badge tone="good">Slot open {fmtTime(w.slotOpen)}</Badge>}{w.status === 'notified' && <Badge tone="info">Messaged</Badge>}
            <button className="btn xs" onClick={() => { const c = L.client[w.clientId]; if (write(c, hello(c, `a time has opened for ${L.service[w.serviceId].name} on ${fmtDate(w.date)}${w.slotOpen != null ? ` at ${fmtTime(w.slotOpen)}` : ''}. Would you like it? Reply yes and we’ll book you in.`))) set(w, 'notified'); }}>Message</button>
            <button className="btn xs primary" onClick={() => onBook(w)}>Book</button>
            <button className="btn xs ghost icon" aria-label="Remove from waitlist" title="Remove" onClick={() => set(w, 'removed', 'Removed from the waitlist')}><Trash2 size={13} /></button>
          </div>
        ))}
        {!list.length && <div className="empty small">Nobody is waiting.</div>}
      </div>
      {adding ? <WaitlistForm onDone={() => setAdding(false)} /> : <button className="btn sm mt-12" onClick={() => setAdding(true)}><Plus size={15} />Add to waitlist</button>}
    </Modal>
  );
}

const TIMES = Array.from({ length: (CLOSE - OPEN) / 15 + 1 }, (_, i) => OPEN + i * 15);

function BlockModal({ initial, onClose }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState({ date: initial.date, kind: 'staff', target: '', start: 12 * 60, end: 13 * 60, label: 'Lunch' });
  const [err, setErr] = useState('');
  const targets = f.kind === 'staff' ? state.staff.filter((s) => s.role === 'therapist' && s.active) : state.rooms;
  const save = async () => {
    if (!f.target) return setErr(`Choose a ${f.kind === 'staff' ? 'therapist' : 'room'}.`);
    if (f.end <= f.start) return setErr('The end time must be after the start time.');
    const r = await run('block.create', { date: f.date, start: f.start, end: f.end, label: f.label, ...(f.kind === 'staff' ? { staffId: f.target } : { roomId: f.target }) });
    if (r.abort) return setErr(r.error);
    toast(`Blocked ${fmtTime(f.start)}–${fmtTime(f.end)} · ${f.label}`);
    onClose();
  };
  const clash = f.target && state.bookings.some((b) => b.date === f.date && ACTIVE.includes(b.status) && (f.kind === 'staff' ? b.staffId === f.target : b.roomId === f.target) && b.start < f.end && b.start + b.duration > f.start);
  return (
    <Modal size="sm" title="Block time" sub="Blocked time can’t be booked: breaks, training, maintenance, deep cleans." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}><Ban size={15} />Block time</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <Seg value={f.kind} onChange={(kind) => setF({ ...f, kind, target: '' })} options={[{ value: 'staff', label: 'Therapist' }, { value: 'room', label: 'Room' }]} />
        <div className="field"><label htmlFor="bl-t">{f.kind === 'staff' ? 'Therapist' : 'Room'}</label>
          <select id="bl-t" className="select" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>
            <option value="">Choose…</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></div>
        <div className="form-grid" style={{ gridTemplateColumns: '1.2fr 1fr 1fr' }}>
          <div className="field"><label htmlFor="bl-d">Date</label><input id="bl-d" type="date" className="input" value={f.date} onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></div>
          <div className="field"><label htmlFor="bl-s">From</label><select id="bl-s" className="select" value={f.start} onChange={(e) => setF({ ...f, start: Number(e.target.value) })}>{TIMES.slice(0, -1).map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select></div>
          <div className="field"><label htmlFor="bl-e">To</label><select id="bl-e" className="select" value={f.end} onChange={(e) => setF({ ...f, end: Number(e.target.value) })}>{TIMES.slice(1).map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="bl-l">Reason</label><input id="bl-l" className="input" value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        {clash && <div className="callout warn">There are bookings in this time. They stay booked; move them first if needed.</div>}
        {err && <div className="callout critical" role="alert">{err}</div>}
      </div>
    </Modal>
  );
}

function WaitlistForm({ onDone }) {
  const { state, run, toast, now } = useStore();
  const [f, setF] = useState({ clientId: '', serviceId: '', date: now.today, window: 'Any time' });
  const [q, setQ] = useState('');
  const matches = q.length >= 2 ? state.clients.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : [];
  const client = state.clients.find((c) => c.id === f.clientId);
  const save = async () => {
    const r = await run('waitlist.add', f);
    if (r.abort) return toast(r.error, 'error');
    toast(`${client.name.split(' ')[0]} added to the waitlist`);
    onDone();
  };
  return (
    <div className="card mt-12" style={{ padding: 14, background: 'var(--surface-2)' }}>
      <div className="stack" style={{ gap: 10 }}>
        {client ? <div className="row between"><b className="small">{client.name}</b><button className="btn xs ghost" onClick={() => setF({ ...f, clientId: '' })}>Change</button></div> : (
          <div className="field"><label htmlFor="wl-q">Client</label><input id="wl-q" className="input sm" placeholder="Search name or phone…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
            {matches.map((c) => <button key={c.id} className="palette-item" style={{ border: 0, background: 'transparent', textAlign: 'left' }} onClick={() => setF({ ...f, clientId: c.id })}>{c.name} <span className="xs muted">{c.phone}</span></button>)}
          </div>
        )}
        <div className="form-grid">
          <div className="field"><label htmlFor="wl-s">Service</label><select id="wl-s" className="select sm" value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })}><option value="">Choose…</option>{state.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field"><label htmlFor="wl-d">Date</label><input id="wl-d" type="date" className="input sm" min={now.today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="field full"><label htmlFor="wl-w">Preferred time</label><select id="wl-w" className="select sm" value={f.window} onChange={(e) => setF({ ...f, window: e.target.value })}>{['Any time', 'Morning', 'Afternoon', 'Evening'].map((w) => <option key={w}>{w}</option>)}</select></div>
        </div>
        <div className="row"><button className="btn sm primary" disabled={!f.clientId || !f.serviceId} onClick={save}>Add to waitlist</button><button className="btn sm ghost" onClick={onDone}>Cancel</button></div>
      </div>
    </div>
  );
}
