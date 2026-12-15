'use client';
import { useMemo, useState } from 'react';
import { useSearchParams } from '../lib/router';
import { CalendarPlus, Download, HeartPulse, MessageCircle, Pencil, Search, ShieldCheck, Star, UserPlus } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Avatar, Badge, Drawer, Empty, Locked, Modal, Person, StatusBadge, Tabs } from '../components/ui';
import { ClientFlags, NewBookingModal, daysToBirthday } from '../components/booking';
import { addDays, diffDays, fmtDate, fmtTime, naira, relDay, sum } from '../lib/format';
import { access, can } from '../lib/permissions';
import { METHODS } from './FrontDesk';

export function clientStats(state, id) {
  const visits = state.bookings.filter((b) => b.clientId === id && b.status === 'completed');
  const sales = state.sales.filter((s) => s.clientId === id);
  const spent = sum(sales, (s) => s.total - (s.refunded || 0));
  const dates = [...new Set(visits.map((b) => b.date))].sort();
  const upcoming = state.bookings.filter((b) => b.clientId === id && b.date >= state.seededFor && ['booked', 'confirmed', 'pending'].includes(b.status));
  return { visits: dates.length, spent, avg: dates.length ? spent / dates.length : 0, last: dates[dates.length - 1] ?? null, upcoming, sales, bookings: state.bookings.filter((b) => b.clientId === id) };
}

const SEGMENTS = ['All', 'VIP', 'Member', 'Lapsed', 'Birthday this month', 'High spender', 'No-show risk', 'New', 'Corporate'];

export default function Clients() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [seg, setSeg] = useState('All');
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState('spent');
  const openId = params.get('id');
  const acc = access(role, 'clients');

  const rows = useMemo(() => {
    let list = state.clients;
    if (acc === 'own') {
      const mine = new Set(state.bookings.filter((b) => b.staffId === user.id).map((b) => b.clientId));
      list = list.filter((c) => mine.has(c.id));
    }
    return list.map((c) => ({ c, s: clientStats(state, c.id) }));
  }, [state, acc, user.id]);

  if (acc === 'none') return <Locked what="client profiles" />;

  const t = q.trim().toLowerCase();
  const filtered = rows.filter(({ c, s }) => {
    if (t && !(`${c.name} ${c.email}`.toLowerCase().includes(t) || c.phone.replace(/\s/g, '').includes(t.replace(/\s/g, '')))) return false;
    switch (seg) {
      case 'All': return true;
      case 'Lapsed': return s.last && diffDays(now.today, s.last) > 90 || (!s.last && diffDays(now.today, c.createdAt) > 90);
      case 'Birthday this month': return c.birthday?.slice(0, 2) === now.today.slice(5, 7);
      case 'New': return diffDays(now.today, c.createdAt) <= 30;
      default: return c.tags.includes(seg);
    }
  }).sort((a, b) => (sort === 'name' ? a.c.name.localeCompare(b.c.name) : sort === 'last' ? (b.s.last ?? '').localeCompare(a.s.last ?? '') : b.s[sort] - a.s[sort]));

  const exportCsv = () => {
    const head = ['Name', 'Phone', 'Email', 'Tags', 'Visits', 'Last visit', 'Total spent', 'Loyalty points', 'WhatsApp opt-in'];
    const lines = filtered.map(({ c, s }) => [c.name, c.phone, c.email, c.tags.join('; '), s.visits, s.last ?? '', s.spent, c.loyaltyPoints, c.marketing?.whatsapp ? 'yes' : 'no']);
    const csv = [head, ...lines].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `clients-${seg.toLowerCase().replace(/\s/g, '-')}-${now.today}.csv`;
    a.click();
  };

  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Clients</h1><p className="page-sub">{acc === 'own' ? 'Clients you have treated' : `${state.clients.length} profiles · one record shared with the website`}</p></div>
        <div className="page-actions">
          {can(role, 'finance') && <button className="btn" onClick={exportCsv}><Download size={16} />Export</button>}
          {acc === 'full' && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} />Add client</button>}
        </div>
      </div>
      <div className="card">
        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className="row wrap" style={{ gap: 12 }}>
            <div className="input-icon" style={{ width: 300 }}><Search size={15} /><input className="input" placeholder="Name, phone or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="quick">{SEGMENTS.map((sg) => <button key={sg} className={`chip ${seg === sg ? 'on' : ''}`} onClick={() => setSeg(sg)}>{sg}</button>)}</div>
            <select className="select sm" style={{ width: 170, marginLeft: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="spent">Sort: total spent</option><option value="visits">Sort: visits</option><option value="last">Sort: last visit</option><option value="name">Sort: name</option>
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Client</th><th>Tags</th><th className="r">Visits</th><th>Last visit</th><th className="r">Avg spend</th><th className="r">Total spent</th><th className="r">Points</th></tr></thead>
            <tbody>
              {filtered.map(({ c, s }) => (
                <tr key={c.id} className="clickable" onClick={() => setParams({ id: c.id })}>
                  <td><Person name={c.name} sub={c.phone} size="sm" /></td>
                  <td><div className="tag-row">{c.tags.map((tg) => <Badge key={tg} tone={tg === 'VIP' ? 'sand' : tg === 'No-show risk' ? 'serious' : tg === 'Member' ? 'brand' : ''}>{tg}</Badge>)}
                    {(c.allergies.length > 0 || c.conditions.length > 0) && access(role, 'health') !== 'none' && <Badge tone="critical" title="Health alert"><HeartPulse size={11} /></Badge>}</div></td>
                  <td className="r num">{s.visits}</td>
                  <td className="muted">{s.last ? relDay(s.last, now.today) : '—'}</td>
                  <td className="r num">{naira(s.avg)}</td>
                  <td className="r num strong">{naira(s.spent)}</td>
                  <td className="r num">{c.loyaltyPoints}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <Empty title="No clients match" />}
        </div>
      </div>
      {openId && <ClientDrawer id={openId} onClose={() => setParams({})} />}
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setParams({ id }); }} />}
    </>
  );
}

export function ClientDrawer({ id, onClose }) {
  const { state, role, user, now, toast } = useStore();
  const L = useLookups();
  const [tab, setTab] = useState('overview');
  const [edit, setEdit] = useState(false);
  const [book, setBook] = useState(false);
  const c = L.client[id];
  if (!c) return null;
  const s = clientStats(state, id);
  const health = access(role, 'health');
  const ownTherapist = role === 'therapist' && s.bookings.some((b) => b.staffId === user.id);
  const seeHealth = health === 'full' || (health === 'own' && ownTherapist);
  const credits = state.credits.filter((x) => x.clientId === id);
  const msgs = [
    ...(state.messageLog || []).filter((m) => m.clientId === id),
    ...state.conversations.filter((cv) => cv.clientId === id).flatMap((cv) => cv.messages.map((m) => ({ ...m, channel: 'whatsapp' }))),
  ].sort((a, b) => b.ts - a.ts);
  const bday = c.birthday ? daysToBirthday(c.birthday, now.today) : null;

  return (
    <Drawer onClose={onClose}
      head={<div className="row" style={{ gap: 14 }}><Avatar name={c.name} size="lg" /><div style={{ minWidth: 0 }}><div className="modal-title">{c.name}</div><div className="small muted">{c.phone} · {c.email || 'no email'}</div><div className="mt-8" style={{ marginTop: 6 }}><ClientFlags client={c} role={role} /></div></div></div>}
      footer={can(role, 'bookings') && <>
        <button className="btn" onClick={() => toast(`WhatsApp chat opened for ${c.name.split(' ')[0]}`)}><MessageCircle size={16} />Message</button>
        <button className="btn primary" onClick={() => setBook(true)}><CalendarPlus size={16} />Book</button>
      </>}>
      <div className="grid g-3" style={{ gap: 10 }}>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Visits</div><div className="strong num" style={{ fontSize: 18 }}>{s.visits}</div></div>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Total spent</div><div className="strong num" style={{ fontSize: 18 }}>{naira(s.spent, { compact: true })}</div></div>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Loyalty</div><div className="strong num" style={{ fontSize: 18 }}>{c.loyaltyPoints} pts</div></div>
      </div>
      <div className="mt-16" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'visits', label: 'Visits', count: s.bookings.length }, { id: 'purchases', label: 'Purchases', count: s.sales.length }, { id: 'messages', label: 'Messages' }]} />
      {tab === 'overview' && <>
        {s.upcoming.length > 0 && <div className="callout info"><CalendarPlus size={16} />Next: {L.service[s.upcoming[0].serviceId].name} · {relDay(s.upcoming[0].date, now.today)} {fmtTime(s.upcoming[0].start)} with {L.staff[s.upcoming[0].staffId].name.split(' ')[0]}</div>}
        <div className="row between"><div className="section-title">Profile</div>{access(role, 'clients') === 'full' && <button className="btn xs" onClick={() => setEdit(true)}><Pencil size={12} />Edit</button>}</div>
        <dl className="kv">
          <dt>Birthday</dt><dd>{c.birthday ? `${fmtDate(`2000-${c.birthday}`, { day: 'numeric', month: 'long' })}${bday <= 30 ? ` · in ${bday} days` : ''}` : '—'}</dd>
          <dt>Client since</dt><dd>{fmtDate(c.createdAt, { month: 'long', year: 'numeric' })} · via {c.source}</dd>
          <dt>Last visit</dt><dd>{s.last ? relDay(s.last, now.today) : 'Never'}</dd>
          <dt>Avg spend</dt><dd className="num">{naira(s.avg)}</dd>
          <dt>No-shows</dt><dd>{c.noShows}{c.noShows >= state.settings.noShowsForPrepay ? ' · full prepayment required' : ''}</dd>
          <dt>Marketing</dt><dd>{['whatsapp', 'sms', 'email'].filter((k) => c.marketing?.[k]).map((k) => k.toUpperCase()).join(' · ') || 'Opted out'}</dd>
        </dl>
        <div className="section-title">Preferences</div>
        <dl className="kv">
          <dt>Therapist</dt><dd>{c.preferences?.therapistId ? L.staff[c.preferences.therapistId]?.name : 'No preference'}{c.preferences?.therapistGender && c.preferences.therapistGender !== 'Any' ? ` · ${c.preferences.therapistGender} only` : ''}</dd>
          <dt>Pressure</dt><dd>{c.preferences?.pressure ?? '—'}</dd>
          <dt>Ambience</dt><dd>{[c.preferences?.music, c.preferences?.temperature && `${c.preferences.temperature} room`].filter(Boolean).join(' · ') || '—'}</dd>
          <dt>Refreshment</dt><dd>{c.preferences?.refreshment ?? '—'}</dd>
          {c.notes && <><dt>Notes</dt><dd>{c.notes}</dd></>}
        </dl>
        <div className="section-title"><ShieldCheck size={12} style={{ verticalAlign: -2 }} /> Health & intake {!seeHealth && '(restricted)'}</div>
        {seeHealth ? (
          <dl className="kv">
            <dt>Conditions</dt><dd>{c.conditions.join(', ') || 'None reported'}</dd>
            <dt>Allergies</dt><dd>{c.allergies.join(', ') || 'None reported'}</dd>
            <dt>Intake form</dt><dd>{c.intake ? <>Signed {fmtDate(c.intake.signedAt)} · {c.intake.expiresAt < now.today ? <Badge tone="warn">Expired</Badge> : `valid until ${fmtDate(c.intake.expiresAt)}`}</> : <Badge tone="warn">Not completed</Badge>}</dd>
          </dl>
        ) : <p className="small muted">{health === 'flags' ? 'Front desk sees alert flags only. Full health details are visible to the treating therapist and managers.' : 'Visible only to the treating therapist and managers.'}</p>}
        {credits.length > 0 && <>
          <div className="section-title">Memberships & packages</div>
          {credits.map((cr) => (
            <div key={cr.id} className="row between small" style={{ padding: '6px 0' }}>
              <span><b>{L.plan[cr.planId].name}</b> · {cr.creditsLeft} credit{cr.creditsLeft === 1 ? '' : 's'} left</span>
              <Badge tone={cr.status === 'active' ? 'good' : cr.status === 'paused' ? 'info' : 'critical'}>{cr.status.replace('_', ' ')}</Badge>
            </div>
          ))}
        </>}
      </>}
      {tab === 'visits' && (
        <div className="list">
          {[...s.bookings].sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start) || b.start - a.start).map((b) => (
            <div key={b.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0, alignItems: 'flex-start' }}>
              <div style={{ width: 86 }} className="small"><div className="strong">{fmtDate(b.date, { day: 'numeric', month: 'short' })}</div><div className="xs muted">{fmtTime(b.start)}</div></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="small strong">{L.service[b.serviceId].name}</div>
                <div className="xs muted">{L.staff[b.staffId].name} · {naira(b.price)}</div>
                {b.treatmentNotes && (seeHealth || role !== 'frontdesk') && <div className="xs ink-2 mt-8" style={{ marginTop: 4 }}>“{b.treatmentNotes}”</div>}
              </div>
              <StatusBadge status={b.status} />
            </div>
          ))}
        </div>
      )}
      {tab === 'purchases' && (
        <div className="list">
          {[...s.sales].sort((a, b) => b.ts - a.ts).map((sa) => (
            <div key={sa.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{sa.receipt} · {fmtDate(sa.date)}</div><div className="xs muted truncate">{sa.items.map((i) => i.name).join(', ')} · {[...new Set(sa.payments.map((p) => METHODS[p.method]))].join(' + ')}</div></div>
              <span className="num strong small">{naira(sa.total)}</span>
            </div>
          ))}
          {!s.sales.length && <Empty title="No purchases yet" />}
        </div>
      )}
      {tab === 'messages' && (
        <div className="list">
          {msgs.map((m, i) => (
            <div key={i} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
              <Badge tone={m.dir === 'in' ? 'info' : m.dir === 'system' ? 'sand' : 'brand'}>{m.dir === 'in' ? 'Received' : m.dir === 'system' ? 'System' : 'Sent'}</Badge>
              <div style={{ flex: 1, minWidth: 0 }} className="small">{m.text}</div>
              <span className="xs muted nowrap">{new Date(m.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          ))}
          {!msgs.length && <Empty icon={MessageCircle} title="No messages logged" />}
        </div>
      )}
      {edit && <ClientForm client={c} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {book && <NewBookingModal initial={{ clientId: c.id }} onClose={() => setBook(false)} />}
    </Drawer>
  );
}

export function ClientForm({ client, onClose, onSaved }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState(() => ({
    name: client?.name ?? '', phone: client?.phone ?? '', email: client?.email ?? '', birthday: client?.birthday ?? '', gender: client?.gender ?? '',
    allergies: client?.allergies.join(', ') ?? '', conditions: client?.conditions.join(', ') ?? '', notes: client?.notes ?? '', vip: client?.tags.includes('VIP') ?? false,
    pressure: client?.preferences?.pressure ?? 'Medium', therapistId: client?.preferences?.therapistId ?? '',
    whatsapp: client?.marketing?.whatsapp ?? true, sms: client?.marketing?.sms ?? false, email_ok: client?.marketing?.email ?? false,
  }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const digits = f.phone.replace(/\D/g, '').slice(-10);
  const dupe = state.clients.find((c) => c.id !== client?.id && ((digits.length === 10 && c.phone.replace(/\D/g, '').endsWith(digits)) || (f.email && c.email === f.email)));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run('client.save', { id: client?.id, fields: {
      name: f.name, phone: f.phone, email: f.email, birthday: f.birthday, gender: f.gender, notes: f.notes, allergies: f.allergies, conditions: f.conditions,
      preferences: { pressure: f.pressure, therapistId: f.therapistId || null }, marketing: { whatsapp: f.whatsapp, sms: f.sms, email: f.email_ok }, vip: f.vip,
    } });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(client ? 'Client updated' : 'Client added');
    onSaved(r.client.id);
  };
  return (
    <Modal title={client ? `Edit ${client.name}` : 'Add client'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim() || digits.length < 10 || !!dupe} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <div className="field"><label>Full name</label><input className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label>WhatsApp number</label><input className="input" value={f.phone} onChange={set('phone')} placeholder="+234…" /></div>
        <div className="field"><label>Email</label><input className="input" value={f.email} onChange={set('email')} /></div>
        <div className="field"><label>Birthday (MM-DD)</label><input className="input" value={f.birthday} onChange={set('birthday')} placeholder="06-21" /></div>
        <div className="field"><label>Preferred therapist</label><select className="select" value={f.therapistId} onChange={set('therapistId')}><option value="">No preference</option>{state.staff.filter((s) => s.role === 'therapist').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="field"><label>Pressure</label><select className="select" value={f.pressure} onChange={set('pressure')}>{['Light', 'Medium', 'Firm'].map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field"><label>Allergies (comma-separated)</label><input className="input" value={f.allergies} onChange={set('allergies')} /></div>
        <div className="field"><label>Medical conditions</label><input className="input" value={f.conditions} onChange={set('conditions')} placeholder="e.g. high blood pressure, pregnancy" /></div>
        <div className="field full"><label>Notes</label><input className="input" value={f.notes} onChange={set('notes')} /></div>
        <div className="full row wrap" style={{ gap: 18 }}>
          <label className="check"><input type="checkbox" checked={f.vip} onChange={set('vip')} /><Star size={14} />VIP</label>
          <span className="muted small">Marketing consent:</span>
          <label className="check"><input type="checkbox" checked={f.whatsapp} onChange={set('whatsapp')} />WhatsApp</label>
          <label className="check"><input type="checkbox" checked={f.sms} onChange={set('sms')} />SMS</label>
          <label className="check"><input type="checkbox" checked={f.email_ok} onChange={set('email_ok')} />Email</label>
        </div>
      </div>
      {dupe && <div className="callout warn mt-12">Possible duplicate: {dupe.name} ({dupe.phone}) has the same phone or email.</div>}
      <p className="hint mt-12">Health data is stored as sensitive data under the NDPA 2023 and shown only to the treating therapist and managers.</p>
    </Modal>
  );
}
