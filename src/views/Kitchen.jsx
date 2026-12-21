'use client';
import { useMemo, useState } from 'react';
import { CalendarClock, ChefHat, ClipboardList, FlaskConical, Pencil, Plus, Receipt, ShoppingBag, Wallet } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { HBars, Locked, Modal } from '../components/ui';
import { CONCERNS, salesByConcern } from '../lib/crm';
import { KpiCard } from '../components/dash';
import { Pills, SearchBox, Stepper, daysCover, productUsage } from '../components/commerce';
import { branchSales } from '../lib/brand';
import { addDays, diffDays, fmtDate, naira, num, sum } from '../lib/format';
import { access, can } from '../lib/permissions';

const COND_COLOR = { 'Acne & Pimples': 'var(--cat-4)', 'Body Healing': 'var(--cat-1)', Discolouration: 'var(--cat-2)' };
const condColor = (c) => COND_COLOR[c] ?? 'var(--cat-5)';
const initials = (n) => n.split(/\s+/).filter((w) => /[a-z]/i.test(w[0])).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export default function Kitchen() {
  const { state, role, now } = useStore();
  const [make, setMake] = useState(null);
  const [formula, setFormula] = useState(null);
  const [cond, setCond] = useState('all');
  const [q, setQ] = useState('');
  const usage = useMemo(() => productUsage(state, now.today, 30), [state, now.today]);
  const sales = useMemo(() => branchSales(state, addDays(now.today, -30), addDays(now.today, -1)).byBranch.br_kitchen, [state, now.today]);
  const [concernDays, setConcernDays] = useState(30);
  const byConcern = useMemo(() => salesByConcern(state, addDays(now.today, -concernDays), now.today), [state, now.today, concernDays]);
  if (!can(role, 'production')) return <Locked what="the Skincare Kitchen" />;
  const editable = access(role, 'production') === 'full';
  const money = can(role, 'finance');

  const products = state.products.filter((p) => p.branchId === 'br_kitchen');
  const conds = [...new Set(products.map((p) => p.category))];
  const batches = (state.batches || []).filter((b) => products.some((p) => p.id === b.productId));
  const month = batches.filter((b) => b.madeAt >= addDays(now.today, -29));
  const toMake = products.filter((p) => p.stock <= p.reorder);
  const expiring = batches.filter((b) => b.expiresAt && diffDays(b.expiresAt, now.today) <= 30 && diffDays(b.expiresAt, now.today) >= 0);
  const plan = [...products].sort((a, b) => (daysCover(a.stock, usage[a.id]) ?? 9999) - (daysCover(b.stock, usage[b.id]) ?? 9999));
  const needle = q.trim().toLowerCase();
  const shown = plan.filter((p) => (cond === 'all' || p.category === cond) && (!needle || `${p.name} ${p.category} ${p.formula ?? ''}`.toLowerCase().includes(needle)));

  const kpis = [
    { label: 'Units on the shelf', value: num(sum(products, (p) => p.stock)), sub: `${products.length} creams & products we make`, icon: ShoppingBag },
    { label: 'Need making', value: num(toMake.length), sub: toMake.length ? toMake.map((p) => p.name.split(' ').slice(0, 2).join(' ')).join(', ') : 'all stocked up', icon: FlaskConical, onClick: () => setCond('all') },
    { label: 'Batches · 30 days', value: num(month.length), sub: `${num(sum(month, (b) => b.qty))} units made`, icon: ClipboardList },
    money ? { label: 'Kitchen sales · 30 days', value: naira(sales?.rev ?? 0, { compact: true }), sub: `${num(sales?.units ?? 0)} units sold`, icon: Wallet } : { label: 'Expiring in 30 days', value: num(expiring.length), sub: 'batches to sell first', icon: CalendarClock },
  ];

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Skincare Kitchen</h1>
          <p className="cx-lede">Also called the Skin Clinic. Our own handmade creams for acne, pimples, body scabs and infections, and discolouration.</p>
        </div>
        {editable && <div className="cx-actions"><button className="btn primary" onClick={() => setMake({})}><ChefHat size={16} />Record a batch</button></div>}
      </header>
      <section className="dx-kpis" style={{ '--n': 4 }}>{kpis.map((k) => <KpiCard key={k.label} {...k} />)}</section>

      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search creams or ingredients" />
        <Pills label="Skin problem" value={cond} onChange={setCond} options={[{ value: 'all', label: 'Everything', count: products.length }, ...conds.map((c) => ({ value: c, label: c, color: condColor(c), count: products.filter((p) => p.category === c).length }))]} />
      </div>

      <div className="cx-svc-grid">
        {shown.map((p) => {
          const c = daysCover(p.stock, usage[p.id] || 0);
          const low = p.stock <= p.reorder;
          const last = batches.find((b) => b.productId === p.id);
          const max = Math.max(p.reorder * 3, p.stock, 1);
          return (
            <article key={p.id} className="dx-card cx-svc" style={{ '--c': condColor(p.category) }}>
              <div className="cx-svc-top">
                <span className="cx-glyph txt">{initials(p.name)}</span>
                <div style={{ minWidth: 0 }}><div className="cx-svc-name" style={{ cursor: 'default' }}>{p.name}</div><div className="cx-svc-meta">{p.category}</div></div>
                <div className="cx-svc-from"><small>Price</small><b className="cx-num">{naira(p.price)}</b></div>
              </div>
              <div style={{ padding: '0 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="cx-level">
                  <div className="cx-level-top"><span><b className="cx-num">{num(p.stock)}</b> <span className="cx-muted">on the shelf</span></span><span className="cx-muted">{c == null ? 'not selling yet' : c > 365 ? 'lasts 1 year+' : `lasts ~${c} days`}</span></div>
                  <div className="cx-level-track" style={{ '--c': p.stock <= 0 ? 'var(--critical)' : low ? 'var(--warn)' : 'var(--sage-500)' }}><i style={{ width: `${(p.stock / max) * 100}%` }} /><em style={{ left: `${(p.reorder / max) * 100}%` }} /></div>
                </div>
                <div className="small" style={{ color: 'var(--ink-2)', lineHeight: 1.5 }}><span className="cx-muted">Formula · </span>{p.formula || 'Not written down yet'}</div>
                {(p.concerns || []).length > 0 && <div className="row wrap" style={{ gap: 4 }}>{p.concerns.map((c, i) => <span key={c} className={`cx-tag ${i === 0 ? 'info' : ''}`} title={i === 0 ? 'Main concern (used in sales by concern)' : ''}>{c}</span>)}</div>}
              </div>
              <div className="cx-svc-foot">
                {low ? <span className={`cx-tag ${p.stock <= 0 ? 'bad' : 'warn'}`}>{p.stock <= 0 ? 'Sold out · make now' : 'Running low'}</span> : <span className="cx-tag good">Stocked</span>}
                {last && <span className="cx-tag">Last made {fmtDate(last.madeAt, { day: 'numeric', month: 'short' })}</span>}
                <span className="right">
                  {editable && <button className="btn xs ghost icon" aria-label={`Edit formula for ${p.name}`} title="Edit formula" onClick={() => setFormula(p)}><Pencil size={13} /></button>}
                  {editable && <button className={`btn xs ${low ? 'primary' : ''}`} onClick={() => setMake({ productId: p.id })}><Plus size={12} />Make {p.batchSize || 20}</button>}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      <section className="dx-card">
        <div className="dx-card-head">
          <div><div className="dx-title"><ShoppingBag size={16} />Sales by skin concern</div><div className="dx-sub">What clients buy our creams for. Each product counts under its main concern.</div></div>
          <Pills label="Period" value={concernDays} onChange={setConcernDays} options={[{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }, { value: 365, label: '12 months' }]} />
        </div>
        {byConcern.length ? (
          <div className="grid g-2" style={{ gap: 24 }}>
            <div><p className="cx-section-label">{money ? 'Sales' : 'Units sold'}</p><HBars rows={byConcern.map((r) => ({ label: r.concern, value: money ? Math.round(r.rev) : r.units }))} format={money ? (v) => naira(v, { compact: true }) : num} labelWidth={170} /></div>
            <div><p className="cx-section-label">Best seller per concern</p>
              <div className="cx-rows">{byConcern.map((r) => { const [id, n] = Object.entries(r.products).sort((a, b) => b[1] - a[1])[0]; return <div key={r.concern} className="cx-row"><div className="grow"><b>{r.concern}</b><small>{products.find((p) => p.id === id)?.name ?? '—'} · {num(n)} sold</small></div><b className="cx-num">{num(r.units)}</b></div>; })}</div>
            </div>
          </div>
        ) : <p className="small muted">No Skincare Kitchen sales in this period.</p>}
      </section>

      <section className="dx-card">
        <div className="dx-card-head"><div><div className="dx-title"><Receipt size={16} />Batch log</div><div className="dx-sub">Every batch made, with its expiry, for traceability</div></div><span className="cx-tag">{batches.length} batches</span></div>
        <div className="cx-rows">
          {batches.slice(0, 25).map((b) => {
            const p = products.find((x) => x.id === b.productId);
            const left = b.expiresAt ? diffDays(b.expiresAt, now.today) : null;
            return (
              <div key={b.id} className="cx-row">
                <span className="cx-glyph sm txt" style={{ '--c': condColor(p?.category) }}>{p ? initials(p.name) : '?'}</span>
                <div className="grow"><b>{b.number} · {p?.name ?? 'Product'}</b><small>Made {fmtDate(b.madeAt)} by {state.staff.find((s) => s.id === b.by)?.name.split(' ')[0] ?? '—'}{b.note ? ` · ${b.note}` : ''}</small></div>
                {left != null && <span className={`cx-tag ${left < 0 ? 'bad' : left <= 30 ? 'warn' : ''}`}><CalendarClock size={12} />{left < 0 ? 'Expired' : `Use by ${fmtDate(b.expiresAt, { day: 'numeric', month: 'short', year: '2-digit' })}`}</span>}
                <b className="cx-num" style={{ minWidth: 64, textAlign: 'right' }}>+{num(b.qty)}</b>
              </div>
            );
          })}
          {!batches.length && <p className="small muted">No batches recorded yet.</p>}
        </div>
      </section>

      {make && <MakeModal initial={make} products={products} onClose={() => setMake(null)} />}
      {formula && <FormulaModal p={formula} onClose={() => setFormula(null)} />}
    </div>
  );
}

function MakeModal({ initial, products, onClose }) {
  const { run, toast, now } = useStore();
  const [productId, setProductId] = useState(initial.productId ?? products.find((p) => p.stock <= p.reorder)?.id ?? products[0]?.id);
  const p = products.find((x) => x.id === productId);
  const [qty, setQty] = useState(p?.batchSize || 20);
  const [expiresAt, setExpiresAt] = useState(addDays(now.today, 120));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = (id) => { setProductId(id); setQty(products.find((x) => x.id === id)?.batchSize || 20); };
  const save = async () => {
    setBusy(true);
    const r = await run('batch.make', { productId, qty, expiresAt, note });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`${r.number}: ${qty} × ${p.name} added to stock`);
    onClose();
  };
  return (
    <Modal title="Record a batch" sub="Adds the units to stock straight away and logs the batch number for traceability." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !p || !(qty > 0)} onClick={save}><ChefHat size={15} />Add {qty} to stock</button></>}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="cx-tiles" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {products.map((x) => (
            <button key={x.id} type="button" className={`cx-tile ${x.id === productId ? 'in' : ''}`} style={{ minHeight: 96 }} onClick={() => pick(x.id)}>
              <span className="cx-tile-name">{x.name}</span>
              <span className="cx-tile-foot"><span className={`cx-stock ${x.stock <= 0 ? 'out' : x.stock <= x.reorder ? 'low' : ''}`}>{x.stock} left</span></span>
            </button>
          ))}
        </div>
        {p?.formula && <div className="callout info small"><FlaskConical size={16} /><div><b>Formula:</b> {p.formula}</div></div>}
        <div className="form-grid">
          <div className="field"><label>Units made</label><Stepper value={qty} onChange={setQty} min={1} max={5000} edit label="units" /></div>
          <div className="field"><label htmlFor="mk-e">Use by</label><input id="mk-e" className="input" type="date" min={addDays(now.today, 1)} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></div>
          <div className="field full"><label htmlFor="mk-n">Note (optional)</label><input id="mk-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. new supplier for shea butter" /></div>
        </div>
        {p && <div className="hint" style={{ margin: 0 }}>Valued at {naira(qty * p.cost)} at cost · sells for {naira(qty * p.price)}.</div>}
      </div>
    </Modal>
  );
}

function FormulaModal({ p, onClose }) {
  const { run, toast } = useStore();
  const [formula, setFormula] = useState(p.formula ?? '');
  const [batchSize, setBatchSize] = useState(p.batchSize || 20);
  const [concerns, setConcerns] = useState(p.concerns || []);
  const toggle = (c) => setConcerns(concerns.includes(c) ? concerns.filter((x) => x !== c) : [...concerns, c]);
  const save = async () => {
    const r = await run('product.formula', { id: p.id, formula, batchSize, concerns });
    if (r.abort) return toast(r.error, 'error');
    toast(`${p.name} formula saved`);
    onClose();
  };
  return (
    <Modal size="sm" title={`Formula · ${p.name}`} sub="Key ingredients, the usual batch size and the skin concerns it treats." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="field"><label htmlFor="fm-f">Key ingredients</label><textarea id="fm-f" className="textarea" rows={4} value={formula} onChange={(e) => setFormula(e.target.value)} /></div>
        <div className="field"><label>Usual batch size</label><Stepper value={batchSize} onChange={setBatchSize} min={1} max={5000} edit label="batch size" /></div>
        <div className="field"><label>Skin concerns it treats (the first one is the main one)</label>
          <div className="quick">{CONCERNS.map((c) => <button key={c} type="button" className={`chip ${concerns.includes(c) ? 'on' : ''}`} aria-pressed={concerns.includes(c)} onClick={() => toggle(c)}>{concerns[0] === c ? `★ ${c}` : c}</button>)}</div></div>
      </div>
    </Modal>
  );
}
