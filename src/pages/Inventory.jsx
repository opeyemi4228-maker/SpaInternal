import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ClipboardList, PackagePlus, Pencil, Plus, Search, SlidersHorizontal, Send, Truck } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Locked, Modal, Stat, Tabs } from '../components/ui';
import { diffDays, fmtDate, fmtDateTime, naira, num, sum } from '../lib/format';
import { access } from '../lib/permissions';

const TYPE = { retail: 'Retail', backbar: 'Back-bar', consumable: 'Consumable' };
const REASONS = ['Stock count correction', 'Damaged', 'Expired / waste', 'Used for staff training', 'Found', 'Transfer in', 'Transfer out'];

export default function Inventory() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'stock';
  const acc = access(role, 'inventory');
  if (acc === 'none') return <Locked what="inventory" />;
  return (
    <>
      <div className="page-head"><div><h1 className="page-title">Inventory</h1><p className="page-sub">One stock count shared by front desk, treatments and the online store</p></div></div>
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ id: 'stock', label: 'Stock on hand' }, { id: 'po', label: 'Purchase orders' }, { id: 'count', label: 'Stock count' }, { id: 'moves', label: 'Movements' }, { id: 'suppliers', label: 'Suppliers' }]} />
      {tab === 'stock' && <Stock initialQ={params.get('q') || ''} />}
      {tab === 'po' && <POs />}
      {tab === 'count' && <Count />}
      {tab === 'moves' && <Moves />}
      {tab === 'suppliers' && <Suppliers />}
    </>
  );
}

function Stock({ initialQ }) {
  const { state, now, run, toast, role } = useStore();
  const [, setParams] = useSearchParams();
  const [q, setQ] = useState(initialQ);
  const [type, setType] = useState('all');
  const [onlyLow, setOnlyLow] = useState(false);
  const [adjust, setAdjust] = useState(null);
  const [edit, setEdit] = useState(null);
  const editable = access(role, 'inventory') === 'full';
  const list = state.products.filter((p) => (type === 'all' || p.type === type) && (!onlyLow || p.stock <= p.reorder) && p.name.toLowerCase().includes(q.toLowerCase()));
  const low = state.products.filter((p) => p.stock <= p.reorder);
  const retailValue = sum(state.products.filter((p) => p.type === 'retail'), (p) => p.stock * p.cost);
  const totalValue = sum(state.products, (p) => p.stock * p.cost);
  const expiring = state.products.filter((p) => p.expiresAt && diffDays(p.expiresAt, now.today) <= 60 && p.stock > 0);

  const autoPO = async () => {
    const r = await run('po.autoDraft', {});
    if (r.abort) return toast(r.error, 'error');
    const n = r.count;
    toast(n ? `${n} draft purchase order${n > 1 ? 's' : ''} created for approval` : 'Low-stock items are already on open purchase orders');
    if (n) setParams({ tab: 'po' });
  };

  return (
    <>
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <Stat label="Stock value (cost)" value={naira(totalValue)} foot={`Retail ${naira(retailValue)}`} />
        <Stat label="Below reorder level" value={low.length} foot={`${low.filter((p) => p.stock === 0).length} out of stock`} />
        <Stat label="Expiring in 60 days" value={expiring.length} foot={expiring.map((p) => p.name).join(', ') || 'None'} />
        <Stat label="Open purchase orders" value={state.purchaseOrders.filter((p) => p.status !== 'received').length} foot="Draft, sent or partially received" />
      </div>
      <div className="card">
        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className="row wrap" style={{ gap: 10 }}>
            <div className="input-icon" style={{ width: 260 }}><Search size={15} /><input className="input" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="seg">{[['all', 'All'], ['retail', 'Retail'], ['backbar', 'Back-bar'], ['consumable', 'Consumables']].map(([k, v]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{v}</button>)}</div>
            <label className="check small"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />Only low stock</label>
            <div className="row" style={{ marginLeft: 'auto' }}>
              {editable && low.length > 0 && <button className="btn sm primary" onClick={autoPO}><PackagePlus size={15} />Draft POs for low stock</button>}
              {editable && <button className="btn sm" onClick={() => setEdit('new')}><Plus size={15} />New product</button>}
            </div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Product</th><th>Type</th><th className="r">On hand</th><th className="r">Reorder at</th><th>Status</th><th className="r">Cost</th><th className="r">Price</th><th className="r">Value</th><th>Expiry</th>{editable && <th />}</tr></thead>
            <tbody>
              {list.map((p) => {
                const d = p.expiresAt ? diffDays(p.expiresAt, now.today) : null;
                return (
                  <tr key={p.id}>
                    <td><div className="strong small">{p.name}</div><div className="xs muted">{p.brand} · {p.category}</div></td>
                    <td><Badge>{TYPE[p.type]}</Badge></td>
                    <td className="r num strong">{num(p.stock)} <span className="xs muted">{p.unit}</span></td>
                    <td className="r num muted">{num(p.reorder)}</td>
                    <td>{p.stock === 0 ? <Badge tone="critical" dot>Out of stock</Badge> : p.stock <= p.reorder ? <Badge tone="warn" dot>Reorder</Badge> : <Badge tone="good" dot>OK</Badge>}</td>
                    <td className="r num small">{naira(p.cost)}</td>
                    <td className="r num small">{p.price ? naira(p.price) : <span className="muted">—</span>}</td>
                    <td className="r num small">{naira(p.stock * p.cost)}</td>
                    <td className="small">{d == null ? <span className="muted">—</span> : <span style={{ color: d <= 60 ? 'var(--warn)' : undefined }}>{fmtDate(p.expiresAt, { day: 'numeric', month: 'short', year: '2-digit' })}{d <= 60 ? ` · ${d}d` : ''}</span>}</td>
                    {editable && <td className="r nowrap"><button className="btn xs" onClick={() => setAdjust(p)}><SlidersHorizontal size={12} />Adjust</button> <button className="btn xs ghost icon" aria-label={`Edit ${p.name}`} title="Edit details" onClick={() => setEdit(p)}><Pencil size={12} /></button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!list.length && <Empty title="No products match" />}
        </div>
      </div>
      {adjust && <AdjustModal p={adjust} onClose={() => setAdjust(null)} />}
      {edit && <ProductForm p={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function AdjustModal({ p, onClose }) {
  const { run, toast } = useStore();
  const [delta, setDelta] = useState(-1);
  const [reason, setReason] = useState(REASONS[1]);
  const after = Math.max(0, p.stock + Number(delta));
  return (
    <Modal size="sm" title={`Adjust ${p.name}`} sub={`Currently ${p.stock} ${p.unit}. Every adjustment is written to the audit log.`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!Number(delta)} onClick={async () => { const r = await run('stock.adjust', { productId: p.id, delta: Number(delta), reason }); if (r.abort) return toast(r.error, 'error'); toast(`${p.name}: ${p.stock} → ${after}`); onClose(); }}>Save adjustment</button></>}>
      <div className="form-grid">
        <div className="field"><label>Change (+/−)</label><input className="input num" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} /></div>
        <div className="field"><label>New quantity</label><div className="input row" style={{ background: 'var(--surface-2)' }}>{after} {p.unit}</div></div>
        <div className="field full"><label>Reason (required)</label><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
      </div>
    </Modal>
  );
}

function POs() {
  const { state, run, toast, role } = useStore();
  const L = useLookups();
  const [receive, setReceive] = useState(null);
  const editable = access(role, 'inventory') === 'full';
  const TONE = { draft: '', sent: 'info', partial: 'warn', received: 'good' };
  return (
    <div className="stack">
      {state.purchaseOrders.map((po) => {
        const total = sum(po.items, (i) => i.qty * i.cost);
        return (
          <div key={po.id} className="card">
            <div className="card-head">
              <div><div className="card-title">{po.number} · {L.supplier[po.supplierId]?.name}</div><div className="card-sub">Created {fmtDateTime(po.createdAt)}{po.expected ? ` · expected ${fmtDate(po.expected)}` : ''} · {naira(total)}</div></div>
              <div className="row">
                <Badge tone={TONE[po.status]} dot>{po.status}</Badge>
                {editable && po.status === 'draft' && (role === 'manager' || role === 'owner' ? <button className="btn sm primary" onClick={async () => { const r = await run('po.approve', { id: po.id }); toast(r.abort ? r.error : `${po.number} approved and sent to ${L.supplier[po.supplierId]?.name} by email`, r.abort ? 'error' : 'ok'); }}><Send size={14} />Approve & send</button>
                  : <Badge tone="warn">Awaiting manager approval</Badge>)}
                {editable && ['sent', 'partial'].includes(po.status) && <button className="btn sm primary" onClick={() => setReceive(po)}><Truck size={14} />Receive delivery</button>}
              </div>
            </div>
            <div className="table-wrap mt-12">
              <table className="table">
                <thead><tr><th>Item</th><th className="r">Ordered</th><th className="r">Received</th><th className="r">Unit cost</th><th className="r">Line total</th></tr></thead>
                <tbody>{po.items.map((i) => (
                  <tr key={i.productId}><td className="small">{L.product[i.productId]?.name}</td><td className="r num">{num(i.qty)}</td>
                    <td className="r num" style={{ color: i.received < i.qty && po.status !== 'draft' ? 'var(--warn)' : undefined }}>{num(i.received)}</td><td className="r num">{naira(i.cost)}</td><td className="r num">{naira(i.qty * i.cost)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        );
      })}
      {receive && <ReceiveModal po={receive} onClose={() => setReceive(null)} />}
    </div>
  );
}

function ReceiveModal({ po, onClose }) {
  const { run, toast } = useStore();
  const L = useLookups();
  const [q, setQ] = useState(po.items.map((i) => i.qty - i.received));
  return (
    <Modal title={`Goods received · ${po.number}`} sub="Enter what actually arrived. Partial deliveries stay open until complete." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { const r = await run('po.receive', { id: po.id, qtys: q }); if (r.abort) return toast(r.error, 'error'); toast('Delivery received · stock and cost prices updated'); onClose(); }}>Confirm receipt</button></>}>
      {po.items.map((i, n) => (
        <div key={i.productId} className="row between" style={{ padding: '8px 0', borderBottom: '1px dashed var(--border)' }}>
          <div><div className="small strong">{L.product[i.productId]?.name}</div><div className="xs muted">Outstanding {num(i.qty - i.received)} {L.product[i.productId]?.unit}</div></div>
          <input className="input sm num" type="number" style={{ width: 110 }} min="0" max={i.qty - i.received} value={q[n]} onChange={(e) => setQ(q.map((x, k) => (k === n ? Math.min(i.qty - i.received, Math.max(0, Number(e.target.value))) : x)))} />
        </div>
      ))}
    </Modal>
  );
}

function Count() {
  const { state, run, toast, role } = useStore();
  const [counts, setCounts] = useState({});
  const [type, setType] = useState('retail');
  const editable = access(role, 'inventory') === 'full';
  const list = state.products.filter((p) => p.type === type);
  const counted = list.filter((p) => counts[p.id] !== undefined && counts[p.id] !== '');
  const varianceValue = sum(counted, (p) => (Number(counts[p.id]) - p.stock) * p.cost);
  const post = async () => {
    const r = await run('stock.count', { counts: Object.fromEntries(counted.map((p) => [p.id, counts[p.id]])) });
    if (r.abort) return toast(r.error, 'error');
    toast(`Stock count posted · ${counted.length} items · variance ${naira(varianceValue)}`);
    setCounts({});
  };
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title"><ClipboardList size={16} style={{ verticalAlign: -3 }} /> Cycle count</div><div className="card-sub">Expected vs actual, valued at cost</div></div>
        <div className="seg">{Object.entries(TYPE).map(([k, v]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{v}</button>)}</div>
      </div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>Product</th><th className="r">Expected</th><th className="r">Counted</th><th className="r">Variance</th><th className="r">Value</th></tr></thead>
          <tbody>
            {list.map((p) => {
              const c = counts[p.id];
              const d = c === undefined || c === '' ? null : Number(c) - p.stock;
              return (
                <tr key={p.id}>
                  <td className="small strong">{p.name}</td>
                  <td className="r num">{num(p.stock)} <span className="xs muted">{p.unit}</span></td>
                  <td className="r"><input className="input sm num" style={{ width: 110, textAlign: 'right' }} type="number" min="0" disabled={!editable} value={c ?? ''} onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })} /></td>
                  <td className="r num strong" style={{ color: d ? 'var(--critical)' : d === 0 ? 'var(--good)' : undefined }}>{d == null ? '—' : d > 0 ? `+${d}` : d}</td>
                  <td className="r num">{d == null ? '—' : naira(d * p.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card-body row between">
        <span className="small">{counted.length} counted · variance value <b className="num" style={{ color: varianceValue ? 'var(--critical)' : undefined }}>{naira(varianceValue)}</b></span>
        {editable && <button className="btn primary" disabled={!counted.length} onClick={post}>{varianceValue !== 0 && <AlertTriangle size={15} />}Post count</button>}
      </div>
    </div>
  );
}

function Moves() {
  const { state } = useStore();
  const L = useLookups();
  const R = { treatment: ['Treatment', 'brand'], sale: ['Sale', 'info'], delivery: ['Delivery', 'good'] };
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">Stock movements</div><div className="card-sub">Automatic back-bar deductions, sales, deliveries and adjustments made in this session</div></div></div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>Time</th><th>Product</th><th>Reason</th><th>Reference</th><th className="r">Qty</th><th>By</th></tr></thead>
          <tbody>
            {state.stockMoves.slice(0, 100).map((m) => (
              <tr key={m.id}>
                <td className="small nowrap">{fmtDateTime(m.ts)}</td><td className="small strong">{L.product[m.productId]?.name}</td>
                <td><Badge tone={R[m.reason]?.[1] ?? 'warn'}>{R[m.reason]?.[0] ?? m.reason}</Badge></td><td className="small muted">{m.ref ?? '—'}</td>
                <td className="r num strong" style={{ color: m.qty < 0 ? 'var(--critical)' : 'var(--good)' }}>{m.qty > 0 ? '+' : ''}{num(m.qty)} <span className="xs muted">{L.product[m.productId]?.unit}</span></td>
                <td className="small muted">{L.staff[m.by]?.name.split(' ')[0]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!state.stockMoves.length && <Empty title="No movements yet">Complete a treatment, make a sale or adjust stock and it appears here.</Empty>}
      </div>
    </div>
  );
}

function Suppliers() {
  const { state } = useStore();
  return (
    <div className="grid g-2">
      {state.suppliers.map((s) => {
        const products = state.products.filter((p) => p.supplierId === s.id);
        return (
          <div key={s.id} className="card" style={{ padding: 18 }}>
            <div className="strong">{s.name}</div>
            <div className="small muted">{s.contact} · {s.phone} · {s.email}</div>
            <div className="small mt-8">Lead time {s.leadDays} days · {products.length} products</div>
            <div className="tag-row mt-8">{products.slice(0, 6).map((p) => <Badge key={p.id}>{p.name}</Badge>)}</div>
          </div>
        );
      })}
    </div>
  );
}

function ProductForm({ p, onClose }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState({
    name: p?.name ?? '', brand: p?.brand ?? '', type: p?.type ?? 'retail', category: p?.category ?? '', unit: p?.unit ?? 'pcs',
    price: p?.price ?? '', cost: p?.cost ?? '', reorder: p?.reorder ?? 5, supplierId: p?.supplierId ?? state.suppliers[0]?.id ?? '', expiresAt: p?.expiresAt ?? '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    const r = await run('product.save', { id: p?.id, fields: f });
    setBusy(false);
    if (r.abort) return setErr(r.error);
    toast(p ? `${f.name} updated` : `${f.name} added · count it in with a delivery or adjustment`);
    onClose();
  };
  return (
    <Modal title={p ? `Edit ${p.name}` : 'New product'} sub={p ? 'Stock levels change only through deliveries, sales, treatments and adjustments.' : 'New products start at zero stock.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim()} onClick={save}>{p ? 'Save' : 'Add product'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="pf-n">Name</label><input id="pf-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="pf-b">Brand</label><input id="pf-b" className="input" value={f.brand} onChange={set('brand')} /></div>
        <div className="field"><label htmlFor="pf-t">Type</label><select id="pf-t" className="select" value={f.type} onChange={set('type')}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="field"><label htmlFor="pf-c">Category</label><input id="pf-c" className="input" value={f.category} onChange={set('category')} placeholder="e.g. Skincare" /></div>
        <div className="field"><label htmlFor="pf-u">Unit</label><select id="pf-u" className="select" value={f.unit} onChange={set('unit')}><option value="pcs">Pieces</option><option value="ml">Millilitres</option><option value="g">Grams</option></select></div>
        <div className="field"><label htmlFor="pf-s">Supplier</label><select id="pf-s" className="select" value={f.supplierId} onChange={set('supplierId')}>{state.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="field"><label htmlFor="pf-cost">Cost per unit (₦)</label><input id="pf-cost" className="input num" type="number" value={f.cost} onChange={set('cost')} /></div>
        {f.type === 'retail' && <div className="field"><label htmlFor="pf-p">Retail price (₦)</label><input id="pf-p" className="input num" type="number" value={f.price} onChange={set('price')} /></div>}
        <div className="field"><label htmlFor="pf-r">Reorder at</label><input id="pf-r" className="input num" type="number" value={f.reorder} onChange={set('reorder')} /></div>
        <div className="field"><label htmlFor="pf-e">Expiry date (optional)</label><input id="pf-e" className="input" type="date" value={f.expiresAt ?? ''} onChange={set('expiresAt')} /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
