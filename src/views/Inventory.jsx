'use client';
import { useMemo, useState } from 'react';
import { useSearchParams } from '../lib/router';
import {
  AlertTriangle, FlaskConical, ArrowDown, ArrowUp, Boxes, CalendarClock, Check, ChevronRight, ClipboardList, Download, Equal, Mail, Minus, Package, PackageCheck, PackagePlus,
  Pencil, Phone, Plus, Receipt, ShoppingBag, SlidersHorizontal, Send, Sparkles, Trash2, Truck, Wallet,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Drawer, Locked, Modal, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { BranchPills, Pills, SearchBox, Stepper, daysCover, downloadCsv, productUsage } from '../components/commerce';
import { branchColor, useBranchFilter, useBranches } from '../lib/brand';
import { addDays, diffDays, fmtDate, fmtDateTime, naira, num, sum } from '../lib/format';
import { access } from '../lib/permissions';
import { openWhatsApp, waNumber } from '../lib/whatsapp';

const TYPE = { retail: 'Retail', backbar: 'Back-bar', consumable: 'Consumable' };
const TYPE_COLOR = { retail: 'var(--cat-1)', backbar: 'var(--cat-5)', consumable: 'var(--cat-2)' };
const REMOVE_REASONS = ['Damaged', 'Expired / waste', 'Used for staff training', 'Transfer out', 'Stock count correction'];
const ADD_REASONS = ['Found', 'Transfer in', 'Returned by client', 'Stock count correction'];
const PO_STAGES = [['draft', 'Draft', 'var(--cat-6)'], ['sent', 'Ordered', 'var(--cat-3)'], ['partial', 'Part received', 'var(--cat-2)'], ['received', 'Received', 'var(--cat-1)']];
const MOVE = { sale: ['Sale', 'var(--cat-3)', ShoppingBag], treatment: ['Treatment', 'var(--cat-4)', Sparkles], delivery: ['Delivery', 'var(--cat-1)', Truck], production: ['Made in the Kitchen', 'var(--cat-2)', FlaskConical] };

const status = (p) => (p.stock <= 0 ? 'out' : p.stock <= p.reorder ? 'low' : 'ok');
const suggestQty = (p) => Math.max(p.reorder * 2 - p.stock, p.reorder, 1);
const initials = (name) => name.split(/\s+/).filter((w) => /[a-z]/i.test(w[0])).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function StatusTag({ p }) {
  const s = status(p);
  return s === 'out' ? <span className="cx-tag bad">Out of stock</span> : s === 'low' ? <span className="cx-tag warn">Reorder</span> : <span className="cx-tag good">In stock</span>;
}
function ExpiryTag({ p, today }) {
  if (!p.expiresAt) return null;
  const d = diffDays(p.expiresAt, today);
  if (d > 60) return null;
  return <span className={`cx-tag ${d <= 14 ? 'bad' : 'warn'}`}><CalendarClock size={12} />{d < 0 ? 'Expired' : d === 0 ? 'Expires today' : `${d}d to expiry`}</span>;
}
function Level({ p }) {
  const max = Math.max(p.reorder * 3, p.stock, 1);
  const s = status(p);
  return (
    <div className="cx-level">
      <div className="cx-level-top"><span><b className="cx-num">{num(p.stock)}</b> <span className="cx-muted">{p.unit}</span></span><span className="cx-muted">reorder at {num(p.reorder)}</span></div>
      <div className="cx-level-track" style={{ '--c': s === 'out' ? 'var(--critical)' : s === 'low' ? 'var(--warn)' : 'var(--sage-500)' }}>
        <i style={{ width: `${(p.stock / max) * 100}%` }} /><em style={{ left: `${(p.reorder / max) * 100}%` }} title={`Reorder level ${p.reorder}`} />
      </div>
    </div>
  );
}
const Glyph = ({ p, size }) => <span className={`cx-glyph txt ${size ?? ''}`} style={{ '--c': TYPE_COLOR[p.type] }}>{initials(p.name)}</span>;

export default function Inventory() {
  const { state, role, now } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'stock';
  const [newPO, setNewPO] = useState(null);
  const [form, setForm] = useState(null);
  const acc = access(role, 'inventory');
  const usage = useMemo(() => productUsage(state, now.today, 30), [state, now.today]);
  if (acc === 'none') return <Locked what="inventory" />;
  const editable = acc === 'full';

  const products = state.products;
  const low = products.filter((p) => status(p) !== 'ok');
  const expiring = products.filter((p) => p.expiresAt && p.stock > 0 && diffDays(p.expiresAt, now.today) <= 60);
  const openPOs = state.purchaseOrders.filter((p) => p.status !== 'received');
  const onOrder = sum(openPOs, (po) => sum(po.items, (i) => (i.qty - i.received) * i.cost));
  const go = (t, extra = {}) => setParams({ tab: t, ...extra });

  const kpis = [
    { label: 'Stock value', value: naira(sum(products, (p) => p.stock * p.cost), { compact: true }), sub: `retail at price ${naira(sum(products.filter((p) => p.type === 'retail'), (p) => p.stock * p.price), { compact: true })}`, icon: Wallet, help: 'Everything on the shelves valued at what it cost.' },
    { label: 'Need reordering', value: num(low.length), sub: `${low.filter((p) => p.stock <= 0).length} out of stock`, icon: AlertTriangle, onClick: () => go('stock', { show: 'low' }) },
    { label: 'Expiring in 60 days', value: num(expiring.length), sub: expiring.length ? `${naira(sum(expiring, (p) => p.stock * p.cost), { compact: true })} at risk` : 'nothing at risk', icon: CalendarClock, onClick: () => go('stock', { show: 'expiring' }) },
    { label: 'On order', value: naira(onOrder, { compact: true }), sub: `${openPOs.length} open purchase order${openPOs.length === 1 ? '' : 's'}`, icon: Truck, onClick: () => go('po') },
  ];

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Inventory</h1>
          <p className="cx-lede">Stock for every ESB Brand branch: retail, treatment supplies and the Skincare Kitchen's own creams.</p>
        </div>
        {editable && <div className="cx-actions">
          <button className="btn" onClick={() => setForm('new')}><Plus size={15} />New product</button>
          <button className="btn primary" onClick={() => setNewPO({})}><PackagePlus size={15} />New purchase order</button>
        </div>}
      </header>
      <section className="dx-kpis" style={{ '--n': 4 }} aria-label="Stock at a glance">{kpis.map((k) => <KpiCard key={k.label} {...k} />)}</section>
      <Tabs value={tab} onChange={(t) => go(t)} tabs={[
        { id: 'stock', label: 'Stock on hand' }, { id: 'po', label: 'Purchase orders', count: openPOs.length || undefined },
        { id: 'count', label: 'Stock count' }, { id: 'moves', label: 'Movements' }, { id: 'suppliers', label: 'Suppliers' },
      ]} />
      {tab === 'stock' && <Stock key={params.get('q') ?? ''} initialQ={params.get('q') || ''} initialShow={params.get('show') || 'all'} usage={usage} editable={editable} onNewPO={setNewPO} onEdit={setForm} />}
      {tab === 'po' && <POs editable={editable} onNewPO={() => setNewPO({})} />}
      {tab === 'count' && <Count editable={editable} />}
      {tab === 'moves' && <Moves />}
      {tab === 'suppliers' && <Suppliers usage={usage} editable={editable} onNewPO={setNewPO} />}
      {newPO && <NewPOModal initial={newPO} onClose={() => setNewPO(null)} onCreated={() => { setNewPO(null); go('po'); }} />}
      {form && <ProductForm p={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </div>
  );
}

/* ---------------- Stock on hand ---------------- */
function Stock({ initialQ, initialShow, usage, editable, onNewPO, onEdit }) {
  const { state, now, run, toast } = useStore();
  const L = useLookups();
  const [, setParams] = useSearchParams();
  const [q, setQ] = useState(initialQ);
  const [type, setType] = useState('all');
  const [show, setShow] = useState(initialShow);
  const [sort, setSort] = useState('urgent');
  const [adjust, setAdjust] = useState(null);
  const [open, setOpen] = useState(null);
  const [branch, setBranch] = useBranchFilter();
  const branches = useBranches();
  const branchById = Object.fromEntries(branches.map((b) => [b.id, b]));
  const branchCounts = state.products.reduce((m, p) => ({ ...m, [p.branchId]: (m[p.branchId] || 0) + 1 }), {});

  const onPO = useMemo(() => {
    const m = {};
    state.purchaseOrders.filter((po) => po.status !== 'received').forEach((po) => po.items.forEach((i) => { if (i.received < i.qty) m[i.productId] = { po, qty: i.qty - i.received }; }));
    return m;
  }, [state.purchaseOrders]);

  const cover = (p) => daysCover(p.stock, usage[p.id] || 0);
  const needle = q.trim().toLowerCase();
  const isExp = (p) => p.expiresAt && p.stock > 0 && diffDays(p.expiresAt, now.today) <= 60;
  const inBranch = state.products.filter((p) => branch === 'all' || p.branchId === branch);
  const base = inBranch.filter((p) => (type === 'all' || p.type === type) && (!needle || `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(needle)));
  const list = base
    .filter((p) => show === 'all' || (show === 'low' ? status(p) !== 'ok' : show === 'out' ? status(p) === 'out' : isExp(p)))
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'value') return b.stock * b.cost - a.stock * a.cost;
      if (sort === 'used') return (usage[b.id] || 0) - (usage[a.id] || 0);
      const r = { out: 0, low: 1, ok: 2 };
      return r[status(a)] - r[status(b)] || (cover(a) ?? 9999) - (cover(b) ?? 9999) || a.name.localeCompare(b.name);
    });
  const needs = state.products.filter((p) => status(p) !== 'ok' && !onPO[p.id]);

  const autoPO = async () => {
    const r = await run('po.autoDraft', {});
    if (r.abort) return toast(r.error, 'error');
    toast(r.count ? `${r.count} draft purchase order${r.count > 1 ? 's' : ''} ready for approval` : 'Everything low is already on order');
    if (r.count) setParams({ tab: 'po' });
  };
  const exportCsv = () => downloadCsv(`stock-${now.today}.csv`, [
    ['Product', 'Brand', 'Type', 'Category', 'On hand', 'Unit', 'Reorder at', 'Used 30d', 'Days of cover', 'Cost', 'Price', 'Stock value', 'Expiry', 'Supplier'],
    ...list.map((p) => [p.name, p.brand, TYPE[p.type], p.category, p.stock, p.unit, p.reorder, usage[p.id] || 0, cover(p) ?? '', p.cost, p.price || '', p.stock * p.cost, p.expiresAt || '', L.supplier[p.supplierId]?.name ?? '']),
  ]);

  return (
    <>
      {editable && needs.length > 0 && (
        <div className="dx-card" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '14px 18px' }}>
          <span className="cx-glyph" style={{ '--c': 'var(--warn)' }}><PackagePlus size={20} /></span>
          <div style={{ flex: 1, minWidth: 220 }}>
            <b style={{ fontWeight: 650 }}>{needs.length} item{needs.length > 1 ? 's' : ''} at or below reorder level and not on order</b>
            <div className="small muted">{needs.slice(0, 4).map((p) => p.name).join(', ')}{needs.length > 4 ? ` and ${needs.length - 4} more` : ''} · about {naira(sum(needs, (p) => suggestQty(p) * p.cost), { compact: true })} to restock</div>
          </div>
          <button className="btn primary" onClick={autoPO}><PackagePlus size={15} />Draft orders by supplier</button>
        </div>
      )}
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search products, brands" />
        <BranchPills value={branch} onChange={setBranch} counts={branchCounts} />
      </div>
      <div className="cx-toolbar">
        <Pills label="Type" value={type} onChange={setType} options={[{ value: 'all', label: 'All', count: inBranch.length }, ...Object.entries(TYPE).map(([k, v]) => ({ value: k, label: v, color: TYPE_COLOR[k], count: inBranch.filter((p) => p.type === k).length }))]} />
        <span className="grow" />
        <Pills label="Status" value={show} onChange={setShow} options={[
          { value: 'all', label: 'Any status' },
          { value: 'low', label: 'Low', count: base.filter((p) => status(p) !== 'ok').length, tone: 'warn' },
          { value: 'out', label: 'Out', count: base.filter((p) => status(p) === 'out').length, tone: 'bad' },
          { value: 'expiring', label: 'Expiring', count: base.filter(isExp).length, tone: 'warn' },
        ]} />
        <select className="cx-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="urgent">Most urgent</option><option value="used">Most used</option><option value="value">Highest value</option><option value="name">A to Z</option>
        </select>
        <button className="cx-iconbtn" onClick={exportCsv} title="Export CSV" aria-label="Export CSV"><Download size={15} /></button>
      </div>

      <div className="dx-card cx-prods">
        <div className="cx-prod head" aria-hidden><span>Product</span><span>On hand</span><span className="hide-s">Cover</span><span className="hide-m">Value</span><span className="hide-l hide-m">Price · expiry</span><span /></div>
        {list.map((p) => {
          const c = cover(p);
          const po = onPO[p.id];
          return (
            <div key={p.id} className="cx-prod">
              <div className="cx-prod-name"><Glyph p={p} /><button onClick={() => setOpen(p.id)}><b>{p.name}</b><small>{branch === 'all' && branchById[p.branchId] ? <span style={{ color: branchColor(branchById[p.branchId]), fontWeight: 650 }}>{branchById[p.branchId].short} · </span> : null}{p.brand} · {TYPE[p.type]} · {p.category}</small></button></div>
              <Level p={p} />
              <div className="cx-cell hide-s">
                {c == null ? <><b className="cx-muted">—</b><small>not used in 30d</small></> : <><b style={{ color: c <= 7 ? 'var(--critical)' : c <= 21 ? 'var(--warn)' : undefined }}>{c > 365 ? '1y+' : `${c} days`}</b><small>{num(usage[p.id])} {p.unit} used · 30d</small></>}
              </div>
              <div className="cx-cell hide-m"><b className="cx-num">{naira(p.stock * p.cost, { compact: true })}</b><small>{naira(p.cost)} / {p.unit === 'pcs' ? 'unit' : p.unit}</small></div>
              <div className="cx-cell hide-l hide-m">
                {p.price ? <><b className="cx-num">{naira(p.price)}</b><small>{Math.round(((p.price - p.cost) / p.price) * 100)}% margin</small></> : <small>Not for sale</small>}
                <div className="row" style={{ gap: 4, marginTop: 4 }}>{po ? <span className="cx-tag info" title={`${po.po.number}`}><Truck size={12} />{po.qty} coming</span> : status(p) !== 'ok' ? <StatusTag p={p} /> : null}<ExpiryTag p={p} today={now.today} /></div>
              </div>
              <div className="cx-prod-actions">
                {editable && <button className="btn xs hide-s" onClick={() => setAdjust(p)}><SlidersHorizontal size={12} />Adjust</button>}
                <button className="btn xs ghost icon" aria-label={`Open ${p.name}`} onClick={() => setOpen(p.id)}><ChevronRight size={15} /></button>
              </div>
            </div>
          );
        })}
        {!list.length && <div className="cx-empty"><Boxes size={30} strokeWidth={1.5} /><b>No products match</b><span className="small">Clear the search or pick another filter.</span></div>}
      </div>

      {adjust && <AdjustModal p={adjust} onClose={() => setAdjust(null)} />}
      {open && <ProductDrawer id={open} usage={usage} onPO={onPO[open]} editable={editable} onClose={() => setOpen(null)}
        onAdjust={(p) => setAdjust(p)} onEdit={(p) => { setOpen(null); onEdit(p); }} onReorder={(p) => { setOpen(null); onNewPO({ supplierId: p.supplierId, items: { [p.id]: suggestQty(p) } }); }} />}
    </>
  );
}

function ProductDrawer({ id, usage, onPO, editable, onClose, onAdjust, onEdit, onReorder }) {
  const { state, now } = useStore();
  const L = useLookups();
  const p = L.product[id];
  if (!p) return null;
  const used = usage[p.id] || 0;
  const c = daysCover(p.stock, used);
  const sup = L.supplier[p.supplierId];
  const moves = state.stockMoves.filter((m) => m.productId === p.id).slice(0, 12);
  const usedBy = state.services.filter((s) => s.recipe.some((r) => r.productId === p.id));
  const runsOut = c != null ? addDays(now.today, c) : null;
  const orderBy = c != null && sup ? addDays(now.today, Math.max(0, c - sup.leadDays)) : null;
  return (
    <Drawer title={p.name} onClose={onClose}
      head={<div className="row" style={{ gap: 12 }}><Glyph p={p} /><div style={{ minWidth: 0 }}><div className="modal-title">{p.name}</div><div className="muted small">{p.brand} · {TYPE[p.type]} · {p.category}</div></div></div>}
      footer={editable && <>
        <button className="btn" onClick={() => onEdit(p)}><Pencil size={14} />Edit</button>
        <button className="btn" onClick={() => onAdjust(p)}><SlidersHorizontal size={14} />Adjust</button>
        <button className="btn primary" onClick={() => onReorder(p)} style={{ marginLeft: 'auto' }}><PackagePlus size={15} />Reorder {suggestQty(p)}</button>
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="row" style={{ gap: 6 }}><StatusTag p={p} /><ExpiryTag p={p} today={now.today} />{onPO && <span className="cx-tag info"><Truck size={12} />{onPO.qty} on {onPO.po.number}</span>}</div>
        <Level p={p} />
        <div className="cx-stats">
          <div className="cx-stat"><span>On hand</span><b className="cx-num">{num(p.stock)} {p.unit}</b><small>{naira(p.stock * p.cost)} at cost</small></div>
          <div className="cx-stat"><span>Used · 30d</span><b className="cx-num">{num(used)}</b><small>{used ? `${(used / 30).toFixed(1)} ${p.unit} a day` : 'not moving'}</small></div>
          <div className="cx-stat"><span>Lasts</span><b>{p.stock <= 0 ? 'Out now' : c == null ? '—' : c > 365 ? '1 year+' : `${c} days`}</b><small>{runsOut && c <= 365 ? `until ${fmtDate(runsOut, { day: 'numeric', month: 'short' })}` : 'at current rate'}</small></div>
          <div className="cx-stat"><span>Cost</span><b className="cx-num">{naira(p.cost)}</b><small>per {p.unit === 'pcs' ? 'unit' : p.unit}</small></div>
          <div className="cx-stat"><span>Price</span><b className="cx-num">{p.price ? naira(p.price) : '—'}</b><small>{p.price ? `${Math.round(((p.price - p.cost) / p.price) * 100)}% margin` : 'used in treatments'}</small></div>
          <div className="cx-stat"><span>Expiry</span><b>{p.expiresAt ? fmtDate(p.expiresAt, { day: 'numeric', month: 'short', year: '2-digit' }) : '—'}</b><small>{p.expiresAt ? `${diffDays(p.expiresAt, now.today)} days` : 'no date'}</small></div>
        </div>
        {orderBy && c <= 90 && !onPO && <div className={`callout ${orderBy <= now.today ? 'warn' : 'info'} small`}><CalendarClock size={16} /><div>{sup.name} takes {sup.leadDays} days to deliver. {orderBy <= now.today ? <b>Order now to avoid running out.</b> : <>Order by <b>{fmtDate(orderBy)}</b> to avoid running out.</>}</div></div>}
        {sup && (
          <div>
            <p className="cx-section-label">Supplier</p>
            <div className="cx-row mt-8"><span className="cx-glyph sm" style={{ '--c': 'var(--cat-3)' }}><Truck size={15} /></span><div className="grow"><b>{sup.name}</b><small>{sup.contact} · {sup.leadDays}-day lead time</small></div>
              <a className="cx-iconbtn" href={`tel:${sup.phone.replace(/\s/g, '')}`} aria-label={`Call ${sup.name}`}><Phone size={14} /></a><a className="cx-iconbtn" href={`mailto:${sup.email}`} aria-label={`Email ${sup.name}`}><Mail size={14} /></a></div>
          </div>
        )}
        {usedBy.length > 0 && (
          <div>
            <p className="cx-section-label">Used in treatments</p>
            <div className="row wrap mt-8" style={{ gap: 6 }}>{usedBy.map((s) => <span key={s.id} className="cx-tag">{s.name} {s.duration}m · {s.recipe.find((r) => r.productId === p.id).qty} {p.unit}</span>)}</div>
          </div>
        )}
        <div>
          <p className="cx-section-label">Recent movements</p>
          {moves.length ? <div className="cx-rows mt-8">{moves.map((m) => <MoveRow key={m.id} m={m} hideProduct />)}</div> : <p className="small muted mt-8">No movements recorded yet.</p>}
        </div>
      </div>
    </Drawer>
  );
}

function AdjustModal({ p, onClose }) {
  const { run, toast } = useStore();
  const [mode, setMode] = useState('remove');
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState(REMOVE_REASONS[0]);
  const [busy, setBusy] = useState(false);
  const after = mode === 'set' ? qty : Math.max(0, p.stock + (mode === 'add' ? qty : -qty));
  const delta = after - p.stock;
  const reasons = mode === 'add' ? ADD_REASONS : mode === 'remove' ? REMOVE_REASONS : ['Stock count correction'];
  const pickMode = (m) => { setMode(m); setReason((m === 'add' ? ADD_REASONS : m === 'remove' ? REMOVE_REASONS : ['Stock count correction'])[0]); setQty(m === 'set' ? p.stock : 1); };
  const save = async () => {
    setBusy(true);
    const r = await run('stock.adjust', { productId: p.id, delta, reason });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`${p.name}: ${p.stock} → ${after} ${p.unit}`);
    onClose();
  };
  return (
    <Modal size="sm" title={`Adjust ${p.name}`} sub="Every adjustment is written to the audit log with your name." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !delta} onClick={save}><Check size={15} />Save adjustment</button></>}>
      <div className="stack" style={{ gap: 16 }}>
        <Pills label="Adjustment" value={mode} onChange={pickMode} options={[{ value: 'remove', label: 'Remove', icon: Minus }, { value: 'add', label: 'Add', icon: Plus }, { value: 'set', label: 'Set to', icon: Equal }]} />
        <div className="row between" style={{ padding: '14px 16px', borderRadius: 16, background: 'var(--sage-50)' }}>
          <Stepper value={qty} onChange={setQty} min={mode === 'set' ? 0 : 1} max={mode === 'remove' ? p.stock : 100000} edit label={p.unit} />
          <div style={{ textAlign: 'right' }}><div className="xs muted">{num(p.stock)} → </div><b style={{ fontSize: 22, fontWeight: 500 }}>{num(after)} <span className="small muted">{p.unit}</span></b></div>
        </div>
        <div>
          <p className="cx-section-label">Reason</p>
          <div className="row wrap mt-8" style={{ gap: 6 }}>{reasons.map((r) => <button key={r} type="button" className={`cx-mini ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div>
        </div>
        {delta < 0 && <div className="hint">Writes off {naira(-delta * p.cost)} at cost.</div>}
      </div>
    </Modal>
  );
}

/* ---------------- Purchase orders ---------------- */
function POs({ editable, onNewPO }) {
  const { state, now } = useStore();
  const L = useLookups();
  const [open, setOpen] = useState(null);
  const total = (po) => sum(po.items, (i) => i.qty * i.cost);
  return (
    <>
      <div className="cx-board">
        {PO_STAGES.map(([st, label, color]) => {
          const list = state.purchaseOrders.filter((po) => po.status === st).slice(0, st === 'received' ? 8 : 50);
          return (
            <div key={st} className="cx-col">
              <div className="cx-col-head" style={{ '--c': color }}><span className="dot" />{label}<span className="n">{state.purchaseOrders.filter((po) => po.status === st).length} · {naira(sum(list, total), { compact: true })}</span></div>
              {list.map((po) => {
                const ordered = sum(po.items, (i) => i.qty);
                const got = sum(po.items, (i) => i.received);
                const late = po.expected && po.expected < now.today && st !== 'received';
                return (
                  <button key={po.id} className="dx-card cx-po" onClick={() => setOpen(po.id)}>
                    <div className="cx-po-top"><b>{po.number}</b>{late ? <span className="cx-tag bad">Late</span> : po.expected && st !== 'received' ? <span className="cx-tag">Due {fmtDate(po.expected, { day: 'numeric', month: 'short' })}</span> : null}</div>
                    <div className="cx-po-sup">{L.supplier[po.supplierId]?.name}</div>
                    <div className="cx-po-items">{po.items.slice(0, 3).map((i) => <span key={i.productId} className="cx-tag">{L.product[i.productId]?.name ?? 'Product'}</span>)}{po.items.length > 3 && <span className="cx-tag">+{po.items.length - 3}</span>}</div>
                    {st !== 'draft' && <span className="cx-bar" style={{ '--c': color }}><i style={{ width: `${(got / Math.max(1, ordered)) * 100}%` }} /></span>}
                    <div className="cx-po-meta"><span>{st === 'draft' ? `${po.items.length} lines · ${num(ordered)} units` : `${num(got)} of ${num(ordered)} received`}</span><b className="cx-num">{naira(total(po), { compact: true })}</b></div>
                  </button>
                );
              })}
              {!list.length && <div className="cx-col-empty">{st === 'draft' && editable ? <><span>No drafts.</span> <button className="dx-link" style={{ background: 'none', border: 0, cursor: 'pointer', display: 'inline' }} onClick={onNewPO}>Start one</button></> : 'Nothing here'}</div>}
            </div>
          );
        })}
      </div>
      {open && <PODrawer id={open} editable={editable} onClose={() => setOpen(null)} />}
    </>
  );
}

function PODrawer({ id, editable, onClose }) {
  const { state, run, toast, role, now } = useStore();
  const L = useLookups();
  const [receive, setReceive] = useState(false);
  const po = state.purchaseOrders.find((x) => x.id === id);
  if (!po) return null;
  const sup = L.supplier[po.supplierId];
  const manager = ['owner', 'manager'].includes(role);
  const total = sum(po.items, (i) => i.qty * i.cost);
  const stage = PO_STAGES.findIndex(([s]) => s === po.status);
  const act = async (name, msg) => { const r = await run(name, { id: po.id }); if (r.abort) return toast(r.error, 'error'); toast(msg); if (name === 'po.discard') onClose(); };
  return (
    <Drawer title={po.number} onClose={onClose}
      head={<div className="row" style={{ gap: 12 }}><span className="cx-glyph" style={{ '--c': PO_STAGES[stage]?.[2] }}><Receipt size={20} /></span><div><div className="modal-title">{po.number}</div><div className="muted small">{sup?.name} · created {fmtDateTime(po.createdAt)}</div></div></div>}
      footer={editable && <>
        {po.status === 'draft' && <button className="btn danger" onClick={() => act('po.discard', `${po.number} discarded`)}><Trash2 size={14} />Discard</button>}
        <span style={{ marginLeft: 'auto' }} />
        {po.status === 'draft' && (manager ? <button className="btn primary" onClick={() => act('po.approve', `${po.number} approved. Now send it to ${sup?.name}.`)}><Check size={14} />Approve order</button> : <span className="cx-tag warn">Waiting for a manager to approve</span>)}
        {['sent', 'partial'].includes(po.status) && waNumber(sup?.phone) && <button className="btn" onClick={() => openWhatsApp(sup.phone, `Hello ${sup.name}, please supply for ESB Brand, order ${po.number}:\n${po.items.map((i) => `• ${L.product[i.productId]?.name} × ${i.qty}`).join('\n')}`)}><Send size={14} />WhatsApp supplier</button>}
        {['sent', 'partial'].includes(po.status) && <button className="btn primary" onClick={() => setReceive(true)}><PackageCheck size={15} />Receive delivery</button>}
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="row" style={{ gap: 6 }}>
          {PO_STAGES.map(([s, label, c], i) => <span key={s} className={`cx-tag ${i <= stage ? 'dark' : ''}`} style={i === stage ? { background: c } : undefined}>{i < stage && <Check size={12} />}{label}</span>)}
        </div>
        <div className="cx-stats">
          <div className="cx-stat"><span>Order value</span><b className="cx-num">{naira(total)}</b><small>{po.items.length} lines</small></div>
          <div className="cx-stat"><span>Expected</span><b>{po.expected ? fmtDate(po.expected, { day: 'numeric', month: 'short' }) : '—'}</b><small>{po.expected ? (po.expected < now.today && po.status !== 'received' ? `${diffDays(now.today, po.expected)} days late` : `${sup?.leadDays}-day lead time`) : 'set on approval'}</small></div>
          <div className="cx-stat"><span>Approved by</span><b>{po.approvedBy ? L.staff[po.approvedBy]?.name.split(' ')[0] : '—'}</b><small>{po.approvedBy ? 'manager' : 'not yet'}</small></div>
        </div>
        {po.note && <div className="callout info small">{po.note}</div>}
        <div>
          <p className="cx-section-label">Lines</p>
          <div className="cx-rows mt-8">
            {po.items.map((i) => {
              const p = L.product[i.productId];
              return (
                <div key={i.productId} className="cx-row">
                  {p && <Glyph p={p} size="sm" />}
                  <div className="grow"><b>{p?.name ?? 'Product'}</b><small>{num(i.qty)} × {naira(i.cost)}{po.status !== 'draft' ? ` · ${num(i.received)} received` : ''}</small></div>
                  {po.status !== 'draft' && <span className={`cx-tag ${i.received >= i.qty ? 'good' : i.received ? 'warn' : ''}`}>{i.received >= i.qty ? 'Complete' : `${num(i.qty - i.received)} to come`}</span>}
                  <b className="cx-num" style={{ minWidth: 80, textAlign: 'right' }}>{naira(i.qty * i.cost)}</b>
                </div>
              );
            })}
          </div>
        </div>
        {sup && <div className="cx-row"><span className="cx-glyph sm" style={{ '--c': 'var(--cat-3)' }}><Truck size={15} /></span><div className="grow"><b>{sup.contact}</b><small>{sup.phone} · {sup.email}</small></div><a className="cx-iconbtn" href={`tel:${sup.phone.replace(/\s/g, '')}`} aria-label="Call supplier"><Phone size={14} /></a><a className="cx-iconbtn" href={`mailto:${sup.email}?subject=${encodeURIComponent(po.number)}`} aria-label="Email supplier"><Mail size={14} /></a></div>}
      </div>
      {receive && <ReceiveModal po={po} onClose={() => setReceive(false)} />}
    </Drawer>
  );
}

function ReceiveModal({ po, onClose }) {
  const { run, toast } = useStore();
  const L = useLookups();
  const out = po.items.map((i) => i.qty - i.received);
  const [q, setQ] = useState(out);
  const [busy, setBusy] = useState(false);
  const value = sum(po.items, (i, n) => (q[n] || 0) * i.cost);
  const partial = q.some((v, n) => v < out[n]);
  const save = async () => {
    setBusy(true);
    const r = await run('po.receive', { id: po.id, qtys: q });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(partial ? 'Part delivery received · the rest stays on order' : 'Delivery received · stock and cost prices updated');
    onClose();
  };
  return (
    <Modal title={`Receive ${po.number}`} sub="Count what actually arrived. Anything short stays on order." onClose={onClose}
      footer={<><span className="small muted" style={{ marginRight: 'auto' }}>{naira(value)} received</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !q.some(Boolean)} onClick={save}><PackageCheck size={15} />Confirm receipt</button></>}>
      <div className="row" style={{ gap: 6, marginBottom: 8 }}><button className="cx-mini" onClick={() => setQ(out)}>Everything arrived</button><button className="cx-mini" onClick={() => setQ(out.map(() => 0))}>Clear</button></div>
      <div className="cx-rows">
        {po.items.map((i, n) => {
          const p = L.product[i.productId];
          if (out[n] <= 0) return null;
          return (
            <div key={i.productId} className="cx-row">
              {p && <Glyph p={p} size="sm" />}
              <div className="grow"><b>{p?.name}</b><small>{num(out[n])} {p?.unit} outstanding · {naira(i.cost)} each</small></div>
              {q[n] < out[n] && <span className="cx-tag warn">{out[n] - q[n]} short</span>}
              <Stepper value={q[n]} onChange={(v) => setQ(q.map((x, k) => (k === n ? v : x)))} max={out[n]} edit label={p?.name ?? 'quantity'} />
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function NewPOModal({ initial, onClose, onCreated }) {
  const { state, run, toast } = useStore();
  const [supplierId, setSupplierId] = useState(initial.supplierId ?? state.suppliers[0]?.id ?? '');
  const [lines, setLines] = useState(() => Object.fromEntries(Object.entries(initial.items ?? {}).map(([id, qty]) => [id, { qty, cost: state.products.find((p) => p.id === id)?.cost ?? 0 }])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const sup = state.suppliers.find((s) => s.id === supplierId);
  const items = state.products.filter((p) => p.supplierId === supplierId).sort((a, b) => ({ out: 0, low: 1, ok: 2 }[status(a)] - { out: 0, low: 1, ok: 2 }[status(b)]) || a.name.localeCompare(b.name));
  const chosen = items.filter((p) => lines[p.id]?.qty > 0);
  const total = sum(chosen, (p) => lines[p.id].qty * lines[p.id].cost);
  const lowOnes = items.filter((p) => status(p) !== 'ok');
  const setLine = (p, patch) => setLines((ls) => ({ ...ls, [p.id]: { qty: 0, cost: p.cost, ...ls[p.id], ...patch } }));
  const pickSupplier = (id) => { setSupplierId(id); setLines({}); };
  const save = async () => {
    setBusy(true);
    const r = await run('po.create', { supplierId, note, items: chosen.map((p) => ({ productId: p.id, qty: lines[p.id].qty, cost: lines[p.id].cost })) });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`${r.number} drafted · a manager approves it before it goes to ${sup?.name}`);
    onCreated();
  };
  return (
    <Modal size="lg" title="New purchase order" sub="Drafts go to a manager for approval, then to the supplier by email." onClose={onClose}
      footer={<><span className="small" style={{ marginRight: 'auto' }}>{chosen.length} line{chosen.length === 1 ? '' : 's'} · <b className="cx-num">{naira(total)}</b></span><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !chosen.length} onClick={save}><PackagePlus size={15} />Create draft</button></>}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="form-grid">
          <div className="field"><label htmlFor="po-s">Supplier</label><select id="po-s" className="select" value={supplierId} onChange={(e) => pickSupplier(e.target.value)}>{state.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field"><label htmlFor="po-n">Note to supplier (optional)</label><input id="po-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. deliver before Friday" /></div>
        </div>
        {lowOnes.length > 0 && <div className="row between callout warn small"><span>{lowOnes.length} of this supplier's products need reordering.</span><button className="btn xs" onClick={() => lowOnes.forEach((p) => setLine(p, { qty: suggestQty(p) }))}>Add suggested amounts</button></div>}
        <div className="cx-rows">
          {items.map((p) => (
            <div key={p.id} className="cx-row" style={{ flexWrap: 'wrap' }}>
              <Glyph p={p} size="sm" />
              <div className="grow" style={{ minWidth: 160 }}><b>{p.name}</b><small>{num(p.stock)} {p.unit} on hand · reorder at {p.reorder}{status(p) !== 'ok' ? ` · suggest ${suggestQty(p)}` : ''}</small></div>
              <label className="row xs muted" style={{ gap: 6 }}>₦<input className="cx-mini-input" type="number" min="0" value={lines[p.id]?.cost ?? p.cost} onChange={(e) => setLine(p, { cost: Number(e.target.value) || 0 })} aria-label={`Unit cost for ${p.name}`} /></label>
              <Stepper value={lines[p.id]?.qty ?? 0} onChange={(v) => setLine(p, { qty: v })} max={100000} edit label={p.name} />
            </div>
          ))}
          {!items.length && <p className="small muted">This supplier has no products yet.</p>}
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- Stock count ---------------- */
function Count({ editable }) {
  const { state, run, toast } = useStore();
  const [counts, setCounts] = useState({});
  const [type, setType] = useState('retail');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const all = state.products.filter((p) => p.type === type);
  const list = all.filter((p) => !q || `${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase()));
  const has = (p) => counts[p.id] !== undefined && counts[p.id] !== '';
  const counted = all.filter(has);
  const diff = (p) => Number(counts[p.id]) - p.stock;
  const over = counted.filter((p) => diff(p) > 0);
  const short = counted.filter((p) => diff(p) < 0);
  const varianceValue = sum(counted, (p) => diff(p) * p.cost);
  const post = async () => {
    setBusy(true);
    const r = await run('stock.count', { counts: Object.fromEntries(counted.map((p) => [p.id, counts[p.id]])) });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`Count posted · ${counted.length} items · variance ${naira(varianceValue)}`);
    setCounts({});
  };
  const cols = { gridTemplateColumns: 'minmax(200px, 2fr) minmax(80px, .7fr) 150px minmax(80px, .7fr) minmax(90px, .8fr)' };
  return (
    <>
      <div className="cx-count-sum">
        <div className="cx-stat"><span>Counted</span><b>{counted.length} / {all.length}</b><span className="cx-bar mt-8"><i style={{ width: `${(counted.length / Math.max(1, all.length)) * 100}%` }} /></span></div>
        <div className="cx-stat"><span>Matches</span><b>{counted.length - over.length - short.length}</b><small>exactly as expected</small></div>
        <div className="cx-stat"><span>Short · over</span><b>{short.length} · {over.length}</b><small>items with a difference</small></div>
        <div className="cx-stat"><span>Variance at cost</span><b className="cx-num" style={{ color: varianceValue < 0 ? 'var(--critical)' : varianceValue > 0 ? 'var(--good)' : undefined }}>{varianceValue > 0 ? '+' : ''}{naira(varianceValue)}</b><small>posted as corrections</small></div>
      </div>
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Find a product to count" />
        <Pills label="Type" value={type} onChange={(t) => { setType(t); }} options={Object.entries(TYPE).map(([k, v]) => ({ value: k, label: v, color: TYPE_COLOR[k], count: state.products.filter((p) => p.type === k).length }))} />
        <span className="grow" />
        {editable && <button className="btn sm" onClick={() => setCounts((c) => ({ ...c, ...Object.fromEntries(list.filter((p) => !has(p)).map((p) => [p.id, String(p.stock)])) }))}><Equal size={14} />Rest match expected</button>}
        {editable && <button className="btn sm primary" disabled={busy || !counted.length} onClick={post}>{varianceValue !== 0 && <AlertTriangle size={14} />}Post count</button>}
      </div>
      <div className="dx-card cx-prods">
        <div className="cx-prod head" style={cols} aria-hidden><span>Product</span><span className="hide-s">Expected</span><span>Counted</span><span>Difference</span><span className="hide-m">Value</span></div>
        {list.map((p) => {
          const d = has(p) ? diff(p) : null;
          return (
            <div key={p.id} className="cx-prod" style={cols}>
              <div className="cx-prod-name"><Glyph p={p} size="sm" /><div style={{ minWidth: 0 }}><b>{p.name}</b><small>{p.brand}</small></div></div>
              <div className="cx-cell hide-s"><b className="cx-num">{num(p.stock)}</b> <span className="cx-muted">{p.unit}</span></div>
              <div className="row" style={{ gap: 4 }}>
                <input className="cx-mini-input" style={{ width: 90, height: 34, textAlign: 'right' }} type="number" min="0" inputMode="numeric" disabled={!editable} value={counts[p.id] ?? ''} placeholder="Count" aria-label={`Counted ${p.name}`}
                  onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })} />
                {editable && <button className="btn xs ghost icon" title="Matches expected" aria-label={`${p.name} matches expected`} onClick={() => setCounts({ ...counts, [p.id]: String(p.stock) })}><Equal size={13} /></button>}
              </div>
              <div className="cx-cell">{d == null ? <span className="cx-muted">—</span> : d === 0 ? <span className="cx-tag good"><Check size={12} />Match</span> : <span className={`cx-tag ${d < 0 ? 'bad' : 'info'}`}>{d > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{d > 0 ? '+' : ''}{d}</span>}</div>
              <div className="cx-cell hide-m cx-num">{d == null || d === 0 ? <span className="cx-muted">—</span> : naira(d * p.cost)}</div>
            </div>
          );
        })}
        {!list.length && <div className="cx-empty"><ClipboardList size={30} strokeWidth={1.5} /><b>Nothing to count here</b></div>}
      </div>
    </>
  );
}

/* ---------------- Movements ---------------- */
function MoveRow({ m, hideProduct }) {
  const L = useLookups();
  const [label, color, Icon] = MOVE[m.reason] ?? [m.reason, m.qty < 0 ? 'var(--critical)' : 'var(--cat-6)', SlidersHorizontal];
  const p = L.product[m.productId];
  return (
    <div className="cx-row">
      <span className="cx-move-ico" style={{ '--c': color }}><Icon size={15} /></span>
      <div className="grow"><b>{hideProduct ? label : p?.name ?? 'Product'}</b><small>{hideProduct ? '' : `${label} · `}{m.ref ? `${m.ref} · ` : ''}{new Date(m.ts).toLocaleTimeString('en-GB', { timeStyle: 'short' })}{hideProduct ? ` · ${fmtDate(new Date(m.ts).toISOString().slice(0, 10), { day: 'numeric', month: 'short' })}` : ''} · {L.staff[m.by]?.name.split(' ')[0] ?? 'System'}</small></div>
      <b className="cx-num" style={{ color: m.qty < 0 ? 'var(--critical)' : 'var(--good)' }}>{m.qty > 0 ? '+' : ''}{num(m.qty)} <span className="xs cx-muted">{p?.unit}</span></b>
    </div>
  );
}

function Moves() {
  const { state, now } = useStore();
  const L = useLookups();
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const kindOf = (m) => (MOVE[m.reason] ? m.reason : 'adjust');
  const list = state.stockMoves.filter((m) => (kind === 'all' || kindOf(m) === kind) && (!q || (L.product[m.productId]?.name ?? '').toLowerCase().includes(q.toLowerCase()))).slice(0, 300);
  const days = list.reduce((acc, m) => { const d = new Date(m.ts).toISOString().slice(0, 10); (acc[d] ||= []).push(m); return acc; }, {});
  const count = (k) => state.stockMoves.filter((m) => kindOf(m) === k).length;
  const exportCsv = () => downloadCsv(`stock-movements-${now.today}.csv`, [['Time', 'Product', 'Reason', 'Reference', 'Quantity', 'By'], ...list.map((m) => [new Date(m.ts).toISOString(), L.product[m.productId]?.name ?? '', m.reason, m.ref ?? '', m.qty, L.staff[m.by]?.name ?? ''])]);
  return (
    <>
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Filter by product" />
        <Pills label="Kind" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All', count: state.stockMoves.length }, { value: 'sale', label: 'Sales', count: count('sale') }, { value: 'treatment', label: 'Treatments', count: count('treatment') }, { value: 'delivery', label: 'Deliveries', count: count('delivery') }, { value: 'adjust', label: 'Adjustments', count: count('adjust') }]} />
        <span className="grow" />
        <button className="cx-iconbtn" onClick={exportCsv} title="Export CSV" aria-label="Export CSV" disabled={!list.length}><Download size={15} /></button>
      </div>
      <div className="dx-card">
        {Object.entries(days).map(([d, ms]) => (
          <div key={d}>
            <div className="cx-moves-day">{d === now.today ? 'Today' : d === addDays(now.today, -1) ? 'Yesterday' : fmtDate(d)} · {ms.length} movement{ms.length > 1 ? 's' : ''}</div>
            <div className="cx-rows">{ms.map((m) => <MoveRow key={m.id} m={m} />)}</div>
          </div>
        ))}
        {!list.length && <div className="cx-empty"><Package size={30} strokeWidth={1.5} /><b>No movements yet</b><span className="small">Sales, treatments, deliveries and adjustments appear here as they happen.</span></div>}
      </div>
    </>
  );
}

/* ---------------- Suppliers ---------------- */
function Suppliers({ usage, editable, onNewPO }) {
  const { state, now } = useStore();
  return (
    <div className="cx-sup-grid">
      {state.suppliers.map((s, i) => {
        const products = state.products.filter((p) => p.supplierId === s.id);
        const low = products.filter((p) => status(p) !== 'ok');
        const open = state.purchaseOrders.filter((po) => po.supplierId === s.id && po.status !== 'received');
        const late = open.filter((po) => po.expected && po.expected < now.today);
        const spend = sum(state.purchaseOrders.filter((po) => po.supplierId === s.id && po.status !== 'draft'), (po) => sum(po.items, (it) => it.received * it.cost));
        return (
          <article key={s.id} className="dx-card cx-sup">
            <div className="cx-sup-head">
              <span className="cx-glyph txt" style={{ '--c': `var(--cat-${(i % 6) + 1})` }}>{initials(s.name)}</span>
              <div style={{ minWidth: 0, flex: 1 }}><b>{s.name}</b><small>{s.contact} · {s.leadDays}-day lead time</small></div>
              <a className="cx-iconbtn" href={`tel:${s.phone.replace(/\s/g, '')}`} aria-label={`Call ${s.name}`} title={s.phone}><Phone size={14} /></a>
              <a className="cx-iconbtn" href={`mailto:${s.email}`} aria-label={`Email ${s.name}`} title={s.email}><Mail size={14} /></a>
            </div>
            <div className="cx-sup-stats">
              <div className="cx-stat"><span>Products</span><b>{products.length}</b><small>{naira(sum(products, (p) => p.stock * p.cost), { compact: true })} on hand</small></div>
              <div className="cx-stat"><span>Open orders</span><b>{open.length}</b><small style={late.length ? { color: 'var(--critical)' } : undefined}>{late.length ? `${late.length} late` : 'none late'}</small></div>
              <div className="cx-stat"><span>Received</span><b className="cx-num">{naira(spend, { compact: true })}</b><small>all time</small></div>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              {products.slice(0, 6).map((p) => <span key={p.id} className={`cx-tag ${status(p) === 'out' ? 'bad' : status(p) === 'low' ? 'warn' : ''}`} title={`${p.stock} ${p.unit} · ${usage[p.id] || 0} used in 30d`}>{p.name}</span>)}
              {products.length > 6 && <span className="cx-tag">+{products.length - 6}</span>}
            </div>
            {editable && <button className={`btn sm ${low.length ? 'primary' : ''}`} style={{ alignSelf: 'flex-start' }} onClick={() => onNewPO({ supplierId: s.id, items: Object.fromEntries(low.map((p) => [p.id, suggestQty(p)])) })}>
              <PackagePlus size={14} />{low.length ? `Reorder ${low.length} low item${low.length > 1 ? 's' : ''}` : 'New order'}</button>}
          </article>
        );
      })}
    </div>
  );
}

/* ---------------- Product form ---------------- */
function ProductForm({ p, onClose }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState({
    name: p?.name ?? '', brand: p?.brand ?? '', type: p?.type ?? 'retail', category: p?.category ?? '', unit: p?.unit ?? 'pcs',
    price: p?.price ?? '', cost: p?.cost ?? '', reorder: p?.reorder ?? 5, supplierId: p?.supplierId ?? state.suppliers[0]?.id ?? '', expiresAt: p?.expiresAt ?? '',
    branchId: p?.branchId ?? 'br_spa',
  });
  const branchList = useBranches();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const margin = f.type === 'retail' && Number(f.price) > 0 ? Math.round(((Number(f.price) - Number(f.cost || 0)) / Number(f.price)) * 100) : null;
  const save = async () => {
    setBusy(true);
    const r = await run('product.save', { id: p?.id, fields: f });
    setBusy(false);
    if (r.abort) return setErr(r.error);
    toast(p ? `${f.name} updated` : `${f.name} added · receive a delivery or adjust to bring stock in`);
    onClose();
  };
  return (
    <Modal title={p ? `Edit ${p.name}` : 'New product'} sub={p ? 'Stock changes only through deliveries, sales, treatments and adjustments.' : 'New products start at zero stock.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim()} onClick={save}>{p ? 'Save' : 'Add product'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="pf-n">Name</label><input id="pf-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="pf-b">Brand</label><input id="pf-b" className="input" value={f.brand} onChange={set('brand')} /></div>
        <div className="field full"><label>Branch</label><Pills label="Branch" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} options={branchList.filter((b) => b.status === 'open').map((b) => ({ value: b.id, label: b.short, color: branchColor(b) }))} /></div>
        <div className="field full"><label>Type</label><Pills label="Type" value={f.type} onChange={(v) => setF({ ...f, type: v })} options={Object.entries(TYPE).map(([k, v]) => ({ value: k, label: v, color: TYPE_COLOR[k] }))} /></div>
        <div className="field"><label htmlFor="pf-c">Category</label><input id="pf-c" className="input" value={f.category} onChange={set('category')} placeholder="e.g. Skincare" list="pf-cats" />
          <datalist id="pf-cats">{[...new Set(state.products.map((x) => x.category))].map((c) => <option key={c} value={c} />)}</datalist></div>
        <div className="field"><label htmlFor="pf-u">Unit</label><select id="pf-u" className="select" value={f.unit} onChange={set('unit')}><option value="pcs">Pieces</option><option value="ml">Millilitres</option><option value="g">Grams</option></select></div>
        <div className="field"><label htmlFor="pf-s">Supplier</label><select id="pf-s" className="select" value={f.supplierId} onChange={set('supplierId')}>{state.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="field"><label htmlFor="pf-r">Reorder when stock reaches</label><input id="pf-r" className="input num" type="number" min="0" value={f.reorder} onChange={set('reorder')} /></div>
        <div className="field"><label htmlFor="pf-cost">Cost per {f.unit === 'pcs' ? 'unit' : f.unit} (₦)</label><input id="pf-cost" className="input num" type="number" min="0" value={f.cost} onChange={set('cost')} /></div>
        {f.type === 'retail' ? <div className="field"><label htmlFor="pf-p">Retail price (₦){margin != null && <span className="muted"> · {margin}% margin</span>}</label><input id="pf-p" className="input num" type="number" min="0" value={f.price} onChange={set('price')} /></div> : <div />}
        <div className="field"><label htmlFor="pf-e">Expiry date (optional)</label><input id="pf-e" className="input" type="date" value={f.expiresAt ?? ''} onChange={set('expiresAt')} /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
