'use client';
import { useMemo, useState } from 'react';
import {
  CalendarCheck, Check, Clock, FlaskConical, Scale, Smile, Syringe, Download, Droplets, Flower2, Gem, Globe, Hand, Layers, Leaf, Package, Pencil, Plus, Scissors, ShieldAlert, Sparkles, Wallet, X,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Drawer, Locked, Modal } from '../components/ui';
import { KpiCard, Sparkline } from '../components/dash';
import { Bar, BranchPills, Pills, SearchBox, Switch, catColor, downloadCsv } from '../components/commerce';
import { branchColor, useBranchFilter, useBranches } from '../lib/brand';
import { addDays, ago, diffDays, naira, num, sum } from '../lib/format';
import { access, can } from '../lib/permissions';

const SKILL = { massage: 'Massage therapist', prenatal: 'Prenatal therapist', facial: 'Facial therapist', body: 'Body therapist', nails: 'Nail technician', waxing: 'Waxing therapist', mens: "Men's grooming", iv: 'Aesthetic nurse', derma: 'Skin clinic', dental: 'Dentist' };
const CAT_ICON = [[/iv/i, Syringe], [/weight/i, Scale], [/dental/i, Smile], [/clinic/i, FlaskConical], [/massage/i, Hand], [/facial|skin/i, Sparkles], [/body|scrub|wrap/i, Droplets], [/nail|mani|pedi/i, Gem], [/wax/i, Leaf], [/men|groom/i, Scissors]];
const catIcon = (c) => CAT_ICON.find(([r]) => r.test(c))?.[1] ?? Flower2;
const roomLabel = (k) => Object.fromEntries(ROOM_TYPES)[k] ?? k;
const WEEKS = 8;
const SORTS = { popular: 'Most booked', priceAsc: 'Price: low to high', priceDesc: 'Price: high to low', name: 'A to Z' };

/** Bookings and revenue per service for the last 30 days, the 30 before, and the last 8 weeks. */
function useServiceStats(bookings, today, sales = []) {
  return useMemo(() => {
    const from = addDays(today, -29);
    const prevFrom = addDays(today, -59);
    const m = {};
    for (const b of bookings) {
      if (b.status !== 'completed' || b.date > today) continue;
      const x = (m[b.serviceId] ||= { sold: 0, prev: 0, rev: 0, prevRev: 0, weekly: Array(WEEKS).fill(0) });
      if (b.date >= from) { x.sold += 1; x.rev += b.price; } else if (b.date >= prevFrom) { x.prev += 1; x.prevRev += b.price; }
      const w = Math.floor(diffDays(today, b.date) / 7);
      if (w < WEEKS) x.weekly[WEEKS - 1 - w] += 1;
    }
    // Treatments rung up at the till without a booking (walk-in IV drips, consultations…)
    for (const sa of sales) {
      if (sa.date > today) continue;
      for (const l of sa.items) {
        if (l.kind !== 'service' || l.bookingId) continue;
        const x = (m[l.refId] ||= { sold: 0, prev: 0, rev: 0, prevRev: 0, weekly: Array(WEEKS).fill(0) });
        if (sa.date >= from) { x.sold += l.qty; x.rev += l.price * l.qty; } else if (sa.date >= prevFrom) { x.prev += l.qty; x.prevRev += l.price * l.qty; }
        const w = Math.floor(diffDays(today, sa.date) / 7);
        if (w < WEEKS) x.weekly[WEEKS - 1 - w] += l.qty;
      }
    }
    return m;
  }, [bookings, today, sales]);
}
const EMPTY = { sold: 0, prev: 0, rev: 0, prevRev: 0, weekly: Array(WEEKS).fill(0) };
const change = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);

export default function Catalog() {
  const { state, role, now, run, toast } = useStore();
  const L = useLookups();
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [show, setShow] = useState('all');
  const [sort, setSort] = useState('popular');
  const stats = useServiceStats(state.bookings, now.today, state.sales);
  const branchList = useBranches();
  const branchById = Object.fromEntries(branchList.map((b) => [b.id, b]));
  const acc = access(role, 'prices');
  const owner = acc === 'full';
  const money = can(role, 'finance');
  const showCost = money || owner || access(role, 'inventory') !== 'none';

  const [branch, setBranch] = useBranchFilter();
  const services = useMemo(() => (branch === 'all' ? state.services : state.services.filter((s) => s.branchId === branch)), [state.services, branch]);
  const branchCounts = useMemo(() => state.services.reduce((m, s) => ({ ...m, [s.branchId]: (m[s.branchId] || 0) + 1 }), {}), [state.services]);
  const cats = useMemo(() => [...new Set(services.map((s) => s.category))], [services]);
  const groups = useMemo(() => {
    const g = new Map();
    for (const s of services) {
      const k = `${s.category}|${s.name}`;
      if (!g.has(k)) g.set(k, { key: k, name: s.name, category: s.category, items: [] });
      g.get(k).items.push(s);
    }
    return [...g.values()].map((x) => ({ ...x, items: [...x.items].sort((a, b) => a.duration - b.duration) }));
  }, [services]);

  if (!can(role, 'catalog')) return <Locked what="the service catalog" />;

  const st = (id) => stats[id] ?? EMPTY;
  const cost = (s) => sum(s.recipe, (r) => r.qty * (L.product[r.productId]?.cost ?? 0));
  const pending = (state.proposals || []).filter((p) => p.status === 'pending' && L.service[p.serviceId]);
  const maxSold = Math.max(1, ...services.map((s) => st(s.id).sold));
  const totals = services.reduce((t, s) => { const x = st(s.id); t.sold += x.sold; t.prev += x.prev; t.rev += x.rev; t.prevRev += x.prevRev; x.weekly.forEach((v, i) => { t.weekly[i] += v; }); return t; }, { sold: 0, prev: 0, rev: 0, prevRev: 0, weekly: Array(WEEKS).fill(0) });
  const liveCount = services.filter((s) => s.online).length;
  const costShare = totals.rev ? sum(services, (s) => cost(s) * st(s.id).sold) / totals.rev : 0;

  const needle = q.trim().toLowerCase();
  const catOn = cats.includes(cat) ? cat : 'all';
  const list = groups
    .filter((g) => (catOn === 'all' || g.category === catOn)
      && (show === 'all' || (show === 'live' ? g.items.some((s) => s.online) : show === 'hidden' ? g.items.some((s) => !s.online) : g.items.some((s) => pending.some((p) => p.serviceId === s.id))))
      && (!needle || `${g.name} ${g.category} ${g.items.map((s) => `${s.description} ${s.contraindications.join(' ')}`).join(' ')}`.toLowerCase().includes(needle)))
    .map((g) => ({ ...g, sold: sum(g.items, (s) => st(s.id).sold), rev: sum(g.items, (s) => st(s.id).rev), from: Math.min(...g.items.map((s) => s.price)) }))
    .sort((a, b) => (sort === 'popular' ? b.sold - a.sold : sort === 'priceAsc' ? a.from - b.from : sort === 'priceDesc' ? b.from - a.from : a.name.localeCompare(b.name)));

  const toggleOnline = async (s, on) => {
    const r = await run('service.online', { id: s.id, online: on });
    toast(r.abort ? r.error : `${s.name} ${s.duration}m ${on ? 'is bookable online' : 'is now desk only'}`, r.abort ? 'error' : 'ok');
  };
  const exportCsv = () => downloadCsv(`services-${now.today}.csv`, [
    ['Category', 'Service', 'Duration (min)', 'Buffer (min)', 'Price', 'Deposit', 'Online', 'Booked 30d', ...(money ? ['Revenue 30d'] : []), ...(showCost ? ['Back-bar cost'] : [])],
    ...services.map((s) => [s.category, s.name, s.duration, s.buffer, s.price, s.deposit === 'online' ? '50% online' : 'None', s.online ? 'Yes' : 'No', st(s.id).sold, ...(money ? [st(s.id).rev] : []), ...(showCost ? [cost(s)] : [])]),
  ]);

  const kpis = [
    { label: 'On the menu', value: num(services.length), sub: `${groups.length} treatments · ${liveCount} bookable online`, icon: Layers, onClick: () => { setShow('all'); setCat('all'); } },
    { label: 'Booked · 30 days', value: num(totals.sold), delta: change(totals.sold, totals.prev), deltaTitle: 'vs the 30 days before', sub: 'completed treatments', icon: CalendarCheck },
    money && { label: 'Service revenue · 30 days', value: naira(totals.rev, { compact: true }), delta: change(totals.rev, totals.prevRev), deltaTitle: 'vs the 30 days before', sub: `avg ticket ${naira(totals.sold ? totals.rev / totals.sold : 0, { compact: true })}`, icon: Wallet },
    showCost && { label: 'Back-bar cost', value: `${(costShare * 100).toFixed(1)}%`, sub: 'of service revenue, by recipe', icon: Package, help: 'Products used per treatment (oils, masks, linen…) valued at cost, as a share of what the treatment earned.' },
  ].filter(Boolean);

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Services & pricing</h1>
          <p className="cx-lede">One ESB Brand menu for every branch. It feeds the front desk and the website, so prices and durations always match.</p>
        </div>
        <div className="cx-actions">
          <button className="btn" onClick={exportCsv}><Download size={15} />Export</button>
          {owner && <button className="btn primary" onClick={() => setEdit('new')}><Plus size={16} />New service</button>}
        </div>
      </header>

      <section className="dx-kpis" style={{ '--n': kpis.length }} aria-label="Menu at a glance">
        {kpis.map((k) => <KpiCard key={k.label} {...k} />)}
      </section>

      {pending.length > 0 && (
        <section className="dx-card">
          <div className="dx-card-head">
            <div><div className="dx-title">Price changes waiting {owner ? 'for you' : 'for the owner'}</div><div className="dx-sub">Approving updates the desk and the website at once</div></div>
            <span className="cx-tag warn">{pending.length} pending</span>
          </div>
          <div>
            {pending.map((p) => {
              const s = L.service[p.serviceId];
              const d = change(p.to, p.from);
              return (
                <div key={p.id} className="cx-proposal">
                  <span className="cx-glyph sm" style={{ '--c': catColor(cats.indexOf(s.category)) }}>{(() => { const I = catIcon(s.category); return <I size={16} />; })()}</span>
                  <div style={{ flex: 1, minWidth: 160 }}><b style={{ fontWeight: 600 }}>{s.name} · {s.duration}m</b><div className="xs muted">{L.staff[p.by]?.name ?? 'Someone'} · {ago(p.ts, now.ts)}</div></div>
                  <span className="cx-arrow cx-num"><s>{naira(p.from)}</s>→ {naira(p.to)}</span>
                  {d != null && <span className={`cx-tag ${d > 0 ? 'good' : 'warn'}`}>{d > 0 ? '+' : ''}{d.toFixed(1)}%</span>}
                  {owner ? <span className="row" style={{ gap: 6 }}>
                    <button className="btn sm primary" onClick={async () => { const r = await run('price.decide', { id: p.id, status: 'approved' }); toast(r.abort ? r.error : `${s.name} is now ${naira(p.to)} on the desk and website`, r.abort ? 'error' : 'ok'); }}><Check size={14} />Approve</button>
                    <button className="btn sm" aria-label="Reject proposal" onClick={async () => { const r = await run('price.decide', { id: p.id, status: 'rejected' }); toast(r.abort ? r.error : 'Proposal rejected', r.abort ? 'error' : 'ok'); }}><X size={14} />Reject</button>
                  </span> : <span className="cx-tag">Awaiting owner</span>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search treatments" />
        <BranchPills value={branch} onChange={(v) => { setBranch(v); setCat('all'); }} counts={branchCounts} />
      </div>
      <div className="cx-toolbar">
        <Pills label="Category" value={catOn} onChange={setCat} options={[{ value: 'all', label: 'All', count: groups.length }, ...cats.map((c, i) => ({ value: c, label: c, color: catColor(i), count: groups.filter((g) => g.category === c).length }))]} />
        <span className="grow" />
        <Pills label="Visibility" value={show} onChange={setShow} options={[{ value: 'all', label: 'Everything' }, { value: 'live', label: 'Online', icon: Globe }, { value: 'hidden', label: 'Desk only' }, ...(pending.length ? [{ value: 'pending', label: 'Pending price', count: pending.length, tone: 'warn' }] : [])]} />
        <select className="cx-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>

      {list.length ? (
        <div className="cx-svc-grid">
          {list.map((g) => {
            const color = catColor(cats.indexOf(g.category));
            const Icon = catIcon(g.category);
            const first = g.items[0];
            const live = g.items.filter((s) => s.online).length;
            const avoid = [...new Set(g.items.flatMap((s) => s.contraindications))];
            const hasPending = g.items.some((s) => pending.some((p) => p.serviceId === s.id));
            return (
              <article key={g.key} className="dx-card cx-svc" style={{ '--c': color }}>
                <div className="cx-svc-top">
                  <span className="cx-glyph"><Icon size={20} /></span>
                  <div style={{ minWidth: 0 }}>
                    <button className="cx-svc-name" onClick={() => setOpen(first.id)}>{g.name}</button>
                    <div className="cx-svc-meta">{branch === 'all' && branchById[first.branchId] ? <b style={{ color: branchColor(branchById[first.branchId]), fontWeight: 650 }}>{branchById[first.branchId].short} · </b> : null}{SKILL[first.skill] ?? first.skill} · {first.roomTypes.map(roomLabel).join(', ')}</div>
                  </div>
                  <div className="cx-svc-from"><small>{g.items.length > 1 ? 'From' : 'Price'}</small><b className="cx-num">{naira(g.from)}</b></div>
                </div>
                <div className="cx-variants">
                  {g.items.map((s) => {
                    const x = st(s.id);
                    const c = cost(s);
                    return (
                      <div key={s.id} className="cx-variant">
                        <span className="cx-dur"><Clock size={12} />{s.duration}m</span>
                        <div className="cx-vmain">
                          <div className="price cx-num">{naira(s.price)}</div>
                          <div className="cx-vmeta"><Bar value={x.sold / maxSold} color={color} /><span title="Completed in the last 30 days">{x.sold} booked</span>{showCost && s.price > 0 && <span className="hide-s">· {((c / s.price) * 100).toFixed(1)}% back-bar</span>}</div>
                        </div>
                        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                          {owner && <Switch on={s.online} label={`${s.name} ${s.duration}m bookable online`} onChange={(v) => toggleOnline(s, v)} />}
                          {acc !== 'none' && <button className="btn xs" onClick={() => setEdit(s)}><Pencil size={12} />{acc === 'own' ? 'Propose' : 'Edit'}</button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="cx-svc-foot">
                  {live === g.items.length ? <span className="cx-tag good"><Globe size={12} />Bookable online</span> : live ? <span className="cx-tag">{live} of {g.items.length} online</span> : <span className="cx-tag">Desk only</span>}
                  {g.items.some((s) => s.deposit === 'online') && <span className="cx-tag info">50% deposit online</span>}
                  {avoid.length > 0 && <span className="cx-tag bad" title={`Avoid with: ${avoid.join(', ')}`}><ShieldAlert size={12} />{avoid.length === 1 ? `Avoid: ${avoid[0]}` : `${avoid.length} contraindications`}</span>}
                  {hasPending && <span className="cx-tag warn">Price change pending</span>}
                  <span className="right">{money && <span className="cx-num">{naira(g.rev, { compact: true })} · 30d</span>}<button className="dx-link" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }} onClick={() => setOpen(first.id)}>Details</button></span>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="dx-card cx-empty"><Flower2 size={30} strokeWidth={1.5} /><b>No treatments match</b><span className="small">Try another category or clear the search.</span></div>
      )}

      {state.addOns.length > 0 && (
        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title">Add-ons</div><div className="dx-sub">Offered at booking and at the desk</div></div><span className="cx-tag">{state.addOns.length}</span></div>
          <div className="cx-addons">
            {state.addOns.map((a, i) => (
              <div key={a.id} className="cx-addon"><span className="cx-glyph sm" style={{ '--c': catColor(i + 2) }}><Sparkles size={15} /></span><div><b>{a.name}</b><small>{a.duration ? `+${a.duration} min` : 'No extra time'}</small></div><span className="p cx-num">{naira(a.price)}</span></div>
            ))}
          </div>
        </section>
      )}

      {open && L.service[open] && <ServiceDrawer id={open} onPick={setOpen} onClose={() => setOpen(null)} stats={st} cost={cost} cats={cats} acc={acc} money={money} showCost={showCost}
        onEdit={(s) => setEdit(s)} onToggle={toggleOnline} pending={pending} />}
      {edit === 'new' && <NewService cats={cats} onClose={() => setEdit(null)} />}
      {edit && edit !== 'new' && <EditService s={edit} onClose={() => setEdit(null)} propose={acc === 'own'} />}
    </div>
  );
}

function ServiceDrawer({ id, onPick, onClose, stats, cost, cats, acc, money, showCost, onEdit, onToggle, pending }) {
  const { state } = useStore();
  const L = useLookups();
  const s = L.service[id];
  const variants = state.services.filter((x) => x.name === s.name && x.category === s.category).sort((a, b) => a.duration - b.duration);
  const x = stats(s.id);
  const c = cost(s);
  const Icon = catIcon(s.category);
  const color = catColor(cats.indexOf(s.category));
  const canDo = s.recipe.length ? Math.min(...s.recipe.filter((r) => r.qty > 0).map((r) => Math.floor((L.product[r.productId]?.stock ?? 0) / r.qty))) : null;
  const d = change(x.sold, x.prev);
  const prop = pending.find((p) => p.serviceId === s.id);
  return (
    <Drawer title={s.name} onClose={onClose}
      head={<div className="row" style={{ gap: 12 }}><span className="cx-glyph" style={{ '--c': color }}><Icon size={20} /></span><div style={{ minWidth: 0 }}><div className="modal-title">{s.name}</div><div className="muted small">{s.category} · {SKILL[s.skill] ?? s.skill}</div></div></div>}
      footer={<>
        {acc === 'full' && <label className="row small" style={{ gap: 8, marginRight: 'auto' }}><Switch on={s.online} label="Bookable online" onChange={(v) => onToggle(s, v)} />Bookable online</label>}
        {acc !== 'none' && <button className="btn primary" onClick={() => onEdit(s)}><Pencil size={15} />{acc === 'own' ? 'Propose a price' : 'Edit service'}</button>}
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        {variants.length > 1 && <Pills label="Duration" value={s.id} onChange={onPick} options={variants.map((v) => ({ value: v.id, label: `${v.duration} min` }))} />}
        {prop && <div className="callout warn small">Price change to <b>{naira(prop.to)}</b> is waiting for the owner.</div>}
        <div className="cx-stats">
          <div className="cx-stat"><span>Price</span><b className="cx-num">{naira(s.price)}</b><small>{s.duration}m + {s.buffer}m clean-up</small></div>
          <div className="cx-stat"><span>Booked · 30d</span><b className="cx-num">{x.sold}</b><small>{d == null ? 'no earlier data' : `${d >= 0 ? '+' : ''}${d.toFixed(0)}% vs prior 30d`}</small></div>
          {money ? <div className="cx-stat"><span>Revenue · 30d</span><b className="cx-num">{naira(x.rev, { compact: true })}</b><small>{naira(s.price / s.duration * 60, { compact: true })} per hour</small></div>
            : <div className="cx-stat"><span>Deposit</span><b>{s.deposit === 'online' ? '50%' : 'None'}</b><small>{s.deposit === 'online' ? 'when booked online' : 'pay on the day'}</small></div>}
          {showCost && <div className="cx-stat"><span>Back-bar cost</span><b className="cx-num">{naira(c)}</b><small>{s.price ? `${((c / s.price) * 100).toFixed(1)}% · margin ${naira(s.price - c, { compact: true })}` : '—'}</small></div>}
          {canDo != null && showCost && <div className="cx-stat"><span>Stock allows</span><b className="cx-num">{num(canDo)}</b><small>more treatments</small></div>}
          <div className="cx-stat"><span>Website</span><b>{s.online ? 'Live' : 'Hidden'}</b><small>{s.deposit === 'online' ? '50% deposit online' : 'no deposit'}</small></div>
        </div>
        <div>
          <p className="cx-section-label">Bookings per week · last {WEEKS} weeks</p>
          <div className="cx-spark" style={{ color }}><Sparkline values={x.weekly} height={56} /></div>
          <div className="row between xs muted"><span>{WEEKS} weeks ago</span><span>This week · {x.weekly[WEEKS - 1]}</span></div>
        </div>
        <div>
          <p className="cx-section-label">Rooms</p>
          <div className="row wrap mt-8" style={{ gap: 6 }}>{s.roomTypes.map((r) => <span key={r} className="cx-tag">{roomLabel(r)}</span>)}{(s.equipment || []).map((id) => { const e = (state.equipment || []).find((x) => x.id === id); return e ? <span key={id} className={`cx-tag ${e.status === 'ok' ? 'info' : 'bad'}`}>{e.name}{e.status === 'ok' ? '' : ' · out of order'}</span> : null; })}</div>
        </div>
        {s.contraindications.length > 0 && <div className="callout critical small"><ShieldAlert size={16} /><div><b>Avoid when the client has:</b> {s.contraindications.join(', ')}. The booking screen warns the desk when a client's record matches.</div></div>}
        {showCost && s.recipe.length > 0 && (
          <div>
            <p className="cx-section-label">Used per treatment</p>
            <div className="cx-rows mt-8">
              {s.recipe.map((r) => {
                const p = L.product[r.productId];
                if (!p) return null;
                return (
                  <div key={r.productId} className="cx-row">
                    <span className="cx-glyph sm txt" style={{ '--c': 'var(--cat-5)' }}>{p.name.slice(0, 2).toUpperCase()}</span>
                    <div className="grow"><b>{p.name}</b><small>{r.qty} {p.unit} · {naira(r.qty * p.cost)}</small></div>
                    <span className={`cx-tag ${p.stock <= p.reorder ? 'warn' : ''}`}>{num(p.stock)} {p.unit} left</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div>
          <p className="cx-section-label">Website description</p>
          <p className="small mt-8" style={{ lineHeight: 1.6, color: s.description ? 'var(--ink-2)' : 'var(--ink-3)' }}>{s.description || 'No description yet. Clients choosing online see only the name, duration and price.'}</p>
        </div>
      </div>
    </Drawer>
  );
}

function EditService({ s, onClose, propose }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState({ price: s.price, duration: s.duration, buffer: s.buffer, online: s.online, deposit: s.deposit, description: s.description ?? '', contraindications: s.contraindications.join(', '), equipment: s.equipment || [] });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = propose
      ? await run('price.propose', { serviceId: s.id, to: Number(f.price) })
      : await run('service.save', { id: s.id, fields: f });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(propose ? 'Price change sent to the owner for approval' : 'Saved · website updated');
    onClose();
  };
  return (
    <Modal title={`${propose ? 'Propose price' : 'Edit'} · ${s.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{propose ? 'Send proposal' : 'Save'}</button></>}>
      <div className="form-grid">
        <div className="field"><label>Price (₦)</label><input className="input num" type="number" step="500" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        {!propose && <>
          <div className="field"><label>Duration (min)</label><input className="input num" type="number" step="15" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} /></div>
          <div className="field"><label>Clean-up buffer (min)</label><input className="input num" type="number" step="5" value={f.buffer} onChange={(e) => setF({ ...f, buffer: e.target.value })} /></div>
          <div className="field"><label>Deposit rule</label><select className="select" value={f.deposit} onChange={(e) => setF({ ...f, deposit: e.target.value })}><option value="online">50% for online bookings</option><option value="none">No deposit</option></select></div>
          <div className="field full"><label>Website description</label><textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What to expect, benefits, who it suits…" /></div>
          <div className="field full"><label>Avoid when the client has (comma-separated)</label><input className="input" value={f.contraindications} onChange={(e) => setF({ ...f, contraindications: e.target.value })} placeholder="e.g. pregnancy, high blood pressure" /></div>
          {(state.equipment || []).length > 0 && <div className="field full"><label>Equipment needed (checked before a slot is offered)</label>
            <div className="quick">{state.equipment.map((e) => <button key={e.id} type="button" className={`chip ${f.equipment.includes(e.id) ? 'on' : ''}`} aria-pressed={f.equipment.includes(e.id)} onClick={() => setF({ ...f, equipment: f.equipment.includes(e.id) ? f.equipment.filter((x) => x !== e.id) : [...f.equipment, e.id] })}>{e.name}</button>)}</div></div>}
          <label className="check full"><input type="checkbox" checked={f.online} onChange={(e) => setF({ ...f, online: e.target.checked })} />Bookable online</label>
        </>}
      </div>
      <p className="hint mt-12">{propose ? 'Managers can propose prices; the owner approves.' : 'Price changes are recorded in the audit log with before and after values.'}</p>
    </Modal>
  );
}

const ROOM_TYPES = [['massage', 'Massage room'], ['facial', 'Facial suite'], ['couples', 'Couples suite'], ['treatment', 'Wax & body room'], ['nails', 'Nail station'], ['clinic', 'Derma clinic room'], ['dental', 'Dental surgery']];

function NewService({ cats, onClose }) {
  const { run, toast } = useStore();
  const branchList = useBranches();
  const [f, setF] = useState({ branchId: 'br_spa', name: '', category: cats[0] ?? '', newCat: '', skill: 'massage', roomTypes: ['massage'], price: '', duration: 60, buffer: 15, deposit: 'online', online: true, description: '', contraindications: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleRoom = (t) => setF({ ...f, roomTypes: f.roomTypes.includes(t) ? f.roomTypes.filter((x) => x !== t) : [...f.roomTypes, t] });
  const save = async () => {
    setBusy(true);
    const r = await run('service.save', { fields: { ...f, category: f.category === '__new' ? f.newCat : f.category } });
    setBusy(false);
    if (r.abort) return setErr(r.error);
    toast(`${f.name} added · ${f.online ? 'live on the website' : 'desk only'}`);
    onClose();
  };
  return (
    <Modal title="New service" sub="It appears on the front desk straight away, and on the website if bookable online." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim() || !f.price || !f.roomTypes.length} onClick={save}>Add service</button></>}>
      <div className="form-grid">
        <div className="field full"><label>Branch</label><Pills label="Branch" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} options={branchList.filter((b) => b.status === 'open').map((b) => ({ value: b.id, label: b.short, color: branchColor(b) }))} /></div>
        <div className="field full"><label htmlFor="ns-n">Name</label><input id="ns-n" className="input" value={f.name} onChange={set('name')} autoFocus placeholder="e.g. Bamboo Massage" /></div>
        <div className="field"><label htmlFor="ns-c">Category</label><select id="ns-c" className="select" value={f.category} onChange={set('category')}>{cats.map((c) => <option key={c}>{c}</option>)}<option value="__new">New category…</option></select></div>
        {f.category === '__new' ? <div className="field"><label htmlFor="ns-nc">New category name</label><input id="ns-nc" className="input" value={f.newCat} onChange={set('newCat')} /></div> : <div />}
        <div className="field"><label htmlFor="ns-s">Therapist skill needed</label><select id="ns-s" className="select" value={f.skill} onChange={set('skill')}>{Object.entries(SKILL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="field"><label htmlFor="ns-p">Price (₦)</label><input id="ns-p" className="input num" type="number" step="500" value={f.price} onChange={set('price')} /></div>
        <div className="field"><label htmlFor="ns-d">Duration (min)</label><input id="ns-d" className="input num" type="number" step="15" value={f.duration} onChange={set('duration')} /></div>
        <div className="field"><label htmlFor="ns-b">Clean-up buffer (min)</label><input id="ns-b" className="input num" type="number" step="5" value={f.buffer} onChange={set('buffer')} /></div>
        <div className="field full"><label>Rooms it can use</label>
          <div className="quick">{ROOM_TYPES.map(([k, v]) => <button key={k} type="button" className={`chip ${f.roomTypes.includes(k) ? 'on' : ''}`} aria-pressed={f.roomTypes.includes(k)} onClick={() => toggleRoom(k)}>{v}</button>)}</div></div>
        <div className="field"><label htmlFor="ns-dep">Deposit rule</label><select id="ns-dep" className="select" value={f.deposit} onChange={set('deposit')}><option value="online">50% for online bookings</option><option value="none">No deposit</option></select></div>
        <div className="field"><label htmlFor="ns-ci">Avoid when the client has</label><input id="ns-ci" className="input" value={f.contraindications} onChange={set('contraindications')} placeholder="pregnancy, …" /></div>
        <div className="field full"><label htmlFor="ns-desc">Website description</label><textarea id="ns-desc" className="textarea" value={f.description} onChange={set('description')} /></div>
        <label className="check full"><input type="checkbox" checked={f.online} onChange={set('online')} />Bookable online</label>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
