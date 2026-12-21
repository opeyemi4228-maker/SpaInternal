'use client';
import { useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, CircleDashed, GraduationCap, Package, Receipt, Store, Wallet } from 'lucide-react';
import { Link } from '../lib/router';
import { useStore } from '../store/store';
import { Locked } from '../components/ui';
import { KpiCard, Ring, Sparkline } from '../components/dash';
import { Pills } from '../components/commerce';
import { BRAND_NAME, branchColor, branchIcon, branchSales, useBranches } from '../lib/brand';
import { addDays, naira, num, sum } from '../lib/format';
import { can } from '../lib/permissions';

const RANGES = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
const change = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);

export default function Brand() {
  const { state, role, now } = useStore();
  const branches = useBranches();
  const [days, setDays] = useState(30);
  const to = addDays(now.today, -1); // full days only
  const from = addDays(to, -(days - 1));
  const cur = useMemo(() => branchSales(state, from, to), [state, from, to]);
  const prev = useMemo(() => branchSales(state, addDays(from, -days), addDays(from, -1)), [state, from, days]);
  if (!can(role, 'brand')) return <Locked what="the brand overview" />;
  const money = can(role, 'finance');

  const total = sum(Object.values(cur.byBranch), (b) => b.rev);
  const prevTotal = sum(Object.values(prev.byBranch), (b) => b.rev);
  const receipts = state.sales.filter((s) => s.date >= from && s.date <= to).length;
  const openCount = branches.filter((b) => b.status === 'open').length;
  const setup = branches.filter((b) => b.status !== 'open');
  const students = (state.students || []).filter((s) => s.status === 'active').length;
  const lowStock = state.products.filter((p) => p.stock <= p.reorder).length;

  const kpis = [
    money && { label: 'Brand sales', value: naira(total, { compact: true }), delta: change(total, prevTotal), deltaTitle: `vs the ${days} days before`, sub: RANGES[days].toLowerCase(), icon: Wallet },
    { label: 'Receipts', value: num(receipts), sub: `${RANGES[days].toLowerCase()} · all branches`, icon: Receipt },
    { label: 'Branches open', value: `${openCount} of ${branches.length}`, sub: setup.length ? `${setup.map((b) => b.short).join(', ')} opening soon` : 'every branch is trading', icon: Store },
    can(role, 'institute')
      ? { label: 'Students & stock', value: `${students} · ${lowStock}`, sub: 'active students · items to reorder', icon: GraduationCap }
      : { label: 'Low stock', value: num(lowStock), sub: 'items to reorder, all branches', icon: Package },
  ].filter(Boolean);

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">{BRAND_NAME}</h1>
          <p className="cx-lede">{branches.length} branches under one brand. Here's how each one is doing.</p>
        </div>
        <Pills label="Period" value={days} onChange={setDays} options={Object.entries(RANGES).map(([k, v]) => ({ value: Number(k), label: v }))} />
      </header>

      <section className="dx-kpis" style={{ '--n': kpis.length }} aria-label="Brand at a glance">{kpis.map((k) => <KpiCard key={k.label} {...k} />)}</section>

      {money && total > 0 && (
        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title">Where the money comes from</div><div className="dx-sub">Net sales by branch · {RANGES[days].toLowerCase()}</div></div><b className="cx-num" style={{ fontSize: 20, fontWeight: 500 }}>{naira(total)}</b></div>
          <div className="dx-strip" aria-hidden>
            {branches.filter((b) => cur.byBranch[b.id]?.rev > 0).map((b) => <span key={b.id} className="dx-strip-seg" style={{ flex: cur.byBranch[b.id].rev, background: branchColor(b), borderRadius: 8 }} title={`${b.short} ${naira(cur.byBranch[b.id].rev)}`} />)}
          </div>
          <div className="row wrap" style={{ gap: 16 }}>
            {branches.filter((b) => cur.byBranch[b.id]?.rev > 0).map((b) => (
              <span key={b.id} className="row small" style={{ gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 99, background: branchColor(b) }} /><b style={{ fontWeight: 600 }}>{b.short}</b><span className="muted cx-num">{naira(cur.byBranch[b.id].rev, { compact: true })} · {Math.round((cur.byBranch[b.id].rev / total) * 100)}%</span></span>
            ))}
          </div>
        </section>
      )}

      <div className="esb-grid">
        {branches.map((b) => <BranchCard key={b.id} b={b} cur={cur} prev={prev} money={money} />)}
      </div>
    </div>
  );
}

function BranchCard({ b, cur, prev, money }) {
  const { state, role, now } = useStore();
  const Icon = branchIcon(b);
  const color = branchColor(b);
  const x = cur.byBranch[b.id] ?? { rev: 0, receipts: 0, units: 0, daily: {} };
  const px = prev.byBranch[b.id] ?? { rev: 0 };
  const d = change(x.rev, px.rev);
  const products = state.products.filter((p) => p.branchId === b.id);
  const low = products.filter((p) => p.stock <= p.reorder);
  const services = state.services.filter((s) => s.branchId === b.id);
  const canOpen = b.path === '/' || can(role, { '/derma': 'derma', '/kitchen': 'production', '/dental': 'dental', '/institute': 'institute' }[b.path]);

  let stats = [];
  if (b.key === 'spa') {
    const today = state.bookings.filter((k) => k.date === now.today && !['cancelled', 'no_show'].includes(k.status));
    stats = [['Bookings today', num(today.length)], ['Treatments', num(services.length)], ['Low stock', num(low.length)]];
  } else if (b.key === 'derma') {
    const iv = sum(services.filter((s) => /iv/i.test(s.category)), (s) => x.byItem?.[s.id] || 0);
    const wl = sum([...services, ...products].filter((s) => /weight/i.test(s.category)), (s) => x.byItem?.[s.id] || 0);
    stats = [['IV drips', num(iv)], ['Weight-loss sales', num(wl)], ['Low stock', num(low.length)]];
  } else if (b.key === 'kitchen') {
    const batches = (state.batches || []).filter((t) => t.madeAt >= addDays(now.today, -29));
    stats = [['Units sold', num(x.units)], ['Batches · 30d', num(batches.length)], ['To make', num(low.length)]];
  } else if (b.key === 'institute') {
    const st = state.students || [];
    const owed = sum(st.filter((s) => s.status !== 'withdrawn'), (s) => s.fee - sum(s.payments, (p) => p.amount));
    stats = [['Active students', num(st.filter((s) => s.status === 'active').length)], ['Enquiries', num(st.filter((s) => s.status === 'enquiry').length)], ['Fees owed', money ? naira(owed, { compact: true }) : '—']];
  } else if (b.key === 'dental') {
    const tasks = b.launch || [];
    const hired = (state.recruits || []).some((r) => r.stage === 'hired' && /dentist/i.test(r.role || ''));
    stats = [['Launch tasks left', num(tasks.filter((t) => !t.done).length)], ['Dentist', hired ? 'Hired' : 'Hiring'], ['Treatments planned', num(b.planned?.length || 0)]];
  }
  const showSales = money && b.status === 'open' && b.key !== 'institute';
  const launchPct = b.launch?.length ? (b.launch.filter((t) => t.done).length / b.launch.length) * 100 : 0;

  const body = (
    <>
      <div className="esb-card-top">
        <span className="cx-glyph" style={{ '--c': color }}><Icon size={21} /></span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="esb-name">{b.name}</div>
          <div className="esb-aka">{b.aka?.length ? `Also called ${b.aka.join(', ')} · ` : ''}{b.tagline}</div>
        </div>
        {b.status === 'open' ? <span className="cx-tag good"><CheckCircle2 size={12} />Open</span> : <span className="cx-tag warn"><CircleDashed size={12} />Setting up</span>}
      </div>
      {showSales ? (
        <div className="esb-sales">
          <div><small>Net sales</small><b className="cx-num">{naira(x.rev, { compact: true })}</b>{d != null && <span className={`dx-delta ${d >= 0 ? 'up' : 'down'}`}>{d >= 0 ? '+' : ''}{d.toFixed(0)}%</span>}</div>
          <div className="esb-spark" style={{ color }}><Sparkline values={Object.values(x.daily || {})} height={40} /></div>
        </div>
      ) : b.key === 'dental' ? (
        <div className="esb-sales"><div><small>Ready to open</small><b className="cx-num">{Math.round(launchPct)}%</b></div><Ring value={launchPct} size={52} /></div>
      ) : null}
      <div className="esb-stats">{stats.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
      <div className="row wrap" style={{ gap: 6 }}>{b.offers.slice(0, 5).map((o) => <span key={o} className="cx-tag">{o}</span>)}</div>
      {canOpen && <span className="dx-link">Open {b.short}<ArrowUpRight size={14} /></span>}
    </>
  );
  return canOpen
    ? <Link to={b.path} className="dx-card esb-card" style={{ '--c': color }}>{body}</Link>
    : <div className="dx-card esb-card" style={{ '--c': color }}>{body}</div>;
}
