'use client';
import { useMemo, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, BarChart, HBars, Locked, Modal, Seg, Stat } from '../components/ui';
import { addDays, fmtDate, naira, pct, sum } from '../lib/format';
import { computeKpis, revenueByDay, saleRetail, saleService } from '../lib/selectors';
import { can, canEdit } from '../lib/permissions';
import { commissionBetween } from '../lib/sales';
import { METHODS } from './FrontDesk';
import { SOURCES } from '../components/booking';

const PRESETS = { 7: 'Last 7 days', 14: 'Last 14 days', 30: 'Last 30 days' };

export default function Reports() {
  const { state, role, now } = useStore();
  const L = useLookups();
  const [days, setDays] = useState(30);
  const from = addDays(now.today, -(days - 1));
  const to = now.today;
  const k = useMemo(() => computeKpis(state, from, to), [state, from, to]);
  const prev = useMemo(() => computeKpis(state, addDays(from, -days), addDays(from, -1)), [state, from, days]);
  const series = useMemo(() => revenueByDay(state, from, to), [state, from, to]);
  if (!can(role, 'finance')) return <Locked what="finance reports" />;

  const sales = state.sales.filter((s) => s.date >= from && s.date <= to);
  const byCat = {};
  sales.forEach((s) => s.items.filter((i) => i.kind === 'service').forEach((i) => { const c = L.service[i.refId]?.category ?? 'Other'; byCat[c] = (byCat[c] || 0) + i.price * i.qty; }));
  const byMethod = {};
  sales.forEach((s) => s.payments.forEach((p) => { byMethod[METHODS[p.method]] = (byMethod[METHODS[p.method]] || 0) + p.amount; }));
  // The same lines staff are paid on (Commissions), so the two always agree.
  const comm = commissionBetween(state, from, to);
  const treated = {};
  for (const l of comm) if (l.type === 'performed' || l.of === 'performed') treated[l.staffId] = (treated[l.staffId] || 0) + l.base;
  const byTherapist = state.staff.filter((s) => s.role === 'therapist').map((t) => ({ label: t.name, value: treated[t.id] || 0 }));
  const byChannel = Object.entries(SOURCES).map(([key, label]) => ({ label, value: state.bookings.filter((b) => b.date >= from && b.date <= to && b.source === key && b.status === 'completed').length }));
  const products = {};
  sales.forEach((s) => s.items.filter((i) => i.kind === 'product').forEach((i) => { products[i.name] = (products[i.name] || 0) + i.price * i.qty; }));

  // Simple P&L
  const commissions = Math.round(sum(comm.filter((l) => l.type !== 'tip'), (l) => l.amount));
  const cogs = sum(sales, (s) => sum(s.items.filter((i) => i.kind === 'product'), (i) => (L.product[i.refId]?.cost ?? 0) * i.qty));
  const backbar = (k.backbarPct / 100) * k.serviceRev;
  const expenses = sum(state.expenses.filter((e) => e.date >= from && e.date <= to), (e) => e.amount);
  const salaries = Math.round(2400000 * (days / 30));
  const profit = k.revenue - commissions - cogs - backbar - expenses - salaries;

  const KPIS = [
    ['Therapist utilization', 'Booked treatment hours ÷ available therapist hours', pct(k.utilization), '65–75%', k.utilization >= 65 && k.utilization <= 80, pct(prev.utilization)],
    ['RevPATH', 'Treatment revenue ÷ available treatment hours', naira(k.revpath), 'Track trend', k.revpath >= prev.revpath, naira(prev.revpath)],
    ['Average ticket', 'Total revenue ÷ visits', naira(k.avgTicket), 'Growing', k.avgTicket >= prev.avgTicket, naira(prev.avgTicket)],
    ['Retail-to-service ratio', 'Retail revenue ÷ service revenue', pct(k.retailRatio, 1), '10–20%', k.retailRatio >= 10, pct(prev.retailRatio, 1)],
    ['Rebooking rate', 'Visits with next booking made at checkout ÷ visits', pct(k.rebooking), '≥ 40%', k.rebooking >= 40, pct(prev.rebooking)],
    ['No-show rate', 'No-shows ÷ bookings', pct(k.noShowRate, 1), '< 5%', k.noShowRate < 5, pct(prev.noShowRate, 1)],
    ['Cancellation rate', 'Cancellations ÷ bookings', pct(k.cancelRate, 1), '< 10%', k.cancelRate < 10, pct(prev.cancelRate, 1)],
    ['Online booking share', 'Website + WhatsApp bookings ÷ all bookings', pct(k.onlineShare), '≥ 40%', k.onlineShare >= 40, pct(prev.onlineShare)],
    ['New vs returning', 'Clients first seen in period vs repeat', `${k.newClients} / ${k.returningClients}`, 'Balanced', true, `${prev.newClients} / ${prev.returningClients}`],
    ['Back-bar cost %', 'Back-bar product cost ÷ service revenue', pct(k.backbarPct, 1), '5–10%', k.backbarPct <= 10, pct(prev.backbarPct, 1)],
    ['NPS', '% promoters − % detractors', String(k.nps), '≥ 60', k.nps >= 60, String(prev.nps)],
    ['Gift card liability', 'Sum of unredeemed balances', naira(k.giftLiability), 'Track', true, '—'],
  ];

  const exportCsv = () => {
    const rows = [['Date', 'Revenue', 'Services', 'Retail'], ...series.map((d) => [d.date, Math.round(d.revenue), Math.round(d.service), Math.round(d.retail)])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })); a.download = `daily-sales-${from}-to-${to}.csv`; a.click(); window.dispatchEvent(new CustomEvent('esb:file', { detail: a.download }));
  };

  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Reports</h1><p className="page-sub">{fmtDate(from)} – {fmtDate(to)} · compared with the previous {days} days</p></div>
        <div className="page-actions">
          <Seg value={days} onChange={setDays} options={Object.entries(PRESETS).map(([v, l]) => ({ value: Number(v), label: l }))} />
          <button className="btn" onClick={exportCsv}><Download size={16} />CSV</button>
          <button className="btn" onClick={() => window.print()}><Printer size={16} />Print</button>
        </div>
      </div>
      <div className="grid g-4">
        <Stat label="Net revenue" value={naira(k.revenue)} foot={`Previous ${naira(prev.revenue)}`} />
        <Stat label="Service revenue" value={naira(k.serviceRev)} foot={`${k.visits} visits`} />
        <Stat label="Retail revenue" value={naira(k.retailRev)} foot={`Incl. ${k.orders} online orders`} />
        <Stat label="Tips (passed to staff)" value={naira(k.tips)} foot="Not counted as revenue" />
      </div>
      <div className="card mt-16">
        <div className="card-head"><div className="card-title">Daily revenue</div></div>
        <div className="card-body"><BarChart ariaLabel="Daily revenue" data={series.map((d) => ({ label: fmtDate(d.date, { day: 'numeric', month: 'short' }), value: d.revenue, highlight: d.date === now.today, sub: fmtDate(d.date) }))} /></div>
      </div>
      <div className="card mt-16">
        <div className="card-head"><div><div className="card-title">KPI scorecard</div><div className="card-sub">Definitions from the specification, Section 11</div></div></div>
        <div className="table-wrap mt-12">
          <table className="table">
            <thead><tr><th>KPI</th><th>Formula</th><th className="r">This period</th><th className="r">Previous</th><th>Target</th><th>Status</th></tr></thead>
            <tbody>{KPIS.map(([n, f, v, t, ok, p]) => <tr key={n}><td className="strong small">{n}</td><td className="xs muted">{f}</td><td className="r num strong">{v}</td><td className="r num muted small">{p}</td><td className="small">{t}</td><td><Badge tone={ok ? 'good' : 'warn'} dot>{ok ? 'On track' : 'Watch'}</Badge></td></tr>)}</tbody>
          </table>
        </div>
      </div>
      <div className="grid g-2 mt-16">
        <div className="card"><div className="card-head"><div className="card-title">Service revenue by category</div></div><div className="card-body"><HBars labelWidth={130} rows={Object.entries(byCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)} /></div></div>
        <div className="card"><div className="card-head"><div className="card-title">Service revenue by therapist</div></div><div className="card-body"><HBars labelWidth={130} rows={byTherapist.sort((a, b) => b.value - a.value)} /></div></div>
        <div className="card"><div className="card-head"><div className="card-title">Takings by payment method</div></div><div className="card-body"><HBars labelWidth={150} rows={Object.entries(byMethod).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)} /></div></div>
        <div className="card"><div className="card-head"><div className="card-title">Completed visits by channel</div></div><div className="card-body"><HBars labelWidth={110} format={String} rows={byChannel.filter((c) => c.value).sort((a, b) => b.value - a.value)} /></div></div>
        <div className="card"><div className="card-head"><div className="card-title">Top retail products</div></div><div className="card-body"><HBars labelWidth={170} rows={Object.entries(products).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8)} /></div></div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Simple P&L</div><div className="card-sub">Estimate · salaries pro-rated from ₦2.4m/month base payroll</div></div></div>
          <div className="card-body">
            {[['Net revenue', k.revenue], ['Commissions', -commissions], ['Retail cost of goods', -cogs], ['Back-bar product cost', -backbar], ['Base salaries', -salaries], ['Expenses (rent, utilities, marketing…)', -expenses]].map(([l, v]) => (
              <div key={l} className="row between small" style={{ padding: '6px 0', borderBottom: '1px dashed var(--border)' }}><span>{l}</span><span className="num">{v < 0 ? `−${naira(-v)}` : naira(v)}</span></div>
            ))}
            <div className="row between" style={{ paddingTop: 10 }}><b>Operating profit</b><b className="num" style={{ color: profit < 0 ? 'var(--critical)' : 'var(--good)' }}>{naira(profit)}</b></div>
            <div className="xs muted mt-8">Labour cost {pct(((commissions + salaries) / (k.revenue || 1)) * 100)} of revenue · target 40–55%</div>
          </div>
        </div>
        <Expenses from={from} to={to} />
      </div>
    </>
  );
}

const EXPENSE_CATS = ['Rent', 'Utilities', 'Diesel / power', 'Marketing', 'Repairs & maintenance', 'Laundry', 'Refreshments', 'Transport', 'Other'];

function Expenses({ from, to }) {
  const { state, role, now } = useStore();
  const [adding, setAdding] = useState(false);
  const list = state.expenses.filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Expenses</div><div className="card-sub">{list.length} in this period · {naira(sum(list, (e) => e.amount))}</div></div>
        {canEdit(role, 'finance') && <button className="btn sm" onClick={() => setAdding(true)}><Plus size={15} />Add expense</button>}
      </div>
      <div className="list mt-8">
        {list.slice(0, 8).map((e) => (
          <div key={e.id} className="list-item">
            <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{e.category}</div><div className="xs muted truncate">{fmtDate(e.date)}{e.note ? ` · ${e.note}` : ''}</div></div>
            <span className="num small strong">{naira(e.amount)}</span>
          </div>
        ))}
        {!list.length && <div className="empty small">No expenses recorded in this period.</div>}
      </div>
      {adding && <ExpenseModal today={now.today} onClose={() => setAdding(false)} />}
    </div>
  );
}

function ExpenseModal({ today, onClose }) {
  const { run, toast } = useStore();
  const [f, setF] = useState({ date: today, category: EXPENSE_CATS[0], amount: '', note: '' });
  const [err, setErr] = useState('');
  const save = async () => {
    const r = await run('expense.add', f);
    if (r.abort) return setErr(r.error);
    toast(`${f.category} ${naira(Number(f.amount))} recorded`);
    onClose();
  };
  return (
    <Modal size="sm" title="Add expense" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!Number(f.amount)} onClick={save}>Save expense</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="ex-d">Date</label><input id="ex-d" className="input" type="date" max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field"><label htmlFor="ex-c">Category</label><select id="ex-c" className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{EXPENSE_CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="field"><label htmlFor="ex-a">Amount (₦)</label><input id="ex-a" className="input num" type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></div>
        <div className="field"><label htmlFor="ex-n">Note</label><input id="ex-n" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
