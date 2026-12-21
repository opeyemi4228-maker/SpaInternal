'use client';
import { useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Check, History, MessageCircle, Phone, Shuffle, Target, UserPlus, Users, Wallet, Gift } from 'lucide-react';
import { useNewParam, useSearchParams, Link } from '../lib/router';
import CrmHero from '../components/CrmHero';
import { useStore, useLookups } from '../store/store';
import { Avatar, Drawer, Locked, Modal, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Bar, Pills, SearchBox } from '../components/commerce';
import { addDays, diffDays, fmtDate, fmtDateTime, naira, num } from '../lib/format';
import { access, can } from '../lib/permissions';
import { activeOwner, LEAD_STAGES, LEAD_SOURCES, LOST_REASONS, OPEN_STAGES, commissionLines, sellers, summarise, targetFor } from '../lib/sales';

const first = (n = '') => n.split(' ')[0];
const stageOf = (id) => LEAD_STAGES.find((x) => x.id === id) ?? LEAD_STAGES[0];
const wa = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^0/, '234')}`;

export default function Sales() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const [leadForm, setLeadForm] = useState(null);
  useNewParam(() => { if (['full', 'own'].includes(access(role, 'leads'))) setLeadForm({}); });
  const full = can(role, 'ownership');
  const mineOnly = role === 'sales';
  const tab = params.get('tab') || 'pipeline';
  const openLead = params.get('lead');
  const setLead = (id) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('lead', id); else n.delete('lead'); return n; });

  const month = now.today.slice(0, 7);
  const sum = useMemo(() => summarise(commissionLines(state, month)), [state, month]);
  if (!can(role, 'leads') && role !== 'sales') return <Locked what="sales" />;
  const team = sellers(state);
  const scopeIds = mineOnly ? [user.id] : team.map((x) => x.id);
  const sold = scopeIds.reduce((t, id) => t + (sum[id]?.soldValue || 0), 0);
  const target = scopeIds.reduce((t, id) => t + targetFor(state, id, month), 0);
  const leads = (state.leads || []).filter((l) => !mineOnly || l.ownerId === user.id);
  const openLeads = leads.filter((l) => OPEN_STAGES.includes(l.stage));
  const due = openLeads.filter((l) => l.nextAction && l.nextAction.date <= now.today);
  const book = state.clients.filter((c) => (mineOnly ? c.ownerId === user.id : activeOwner(state, c)));
  const unassigned = state.clients.filter((c) => !activeOwner(state, c) && !c.limited);

  const tabs = [
    { id: 'pipeline', label: 'Pipeline', count: openLeads.length },
    { id: 'book', label: mineOnly ? 'My clients' : 'Client book', count: mineOnly ? book.length : undefined },
    ...(full ? [{ id: 'unassigned', label: 'Unassigned', count: unassigned.length }, { id: 'log', label: 'Ownership changes' }] : []),
  ];

  return (
    <div className="cx">
      <CrmHero current="/sales" title={mineOnly ? 'My clients & sales' : 'Client Relationship Management'}
        text={mineOnly ? 'Your leads, your client book and how close you are to target. Every client you bring in stays yours.' : 'One record per client across every ESB branch. Every client has an advisor, every lead is followed up, every sale has a seller.'}
        pipelineSub={`${openLeads.length} open leads · ${due.length} follow-ups due`}
        actions={(access(role, 'leads') === 'full' || access(role, 'leads') === 'own') && <button className="btn primary" onClick={() => setLeadForm({})}><UserPlus size={16} />New lead</button>} />

      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label={mineOnly ? 'Sold this month' : 'Team sales this month'} value={naira(sold, { compact: true })} sub={target ? `${Math.round((sold / target) * 100)}% of ${naira(target, { compact: true })} target` : 'no target set'} icon={Target} />
        <KpiCard label={mineOnly ? 'Clients in my book' : 'Clients with an advisor'} value={num(book.length)} sub={mineOnly ? 'you own these relationships' : `${unassigned.length} waiting for an advisor`} icon={Users} onClick={() => setParams({ tab: 'book' })} />
        <KpiCard label="Open pipeline" value={naira(openLeads.reduce((t, l) => t + (l.value || 0), 0), { compact: true })} sub={`${openLeads.length} open lead${openLeads.length === 1 ? '' : 's'}`} icon={Wallet} />
        <KpiCard label="Follow-ups due" value={num(due.length)} sub={due.length ? 'today or overdue' : 'all followed up'} icon={CalendarClock} />
      </section>

      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={tabs} />
      {tab === 'pipeline' && <Pipeline leads={leads} onOpen={setLead} full={full} />}
      {tab === 'book' && (mineOnly ? <MyClients ids={new Set(book.map((c) => c.id))} /> : <TeamBook sum={sum} month={month} />)}
      {tab === 'unassigned' && full && <Unassigned list={unassigned} />}
      {tab === 'log' && full && <OwnerLog />}
      {openLead && <LeadDrawer id={openLead} onClose={() => setLead(null)} onEdit={(l) => setLeadForm(l)} />}
      {leadForm && <LeadForm lead={leadForm.id ? leadForm : null} onClose={() => setLeadForm(null)} />}
    </div>
  );
}

/* ---------------- Pipeline ---------------- */
function Pipeline({ leads, onOpen, full }) {
  const { now } = useStore();
  const L = useLookups();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const list = leads.filter((l) => !needle || `${l.name} ${l.phone} ${l.concern}`.toLowerCase().includes(needle));
  const closed = list.filter((l) => ['won', 'lost'].includes(l.stage));
  return (
    <>
      <div className="cx-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search leads" /><span className="muted small">{closed.filter((l) => l.stage === 'won').length} won · {closed.filter((l) => l.stage === 'lost').length} lost</span></div>
      <div className="tk-board sl-board">
        {OPEN_STAGES.map((st) => {
          const col = list.filter((l) => l.stage === st).sort((a, b) => (a.nextAction?.date ?? '9') < (b.nextAction?.date ?? '9') ? -1 : 1);
          return (
            <section key={st} className="tk-col">
              <header><b>{stageOf(st).label}</b><span className="muted small">{col.length} · {naira(col.reduce((t, l) => t + (l.value || 0), 0), { compact: true })}</span></header>
              {col.map((l) => {
                const late = l.nextAction && l.nextAction.date < now.today;
                const today = l.nextAction?.date === now.today;
                return (
                  <article key={l.id} className="tk-card" role="button" tabIndex={0} onClick={() => onOpen(l.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(l.id)}>
                    <b>{l.name}</b>
                    <span className="tk-meta"><span>{l.source}</span>{l.value > 0 && <span className="tk-pri">{naira(l.value, { compact: true })}</span>}</span>
                    {l.concern && <small className="muted" style={{ lineHeight: 1.4 }}>{l.concern}</small>}
                    <div className="tk-card-foot">
                      <span className="tk-who">{full && (l.ownerId ? <><Avatar name={L.staff[l.ownerId]?.name} size="sm" />{first(L.staff[l.ownerId]?.name)}</> : <span className="cx-tag warn">No advisor</span>)}</span>
                      {l.nextAction && <span className={`cx-tag ${late ? 'bad' : today ? 'warn' : ''}`}>{l.nextAction.text} · {late ? `${diffDays(now.today, l.nextAction.date)}d late` : today ? 'today' : fmtDate(l.nextAction.date, { day: 'numeric', month: 'short' })}</span>}
                    </div>
                  </article>
                );
              })}
              {!col.length && <p className="tk-col-empty">No leads</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}

function LeadDrawer({ id, onClose, onEdit }) {
  const { state, run, toast, role, user, now } = useStore();
  const L = useLookups();
  const [lost, setLost] = useState(false);
  const [reason, setReason] = useState(LOST_REASONS[0]);
  const l = (state.leads || []).find((x) => x.id === id);
  if (!l) return null;
  const canWork = access(role, 'leads') === 'full' || l.ownerId === user.id;
  const idx = OPEN_STAGES.indexOf(l.stage);
  const move = async (stage, lostReason) => { const r = await run('lead.stage', { id: l.id, stage, lostReason }); if (r.abort) return toast(r.error, 'error'); toast(`${l.name}: ${stageOf(stage).label}`); setLost(false); };
  const convert = async () => { const r = await run('lead.convert', { id: l.id }); if (r.abort) return toast(r.error, 'error'); toast(`${l.name} is now a client`); };
  return (
    <Drawer title={l.name} onClose={onClose}
      head={<div><div className="row" style={{ gap: 6, marginBottom: 8 }}><span className={`cx-tag ${stageOf(l.stage).tone}`}>{stageOf(l.stage).label}</span><span className="cx-tag">{l.source}</span></div><div className="modal-title">{l.name}</div></div>}
      footer={canWork && <>
        <button className="btn" onClick={() => onEdit(l)}>Edit</button>
        {!l.clientId && l.stage !== 'lost' && <button className="btn" onClick={convert}><UserPlus size={14} />Make client</button>}
        <span style={{ marginLeft: 'auto' }} />
        {idx >= 0 && idx < OPEN_STAGES.length - 1 && <button className="btn primary" onClick={() => move(OPEN_STAGES[idx + 1])}>{stageOf(OPEN_STAGES[idx + 1]).label}<ArrowRight size={14} /></button>}
        {l.stage === 'quoted' && <button className="btn primary" onClick={() => move('won')}><Check size={14} />Won</button>}
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="cx-stats">
          <div className="cx-stat"><span>Value</span><b className="cx-num">{naira(l.value || 0)}</b><small>expected</small></div>
          <div className="cx-stat"><span>Advisor</span><b>{L.staff[l.ownerId]?.name ?? 'None yet'}</b><small>{l.ownerId ? 'owns this lead' : 'unassigned'}</small></div>
          <div className="cx-stat"><span>Next step</span><b>{l.nextAction ? fmtDate(l.nextAction.date, { day: 'numeric', month: 'short' }) : '—'}</b><small>{l.nextAction?.text ?? 'nothing planned'}</small></div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn sm" href={`tel:${l.phone.replace(/\s/g, '')}`}><Phone size={14} />{l.phone}</a>
          <a className="btn sm" href={wa(l.phone)} target="_blank" rel="noreferrer"><MessageCircle size={14} />WhatsApp</a>
          {l.clientId && <Link className="btn sm" to={`/clients?id=${l.clientId}`}>Open client record</Link>}
        </div>
        {l.concern && <div><p className="cx-section-label">Skin concern</p><p className="small mt-8" style={{ lineHeight: 1.6 }}>{l.concern}</p></div>}
        {canWork && !['won', 'lost'].includes(l.stage) && (lost
          ? <div className="callout tk-callout"><b>Why was it lost?</b><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</select><div className="row" style={{ gap: 6 }}><button className="btn sm danger" onClick={() => move('lost', reason)}>Mark lost</button><button className="btn sm ghost" onClick={() => setLost(false)}>Cancel</button></div></div>
          : <div className="row wrap" style={{ gap: 6 }}>{idx > 0 && <button className="cx-mini" onClick={() => move(OPEN_STAGES[idx - 1])}>Back to {stageOf(OPEN_STAGES[idx - 1]).label.toLowerCase()}</button>}<button className="cx-mini" onClick={() => setLost(true)}>Mark lost</button></div>)}
        {l.stage === 'lost' && <div className="callout warn small">Lost: {l.lostReason}</div>}
        <div>
          <p className="cx-section-label">History</p>
          <div className="cx-rows mt-8">{[...(l.history || [])].reverse().map((h, i) => <div key={i} className="cx-row"><div className="grow"><b>{h.note && !h.note.startsWith('Owner') ? `${stageOf(h.stage).label} · ${h.note}` : h.note || stageOf(h.stage).label}</b><small>{fmtDateTime(h.ts)} · {L.staff[h.by]?.name ?? 'System'}</small></div></div>)}</div>
        </div>
      </div>
    </Drawer>
  );
}

function LeadForm({ lead, onClose }) {
  const { state, run, toast, role, now } = useStore();
  const full = access(role, 'leads') === 'full';
  const [f, setF] = useState({ name: lead?.name ?? '', phone: lead?.phone ?? '', email: lead?.email ?? '', source: lead?.source ?? 'Instagram', concern: lead?.concern ?? '', value: lead?.value ?? '', ownerId: lead?.ownerId ?? '', nextDate: lead?.nextAction?.date ?? now.today, nextText: lead?.nextAction?.text ?? 'Call back' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => { const r = await run('lead.save', { id: lead?.id, fields: f }); if (r.abort) return setErr(r.error); toast(lead ? 'Lead updated' : 'Lead added'); onClose(); };
  return (
    <Modal title={lead ? `Edit ${lead.name}` : 'New lead'} sub={lead ? '' : 'We check the number against every client and open lead first, so nobody is entered twice.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim() || !f.phone.trim()} onClick={save}>{lead ? 'Save' : 'Add lead'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="lf-n">Name</label><input id="lf-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="lf-p">WhatsApp number</label><input id="lf-p" className="input" value={f.phone} onChange={set('phone')} placeholder="+234…" /></div>
        <div className="field"><label htmlFor="lf-s">Source</label><select id="lf-s" className="select" value={f.source} onChange={set('source')}>{LEAD_SOURCES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field"><label htmlFor="lf-v">Expected value (₦)</label><input id="lf-v" className="input num" type="number" min="0" step="5000" value={f.value} onChange={set('value')} /></div>
        {full && <div className="field full"><label htmlFor="lf-o">Advisor</label><select id="lf-o" className="select" value={f.ownerId} onChange={set('ownerId')}><option value="">Unassigned (assign later)</option>{sellers(state).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
        <div className="field full"><label htmlFor="lf-c">Skin concern / what they want</label><textarea id="lf-c" className="textarea" value={f.concern} onChange={set('concern')} /></div>
        <div className="field"><label htmlFor="lf-d">Next follow-up</label><input id="lf-d" className="input" type="date" value={f.nextDate} onChange={set('nextDate')} /></div>
        <div className="field"><label htmlFor="lf-t">What to do</label><input id="lf-t" className="input" value={f.nextText} onChange={set('nextText')} /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}

/* ---------------- Client books ---------------- */
function useClientStats() {
  const { state, now } = useStore();
  return useMemo(() => {
    const out = {};
    const since = addDays(now.today, -365);
    for (const sale of state.sales) {
      if (!sale.clientId) continue;
      const r = (out[sale.clientId] ||= { spend: 0, last: null, next: null });
      if (sale.date >= since) r.spend += sale.total - (sale.refunded || 0);
      if (!r.last || sale.date > r.last) r.last = sale.date;
    }
    for (const b of state.bookings) {
      if (!b.clientId) continue;
      const r = (out[b.clientId] ||= { spend: 0, last: null, next: null });
      if (b.status === 'completed' && (!r.last || b.date > r.last)) r.last = b.date;
      if (['booked', 'confirmed', 'pending'].includes(b.status) && b.date >= now.today && (!r.next || b.date < r.next)) r.next = b.date;
    }
    return out;
  }, [state.sales, state.bookings, now.today]);
}

function MyClients({ ids }) {
  const { state, now } = useStore();
  const stats = useClientStats();
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const needle = q.trim().toLowerCase();
  const mon = now.today.slice(5, 7);
  const rows = state.clients.filter((c) => ids.has(c.id)).map((c) => ({ c, ...(stats[c.id] || { spend: 0, last: null, next: null }) }));
  const lapsed = (r) => !r.next && (!r.last || diffDays(now.today, r.last) > 60);
  const filters = { all: () => true, followup: lapsed, birthday: (r) => (r.c.birthday || '').slice(0, 2) === mon, vip: (r) => r.spend >= 300000 || r.c.tags.includes('VIP') };
  const list = rows.filter((r) => filters[show](r) && (!needle || `${r.c.name} ${r.c.phone}`.toLowerCase().includes(needle))).sort((a, b) => b.spend - a.spend);
  return (
    <>
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search my clients" />
        <Pills label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All', count: rows.length }, { value: 'followup', label: 'Due a follow-up', count: rows.filter(lapsed).length }, { value: 'birthday', label: 'Birthday this month', count: rows.filter(filters.birthday).length }, { value: 'vip', label: 'High value', count: rows.filter(filters.vip).length }]} />
      </div>
      <div className="dx-card cx-prods">
        <div className="sl-client head" aria-hidden><span>Client</span><span className="hide-s">Last visit</span><span className="hide-m">Next booking</span><span>Spent · 12 months</span><span /></div>
        {list.slice(0, 200).map((r) => (
          <div key={r.c.id} className="sl-client">
            <Link to={`/clients?id=${r.c.id}`} className="row" style={{ gap: 10, minWidth: 0, color: 'inherit', textDecoration: 'none' }}><Avatar name={r.c.name} /><div style={{ minWidth: 0 }}><b className="truncate" style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{r.c.name}</b><small className="muted">{r.c.phone}</small></div></Link>
            <div className="cx-cell hide-s">{r.last ? <><b>{fmtDate(r.last, { day: 'numeric', month: 'short' })}</b><small>{diffDays(now.today, r.last)} days ago</small></> : <small>No visits yet</small>}</div>
            <div className="cx-cell hide-m">{r.next ? <b>{fmtDate(r.next, { weekday: 'short', day: 'numeric', month: 'short' })}</b> : <span className={`cx-tag ${lapsed(r) ? 'warn' : ''}`}>{lapsed(r) ? 'Follow up' : 'None'}</span>}</div>
            <div className="cx-cell"><b className="cx-num">{naira(r.spend, { compact: true })}</b></div>
            <a className="btn xs" href={wa(r.c.phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${r.c.name}`}><MessageCircle size={13} /></a>
          </div>
        ))}
        {!list.length && <div className="cx-empty"><Users size={30} strokeWidth={1.5} /><b>No clients here</b></div>}
      </div>
    </>
  );
}

function TeamBook({ sum, month }) {
  const { state, now } = useStore();
  const stats = useClientStats();
  const rows = sellers(state).map((st) => {
    const clients = state.clients.filter((c) => c.ownerId === st.id);
    const active = clients.filter((c) => stats[c.id]?.last && diffDays(now.today, stats[c.id].last) <= 180);
    const back = active.filter((c) => diffDays(now.today, stats[c.id].last) <= 90);
    const target = targetFor(state, st.id, month);
    return { st, size: clients.length, value: clients.reduce((t, c) => t + (stats[c.id]?.spend || 0), 0), retention: active.length ? back.length / active.length : null, sold: sum[st.id]?.soldValue || 0, target };
  });
  return (
    <div className="dx-card cx-prods">
      <div className="sl-book head" aria-hidden><span>Advisor</span><span>Clients</span><span className="hide-s">Book value · 12 mo</span><span className="hide-m">Back within 90 days</span><span>This month vs target</span></div>
      {rows.map((r) => (
        <div key={r.st.id} className="sl-book">
          <div className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={r.st.name} /><div style={{ minWidth: 0 }}><b style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{r.st.name}</b><small className="muted">{r.st.title}</small></div></div>
          <div className="cx-cell"><b className="cx-num">{num(r.size)}</b></div>
          <div className="cx-cell hide-s"><b className="cx-num">{naira(r.value, { compact: true })}</b></div>
          <div className="cx-cell hide-m"><b>{r.retention == null ? '—' : `${Math.round(r.retention * 100)}%`}</b></div>
          <div className="cx-cell"><b className="cx-num">{naira(r.sold, { compact: true })}{r.target ? ` · ${Math.round((r.sold / r.target) * 100)}%` : ''}</b>{r.target > 0 && <Bar value={r.sold / r.target} color={r.sold >= r.target ? 'var(--sage-700)' : 'var(--cat-2)'} />}</div>
        </div>
      ))}
      {!rows.length && <div className="cx-empty"><Users size={30} strokeWidth={1.5} /><b>No client advisors yet</b><span className="small">Add staff with the Client Advisor role in Settings.</span></div>}
    </div>
  );
}

function Unassigned({ list }) {
  const { state, run, toast } = useStore();
  const [pick, setPick] = useState(new Set());
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const team = sellers(state);
  const auto = async () => { const r = await run('client.autoAssign', {}); if (r.abort) return toast(r.error, 'error'); toast(`${r.count} client${r.count > 1 ? 's' : ''} shared out between ${team.length} advisors`); };
  const assign = async () => { const r = await run('client.assign', { ids: [...pick], to, reason }); if (r.abort) return toast(r.error, 'error'); toast(`${r.count} client${r.count > 1 ? 's' : ''} assigned to ${first(team.find((x) => x.id === to)?.name)}`); setPick(new Set()); setReason(''); };
  return (
    <>
      <div className="callout info small"><Shuffle size={16} />These clients have no advisor. Share them out in turn, or pick clients and choose an advisor. Every change is recorded.</div>
      <div className="cx-toolbar">
        <button className="btn primary" disabled={!list.length || !team.length} onClick={auto}><Shuffle size={15} />Share out all {list.length}</button>
        <span className="muted small">or</span>
        <select className="select sm" style={{ width: 'auto' }} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Advisor"><option value="">Choose advisor</option>{team.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <input className="input sm" style={{ width: 220 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Reason" />
        <button className="btn" disabled={!pick.size || !to || !reason.trim()} onClick={assign}>Assign {pick.size || ''}</button>
      </div>
      <div className="dx-card cx-prods">
        {list.map((c) => (
          <label key={c.id} className="sl-pick">
            <input type="checkbox" checked={pick.has(c.id)} onChange={() => setPick((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
            <Avatar name={c.name} /><span className="grow"><b>{c.name}</b><small>{c.phone} · joined {fmtDate(c.createdAt, { day: 'numeric', month: 'short' })} · {c.source}</small></span>
          </label>
        ))}
        {!list.length && <div className="cx-empty"><Check size={30} strokeWidth={1.5} /><b>Every client has an advisor</b></div>}
      </div>
    </>
  );
}

function OwnerLog() {
  const { state } = useStore();
  const L = useLookups();
  const log = (state.ownershipLog || []).slice(0, 200);
  return (
    <div className="dx-card cx-prods">
      {log.map((e) => (
        <div key={e.id} className="cx-row" style={{ padding: '10px 12px' }}>
          <History size={16} className="muted" />
          <div className="grow"><b>{L.client[e.clientId]?.name ?? 'Client'}: {e.from ? L.staff[e.from]?.name : 'no advisor'} → {e.to ? L.staff[e.to]?.name : 'no advisor'}</b><small>{e.reason} · by {L.staff[e.by]?.name ?? 'System'} · {fmtDateTime(e.ts)}</small></div>
        </div>
      ))}
      {!log.length && <div className="cx-empty"><History size={30} strokeWidth={1.5} /><b>No ownership changes yet</b></div>}
    </div>
  );
}
