'use client';
import { useMemo, useState } from 'react';
import { CalendarPlus, Clock, Droplet, PackageSearch, Receipt, Scale, ShieldAlert, ShoppingCart, Stethoscope, Syringe } from 'lucide-react';
import { useStore } from '../store/store';
import { Avatar, Locked } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Pills, daysCover, productUsage } from '../components/commerce';
import { branchSales } from '../lib/brand';
import { Link } from '../lib/router';
import { addDays, fmtDate, fmtDuration, fmtTime, naira, num, sum } from '../lib/format';
import { can } from '../lib/permissions';

const BRANCH = 'br_derma';
const CAT = { 'IV Treatments': ['var(--cat-3)', Droplet], 'Weight Loss': ['var(--cat-2)', Scale] };
const catOf = (c) => CAT[c] ?? ['var(--cat-5)', Syringe];

export default function Derma() {
  const { state, role, now } = useStore();
  const [shelf, setShelf] = useState('retail');
  const usage = useMemo(() => productUsage(state, now.today, 30), [state, now.today]);
  const sales = useMemo(() => branchSales(state, addDays(now.today, -30), addDays(now.today, -1)).byBranch[BRANCH], [state, now.today]);
  if (!can(role, 'derma')) return <Locked what="Derma Aesthetics & Pharmaceuticals" />;
  const money = can(role, 'finance');

  const services = state.services.filter((s) => s.branchId === BRANCH && s.active !== false);
  const products = state.products.filter((p) => p.branchId === BRANCH);
  const sold = sales?.byItem ?? {};
  const svcIds = new Set(services.map((s) => s.id));
  const bookings = (state.bookings || []).filter((b) => svcIds.has(b.serviceId));
  const done30 = bookings.filter((b) => b.status === 'completed' && b.date >= addDays(now.today, -30));
  const countOf = (id) => (sold[id] || 0) + done30.filter((b) => b.serviceId === id && !(state.sales || []).some((s) => s.bookingId === b.id)).length;
  const ivCount = sum(services.filter((s) => s.category === 'IV Treatments'), (s) => countOf(s.id));
  const wlCount = sum(services.filter((s) => s.category === 'Weight Loss'), (s) => countOf(s.id)) + sum(products.filter((p) => p.category === 'Weight Loss' && p.type === 'retail'), (p) => sold[p.id] || 0);
  const low = products.filter((p) => p.stock <= p.reorder);
  const upcoming = bookings.filter((b) => b.date >= now.today && b.date <= addDays(now.today, 7) && !['cancelled', 'no_show', 'completed'].includes(b.status)).sort((a, b) => (a.date + String(a.start).padStart(4, '0') < b.date + String(b.start).padStart(4, '0') ? -1 : 1));
  const team = state.staff.filter((s) => s.active !== false && s.skills?.includes('iv'));
  const onToday = new Set((state.shifts || []).filter((x) => x.date === now.today && x.type === 'work').map((x) => x.staffId));
  const cats = [...new Set(services.map((s) => s.category))];
  const shown = products.filter((p) => (shelf === 'retail' ? p.type === 'retail' : p.type !== 'retail')).sort((a, b) => (a.stock <= a.reorder ? 0 : 1) - (b.stock <= b.reorder ? 0 : 1) || a.name.localeCompare(b.name));
  const byId = (arr, id) => arr.find((x) => x.id === id);
  const canStock = (svc) => !svc.recipe?.length ? null : Math.min(...svc.recipe.map((r) => { const p = byId(state.products, r.productId); return p ? Math.floor(p.stock / (r.qty || 1)) : 0; }));

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Derma Aesthetics & Pharmaceuticals</h1>
          <p className="cx-lede">IV skin whitening, glow and brightening drips, the weight-loss programme, and medical-grade skincare.</p>
        </div>
        <div className="cx-actions">
          {can(role, 'bookings') && <Link className="btn" to="/calendar"><CalendarPlus size={15} />Book a treatment</Link>}
          {can(role, 'payments') && <Link className="btn primary" to="/front-desk?tab=pos"><ShoppingCart size={15} />Sell at the till</Link>}
        </div>
      </header>

      <section className="dx-kpis" style={{ '--n': 4 }}>
        {money
          ? <KpiCard label="Sales · last 30 days" value={naira(sales?.rev ?? 0, { compact: true })} sub={`${num(sales?.receipts ?? 0)} receipts`} icon={Receipt} />
          : <KpiCard label="Booked this week" value={num(upcoming.length)} sub="treatments in the next 7 days" icon={CalendarPlus} />}
        <KpiCard label="IV drips · 30 days" value={num(ivCount)} sub="whitening, glow and brightening" icon={Droplet} />
        <KpiCard label="Weight loss · 30 days" value={num(wlCount)} sub="injections, consults and products" icon={Scale} />
        <KpiCard label="Low stock" value={num(low.length)} sub={low.length ? low.map((p) => p.name.split(' ').slice(0, 2).join(' ')).join(', ') : 'everything stocked'} icon={PackageSearch} />
      </section>

      <div className="esb-hero">
        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title">Coming up</div><div className="dx-sub">Derma appointments in the next 7 days</div></div></div>
          {upcoming.length ? (
            <div className="cx-rows">
              {upcoming.slice(0, 8).map((b) => {
                const svc = byId(services, b.serviceId);
                const client = byId(state.clients || [], b.clientId);
                return (
                  <div key={b.id} className="cx-row">
                    <span className="cx-glyph" style={{ '--c': catOf(svc?.category)[0] }}>{(() => { const I = catOf(svc?.category)[1]; return <I size={16} />; })()}</span>
                    <div className="grow"><b>{svc?.name}</b><small>{client?.name ?? 'Client'} · {byId(state.staff, b.staffId)?.name ?? 'Unassigned'}</small></div>
                    <div className="cx-cell" style={{ textAlign: 'right' }}><b>{b.date === now.today ? 'Today' : fmtDate(b.date, { weekday: 'short', day: 'numeric' })}</b><small>{fmtTime(b.start)}</small></div>
                  </div>
                );
              })}
            </div>
          ) : <div className="cx-empty"><Syringe size={28} strokeWidth={1.5} /><b>Nothing booked yet</b><span className="small muted">IV drips and weight-loss injections show here once they're booked.</span></div>}
        </section>
        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title">Clinical team</div><div className="dx-sub">Only trained staff can give IV drips and injections</div></div></div>
          <div className="cx-rows">
            {team.map((s) => (
              <div key={s.id} className="cx-row">
                <Avatar name={s.name} />
                <div className="grow"><b>{s.name}</b><small>{s.title}</small></div>
                <span className={`cx-tag ${onToday.has(s.id) ? 'good' : ''}`}>{onToday.has(s.id) ? 'On today' : 'Off today'}</span>
              </div>
            ))}
            {!team.length && <div className="callout warn small"><ShieldAlert size={16} />Nobody is set up to give IV treatments. Add the “iv” skill to a nurse under Staff.</div>}
          </div>
        </section>
      </div>

      {cats.map((c) => {
        const [color, Icon] = catOf(c);
        return (
          <section key={c} className="stack" style={{ gap: 12 }}>
            <h2 className="cx-section-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Icon size={15} />{c}</h2>
            <div className="cx-svc-grid">
              {services.filter((s) => s.category === c).map((s) => {
                const left = canStock(s);
                return (
                  <article key={s.id} className="dx-card cx-svc" style={{ '--c': color }}>
                    <div className="cx-svc-top">
                      <span className="cx-glyph"><Icon size={20} /></span>
                      <div style={{ minWidth: 0 }}><div className="cx-svc-name" style={{ cursor: 'default' }}>{s.name}</div><div className="cx-svc-meta">{s.description}</div></div>
                      <div className="cx-svc-from"><small>Price</small><b className="cx-num">{naira(s.price)}</b></div>
                    </div>
                    <div className="cx-svc-foot">
                      <span className="cx-tag"><Clock size={12} />{fmtDuration(s.duration)}</span>
                      <span className="cx-tag info">{num(countOf(s.id))} in 30 days</span>
                      {left != null && <span className={`cx-tag ${left <= 3 ? 'warn' : ''}`}>Stock for {num(left)} more</span>}
                      {(s.contraindications || []).length > 0 && <span className="cx-tag bad" title={`Not for: ${s.contraindications.join(', ')}`}><Stethoscope size={12} />Not for {s.contraindications.join(', ')}</span>}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      <section className="dx-card">
        <div className="dx-card-head">
          <div><div className="dx-title">Products & supplies</div><div className="dx-sub">What we sell, and what the clinic uses</div></div>
          <Pills label="Shelf" value={shelf} onChange={setShelf} options={[{ value: 'retail', label: 'For sale', count: products.filter((p) => p.type === 'retail').length }, { value: 'clinic', label: 'Clinic supplies', count: products.filter((p) => p.type !== 'retail').length }]} />
        </div>
        <div className="cx-rows">
          {shown.map((p) => {
            const cover = daysCover(p.stock, usage[p.id]);
            const isLow = p.stock <= p.reorder;
            return (
              <div key={p.id} className="cx-row">
                <div className="grow" style={{ minWidth: 0 }}><b>{p.name}</b><small>{p.category} · {p.brand}</small></div>
                <div style={{ width: 160, flex: 'none' }} className="cx-cell hide-s">
                  <div className="cx-level-track" style={{ '--c': p.stock <= 0 ? 'var(--critical)' : isLow ? 'var(--warn)' : 'var(--sage-500)' }}><i style={{ width: `${Math.min(100, (p.stock / Math.max(p.reorder * 3, p.stock, 1)) * 100)}%` }} /><em style={{ left: `${(p.reorder / Math.max(p.reorder * 3, p.stock, 1)) * 100}%` }} /></div>
                  <small className="muted">{cover == null ? 'not used recently' : cover > 365 ? 'lasts 1 year+' : `lasts ~${cover} days`}</small>
                </div>
                <div className="cx-cell" style={{ textAlign: 'right', minWidth: 84 }}><b className="cx-num" style={{ color: isLow ? 'var(--warn)' : undefined }}>{num(p.stock)}</b><small>{isLow ? 'reorder' : 'in stock'}</small></div>
                {p.type === 'retail' && <div className="cx-cell hide-s" style={{ textAlign: 'right', minWidth: 96 }}><b className="cx-num">{naira(p.price)}</b><small>{num(sold[p.id] || 0)} sold</small></div>}
              </div>
            );
          })}
        </div>
        {can(role, 'inventory') && <div className="row mt-12"><Link className="dx-link" to="/inventory">Manage stock and orders in Inventory →</Link></div>}
      </section>
    </div>
  );
}
