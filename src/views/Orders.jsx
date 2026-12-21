'use client';
import { nowTs } from '../lib/clock';
import { useState } from 'react';
import { Check, MapPin, Package, Store, Truck } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Drawer, Empty, Locked, Person, Seg } from '../components/ui';
import { ago, fmtDateTime, naira } from '../lib/format';
import { can, canEdit } from '../lib/permissions';
import { hello, useWhatsApp } from '../lib/whatsapp';

const FLOW = ['placed', 'paid', 'packed', 'dispatched', 'delivered'];
const LABEL = { placed: 'Placed', paid: 'Paid', packed: 'Packed', dispatched: 'Dispatched', delivered: 'Delivered' };
const PICKUP_LABEL = { dispatched: 'Ready for pickup', delivered: 'Collected' };
const TONE = { placed: '', paid: 'warn', packed: 'info', dispatched: 'brand', delivered: 'good' };

export default function Orders() {
  const { state, role } = useStore();
  const L = useLookups();
  const [filter, setFilter] = useState('active');
  const [open, setOpen] = useState(null);
  if (!can(role, 'orders')) return <Locked what="online orders" />;
  const list = state.orders.filter((o) => (filter === 'active' ? o.status !== 'delivered' : filter === 'all' ? true : o.status === filter)).sort((a, b) => b.createdAt - a.createdAt);
  const count = (st) => state.orders.filter((o) => o.status === st).length;
  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Online orders</h1><p className="page-sub">Fulfilment queue shared with the website store · stock is shared with the front desk</p></div>
        <Seg value={filter} onChange={setFilter} options={[{ value: 'active', label: 'Active' }, { value: 'paid', label: `To pack (${count('paid')})` }, { value: 'packed', label: `Packed (${count('packed')})` }, { value: 'dispatched', label: 'Out' }, { value: 'all', label: 'All' }]} />
      </div>
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        {['paid', 'packed', 'dispatched', 'delivered'].map((s) => (
          <div key={s} className="card stat"><div className="stat-label">{LABEL[s]}</div><div className="stat-value">{count(s)}</div></div>
        ))}
      </div>
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Order</th><th>Client</th><th>Items</th><th>Fulfilment</th><th>Placed</th><th className="r">Total</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => setOpen(o.id)}>
                  <td className="strong">#{o.number}</td>
                  <td><Person name={L.client[o.clientId]?.name} size="sm" /></td>
                  <td className="small" style={{ maxWidth: 240 }}><span className="truncate" style={{ display: 'block' }}>{o.items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.name}`).join(', ')}</span></td>
                  <td className="small">{o.delivery === 'delivery' ? <><Truck size={13} style={{ verticalAlign: -2 }} /> {o.zone}</> : <><Store size={13} style={{ verticalAlign: -2 }} /> In-spa pickup</>}</td>
                  <td className="small muted nowrap">{ago(o.createdAt, nowTs())}</td>
                  <td className="r num strong">{naira(o.total)}</td>
                  <td><Badge tone={TONE[o.status]} dot>{o.delivery === 'pickup' ? PICKUP_LABEL[o.status] ?? LABEL[o.status] : LABEL[o.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <Empty icon={Package} title="Nothing in this queue" />}
        </div>
      </div>
      {open && <OrderDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function OrderDrawer({ id, onClose }) {
  const { state, run, toast, role } = useStore();
  const L = useLookups();
  const o = state.orders.find((x) => x.id === id);
  const [courier, setCourier] = useState(o.courier ?? 'GIG Logistics');
  const idx = FLOW.indexOf(o.status);
  const next = FLOW[idx + 1];
  const editable = canEdit(role, 'orders');
  const c = L.client[o.clientId];
  const { offer } = useWhatsApp();
  const advance = async () => {
    const r = await run('order.advance', { id, courier });
    if (r.abort) return toast(r.error, 'error');
    const verb = o.delivery === 'pickup' && next === 'dispatched' ? 'ready for pickup' : next;
    offer(`Order #${o.number} ${verb}`, c, hello(c, `your ESB order #${o.number} is now ${verb}.`));
  };
  const steps = FLOW.map((s) => (o.delivery === 'pickup' ? PICKUP_LABEL[s] ?? LABEL[s] : LABEL[s]));
  return (
    <Drawer title={`Order #${o.number}`} sub={`${fmtDateTime(o.createdAt)} · website`} onClose={onClose}
      footer={editable && next && <button className="btn primary" onClick={advance}><Check size={16} />Mark {(o.delivery === 'pickup' ? PICKUP_LABEL[next] ?? LABEL[next] : LABEL[next]).toLowerCase()}</button>}>
      <div className="steps">
        {steps.map((s, i) => <span key={s} className={`step ${i < idx ? 'done' : i === idx ? 'now' : ''}`}>{i <= idx ? <Check size={13} /> : '○'} {s}{i < steps.length - 1 && <span className="muted"> —</span>}</span>)}
      </div>
      <div className="card mt-16" style={{ padding: 14 }}>
        <Person name={c.name} sub={`${c.phone} · ${c.email}`} />
        {o.delivery === 'delivery' ? <div className="small mt-12 row"><MapPin size={14} className="muted" />{o.address} · {o.zone}</div> : <div className="small mt-12 row"><Store size={14} className="muted" />Pickup at the spa reception</div>}
        {o.giftMessage && <div className="callout info mt-12">Gift message: “{o.giftMessage}”</div>}
      </div>
      <div className="section-title">Items</div>
      {o.items.map((i, n) => {
        const p = L.product[i.productId];
        return (
          <div key={n} className="row between small" style={{ padding: '6px 0' }}>
            <span>{i.qty} × {i.name} {p && <span className="xs muted">· {p.stock} left in shared stock</span>}</span><span className="num">{naira(i.price * i.qty)}</span>
          </div>
        );
      })}
      {o.fee > 0 && <div className="row between small muted" style={{ padding: '6px 0' }}><span>Delivery ({o.zone})</span><span className="num">{naira(o.fee)}</span></div>}
      <div className="divider" />
      <div className="row between"><b>Total paid</b><b className="num">{naira(o.total)}</b></div>
      {next === 'dispatched' && o.delivery === 'delivery' && editable && (
        <div className="field mt-16"><label>Courier</label><select className="select" value={courier} onChange={(e) => setCourier(e.target.value)}><option>GIG Logistics</option><option>Kwik</option><option>In-house rider</option></select></div>
      )}
      {o.courier && <div className="small muted mt-12">Courier: {o.courier}</div>}
    </Drawer>
  );
}
