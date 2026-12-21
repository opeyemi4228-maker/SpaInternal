'use client';
import { useMemo, useState } from 'react';
import CrmHero from '../components/CrmHero';
import { Link, useNewParam, useSearchParams } from '../lib/router';
import { CalendarPlus, Coins, Download, HeartPulse, MessageCircle, Pencil, Repeat, Search, ShieldCheck, Smile, Star, Stethoscope, UserPlus } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Avatar, Badge, Drawer, Empty, Locked, Modal, Person, StatusBadge, Tabs } from '../components/ui';
import { ClientFlags, ClientPicker, NewBookingModal, daysToBirthday } from '../components/booking';
import { ClinicalHistory } from '../components/clinical';
import { useClientIndex } from '../lib/useCrm';
import { SEGMENTS as RHYTHM, TIERS, BONUS_LABEL } from '../lib/crm';
import { addDays, diffDays, fmtDate, fmtTime, naira, relDay, sum } from '../lib/format';
import { access, can } from '../lib/permissions';
import { useWhatsApp } from '../lib/whatsapp';
import { activeOwner, sellers } from '../lib/sales';
import { METHODS } from './FrontDesk';

export function clientStats(state, id) {
  const visits = state.bookings.filter((b) => b.clientId === id && b.status === 'completed');
  const sales = state.sales.filter((s) => s.clientId === id);
  const spent = sum(sales, (s) => s.total - (s.refunded || 0));
  const dates = [...new Set(visits.map((b) => b.date))].sort();
  const upcoming = state.bookings.filter((b) => b.clientId === id && b.date >= state.seededFor && ['booked', 'confirmed', 'pending'].includes(b.status));
  return { visits: dates.length, spent, avg: dates.length ? spent / dates.length : 0, last: dates[dates.length - 1] ?? null, upcoming, sales, bookings: state.bookings.filter((b) => b.clientId === id) };
}

const SEGMENTS = ['All', 'Regular', 'New', 'Due', 'At risk', 'Gold & Platinum', 'VIP', 'Member', 'Birthday this month', 'High spender', 'No-show risk', 'Corporate'];
const RHYTHM_KEY = { Regular: 'regular', New: 'new', Due: 'due', 'At risk': 'at_risk' };

export function RhythmBadge({ r }) {
  if (!r) return null;
  const info = RHYTHM[r.segment];
  return <Badge tone={r.upcoming && r.segment !== 'regular' && r.segment !== 'new' ? 'info' : info.tone} title={info.hint}>{r.upcoming && ['due', 'at_risk'].includes(r.segment) ? 'Booked' : info.label}</Badge>;
}
export function TierBadge({ tier }) {
  if (!tier) return null;
  return <Badge tone={TIERS[tier].tone}>{TIERS[tier].label}</Badge>;
}

export default function Clients() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [seg, setSeg] = useState('All');
  const [adding, setAdding] = useState(false);
  useNewParam(() => { if (access(role, 'clients') === 'full') setAdding(true); });
  const [sort, setSort] = useState('spent');
  const [adv, setAdv] = useState('');
  const L = useLookups();
  const openId = params.get('id');
  const acc = access(role, 'clients');
  const idx = useClientIndex();

  const rows = useMemo(() => {
    let list = state.clients;
    if (role === 'sales') list = list.filter((c) => c.ownerId === user.id);
    else if (acc === 'own') {
      const mine = new Set(state.bookings.filter((b) => b.staffId === user.id).map((b) => b.clientId));
      list = list.filter((c) => mine.has(c.id));
    }
    return list.map((c) => ({ c, s: clientStats(state, c.id) }));
  }, [state, acc, role, user.id]);

  if (acc === 'none') return <Locked what="client profiles" />;

  const t = q.trim().toLowerCase();
  const filtered = rows.filter(({ c, s }) => {
    if (adv && (activeOwner(state, c)?.id ?? 'none') !== adv) return false;
    if (t && !(`${c.name} ${c.email}`.toLowerCase().includes(t) || c.phone.replace(/\s/g, '').includes(t.replace(/\s/g, '')))) return false;
    const r = idx.get(c.id);
    if (RHYTHM_KEY[seg]) return r?.segment === RHYTHM_KEY[seg] && (!['due', 'at_risk'].includes(RHYTHM_KEY[seg]) || !r.upcoming);
    switch (seg) {
      case 'All': return true;
      case 'Gold & Platinum': return r && r.tier !== 'silver';
      case 'Birthday this month': return c.birthday?.slice(0, 2) === now.today.slice(5, 7);
      default: return c.tags.includes(seg);
    }
  }).sort((a, b) => (sort === 'name' ? a.c.name.localeCompare(b.c.name) : sort === 'last' ? (b.s.last ?? '').localeCompare(a.s.last ?? '') : b.s[sort] - a.s[sort]));

  const exportCsv = () => {
    const head = ['Name', 'Phone', 'Email', 'Tags', 'Group', 'Usual gap (days)', 'Next visit due', 'Tier', 'Visits', 'Last visit', 'Total spent', 'Loyalty points', 'SMS opt-in', 'Email opt-in', 'Advisor'];
    const lines = filtered.map(({ c, s }) => { const r = idx.get(c.id); return [c.name, c.phone, c.email, c.tags.join('; '), r ? RHYTHM[r.segment].label : '', r?.interval ?? '', r?.nextDue ?? '', r ? TIERS[r.tier].label : '', s.visits, s.last ?? '', s.spent, c.loyaltyPoints, c.marketing?.sms ? 'yes' : 'no', c.marketing?.email ? 'yes' : 'no', activeOwner(state, c)?.name ?? '']; });
    const csv = [head, ...lines].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `clients-${seg.toLowerCase().replace(/\s/g, '-')}-${now.today}.csv`;
    a.click(); window.dispatchEvent(new CustomEvent('esb:file', { detail: a.download }));
  };

  return (
    <>
      <CrmHero current="/clients" title={acc === 'own' ? 'Your clients' : 'Clients & loyalty'} text={role === 'sales' ? 'The clients you look after. Sales to them count towards your commission.' : acc === 'own' ? 'Clients you have treated, with their history and preferences.' : `${state.clients.length} profiles, one record across every branch. Visit rhythm, loyalty tier and points for each client.`}
        actions={<>{can(role, 'finance') && <button className="btn" onClick={exportCsv}><Download size={16} />Export</button>}
          {(acc === 'full' || role === 'sales') && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} />Add client</button>}</>} />
      <div className="card">
        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className="row wrap" style={{ gap: 12 }}>
            <div className="input-icon" style={{ width: 300 }}><Search size={15} /><input className="input" placeholder="Name, phone or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="quick">{SEGMENTS.map((sg) => <button key={sg} className={`chip ${seg === sg ? 'on' : ''}`} onClick={() => setSeg(sg)}>{sg}</button>)}</div>
            {acc === 'full' && <select className="select sm" style={{ width: 170, marginLeft: 'auto' }} value={adv} onChange={(e) => setAdv(e.target.value)} aria-label="Advisor"><option value="">Every advisor</option>{sellers(state).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">No advisor yet</option></select>}
            <select className="select sm" style={{ width: 170, marginLeft: acc === 'full' ? 0 : 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="spent">Sort: total spent</option><option value="visits">Sort: visits</option><option value="last">Sort: last visit</option><option value="name">Sort: name</option>
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Client</th>{acc === 'full' && <th>Advisor</th>}<th>Tags</th><th>Rhythm</th><th className="r">Visits</th><th>Last visit</th><th className="r">Total spent</th><th className="r">Points</th></tr></thead>
            <tbody>
              {filtered.map(({ c, s }) => (
                <tr key={c.id} className="clickable" onClick={() => setParams({ id: c.id })}>
                  <td><Person name={c.name} sub={c.phone} size="sm" /></td>
                  {acc === 'full' && <td className="small nowrap">{activeOwner(state, c) ? L.staff[c.ownerId].name : <Badge tone="warn">None yet</Badge>}</td>}
                  <td><div className="tag-row">{c.tags.map((tg) => <Badge key={tg} tone={tg === 'VIP' ? 'sand' : tg === 'No-show risk' ? 'serious' : tg === 'Member' ? 'brand' : ''}>{tg}</Badge>)}
                    {(c.allergies.length > 0 || c.conditions.length > 0) && access(role, 'health') !== 'none' && <Badge tone="critical" title="Health alert"><HeartPulse size={11} /></Badge>}</div></td>
                  <td className="nowrap"><RhythmBadge r={idx.get(c.id)} /> <span className="xs muted">{idx.get(c.id)?.visits > 1 ? `every ${idx.get(c.id).interval}d` : ''}</span></td>
                  <td className="r num">{s.visits}</td>
                  <td className="muted">{s.last ? relDay(s.last, now.today) : '—'}</td>
                  <td className="r num strong">{naira(s.spent)}</td>
                  <td className="r num nowrap">{idx.get(c.id)?.tier !== 'silver' && <TierBadge tier={idx.get(c.id)?.tier} />} {c.loyaltyPoints}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <Empty title="No clients match" />}
        </div>
      </div>
      {openId && <ClientDrawer key={openId} id={openId} startTab={params.get('tab')} onClose={() => setParams({})} />}
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setParams({ id }); }} />}
    </>
  );
}

export function ClientDrawer({ id, startTab, onClose }) {
  const { state, role, user, now, toast } = useStore();
  const L = useLookups();
  const [tab, setTab] = useState(startTab === 'clinical' && can(role, 'progress') ? 'clinical' : 'overview');
  const [edit, setEdit] = useState(false);
  const [book, setBook] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const { write } = useWhatsApp();
  const idx = useClientIndex();
  const c = L.client[id];
  if (!c) return null;
  const s = clientStats(state, id);
  const r = idx.get(id);
  const ledger = (state.loyaltyLog || []).filter((x) => x.clientId === id);
  const referrals = state.clients.filter((x) => x.referredBy === id);
  const showClinical = can(role, 'health') && (seeHealthFor(role, user, s) || (state.consents || []).some((x) => x.clientId === id));
  const dentalFile = (state.dentalFiles || []).find((x) => x.clientId === id);
  const health = access(role, 'health');
  const ownTherapist = role === 'therapist' && s.bookings.some((b) => b.staffId === user.id);
  const seeHealth = health === 'full' || (health === 'own' && ownTherapist);
  const credits = state.credits.filter((x) => x.clientId === id);
  const msgs = [
    ...(state.messageLog || []).filter((m) => m.clientId === id),
    ...state.conversations.filter((cv) => cv.clientId === id).flatMap((cv) => cv.messages.map((m) => ({ ...m, channel: 'whatsapp', opened: true }))),
  ].sort((a, b) => b.ts - a.ts);
  const bday = c.birthday ? daysToBirthday(c.birthday, now.today) : null;

  return (
    <Drawer onClose={onClose}
      head={<div className="row" style={{ gap: 14 }}><Avatar name={c.name} size="lg" /><div style={{ minWidth: 0 }}><div className="modal-title">{c.name}</div><div className="small muted">{c.phone} · {c.email || 'no email'}</div><div className="mt-8" style={{ marginTop: 6 }}><ClientFlags client={c} role={role} /></div></div></div>}
      footer={can(role, 'bookings') && <>
        <button className="btn" onClick={() => write(c)}><MessageCircle size={16} />Message</button>
        <button className="btn primary" onClick={() => setBook(true)}><CalendarPlus size={16} />Book</button>
      </>}>
      <div className="grid g-3" style={{ gap: 10 }}>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Visits</div><div className="strong num" style={{ fontSize: 18 }}>{s.visits}</div></div>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Total spent</div><div className="strong num" style={{ fontSize: 18 }}>{naira(s.spent, { compact: true })}</div></div>
        <div className="card" style={{ padding: 12 }}><div className="xs muted">Loyalty {r && <TierBadge tier={r.tier} />}</div><div className="strong num" style={{ fontSize: 18 }}>{c.loyaltyPoints} pts</div></div>
      </div>
      <div className="mt-16" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'visits', label: 'Visits', count: s.bookings.length }, { id: 'purchases', label: 'Purchases', count: s.sales.length }, { id: 'loyalty', label: 'Loyalty' }, ...(showClinical ? [{ id: 'clinical', label: 'Treatments' }] : []), ...(dentalFile ? [{ id: 'dental', label: 'Dental' }] : []), { id: 'messages', label: 'Messages' }]} />
      {tab === 'overview' && <>
        {s.upcoming.length > 0 && <div className="callout info"><CalendarPlus size={16} />Next: {L.service[s.upcoming[0].serviceId].name} · {relDay(s.upcoming[0].date, now.today)} {fmtTime(s.upcoming[0].start)} with {L.staff[s.upcoming[0].staffId].name.split(' ')[0]}</div>}
        {r && <>
          <div className="section-title"><Repeat size={12} style={{ verticalAlign: -2 }} /> Visit rhythm</div>
          <dl className="kv">
            <dt>Group</dt><dd><RhythmBadge r={r} /> <span className="small muted">{RHYTHM[r.segment].hint}</span></dd>
            <dt>Usual gap</dt><dd>{r.learned ? `Every ${r.interval} days · learned from ${r.visits} visits` : `${r.interval} days assumed until the second visit`}</dd>
            <dt>Next visit due</dt><dd>{r.upcoming ? <>Booked for {relDay(r.upcoming, now.today)}</> : r.nextDue ? <>{fmtDate(r.nextDue)}{r.nextDue < now.today ? ` · ${diffDays(now.today, r.nextDue)} days ago` : ''}</> : 'After the first visit'}</dd>
            {r.last && !r.upcoming && r.segment !== 'at_risk' && <><dt>At risk from</dt><dd>{fmtDate(r.atRiskOn)} if they don’t come back</dd></>}
          </dl>
          <div className="row between"><div className="section-title"><Coins size={12} style={{ verticalAlign: -2 }} /> Loyalty</div>{can(role, 'approve') && <button className="btn xs" onClick={() => setAdjust(true)}>Adjust points</button>}</div>
          <dl className="kv">
            <dt>Tier</dt><dd><TierBadge tier={r.tier} /> <span className="small muted">{TIERS[r.tier].mult > 1 ? `earns ×${TIERS[r.tier].mult} points · ` : ''}{naira(r.spend12)} spent in 12 months{r.nextTier ? ` · ${naira(r.toNext)} more for ${TIERS[r.nextTier].label}` : ''}</span></dd>
            <dt>Points</dt><dd>{c.loyaltyPoints} pts · worth {naira(c.loyaltyPoints * state.settings.pointValue)} at the desk</dd>
            <dt>Referred by</dt><dd>{c.referredBy ? <Link className="dx-link" to={`/clients?id=${c.referredBy}`}>{L.client[c.referredBy]?.name ?? 'a client'}</Link> : '—'}</dd>
            {referrals.length > 0 && <><dt>Has referred</dt><dd>{referrals.map((x) => x.name).join(', ')}</dd></>}
          </dl>
        </>}
        <div className="row between"><div className="section-title">Profile</div>{(access(role, 'clients') === 'full' || (role === 'sales' && c.ownerId === user.id)) && <button className="btn xs" onClick={() => setEdit(true)}><Pencil size={12} />Edit</button>}</div>
        <dl className="kv">
          <dt>Advisor</dt><dd><AdvisorLine client={c} /></dd>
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
            {c.skinProfile && <>
              <dt>Skin type</dt><dd>{c.skinProfile.type ? `Fitzpatrick ${c.skinProfile.type}` : 'Not recorded'}</dd>
              <dt>Skin concerns</dt><dd>{c.skinProfile.concerns || '—'}</dd>
              <dt>Medication</dt><dd>{c.skinProfile.medications || 'None reported'}</dd>
              <dt>Uses at home</dt><dd>{c.skinProfile.products || '—'}</dd>
              <dt>History</dt><dd>{c.skinProfile.history || '—'}</dd>
            </>}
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
              <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{sa.receipt} · {fmtDate(sa.date)}</div><div className="xs muted truncate">{sa.items.map((i) => i.name).join(', ')} · {sa.sellerId ? `sold by ${L.staff[sa.sellerId]?.name ?? '—'} · ` : ''}{[...new Set(sa.payments.map((p) => METHODS[p.method]))].join(' + ')}</div></div>
              <span className="num strong small">{naira(sa.total)}</span>
            </div>
          ))}
          {!s.sales.length && <Empty title="No purchases yet" />}
        </div>
      )}
      {tab === 'loyalty' && (
        <div className="list">
          {ledger.map((x) => (
            <div key={x.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
              <Badge tone={x.pts > 0 ? (x.kind === 'earn' ? 'brand' : 'good') : 'warn'}>{x.pts > 0 ? '+' : ''}{x.pts}</Badge>
              <div style={{ flex: 1, minWidth: 0 }} className="small">{x.kind === 'earn' ? 'Points on purchase' : x.kind === 'redeem' ? 'Redeemed' : x.kind === 'refund' ? 'Refund' : x.kind === 'adjust' ? 'Adjusted' : BONUS_LABEL[x.kind] ?? x.kind}<div className="xs muted truncate">{x.note}</div></div>
              <span className="xs muted nowrap">{new Date(x.ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
          ))}
          {!ledger.length && <Empty icon={Coins} title="No points history yet">Points earned from now on are listed here.</Empty>}
        </div>
      )}
      {tab === 'clinical' && <ClinicalHistory clientId={id} />}
      {tab === 'dental' && dentalFile && <DentalFileView file={dentalFile} />}
      {tab === 'messages' && (
        <div className="list">
          {msgs.map((m, i) => (
            <div key={i} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
              <Badge tone={m.dir === 'in' ? 'info' : m.dir === 'system' ? 'sand' : 'brand'}>{m.dir === 'in' ? 'Received' : m.dir === 'system' ? 'System' : m.channel === 'call' ? 'Call' : (m.channel === 'whatsapp' && !m.opened) ? 'Note' : `Sent · ${(m.channel || 'whatsapp') === 'whatsapp' ? 'WhatsApp' : m.channel === 'sms' ? 'SMS' : m.channel === 'email' ? 'Email' : m.channel}`}</Badge>
              <div style={{ flex: 1, minWidth: 0 }} className="small">{m.text}</div>
              <span className="xs muted nowrap">{new Date(m.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          ))}
          {!msgs.length && <Empty icon={MessageCircle} title="No messages logged" />}
        </div>
      )}
      {edit && <ClientForm client={c} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {book && <NewBookingModal initial={{ clientId: c.id }} onClose={() => setBook(false)} />}
      {adjust && <AdjustPoints client={c} onClose={() => setAdjust(false)} />}
    </Drawer>
  );
}

export function ClientForm({ client, onClose, onSaved }) {
  const { state, role, run, toast } = useStore();
  const [f, setF] = useState(() => ({
    ownerId: '',
    name: client?.name ?? '', phone: client?.phone ?? '', email: client?.email ?? '', birthday: client?.birthday ?? '', gender: client?.gender ?? '',
    allergies: client?.allergies.join(', ') ?? '', conditions: client?.conditions.join(', ') ?? '', notes: client?.notes ?? '', vip: client?.tags.includes('VIP') ?? false,
    pressure: client?.preferences?.pressure ?? 'Medium', therapistId: client?.preferences?.therapistId ?? '',
    whatsapp: client?.marketing?.whatsapp ?? true, sms: client?.marketing?.sms ?? false, email_ok: client?.marketing?.email ?? false,
    referredBy: client?.referredBy ?? '',
  }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const digits = f.phone.replace(/\D/g, '').slice(-10);
  const dupe = state.clients.find((c) => c.id !== client?.id && ((digits.length === 10 && c.phone.replace(/\D/g, '').endsWith(digits)) || (f.email && c.email === f.email)));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run('client.save', { id: client?.id, fields: {
      ownerId: f.ownerId || null, name: f.name, phone: f.phone, email: f.email, birthday: f.birthday, gender: f.gender, notes: f.notes, allergies: f.allergies, conditions: f.conditions,
      preferences: { pressure: f.pressure, therapistId: f.therapistId || null }, marketing: { whatsapp: f.whatsapp, sms: f.sms, email: f.email_ok }, vip: f.vip,
      ...(client?.referralRewarded ? {} : { referredBy: f.referredBy || null }),
    } });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    const adv = !client && state.staff.find((x) => x.id === r.client.ownerId);
    toast(client ? 'Client updated' : adv ? `Client added · ${adv.name} is their advisor` : 'Client added');
    onSaved(r.client.id);
  };
  return (
    <Modal title={client ? `Edit ${client.name}` : 'Add client'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim() || digits.length < 10 || !!dupe} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <div className="field"><label>Full name</label><input className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label>WhatsApp number</label><input className="input" value={f.phone} onChange={set('phone')} placeholder="+234…" /></div>
        <div className="field"><label>Email</label><input className="input" value={f.email} onChange={set('email')} /></div>
        <div className="field"><label>Birthday (MM-DD)</label><input className="input" value={f.birthday} onChange={set('birthday')} placeholder="06-21" /></div>
        {!client && can(role, 'ownership') && <div className="field"><label htmlFor="cf-adv">Advisor</label><select id="cf-adv" className="select" value={f.ownerId} onChange={set('ownerId')}><option value="">Next in turn</option>{sellers(state).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
        <div className="field"><label>Preferred therapist</label><select className="select" value={f.therapistId} onChange={set('therapistId')}><option value="">No preference</option>{state.staff.filter((s) => s.role === 'therapist').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="field"><label>Pressure</label><select className="select" value={f.pressure} onChange={set('pressure')}>{['Light', 'Medium', 'Firm'].map((x) => <option key={x}>{x}</option>)}</select></div>
        {can(role, 'health') && <><div className="field"><label>Allergies (comma-separated)</label><input className="input" value={f.allergies} onChange={set('allergies')} /></div>
        <div className="field"><label>Medical conditions</label><input className="input" value={f.conditions} onChange={set('conditions')} placeholder="e.g. high blood pressure, pregnancy" /></div></>}
        <div className="field full"><label>Notes</label><input className="input" value={f.notes} onChange={set('notes')} /></div>
        <div className="full">{client?.referralRewarded
          ? <p className="small muted">Referred by {state.clients.find((x) => x.id === client.referredBy)?.name ?? 'a client'} · referral bonus already paid.</p>
          : <ClientPicker label="Referred by (optional)" value={f.referredBy} exclude={client?.id} onChange={(v) => setF({ ...f, referredBy: v })} />}</div>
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

function seeHealthFor(role, user, s) {
  const h = access(role, 'health');
  return h === 'full' || (h === 'own' && role === 'therapist' && s.bookings.some((b) => b.staffId === user.id));
}

/** Who looks after this client. Managers can hand them over; every change is recorded. */
function AdvisorLine({ client }) {
  const { state, role, run, toast } = useStore();
  const L = useLookups();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const owner = activeOwner(state, client);
  const log = (state.ownershipLog || []).filter((x) => x.clientId === client.id).slice(0, 5);
  const save = async () => {
    const r = await run('client.assign', { id: client.id, to, reason });
    if (r.abort) return toast(r.error, 'error');
    toast(`${client.name.split(' ')[0]} is now with ${L.staff[to]?.name}`);
    setOpen(false); setTo(''); setReason('');
  };
  return (
    <>
      {owner ? owner.name : <Badge tone="warn">None yet</Badge>}
      {can(role, 'ownership') && <button className="btn xs" style={{ marginLeft: 8 }} onClick={() => setOpen(true)}>{owner ? 'Hand over' : 'Assign'}</button>}
      {open && (
        <Modal size="sm" title={`Advisor for ${client.name}`} sub="New sales to this client are credited to the new advisor. Past sales don’t change." onClose={() => setOpen(false)}
          footer={<><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={!to || !reason.trim()} onClick={save}>Save</button></>}>
          <div className="stack" style={{ gap: 12 }}>
            <div className="field"><label htmlFor="al-to">Advisor</label><select id="al-to" className="select" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose…</option>{sellers(state).filter((x) => x.id !== owner?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            <div className="field"><label htmlFor="al-r">Reason</label><input id="al-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client asked for Kunle" /></div>
            {log.map((x) => <p key={x.id} className="xs muted" style={{ margin: 0 }}>{L.staff[x.from]?.name ?? 'No advisor'} → {L.staff[x.to]?.name ?? 'no advisor'} · {x.reason}</p>)}
          </div>
        </Modal>
      )}
    </>
  );
}

function AdjustPoints({ client, onClose }) {
  const { run, toast } = useStore();
  const [pts, setPts] = useState('');
  const [reason, setReason] = useState('');
  const save = async () => {
    const r = await run('loyalty.adjust', { clientId: client.id, pts: Number(pts), reason });
    if (r.abort) return toast(r.error, 'error');
    toast(`${client.name.split(' ')[0]} now has ${r.points} points`);
    onClose();
  };
  return (
    <Modal size="sm" title={`Adjust points · ${client.name}`} sub={`${client.loyaltyPoints} points now. Use a minus sign to remove points.`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!Number(pts) || !reason.trim()} onClick={save}>Save</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="ap-p">Points (+ or −)</label><input id="ap-p" className="input num" type="number" value={pts} onChange={(e) => setPts(e.target.value)} autoFocus /></div>
        <div className="field"><label htmlFor="ap-r">Reason</label><input id="ap-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Goodwill after a late appointment" /></div>
        <p className="hint">Recorded in the client's points history and the audit log.</p>
      </div>
    </Modal>
  );
}

export function DentalFileView({ file }) {
  const L = useLookups();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="section-title"><Smile size={12} style={{ verticalAlign: -2 }} /> Dental file</div>
      <dl className="kv">
        <dt>Wants</dt><dd>{file.concerns || '—'}</dd>
        <dt>Dental history</dt><dd>{file.dentalHistory || '—'}</dd>
        <dt>Last dentist visit</dt><dd>{file.lastDentalVisit || '—'}</dd>
        {file.limited ? <><dt><Stethoscope size={12} /> Medical</dt><dd className="small muted">Visible to the dental team and managers.</dd></> : <>
          <dt>Medical history</dt><dd>{file.medicalHistory || '—'}</dd>
          <dt>Medications</dt><dd>{file.medications || '—'}</dd>
          {file.notes && <><dt>Notes</dt><dd>{file.notes}</dd></>}
        </>}
        <dt>Opened</dt><dd>{fmtDate(file.createdAt)} by {L.staff[file.by]?.name ?? '—'}</dd>
      </dl>
    </div>
  );
}
