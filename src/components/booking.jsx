import { nowTs } from '../lib/clock';
import { useMemo, useState } from 'react';
import { useNavigate } from '../lib/router';
import {
  AlertTriangle, CalendarClock, Check, ClipboardCheck, CreditCard, Crown, Gift, HeartPulse, MessageCircle, Play, Search, Send, UserPlus, X,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Drawer, Modal, Person, StatusBadge } from './ui';
import { NEXT, STATUS, clashes, findSlots, freeRoomsAt, shiftFor, validate } from '../lib/availability';
import { addDays, fmtDate, fmtDateLong, fmtDuration, fmtTime, naira, relDay } from '../lib/format';
import { access, can } from '../lib/permissions';
import { hello, useWhatsApp } from '../lib/whatsapp';

export const SOURCES = { frontdesk: 'Front desk', phone: 'Phone', walkin: 'Walk-in', website: 'Website', whatsapp: 'WhatsApp', corporate: 'Corporate' };

export function ClientFlags({ client, service, compact, role }) {
  const { now } = useStore();
  if (!client) return null;
  const healthAccess = role ? access(role, 'health') : 'full';
  const flags = [];
  if (client.tags.includes('VIP')) flags.push(<Badge key="vip" tone="sand"><Crown size={11} />VIP</Badge>);
  if (client.tags.includes('Member')) flags.push(<Badge key="mem" tone="brand">Member</Badge>);
  if (client.birthday && daysToBirthday(client.birthday, now.today) <= 7) flags.push(<Badge key="bd" tone="info"><Gift size={11} />Birthday {daysToBirthday(client.birthday, now.today) === 0 ? 'today' : 'this week'}</Badge>);
  if (healthAccess !== 'none' && client.allergies?.length) flags.push(<Badge key="al" tone="critical" title={client.allergies.join(', ')}><AlertTriangle size={11} />Allergy{compact ? '' : `: ${client.allergies.join(', ')}`}</Badge>);
  if (healthAccess !== 'none') {
    const hit = service?.contraindications?.filter((x) => client.conditions?.includes(x)) ?? [];
    if (hit.length) flags.push(<Badge key="ci" tone="critical"><HeartPulse size={11} />Contraindication{compact ? '' : `: ${hit.join(', ')}`}</Badge>);
  }
  if (!client.intake || client.intake.expiresAt < now.today) flags.push(<Badge key="in" tone="warn"><ClipboardCheck size={11} />{client.intake ? 'Intake expired' : 'No intake form'}</Badge>);
  if (client.noShows >= 2) flags.push(<Badge key="ns" tone="serious">Prepay required · {client.noShows} no-shows</Badge>);
  return flags.length ? <div className="tag-row">{flags}</div> : null;
}

export function daysToBirthday(mmdd, today) {
  const y = Number(today.slice(0, 4));
  let d = `${y}-${mmdd}`;
  if (d < today) d = `${y + 1}-${mmdd}`;
  return Math.round((new Date(`${d}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
}

/* ======================================================================
   New booking
   ====================================================================== */
export function NewBookingModal({ initial = {}, onClose, onCreated }) {
  const { offer } = useWhatsApp();
  const { state, run, toast, now } = useStore();
  const L = useLookups();
  const [clientId, setClientId] = useState(initial.clientId ?? '');
  const [guest2, setGuest2] = useState('');
  const [serviceId, setServiceId] = useState(initial.serviceId ?? '');
  const [staffId, setStaffId] = useState(initial.staffId ?? '');
  const [date, setDate] = useState(initial.date ?? now.today);
  const [start, setStart] = useState(initial.start ?? null);
  const [roomId, setRoomId] = useState('');
  const [addOns, setAddOns] = useState([]);
  const [source, setSource] = useState(initial.source ?? 'frontdesk');
  const [deposit, setDeposit] = useState(false);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState([]);

  const svc = L.service[serviceId];
  const client = L.client[clientId];
  const isCouples = !!svc?.couples;
  const minStart = date === now.today ? now.mins : 0;

  const slots = useMemo(() => {
    if (!svc) return [];
    if (isCouples) return couplesSlots(state, svc, date, minStart);
    return findSlots(state, { serviceId, date, staffId: staffId || null, minStart });
  }, [state, svc, serviceId, date, staffId, minStart, isCouples]);

  // If the user clicked an exact calendar cell, keep that start even if it isn't in the slot list so we can explain why.
  const chosen = slots.find((s) => s.start === start);
  const effStaff = staffId || chosen?.staffId || '';
  const rooms = svc && start != null ? freeRoomsAt(state, { serviceId, date, start }) : [];
  const effRoom = roomId && rooms.some((r) => r.id === roomId) ? roomId : chosen?.roomId || rooms[0]?.id || '';
  const check = svc && start != null && clientId && !isCouples ? validate(state, { clientId, serviceId, staffId: effStaff, roomId: effRoom, date, start }) : null;
  const mustPrepay = client && client.noShows >= state.settings.noShowsForPrepay;
  const needsDeposit = mustPrepay || (client && !client.intake) || (svc && svc.deposit === 'online' && ['website', 'whatsapp'].includes(source));

  const qualified = svc ? state.staff.filter((s) => s.role === 'therapist' && s.skills.includes(svc.skill)) : [];
  const total = (svc?.price ?? 0) + addOns.reduce((a, id) => a + L.addOn[id].price, 0);

  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    if (!client) return setErrors(['Choose or add a client.']);
    if (!svc) return setErrors(['Choose a service.']);
    if (start == null) return setErrors(['Choose a time.']);
    if (isCouples) {
      if (!guest2) return setErrors(['Couples bookings need a second guest.']);
      const slot = slots.find((s) => s.start === start);
      if (!slot) return setErrors(['That time is no longer free for two therapists.']);
      setBusy(true);
      const res = await run('booking.createGroup', { bookings: [
        { clientId, serviceId, staffId: slot.staffIds[0], roomId: slot.roomId, date, start, source, notes, depositRequested: deposit },
        { clientId: guest2, serviceId, staffId: slot.staffIds[1], roomId: slot.roomId, date, start, source, notes, depositRequested: deposit },
      ] });
      setBusy(false);
      if (res.abort) return setErrors(res.errors ?? [res.error]);
      toast(`Couples booking created · ${fmtTime(start)} in Serenity`);
      onCreated?.(res.booking); onClose();
      return;
    }
    setBusy(true);
    const res = await run('booking.create', { clientId, serviceId, staffId: effStaff, roomId: effRoom, date, start, addOns, source, notes, depositRequested: deposit || mustPrepay });
    setBusy(false);
    if (res.abort) return setErrors(res.errors ?? [res.error]);
    const who = L.client[clientId], due = deposit || mustPrepay;
    if (who) offer(due ? `${res.booking.ref} held for ${state.settings.holdMins} min until ${naira(res.booking.deposit)} is paid` : `${res.booking.ref} booked`, who,
      hello(who, due ? `your ${svc.name} on ${fmtDate(date)} at ${fmtTime(start)} is held for ${state.settings.holdMins} minutes. Please pay ${naira(res.booking.deposit)} to confirm it.` : `your ${svc.name} is booked for ${fmtDate(date)} at ${fmtTime(start)}. We look forward to seeing you.${who.intake ? '' : ' Please come 10 minutes early to fill in your health form.'}`), { bookingId: res.booking.id });
    else toast(`${res.booking.ref} booked`);
    onCreated?.(res.booking); onClose();
  };

  return (
    <Modal size="lg" title="New booking" sub="Only times where a qualified therapist, a suitable room and the clean-up buffer are all free are offered." onClose={onClose}
      footer={<>
        <div className="muted small" style={{ marginRight: 'auto' }}>{svc ? <>Total <b className="num" style={{ color: 'var(--ink)' }}>{naira(isCouples ? total * 2 : total)}</b> · {fmtDuration(svc.duration)} + {svc.buffer}m buffer</> : 'Choose a service'}</div>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={submit} disabled={busy || (check && !check.ok)}><Check size={16} />{busy ? 'Booking…' : 'Confirm booking'}</button>
      </>}>
      <div className="form-grid">
        <div className="full">
          <ClientPicker value={clientId} onChange={(id) => { setClientId(id); setErrors([]); }} />
          {client && <div className="mt-8"><ClientFlags client={client} service={svc} /></div>}
        </div>
        <div className="field">
          <label htmlFor="svc">Service</label>
          <select id="svc" className="select" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setStart(initial.start ?? null); setRoomId(''); }}>
            <option value="">Choose a service…</option>
            {Object.entries(groupByCat(state.services)).map(([cat, list]) => (
              <optgroup key={cat} label={cat}>{list.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.duration} min · {naira(s.price)}</option>)}</optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="th">Therapist</label>
          <select id="th" className="select" value={staffId} onChange={(e) => setStaffId(e.target.value)} disabled={!svc || isCouples}>
            <option value="">{isCouples ? 'Two therapists auto-assigned' : 'No preference (first available)'}</option>
            {qualified.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.level}{client?.preferences?.therapistId === s.id ? ' ★ preferred' : ''}</option>)}
          </select>
        </div>
        {isCouples && (
          <div className="full"><ClientPicker label="Second guest" value={guest2} onChange={setGuest2} exclude={clientId} /></div>
        )}
        {svc && !isCouples && (
          <div className="field full">
            <label>Add-ons</label>
            <div className="quick">{state.addOns.map((a) => (
              <button key={a.id} type="button" className={`chip ${addOns.includes(a.id) ? 'on' : ''}`} onClick={() => setAddOns((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))}>
                {a.name} +{naira(a.price)}</button>))}
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="dt">Date</label>
          <input id="dt" type="date" className="input" value={date} min={now.today} max={addDays(now.today, state.settings.maxAdvanceDays)} onChange={(e) => { setDate(e.target.value); setStart(null); }} />
        </div>
        <div className="field">
          <label htmlFor="src">Booking source</label>
          <select id="src" className="select" value={source} onChange={(e) => setSource(e.target.value)}>
            {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="field full">
          <div className="row between"><label>Available times · {fmtDateLong(date)}</label><span className="hint">{svc ? `${slots.length} open` : ''}</span></div>
          {!svc ? <div className="hint">Choose a service to see live availability.</div> : slots.length ? (
            <div className="slots">{slots.map((s) => (
              <button key={s.start} type="button" className={`slot-btn ${start === s.start ? 'on' : ''}`} onClick={() => { setStart(s.start); setRoomId(''); setErrors([]); }}>{fmtTime(s.start).replace(' ', '')}</button>
            ))}</div>
          ) : <div className="callout warn"><AlertTriangle size={16} />No free times on this day. Try another date, another therapist, or add the client to the waitlist.</div>}
          {start != null && !chosen && <div className="callout warn mt-8"><AlertTriangle size={16} />{fmtTime(start)} isn’t available for this service. Choose one of the open times.</div>}
        </div>
        {svc && start != null && !isCouples && (
          <div className="field">
            <label htmlFor="rm">Room</label>
            <select id="rm" className="select" value={effRoom} onChange={(e) => setRoomId(e.target.value)}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.label}</option>)}
            </select>
          </div>
        )}
        {svc && start != null && !isCouples && (
          <div className="field">
            <label>Assigned therapist</label>
            <div className="input row" style={{ background: 'var(--surface-2)' }}>{L.staff[effStaff]?.name ?? '—'}</div>
          </div>
        )}
        <div className="field full">
          <label htmlFor="nt">Notes</label>
          <input id="nt" className="input" placeholder="Special requests, occasion, preferences…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <label className="check full">
          <input type="checkbox" checked={deposit || mustPrepay} disabled={mustPrepay} onChange={(e) => setDeposit(e.target.checked)} />
          <span>Hold the slot until they pay the {mustPrepay ? 'full prepayment' : `${state.settings.depositPct}% deposit`}{svc ? ` (${naira(mustPrepay ? total : Math.round(total * state.settings.depositPct / 100))})` : ''}
            {needsDeposit && !mustPrepay && <span className="badge warn" style={{ marginLeft: 8 }}>Recommended</span>}</span>
        </label>
      </div>
      {check?.warnings.map((w) => <div key={w} className="callout warn mt-12"><AlertTriangle size={16} />{w}</div>)}
      {[...(check?.errors ?? []), ...errors].map((e) => <div key={e} className="callout critical mt-12"><X size={16} />{e}</div>)}
    </Modal>
  );
}

function couplesSlots(state, svc, date, minStart) {
  const out = [];
  const room = state.rooms.find((r) => r.type === 'couples' && r.status !== 'out_of_order');
  if (!room) return out;
  for (let t = Math.max(9 * 60, Math.ceil(minStart / 15) * 15); t + svc.duration <= 21 * 60; t += 15) {
    if (clashes(state, { roomId: room.id, date, start: t, duration: svc.duration, buffer: svc.buffer }).length) continue;
    const free = state.staff.filter((s) => {
      if (s.role !== 'therapist' || !s.skills.includes(svc.skill)) return false;
      const sh = shiftFor(state, s.id, date);
      return sh && t >= sh.start && t + svc.duration <= sh.end && !clashes(state, { staffId: s.id, date, start: t, duration: svc.duration, buffer: svc.buffer }).length;
    });
    if (free.length >= 2) out.push({ start: t, roomId: room.id, staffIds: [free[0].id, free[1].id] });
  }
  return out;
}

const groupByCat = (list) => list.reduce((m, s) => ((m[s.category] ||= []).push(s), m), {});

export function ClientPicker({ value, onChange, label = 'Client', exclude }) {
  const { state, run, toast } = useStore();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const sel = state.clients.find((c) => c.id === value);
  const t = q.trim().toLowerCase();
  const res = t ? state.clients.filter((c) => c.id !== exclude && (c.name.toLowerCase().includes(t) || c.phone.replace(/\s/g, '').includes(t.replace(/\s/g, '')))).slice(0, 6) : [];

  if (sel) return (
    <div className="field">
      <label>{label}</label>
      <div className="row between" style={{ border: '1px solid var(--border-strong)', borderRadius: 10, padding: '8px 10px' }}>
        <Person name={sel.name} sub={`${sel.phone} · ${sel.email}`} size="sm" />
        <button className="btn xs" onClick={() => onChange('')}>Change</button>
      </div>
    </div>
  );
  if (adding) {
    const dupe = state.clients.find((c) => form.phone && c.phone.replace(/\D/g, '').endsWith(form.phone.replace(/\D/g, '').slice(-10)));
    return (
      <div className="field">
        <label>New client</label>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <input className="input" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          <input className="input" placeholder="WhatsApp number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input className="input" placeholder="Email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        {dupe && <div className="callout warn"><AlertTriangle size={16} />This number belongs to {dupe.name}. <button className="btn xs" onClick={() => { onChange(dupe.id); setAdding(false); }}>Use existing profile</button></div>}
        <div className="row">
          <button className="btn sm primary" disabled={!form.name.trim() || form.phone.replace(/\D/g, '').length < 10 || !!dupe} onClick={async () => {
            const res = await run('client.save', { fields: { name: form.name, phone: form.phone, email: form.email, source: 'Walk-in', marketing: { whatsapp: true, sms: false, email: !!form.email } } });
            if (res.abort) return toast(res.error, 'error');
            toast(`${res.client.name} added · intake form will be sent`);
            onChange(res.client.id); setAdding(false);
          }}>Save client</button>
          <button className="btn sm ghost" onClick={() => setAdding(false)}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div className="field" style={{ position: 'relative' }}>
      <label htmlFor={`cp-${label}`}>{label}</label>
      <div className="row">
        <div className="input-icon" style={{ flex: 1 }}>
          <Search size={15} />
          <input id={`cp-${label}`} className="input" placeholder="Search by name or phone…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </div>
        <button className="btn" onClick={() => { setAdding(true); setForm({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' }); }}><UserPlus size={16} />New</button>
      </div>
      {res.length > 0 && (
        <div className="card" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, marginTop: 4, boxShadow: 'var(--shadow-lg)' }}>
          {res.map((c) => (
            <div key={c.id} className="list-item clickable" onClick={() => { onChange(c.id); setQ(''); }}>
              <Person name={c.name} sub={c.phone} size="sm" />
              <div className="tag-row" style={{ marginLeft: 'auto' }}>{c.tags.slice(0, 2).map((t) => <Badge key={t}>{t}</Badge>)}</div>
            </div>
          ))}
        </div>
      )}
      {t && !res.length && <div className="hint">No client matches. Add them as new.</div>}
    </div>
  );
}

/* ======================================================================
   Booking detail drawer
   ====================================================================== */
export function BookingDrawer({ id, onClose }) {
  const { state, run, toast, now, role, user } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const b = state.bookings.find((x) => x.id === id);
  const { write, offer } = useWhatsApp();
  const [mode, setMode] = useState(null); // reschedule | cancel | complete
  if (!b) return null;
  const client = L.client[b.clientId];
  const svc = L.service[b.serviceId];
  const staff = L.staff[b.staffId];
  const room = L.room[b.roomId];
  const editable = can(role, 'bookings');
  const ownTherapist = role === 'therapist' && b.staffId === user.id;
  const group = b.groupId ? state.bookings.filter((x) => x.groupId === b.groupId && x.id !== b.id) : [];
  const health = access(role, 'health');
  const showHealth = health === 'full' || (health === 'own' && ownTherapist) || health === 'flags';

  const go = async (status, opts = {}) => {
    const out = await run('booking.status', { id: b.id, status, ...opts });
    if (out.abort) { toast(out.error, 'error'); return false; }
    toast(`${b.ref} → ${STATUS[status].label}`);
    if (out?.lowStock?.length) toast(`Low stock after deduction: ${out.lowStock.join(', ')}`, 'error');
    if (out?.waitlisted) offer(`Slot open again. ${out.waitlisted} is next on the waitlist.`, L.client[out.waitlistedId], hello(L.client[out.waitlistedId], `a time has opened for ${svc.name} on ${fmtDate(b.date)} at ${fmtTime(b.start)}. Would you like it?`));
    return true;
  };

  const actions = NEXT[b.status].filter((s) => {
    if (editable) return true;
    return ownTherapist && ['in_treatment', 'completed'].includes(s);
  });
  const late = b.date === now.today && ['booked', 'confirmed'].includes(b.status) ? now.mins - b.start : -1;

  return (
    <Drawer onClose={onClose}
      head={<>
        <div className="row"><span className="muted small strong">{b.ref}</span><StatusBadge status={b.status} />{b.groupId && <Badge tone="info">Couples</Badge>}</div>
        <div className="modal-title mt-8" style={{ marginTop: 6 }}>{svc.name}</div>
        <div className="muted small">{relDay(b.date, now.today)}, {fmtDate(b.date)} · {fmtTime(b.start)} – {fmtTime(b.start + b.duration)} · {fmtDuration(b.duration)}</div>
      </>}
      footer={(editable || ownTherapist) && mode == null && <>
        {editable && b.status === 'completed' && !b.checkedOut && <button className="btn primary" onClick={() => nav(`/front-desk?checkout=${b.id}`)}><CreditCard size={16} />Checkout</button>}
        {actions.includes('checked_in') && <button className="btn primary" onClick={() => go('checked_in')}><Check size={16} />Check in</button>}
        {actions.includes('in_treatment') && <button className="btn primary" onClick={() => go('in_treatment')}><Play size={16} />Start treatment</button>}
        {actions.includes('completed') && <button className="btn primary" onClick={() => setMode('complete')}><Check size={16} />Complete</button>}
        {actions.includes('booked') && <button className="btn" onClick={() => go('booked')}>Mark deposit paid</button>}
        {actions.includes('confirmed') && <button className="btn" onClick={() => go('confirmed')}>Confirm</button>}
      </>}>
      {late > 0 && (
        <div className={`callout ${late >= state.settings.noShowAfterMins ? 'critical' : 'warn'}`} style={{ marginBottom: 14 }}>
          <AlertTriangle size={16} />
          <div style={{ flex: 1 }}>Client is {late} min late.{late >= state.settings.noShowAfterMins && ' Policy allows marking a no-show; the deposit is forfeited.'}</div>
          {editable && <button className="btn xs" onClick={() => write(client, hello(client, `we’re expecting you for your ${svc.name} at ${fmtTime(b.start)}. Are you on your way?`), { bookingId: b.id })}><Send size={12} />Nudge</button>}
          {editable && late >= state.settings.noShowAfterMins && <button className="btn xs danger" onClick={() => go('no_show')}>No-show</button>}
        </div>
      )}

      <div className="card" style={{ padding: 14 }}>
        <div className="row between">
          <Person name={client.name} sub={client.phone} />
          {editable && <button className="btn xs" onClick={() => nav(`/clients?id=${client.id}`)}>Profile</button>}
        </div>
        <div className="mt-12"><ClientFlags client={client} service={svc} role={role} /></div>
        {showHealth && health !== 'flags' && (client.conditions.length > 0 || client.allergies.length > 0) && (
          <div className="small ink-2 mt-12"><b>Health:</b> {[...client.conditions, ...client.allergies.map((a) => `allergic to ${a}`)].join(' · ')}</div>
        )}
        {client.preferences?.pressure && <div className="small muted mt-8">Prefers {client.preferences.pressure.toLowerCase()} pressure · {client.preferences.music} · {client.preferences.temperature} room · {client.preferences.refreshment}</div>}
      </div>

      <dl className="kv mt-16">
        <dt>Therapist</dt><dd>{staff.name}</dd>
        <dt>Room</dt><dd>{room.name} · {room.label}</dd>
        {group.length > 0 && <><dt>With</dt><dd>{group.map((g) => `${L.client[g.clientId].name} (${L.staff[g.staffId].name.split(' ')[0]})`).join(', ')}</dd></>}
        <dt>Price</dt><dd className="num">{naira(b.price)}{b.addOns.length > 0 && <span className="muted"> · incl. {b.addOns.map((a) => L.addOn[a]?.name).join(', ')}</span>}</dd>
        <dt>Deposit</dt><dd>{b.deposit ? <>{naira(b.deposit)} {b.depositPaid ? <Badge tone="good">Paid</Badge> : <Badge tone="warn">Awaiting payment</Badge>}{b.depositOutcome && <Badge tone="outline">{b.depositOutcome}</Badge>}</> : <span className="muted">None required</span>}</dd>
        <dt>Source</dt><dd>{SOURCES[b.source]}</dd>
        <dt>Buffer</dt><dd>{b.buffer} min clean-up after</dd>
        {b.notes && <><dt>Notes</dt><dd>{b.notes}</dd></>}
        {b.treatmentNotes && <><dt>Treatment notes</dt><dd>{b.treatmentNotes}</dd></>}
        {b.recommended?.length > 0 && <><dt>Recommended</dt><dd>{b.recommended.map((p) => L.product[p]?.name).join(', ')}</dd></>}
        {b.cancelReason && <><dt>Cancel reason</dt><dd>{b.cancelReason}</dd></>}
      </dl>

      {editable && mode == null && !['completed', 'cancelled', 'no_show', 'in_treatment'].includes(b.status) && (
        <div className="row mt-16 wrap">
          <button className="btn sm" onClick={() => setMode('reschedule')}><CalendarClock size={15} />Reschedule / reassign</button>
          <button className="btn sm" onClick={() => write(client, hello(client, `a reminder of your ${svc.name} on ${fmtDate(b.date)} at ${fmtTime(b.start)}. See you soon!`), { bookingId: b.id })}><MessageCircle size={15} />Send reminder</button>
          {!client.intake && <button className="btn sm" onClick={() => write(client, hello(client, `before your ${svc.name}, please tell us about any health conditions, allergies or medicines you take, and whether you’re pregnant.`), { bookingId: b.id })}><ClipboardCheck size={15} />Ask health questions</button>}
          <button className="btn sm danger" onClick={() => setMode('cancel')}><X size={15} />Cancel</button>
        </div>
      )}

      {mode === 'reschedule' && <Reschedule b={b} onDone={() => setMode(null)} />}
      {mode === 'cancel' && <CancelBox b={b} onCancel={async (opts) => { if (await go('cancelled', opts)) setMode(null); }} onBack={() => setMode(null)} />}
      {mode === 'complete' && <CompleteBox b={b} onDone={async (opts) => { if (await go('completed', opts)) setMode(null); }} onBack={() => setMode(null)} />}

      <div className="section-title">Timeline</div>
      <div className="timeline">
        <div className="timeline-item"><span className="timeline-dot" /><div className="small"><b>Created</b> via {SOURCES[b.source]}<div className="muted xs">{new Date(b.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</div></div></div>
        {(state.messageLog || []).filter((m) => m.bookingId === b.id).reverse().map((m) => <div key={m.id} className="timeline-item"><span className="timeline-dot" /><div className="small"><b>WhatsApp opened</b> by {L.staff[m.by]?.name.split(' ')[0] ?? 'staff'}: “{m.text}”</div></div>)}
        {b.checkedInAt && <div className="timeline-item"><span className="timeline-dot" /><div className="small"><b>Checked in</b> at {new Date(b.checkedInAt).toLocaleTimeString('en-GB', { timeStyle: 'short' })}</div></div>}
        {b.completedAt && <div className="timeline-item"><span className="timeline-dot" /><div className="small"><b>Completed</b> · back-bar stock deducted · commission credited</div></div>}
        {b.checkedOut && <div className="timeline-item"><span className="timeline-dot" /><div className="small"><b>Checked out</b> · paid</div></div>}
      </div>
    </Drawer>
  );
}

function Reschedule({ b, onDone }) {
  const { offer } = useWhatsApp();
  const { state, run, toast, now } = useStore();
  const L = useLookups();
  const [date, setDate] = useState(b.date);
  const [staffId, setStaffId] = useState(b.staffId);
  const svc = L.service[b.serviceId];
  const slots = findSlots(state, { serviceId: b.serviceId, date, staffId, ignoreId: b.id, minStart: date === now.today ? now.mins : 0 });
  const qualified = state.staff.filter((s) => s.role === 'therapist' && s.skills.includes(svc.skill));
  const pick = async (slot) => {
    const res = await run('booking.reschedule', { id: b.id, patch: { date, start: slot.start, staffId: slot.staffId, roomId: b.staffId === slot.staffId && date === b.date && !clashes(state, { roomId: b.roomId, date, start: slot.start, duration: b.duration, buffer: b.buffer, ignoreId: b.id }).length ? b.roomId : slot.roomId } });
    if (res.abort) return toast(res.error, 'error');
    offer(`Moved to ${fmtDate(date)} ${fmtTime(slot.start)}`, L.client[b.clientId], hello(L.client[b.clientId], `your ${svc.name} has moved to ${fmtDate(date)} at ${fmtTime(slot.start)}. Please reply if that doesn’t suit you.`), { bookingId: b.id });
    onDone();
  };
  return (
    <div className="card mt-16" style={{ padding: 14, background: 'var(--surface-2)' }}>
      <div className="row between"><b>Reschedule or reassign</b><button className="btn xs ghost" onClick={onDone}>Close</button></div>
      <div className="form-grid mt-12">
        <div className="field"><label>Date</label><input type="date" className="input sm" value={date} min={now.today} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label>Therapist</label><select className="select sm" value={staffId} onChange={(e) => setStaffId(e.target.value)}>{qualified.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      </div>
      <div className="slots mt-12">{slots.map((s) => <button key={s.start} className={`slot-btn ${date === b.date && s.start === b.start ? 'on' : ''}`} onClick={() => pick(s)}>{fmtTime(s.start).replace(' ', '')}</button>)}</div>
      {!slots.length && <div className="hint mt-8">No free times for this therapist on this day.</div>}
      <div className="hint mt-8">Tip: you can also drag the booking on the calendar.</div>
    </div>
  );
}

function CancelBox({ b, onCancel, onBack }) {
  const { state } = useStore();
  const [reason, setReason] = useState('Client request');
  const [choice, setChoice] = useState('credit');
  const hours = (new Date(`${b.date}T00:00:00`).getTime() + b.start * 60000 - nowTs()) / 3600000;
  const free = hours > state.settings.freeCancelHours;
  return (
    <div className="card mt-16" style={{ padding: 14, background: 'var(--surface-2)' }}>
      <b>Cancel booking</b>
      {b.depositPaid > 0 ? (free
        ? <div className="callout info mt-8">More than {state.settings.freeCancelHours} h before start: the {naira(b.depositPaid)} deposit can be kept as credit or refunded.</div>
        : <div className="callout warn mt-8"><AlertTriangle size={16} />Less than {state.settings.freeCancelHours} h before start: the {naira(b.depositPaid)} deposit is forfeited per policy. Tell the client before confirming.</div>)
        : <div className="hint mt-8">No deposit was paid.</div>}
      <div className="form-grid mt-12">
        <div className="field"><label>Reason</label><select className="select sm" value={reason} onChange={(e) => setReason(e.target.value)}>{['Client request', 'Client unwell', 'Therapist unavailable', 'Duplicate booking', 'Facility issue'].map((r) => <option key={r}>{r}</option>)}</select></div>
        {b.depositPaid > 0 && free && <div className="field"><label>Deposit</label><select className="select sm" value={choice} onChange={(e) => setChoice(e.target.value)}><option value="credit">Keep as credit</option><option value="refunded">Refund</option></select></div>}
      </div>
      <div className="row mt-12"><button className="btn sm danger solid" onClick={() => onCancel({ reason, refundChoice: choice })}>Cancel booking</button><button className="btn sm ghost" onClick={onBack}>Keep booking</button></div>
      <div className="hint mt-8">The slot opens again. If someone is waiting for it, you’ll be able to message them.</div>
    </div>
  );
}

function CompleteBox({ b, onDone, onBack }) {
  const { state } = useStore();
  const L = useLookups();
  const svc = L.service[b.serviceId];
  const [notes, setNotes] = useState(b.treatmentNotes);
  const [rec, setRec] = useState(b.recommended || []);
  const retail = state.products.filter((p) => p.type === 'retail');
  return (
    <div className="card mt-16" style={{ padding: 14, background: 'var(--surface-2)' }}>
      <b>Complete treatment</b>
      <div className="field mt-12"><label>Treatment notes</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Areas worked, pressure, skin observations, advice given…" /></div>
      <div className="field mt-12"><label>Recommend products (shown at checkout)</label>
        <div className="quick">{retail.map((p) => <button key={p.id} className={`chip ${rec.includes(p.id) ? 'on' : ''}`} onClick={() => setRec((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))}>{p.name}</button>)}</div>
      </div>
      {svc.recipe.length > 0 && <div className="hint mt-12">Will deduct: {svc.recipe.map((r) => `${r.qty} ${L.product[r.productId]?.unit} ${L.product[r.productId]?.name}`).join(' · ')}</div>}
      <div className="row mt-12"><button className="btn sm primary" onClick={() => onDone({ notes, recommended: rec })}><Check size={15} />Mark completed</button><button className="btn sm ghost" onClick={onBack}>Back</button></div>
    </div>
  );
}
