'use client';
import { useMemo, useState } from 'react';
import { BadgeCheck, Download, Lock, MessageSquareWarning, Percent, Target, Unlock, Wallet } from 'lucide-react';
import { useSearchParams } from '../lib/router';
import { useStore, useLookups } from '../store/store';
import { Avatar, Drawer, Locked, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Bar, downloadCsv } from '../components/commerce';
import { addDays, fmtDate, fmtDateTime, naira } from '../lib/format';
import { ROLES, access, can } from '../lib/permissions';
import { COMMISSION_CATEGORIES, CREDIT_RULES, LINE_TYPES, commissionLines, monthRange, rulesAt, sellers, summarise, targetFor } from '../lib/sales';

const monthLabel = (m) => fmtDate(`${m}-01`, { month: 'long', year: 'numeric' });
const STATUS = { open: ['Open', 'info'], closed: ['Closed · waiting approval', 'warn'], approved: ['Approved for payroll', 'good'] };

export default function Commissions() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const thisMonth = now.today.slice(0, 7);
  const months = useMemo(() => { const out = []; let d = `${thisMonth}-01`; for (let i = 0; i < 6; i++) { out.push(d.slice(0, 7)); d = addDays(d, -1).slice(0, 7) + '-01'; } return out; }, [thisMonth]);
  const month = months.includes(params.get('m')) ? params.get('m') : thisMonth;
  const lines = useMemo(() => commissionLines(state, month), [state, month]);
  const sum = useMemo(() => summarise(lines), [lines]);
  if (!can(role, 'commissions') && !can(role, 'commissionRun')) return <Locked what="commissions" />;
  const team = access(role, 'commissions') === 'full' || can(role, 'commissionRun');
  const earns = ['sales', 'therapist'].includes(role) || !!sum[user.id];
  const tab = params.get('tab') || (earns && !team ? 'mine' : team ? 'statements' : 'mine');
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); n.set(k, v); return n; });
  const tabs = [
    ...(earns ? [{ id: 'mine', label: 'My commission' }] : []),
    ...(team ? [{ id: 'statements', label: 'Statements' }] : []),
    ...(can(role, 'commissionRun') ? [{ id: 'targets', label: 'Targets' }] : []),
    ...(can(role, 'settings') ? [{ id: 'rules', label: 'Rules & rates' }] : []),
  ];
  const period = (state.commissionPeriods || []).find((p) => p.id === month);
  const [label, tone] = STATUS[period?.status || 'open'];

  return (
    <div className="cx">
      <header className="cx-head">
        <div><h1 className="cx-title">Commissions</h1><p className="cx-lede">Worked out from every sale, session and refund as it happens. Earned when the money comes in.</p></div>
        <div className="cx-actions">
          <select className="select" style={{ width: 'auto' }} value={month} onChange={(e) => set('m', e.target.value)} aria-label="Month">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}{m === thisMonth ? ' (so far)' : ''}</option>)}</select>
          <span className={`cx-tag ${tone}`} style={{ height: 36, padding: '0 14px' }}>{label}</span>
        </div>
      </header>
      {tabs.length > 1 && <Tabs value={tab} onChange={(t) => set('tab', t)} tabs={tabs} />}
      {tab === 'mine' && <Mine lines={lines.filter((l) => l.staffId === user.id)} sum={sum[user.id]} month={month} period={period} />}
      {tab === 'statements' && team && <Statements lines={lines} sum={sum} month={month} period={period} />}
      {tab === 'targets' && <Targets months={[thisMonth, addDays(monthRange(thisMonth)[1], 1).slice(0, 7)]} />}
      {tab === 'rules' && <Rules />}
    </div>
  );
}

function LineTable({ lines, onQuery }) {
  const sorted = [...lines].sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Date</th><th>Type</th><th>Client · item</th><th className="r hide-s">Base</th><th className="r hide-s">Rate</th><th className="r">Commission</th>{onQuery && <th />}</tr></thead>
        <tbody>
          {sorted.slice(0, 400).map((l, i) => (
            <tr key={`${l.ref}-${l.type}-${l.item}-${i}`}>
              <td className="nowrap">{fmtDate(l.date, { day: 'numeric', month: 'short' })}</td>
              <td><span className={`cx-tag ${l.amount < 0 ? 'bad' : l.type === 'tier' ? 'good' : ''}`}>{LINE_TYPES[l.type]}{l.share != null && l.share < 1 ? ` · ${Math.round(l.share * 100)}%` : ''}</span></td>
              <td><b className="small">{l.client}</b><div className="xs muted">{l.item} · {l.ref}</div></td>
              <td className="r num hide-s">{l.base ? naira(l.base) : '—'}</td>
              <td className="r hide-s">{l.rate}</td>
              <td className="r num strong" style={{ color: l.amount < 0 ? 'var(--critical)' : undefined }}>{naira(l.amount)}</td>
              {onQuery && <td><button className="btn xs ghost" onClick={() => onQuery(l)}>Query</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!lines.length && <div className="cx-empty"><Wallet size={30} strokeWidth={1.5} /><b>No commission this month yet</b></div>}
      {lines.length > 400 && <p className="hint" style={{ padding: 12 }}>Showing the latest 400 of {lines.length} lines. Export for the full list.</p>}
    </div>
  );
}

function Mine({ lines, sum, month, period }) {
  const { state, user, run, toast } = useStore();
  const [q, setQ] = useState(null);
  const [text, setText] = useState('');
  const target = targetFor(state, user.id, month);
  const s = sum || { total: 0, soldValue: 0, sold: 0, performed: 0, recommended: 0, tip: 0, clawback: 0, tier: 0, adjust: 0, count: 0 };
  const send = async () => { const r = await run('commission.query', { month, ref: q.ref, item: `${q.client} · ${q.item}`, text }); if (r.abort) return toast(r.error, 'error'); toast('Query sent to your manager'); setQ(null); setText(''); };
  const queries = (period?.queries || []).filter((x) => x.staffId === user.id);
  return (
    <>
      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label={period?.status === 'approved' ? 'Approved commission' : 'Commission so far'} value={naira(s.total)} sub={monthLabel(month)} icon={Wallet} />
        {user.role === 'sales' ? <KpiCard label="Sold" value={naira(s.soldValue, { compact: true })} sub={target ? `${Math.round((s.soldValue / target) * 100)}% of ${naira(target, { compact: true })} target` : 'no target set'} icon={Target} />
          : <KpiCard label="Treatments" value={s.count} sub={naira(s.performed)} icon={Target} />}
        <KpiCard label="Bonus & tips" value={naira(s.tier + s.tip)} sub={s.tier ? 'tier bonus reached' : 'no tier yet'} icon={BadgeCheck} />
        <KpiCard label="Refunds clawed back" value={naira(-s.clawback)} sub={s.adjust ? `${naira(s.adjust)} adjustments` : 'no adjustments'} icon={MessageSquareWarning} />
      </section>
      {user.role === 'sales' && target > 0 && <div className="dx-card" style={{ padding: 18 }}><div className="row between small"><b>Target progress</b><span className="muted">{naira(s.soldValue)} of {naira(target)}</span></div><div className="mt-8"><Bar value={s.soldValue / target} color={s.soldValue >= target ? 'var(--sage-700)' : 'var(--cat-2)'} /></div>{(rulesAt(state, monthRange(month)[1]).tiers || []).map((t) => <span key={t.atPct} className="cx-tag mt-8" style={{ marginRight: 6 }}>{t.atPct}% of target → +{t.extra}% on everything you sold</span>)}</div>}
      {queries.length > 0 && <div className="dx-card cx-prods">{queries.map((x) => <div key={x.id} className="cx-row" style={{ padding: '10px 12px' }}><span className={`cx-tag ${x.status === 'open' ? 'warn' : 'good'}`}>{x.status === 'open' ? 'Waiting' : x.status === 'adjusted' ? `Adjusted ${naira(x.amount)}` : 'Answered'}</span><div className="grow"><b>{x.item || x.ref}: {x.text}</b><small>{x.answer ? `Answer: ${x.answer}` : `Sent ${fmtDateTime(x.ts)}`}</small></div></div>)}</div>}
      {q && <div className="callout tk-callout"><b>Query {q.ref} · {q.item}</b><textarea className="textarea" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="What looks wrong? e.g. I sold this, not Kunle." /><div className="row" style={{ gap: 6 }}><button className="btn sm primary" disabled={!text.trim()} onClick={send}>Send query</button><button className="btn sm ghost" onClick={() => setQ(null)}>Cancel</button></div></div>}
      <div className="dx-card cx-prods"><LineTable lines={lines} onQuery={period?.status === 'approved' ? null : setQ} /></div>
    </>
  );
}

function Statements({ lines, sum, month, period }) {
  const { state, role, run, toast, now } = useStore();
  const L = useLookups();
  const [open, setOpen] = useState(null);
  const status = period?.status || 'open';
  const rows = Object.entries(sum).map(([id, v]) => ({ st: L.staff[id], id, ...v, target: targetFor(state, id, month), frozen: period?.totals?.[id] })).filter((r) => r.st).sort((a, b) => b.total - a.total);
  const total = rows.reduce((t, r) => t + r.total, 0);
  const openQ = (period?.queries || []).filter((q) => q.status === 'open').length;
  const act = async (name, ok) => { const r = await run(name, { month }); if (r.abort) return toast(r.error, 'error'); toast(ok); };
  const exportCsv = () => downloadCsv(`commission-${month}.csv`, [['Name', 'Role', 'Sold value', 'Target', 'Sales commission', 'Treatments', 'Products', 'Tips', 'Tier bonus', 'Threshold', 'Refunds', 'Adjustments', 'Total payable'],
    ...rows.map((r) => [r.st.name, ROLES[r.st.role]?.label, r.soldValue, r.target, r.sold, r.performed, r.recommended, r.tip, r.tier, r.threshold, r.clawback, r.adjust, r.total])]);
  return (
    <>
      <div className="dx-card sl-run">
        <div><p className="cx-section-label">Monthly run · {monthLabel(month)}</p><b className="cx-num" style={{ fontSize: 26, fontWeight: 400 }}>{naira(total)}</b><small className="muted"> across {rows.length} people{openQ ? ` · ${openQ} open quer${openQ > 1 ? 'ies' : 'y'}` : ''}</small></div>
        <ol className="sl-steps">
          <li className={status !== 'open' ? 'done' : 'on'}>Staff review</li><li className={status === 'closed' ? 'on' : status === 'approved' ? 'done' : ''}>Closed by manager</li><li className={status === 'approved' ? 'done' : ''}>Approved by Finance</li>
        </ol>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn" onClick={exportCsv}><Download size={14} />Payroll export</button>
          {status === 'open' && can(role, 'commissionRun') && <button className="btn primary" disabled={month >= now.today.slice(0, 7)} title={month >= now.today.slice(0, 7) ? 'The month must end first' : ''} onClick={() => act('commission.close', 'Month closed. Totals are frozen.')}><Lock size={14} />Close month</button>}
          {status === 'closed' && ['owner', 'accountant'].includes(role) && <button className="btn primary" onClick={() => act('commission.approve', 'Approved for payroll')}><BadgeCheck size={14} />Approve for payroll</button>}
          {status !== 'open' && role === 'owner' && <button className="btn ghost" onClick={() => act('commission.reopen', 'Month reopened')}><Unlock size={14} />Reopen</button>}
        </div>
      </div>
      <div className="dx-card cx-prods">
        <div className="sl-stmt head" aria-hidden><span>Person</span><span className="hide-s">Sold / target</span><span className="hide-m">Sales</span><span className="hide-m">Treatments & products</span><span className="hide-s">Refunds & adj.</span><span>Payable</span></div>
        {rows.map((r) => (
          <div key={r.id} className="sl-stmt" role="button" tabIndex={0} onClick={() => setOpen(r.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}>
            <div className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={r.st.name} /><div style={{ minWidth: 0 }}><b className="truncate" style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{r.st.name}</b><small className="muted">{ROLES[r.st.role]?.label}</small></div></div>
            <div className="cx-cell hide-s">{r.target ? <><b>{Math.round((r.soldValue / r.target) * 100)}%</b><Bar value={r.soldValue / r.target} /></> : <small>{r.soldValue ? naira(r.soldValue, { compact: true }) : '—'}</small>}</div>
            <div className="cx-cell hide-m"><b className="cx-num">{naira(r.sold + r.tier + r.threshold)}</b>{r.tier > 0 && <small>incl. {naira(r.tier)} tier bonus</small>}</div>
            <div className="cx-cell hide-m"><b className="cx-num">{naira(r.performed + r.recommended + r.tip)}</b>{r.count > 0 && <small>{r.count} treatments</small>}</div>
            <div className="cx-cell hide-s"><b className="cx-num" style={{ color: r.clawback + r.adjust < 0 ? 'var(--critical)' : undefined }}>{naira(r.clawback + r.adjust)}</b></div>
            <div className="cx-cell"><b className="cx-num" style={{ fontSize: 15 }}>{naira(r.total)}</b>{r.frozen != null && r.frozen !== r.total && <small style={{ color: 'var(--warn)' }}>frozen at {naira(r.frozen)}</small>}</div>
          </div>
        ))}
      </div>
      {open && <StatementDrawer id={open} month={month} lines={lines.filter((l) => l.staffId === open)} total={sum[open]?.total ?? 0} period={period} onClose={() => setOpen(null)} />}
    </>
  );
}

function StatementDrawer({ id, month, lines, total, period, onClose }) {
  const { run, toast, role } = useStore();
  const L = useLookups();
  const st = L.staff[id];
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [answers, setAnswers] = useState({});
  const queries = (period?.queries || []).filter((q) => q.staffId === id);
  const canRun = can(role, 'commissionRun') && period?.status !== 'approved';
  const adjust = async () => { const r = await run('commission.adjust', { month, staffId: id, amount: Number(amount), reason }); if (r.abort) return toast(r.error, 'error'); toast('Adjustment added'); setAmount(''); setReason(''); };
  const resolve = async (q) => { const a = answers[q.id] || {}; const r = await run('commission.resolve', { month, queryId: q.id, answer: a.text, amount: Number(a.amount) || 0 }); if (r.abort) return toast(r.error, 'error'); toast('Query answered'); };
  return (
    <Drawer title={st?.name} onClose={onClose} head={<div className="row" style={{ gap: 12 }}><Avatar name={st?.name} size="lg" /><div><div className="modal-title">{st?.name}</div><div className="muted small">{monthLabel(month)} · {naira(total)} payable</div></div></div>}>
      <div className="stack" style={{ gap: 18 }}>
        {queries.map((q) => (
          <div key={q.id} className={`callout tk-callout ${q.status === 'open' ? 'warn' : ''}`}>
            <div><b>Query on {q.item || q.ref}:</b> {q.text}</div>
            {q.status === 'open' && canRun ? <>
              <input className="input" placeholder="Your answer" value={answers[q.id]?.text || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: { ...answers[q.id], text: e.target.value } })} />
              <div className="row" style={{ gap: 6 }}><input className="input sm num" style={{ width: 160 }} type="number" placeholder="Adjust ₦ (optional)" value={answers[q.id]?.amount || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: { ...answers[q.id], amount: e.target.value } })} /><button className="btn sm primary" disabled={!answers[q.id]?.text} onClick={() => resolve(q)}>Answer</button></div>
            </> : <small>{q.answer ? `Answered: ${q.answer}` : 'Waiting for a manager'}</small>}
          </div>
        ))}
        {canRun && (
          <div className="callout tk-callout"><b>Add an adjustment</b><div className="row wrap" style={{ gap: 6 }}><input className="input sm num" style={{ width: 140 }} type="number" placeholder="₦ (− to deduct)" value={amount} onChange={(e) => setAmount(e.target.value)} /><input className="input sm" style={{ flex: 1, minWidth: 160 }} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} /><button className="btn sm" disabled={!Number(amount) || !reason.trim()} onClick={adjust}>Add</button></div></div>
        )}
        <LineTable lines={lines} />
      </div>
    </Drawer>
  );
}

function Targets({ months }) {
  const { state, run, toast } = useStore();
  const [vals, setVals] = useState({});
  const save = async (staffId, month) => { const v = vals[`${staffId}|${month}`]; const r = await run('target.save', { staffId, month, value: Number(v) }); if (r.abort) return toast(r.error, 'error'); toast('Target saved'); };
  return (
    <div className="dx-card cx-prods">
      <div className="sl-target head" aria-hidden><span>Advisor</span>{months.map((m) => <span key={m}>{monthLabel(m)}</span>)}</div>
      {sellers(state).map((st) => (
        <div key={st.id} className="sl-target">
          <div className="row" style={{ gap: 10 }}><Avatar name={st.name} /><b style={{ fontWeight: 600, fontSize: 13.5 }}>{st.name}</b></div>
          {months.map((m) => { const k = `${st.id}|${m}`; const cur = targetFor(state, st.id, m); return (
            <div key={m} className="row" style={{ gap: 6 }}><input className="input sm num" type="number" min="0" step="500000" value={vals[k] ?? cur} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} aria-label={`${st.name} ${monthLabel(m)}`} /><button className="btn xs" disabled={vals[k] == null || Number(vals[k]) === cur} onClick={() => save(st.id, m)}>Save</button></div>
          ); })}
        </div>
      ))}
    </div>
  );
}

function Rules() {
  const { state, run, toast, now } = useStore();
  const cur = rulesAt(state, now.today);
  const [r, setR] = useState(() => structuredClone(cur));
  const [from, setFrom] = useState(`${now.today.slice(0, 7)}-01`);
  const [note, setNote] = useState('');
  const rate = (who, k) => (e) => setR({ ...r, rates: { ...r.rates, [who]: { ...r.rates[who], [k]: e.target.value } } });
  const save = async () => { const x = await run('commission.rules', { rules: r, from, note }); if (x.abort) return toast(x.error, 'error'); toast(`New rates apply from ${fmtDate(from, { day: 'numeric', month: 'long' })}`); };
  const versions = state.commissionRules?.versions || [];
  return (
    <div className="stack" style={{ gap: 'var(--dx-gap)' }}>
      <div className="dx-card" style={{ padding: 20 }}>
        <p className="cx-section-label">Who gets the credit when someone else serves a client</p>
        <div className="sl-rules mt-12">{Object.entries(CREDIT_RULES).map(([k, v]) => <button key={k} type="button" className={`sl-rule ${r.creditRule === k ? 'on' : ''}`} onClick={() => setR({ ...r, creditRule: k })}><b>{v.label}</b><small>{v.desc}</small></button>)}</div>
        <div className="row wrap mt-12" style={{ gap: 16 }}>
          {r.creditRule === 'split' && <label className="small row" style={{ gap: 8 }}>Owner’s share <input className="input sm num" style={{ width: 80 }} type="number" min="0" max="100" value={r.splitOwnerPct} onChange={(e) => setR({ ...r, splitOwnerPct: e.target.value })} />%</label>}
          <label className="small row" style={{ gap: 8 }}><input type="checkbox" checked={r.onlineToOwner} onChange={(e) => setR({ ...r, onlineToOwner: e.target.checked })} />Online orders are credited to the client’s owner</label>
        </div>
      </div>
      <div className="dx-card" style={{ padding: 20 }}>
        <p className="cx-section-label"><Percent size={12} /> Rates</p>
        <div className="table-wrap mt-12"><table className="table">
          <thead><tr><th>Who</th>{Object.values(COMMISSION_CATEGORIES).map((c) => <th key={c} className="r">{c}</th>)}</tr></thead>
          <tbody>
            <tr><td><b>Client advisors</b><div className="xs muted">on what they sell</div></td>{Object.keys(COMMISSION_CATEGORIES).map((k) => <td key={k} className="r"><input className="input sm num" style={{ width: 80 }} type="number" min="0" max="100" step="0.5" value={r.rates.sales[k]} onChange={rate('sales', k)} aria-label={`Advisor ${k}`} /> %</td>)}</tr>
            <tr><td><b>Practitioners</b><div className="xs muted">on treatments they perform and products they recommend</div></td><td className="r"><input className="input sm num" style={{ width: 80 }} type="number" min="0" max="100" value={r.rates.therapist.service} onChange={rate('therapist', 'service')} aria-label="Practitioner treatments" /> %</td><td className="r"><input className="input sm num" style={{ width: 80 }} type="number" min="0" max="100" value={r.rates.therapist.product} onChange={rate('therapist', 'product')} aria-label="Practitioner products" /> %</td><td className="r muted">—</td><td className="r muted">—</td></tr>
          </tbody>
        </table></div>
        <p className="cx-section-label mt-12"><Target size={12} /> Target tiers and threshold</p>
        <div className="row wrap mt-8" style={{ gap: 10 }}>
          {r.tiers.map((t, i) => <span key={i} className="row" style={{ gap: 6 }}><span className="small">At</span><input className="input sm num" style={{ width: 70 }} type="number" value={t.atPct} onChange={(e) => setR({ ...r, tiers: r.tiers.map((x, j) => (j === i ? { ...x, atPct: e.target.value } : x)) })} aria-label="Tier percent" /><span className="small">% of target, +</span><input className="input sm num" style={{ width: 60 }} type="number" value={t.extra} onChange={(e) => setR({ ...r, tiers: r.tiers.map((x, j) => (j === i ? { ...x, extra: e.target.value } : x)) })} aria-label="Tier extra" /><span className="small">%</span></span>)}
          <label className="small row" style={{ gap: 6 }}>No sales commission below <input className="input sm num" style={{ width: 70 }} type="number" min="0" max="100" value={r.thresholdPct} onChange={(e) => setR({ ...r, thresholdPct: e.target.value })} />% of target</label>
        </div>
      </div>
      <div className="dx-card sl-run">
        <div className="row wrap" style={{ gap: 10 }}><label className="small row" style={{ gap: 8 }}>Applies from <input className="input sm" type="date" min={`${now.today.slice(0, 7)}-01`} value={from} onChange={(e) => setFrom(e.target.value)} /></label><input className="input sm" style={{ width: 260 }} placeholder="What changed and why" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="btn primary" onClick={save}>Save new rates</button>
      </div>
      <div className="dx-card cx-prods">{[...versions].reverse().map((v) => <div key={v.from} className="cx-row" style={{ padding: '10px 12px' }}><div className="grow"><b>From {fmtDate(v.from, { day: 'numeric', month: 'long', year: 'numeric' })} · {CREDIT_RULES[v.creditRule]?.label}</b><small>Advisors {v.rates.sales.service}% treatments, {v.rates.sales.product}% products · practitioners {v.rates.therapist.service}% · {v.note}</small></div></div>)}</div>
    </div>
  );
}
