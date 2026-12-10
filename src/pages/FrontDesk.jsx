import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Banknote, CalendarPlus, Check, CreditCard, Gift, Lightbulb, Minus, Plus, Printer, Receipt, RotateCcw, Search, Send, Sparkles, Trash2, Undo2, UserCheck,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Locked, Modal, Person, StatusBadge, Tabs } from '../components/ui';
import { BookingDrawer, ClientFlags, ClientPicker, NewBookingModal } from '../components/booking';
import { addDays, fmtDateTime, fmtTime, naira, sum, uid } from '../lib/format';
import { priceBill } from '../store/actions';
import { can } from '../lib/permissions';

export const METHODS = {
  cash: 'Cash', card: 'Card (POS)', transfer: 'Bank transfer', online: 'Online / payment link', giftcard: 'Gift card', package: 'Package credit', membership: 'Membership credit', points: 'Loyalty points',
};

export default function FrontDesk() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('checkout') ? 'pos' : params.get('tab') || 'arrivals';
  const setTab = (t) => setParams({ tab: t });
  if (!can(role, 'payments')) return <Locked what="the front desk" />;
  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Front desk</h1><p className="page-sub">Arrivals, checkout and end-of-day cash-up</p></div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'arrivals', label: 'Arrivals' }, { id: 'pos', label: 'Checkout / POS' }, { id: 'sales', label: 'Sales & refunds' }, { id: 'cashup', label: 'Cash-up' }]} />
      {tab === 'arrivals' && <Arrivals />}
      {tab === 'pos' && <POS key={params.get('checkout') || 'pos'} bookingId={params.get('checkout')} />}
      {tab === 'sales' && <Sales />}
      {tab === 'cashup' && <CashUp />}
    </>
  );
}

/* ---------------- Arrivals ---------------- */
function Arrivals() {
  const { state, now, run, toast } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const [open, setOpen] = useState(null);
  const [checkIn, setCheckIn] = useState(null);
  const [newB, setNewB] = useState(null);
  const todays = state.bookings.filter((b) => b.date === now.today).sort((a, b) => a.start - b.start);
  const groups = [
    { key: 'expected', title: 'Expected', list: todays.filter((b) => ['pending', 'booked', 'confirmed'].includes(b.status)) },
    { key: 'here', title: 'In the spa', list: todays.filter((b) => ['checked_in', 'in_treatment'].includes(b.status)) },
    { key: 'checkout', title: 'Ready for checkout', list: todays.filter((b) => b.status === 'completed' && !b.checkedOut) },
    { key: 'done', title: 'Done', list: todays.filter((b) => (b.status === 'completed' && b.checkedOut) || ['no_show', 'cancelled'].includes(b.status)) },
  ];
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 16 }}>
        <div className="row wrap">{groups.map((g) => <Badge key={g.key} tone={g.key === 'checkout' && g.list.length ? 'warn' : ''}>{g.title}: {g.list.length}</Badge>)}</div>
        <div className="row"><button className="btn" onClick={() => setNewB({ source: 'walkin' })}><Plus size={16} />Walk-in</button><button className="btn primary" onClick={() => setNewB({})}><CalendarPlus size={16} />New booking</button></div>
      </div>
      <div className="grid g-2">
        {groups.map((g) => (
          <div key={g.key} className="card">
            <div className="card-head"><div className="card-title">{g.title}</div><Badge>{g.list.length}</Badge></div>
            <div className="list mt-8" style={{ maxHeight: 460, overflowY: 'auto' }}>
              {g.list.map((b) => {
                const c = L.client[b.clientId];
                const s = L.service[b.serviceId];
                const late = now.mins - b.start;
                return (
                  <div key={b.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                    <span className="time-chip">{fmtTime(b.start).replace(' ', '')}</span>
                    <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setOpen(b.id)}>
                      <div className="row wrap"><span className="small strong">{c.name}</span><StatusBadge status={b.status} />
                        {g.key === 'expected' && late > 0 && <Badge tone={late >= 15 ? 'critical' : 'warn'}>{late}m late</Badge>}</div>
                      <div className="xs muted">{s.name} · {L.staff[b.staffId].name.split(' ')[0]} · {L.room[b.roomId].name}{b.lockerNo ? ` · Locker ${b.lockerNo}` : ''}</div>
                      {g.key !== 'done' && <div className="mt-8" style={{ marginTop: 6 }}><ClientFlags client={c} service={s} compact /></div>}
                    </div>
                    {g.key === 'expected' && b.status !== 'pending' && <button className="btn sm primary" onClick={() => setCheckIn(b)}><UserCheck size={15} />Check in</button>}
                    {g.key === 'expected' && b.status === 'pending' && <button className="btn sm" onClick={async () => { const r = await run('booking.status', { id: b.id, status: 'booked' }); toast(r.abort ? r.error : 'Deposit marked as paid', r.abort ? 'error' : 'ok'); }}>Mark paid</button>}
                    {b.status === 'checked_in' && <button className="btn sm" onClick={async () => { const r = await run('booking.status', { id: b.id, status: 'in_treatment' }); toast(r.abort ? r.error : `${c.name.split(' ')[0]} is in treatment`, r.abort ? 'error' : 'ok'); }}>Start</button>}
                    {g.key === 'checkout' && <button className="btn sm primary" onClick={() => nav(`/front-desk?checkout=${b.id}`)}><CreditCard size={15} />Checkout</button>}
                  </div>
                );
              })}
              {!g.list.length && <div className="empty small">Nobody here.</div>}
            </div>
          </div>
        ))}
      </div>
      {open && <BookingDrawer id={open} onClose={() => setOpen(null)} />}
      {newB && <NewBookingModal initial={newB} onClose={() => setNewB(null)} />}
      {checkIn && <CheckInModal b={checkIn} onClose={() => setCheckIn(null)} />}
    </>
  );
}

function CheckInModal({ b, onClose }) {
  const { state, run, toast, now } = useStore();
  const L = useLookups();
  const c = L.client[b.clientId];
  const used = state.bookings.filter((x) => x.date === now.today && x.lockerNo && ['checked_in', 'in_treatment'].includes(x.status)).map((x) => x.lockerNo);
  const free = Array.from({ length: 24 }, (_, i) => i + 1).filter((n) => !used.includes(n));
  const [locker, setLocker] = useState(free[0]);
  const [robe, setRobe] = useState('M');
  const [intakeOk, setIntakeOk] = useState(!!c.intake && c.intake.expiresAt >= now.today);
  return (
    <Modal size="sm" title={`Check in ${c.name.split(' ')[0]}`} sub={`${L.service[b.serviceId].name} · ${fmtTime(b.start)} · ${L.staff[b.staffId].name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => {
        const r = await run('booking.checkIn', { id: b.id, lockerNo: locker, robe, intakeSigned: intakeOk });
        if (r.abort) return toast(r.error, 'error');
        toast(`${c.name.split(' ')[0]} checked in · ${L.staff[b.staffId].name.split(' ')[0]} notified`); onClose();
      }}><Check size={16} />Check in</button></>}>
      <ClientFlags client={c} service={L.service[b.serviceId]} />
      <div className="form-grid mt-16">
        <div className="field"><label>Locker</label><select className="select" value={locker} onChange={(e) => setLocker(Number(e.target.value))}>{free.map((n) => <option key={n}>{n}</option>)}</select></div>
        <div className="field"><label>Robe size</label><select className="select" value={robe} onChange={(e) => setRobe(e.target.value)}>{['S', 'M', 'L', 'XL'].map((n) => <option key={n}>{n}</option>)}</select></div>
      </div>
      {(!c.intake || c.intake.expiresAt < now.today) && (
        <label className="check mt-16"><input type="checkbox" checked={intakeOk} onChange={(e) => setIntakeOk(e.target.checked)} />Intake & consent form signed on tablet</label>
      )}
      {c.preferences?.refreshment && <div className="callout info mt-16"><Sparkles size={16} />Offer {c.preferences.refreshment.toLowerCase()} · prefers a {c.preferences.temperature?.toLowerCase()} room</div>}
    </Modal>
  );
}

/* ---------------- POS ---------------- */
function POS({ bookingId }) {
  const { state, run, toast, role, now } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const initialBooking = bookingId ? state.bookings.find((b) => b.id === bookingId) : null;
  const visit = initialBooking ? state.bookings.filter((b) => b.date === initialBooking.date && b.clientId === initialBooking.clientId && !b.checkedOut && ['completed', 'in_treatment', 'checked_in'].includes(b.status)) : [];
  const [clientId, setClientId] = useState(initialBooking?.clientId ?? '');
  const [lines, setLines] = useState(() => visit.map((b) => ({ key: b.id, kind: 'service', refId: b.serviceId, bookingId: b.id, name: L.service[b.serviceId].name, price: b.price, qty: 1, staffId: b.staffId })));
  const [catTab, setCatTab] = useState('products');
  const [q, setQ] = useState('');
  const [discountPct, setDiscountPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [promo, setPromo] = useState('');
  const [tip, setTip] = useState(0);
  const [payments, setPayments] = useState([]);
  const [done, setDone] = useState(null);
  const [gc, setGc] = useState({ amount: 50000, recipient: '' });

  const client = L.client[clientId];
  // Same pricing the server uses; the server re-prices from the catalog when the sale is saved.
  const items = lines.map(({ key, name, ...l }) => l);
  const bill = priceBill(state, { items, promo, discountPct, tip });
  const { deposit = 0, subtotal = 0, discount = 0, vat = 0, total = 0 } = bill.abort ? {} : bill;
  const promoObj = bill.abort ? null : bill.promo;
  const paid = deposit + sum(payments, (p) => Number(p.amount) || 0);
  const due = total - paid;
  const limit = state.settings.frontDeskDiscountLimit;
  const recommended = lines.filter((l) => l.bookingId).flatMap((l) => state.bookings.find((b) => b.id === l.bookingId)?.recommended ?? []).filter((id) => !lines.some((l) => l.refId === id));
  const credits = client ? state.credits.filter((c) => c.clientId === client.id && c.status === 'active' && c.creditsLeft > 0) : [];
  const readyList = state.bookings.filter((b) => b.date === now.today && b.status === 'completed' && !b.checkedOut);

  const addLine = (l) => setLines((ls) => {
    const ex = ls.find((x) => x.kind === l.kind && x.refId === l.refId && !x.bookingId && l.kind !== 'giftcard');
    if (ex) return ls.map((x) => (x === ex ? { ...x, qty: x.qty + 1 } : x));
    return [...ls, { key: uid('ln'), qty: 1, ...l }];
  });
  const setDiscount = (v) => setDiscountPct(Math.max(0, Math.min(100, Number(v) || 0)));
  const needsPin = !promoObj && discountPct > limit && !['owner', 'manager'].includes(role);
  const addPayment = (method) => setPayments((p) => [...p, { key: uid('p'), method, amount: Math.max(0, due), ref: '' }]);

  const complete = async () => {
    if (!lines.length) return toast('Add something to the bill', 'error');
    if (due > 0) return toast(`${naira(due)} still to pay`, 'error');
    setBusy(true);
    const res = await run('sale.checkout', {
      clientId: clientId || null, items, discountPct: promoObj ? 0 : discountPct, promo: promoObj?.code ?? null, tip,
      payments: payments.map((p) => ({ method: p.method, amount: Number(p.amount) || 0, ref: p.ref || undefined })),
    });
    setBusy(false);
    if (res.abort) return toast(res.error, 'error');
    setDone(res.sale);
  };

  if (done) return <ReceiptView sale={done} client={client} onNew={() => nav('/front-desk?tab=pos')} />;

  const products = state.products.filter((p) => p.type === 'retail' && p.name.toLowerCase().includes(q.toLowerCase()));
  const services = state.services.filter((s) => `${s.name} ${s.category}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="pos">
      <div className="stack">
        {readyList.length > 0 && !lines.some((l) => l.bookingId) && (
          <div className="card">
            <div className="card-head"><div className="card-title">Ready for checkout</div></div>
            <div className="list mt-8">{readyList.map((b) => (
              <div key={b.id} className="list-item clickable" onClick={() => nav(`/front-desk?checkout=${b.id}`)}>
                <Person name={L.client[b.clientId].name} sub={`${L.service[b.serviceId].name} · ${L.staff[b.staffId].name.split(' ')[0]}`} size="sm" />
                <span className="strong num" style={{ marginLeft: 'auto' }}>{naira(b.price)}</span>
              </div>))}
            </div>
          </div>
        )}
        <div className="card">
          <div className="card-head">
            <div className="seg">{[['products', 'Retail'], ['services', 'Services'], ['giftcard', 'Gift card']].map(([k, v]) => <button key={k} className={catTab === k ? 'on' : ''} onClick={() => setCatTab(k)}>{v}</button>)}</div>
            {catTab !== 'giftcard' && <div className="input-icon" style={{ width: 220 }}><Search size={15} /><input className="input sm" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
          </div>
          <div className="card-body">
            {catTab === 'products' && <div className="tile-grid">{products.map((p) => (
              <button key={p.id} className="tile" disabled={p.stock <= (lines.find((l) => l.refId === p.id)?.qty ?? 0)} onClick={() => addLine({ kind: 'product', refId: p.id, name: p.name, price: p.price, staffId: lines.find((l) => l.staffId)?.staffId ?? null })}>
                <span className="tile-name">{p.name}</span><span className="xs muted">{p.brand}</span>
                <span className="row between"><span className="tile-price">{naira(p.price)}</span><span className={`xs ${p.stock <= p.reorder ? '' : 'muted'}`} style={{ color: p.stock === 0 ? 'var(--critical)' : p.stock <= p.reorder ? 'var(--warn)' : undefined }}>{p.stock === 0 ? 'Out' : `${p.stock} left`}</span></span>
              </button>))}</div>}
            {catTab === 'services' && <div className="tile-grid">{services.map((s) => (
              <button key={s.id} className="tile" onClick={() => addLine({ kind: 'service', refId: s.id, name: s.name, price: s.price, staffId: null })}>
                <span className="tile-name">{s.name}</span><span className="xs muted">{s.category} · {s.duration} min</span><span className="tile-price">{naira(s.price)}</span>
              </button>))}</div>}
            {catTab === 'giftcard' && (
              <div className="form-grid">
                <div className="field"><label>Value</label><select className="select" value={gc.amount} onChange={(e) => setGc({ ...gc, amount: Number(e.target.value) })}>{[25000, 50000, 75000, 100000, 150000].map((v) => <option key={v} value={v}>{naira(v)}</option>)}</select></div>
                <div className="field"><label>Recipient name</label><input className="input" value={gc.recipient} onChange={(e) => setGc({ ...gc, recipient: e.target.value })} placeholder="Optional" /></div>
                <div className="full"><button className="btn primary" onClick={() => addLine({ kind: 'giftcard', refId: 'giftcard', name: `Gift card ${naira(gc.amount)}`, price: gc.amount, recipient: gc.recipient })}><Gift size={16} />Add gift card</button>
                  <span className="hint" style={{ marginLeft: 10 }}>Recorded as a liability until redeemed. Valid {state.settings.giftCardMonths} months.</span></div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ position: 'sticky', top: 'calc(var(--topbar-h) + 16px)' }}>
        <div className="card-head"><div className="card-title"><Receipt size={16} style={{ verticalAlign: -3 }} /> Bill</div>{lines.length > 0 && <button className="btn xs ghost" onClick={() => { setLines([]); setPayments([]); }}>Clear</button>}</div>
        <div className="card-body">
          <ClientPicker value={clientId} onChange={setClientId} label="Client (optional for retail)" />
          {client && <div className="xs muted mt-8">{client.loyaltyPoints} loyalty points · {client.tags.join(' · ') || 'No tags'}</div>}
          <div className="mt-12">
            {lines.map((l) => (
              <div key={l.key} className="bill-line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="small strong truncate">{l.name}</div>
                  <div className="xs muted">{l.kind === 'service' ? (l.staffId ? L.staff[l.staffId]?.name : 'Service') : l.kind === 'giftcard' ? 'Gift card' : 'Retail'}</div>
                </div>
                {l.kind === 'product' ? (
                  <div className="qty"><button onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))} aria-label="Less"><Minus size={12} /></button><span>{l.qty}</span>
                    <button onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key && x.qty < L.product[l.refId].stock ? { ...x, qty: x.qty + 1 } : x)))} aria-label="More"><Plus size={12} /></button></div>
                ) : null}
                <span className="num small strong" style={{ width: 84, textAlign: 'right' }}>{naira(l.price * l.qty)}</span>
                {!l.bookingId && <button className="btn ghost icon sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove"><Trash2 size={14} /></button>}
              </div>
            ))}
            {!lines.length && <Empty icon={Receipt} title="Empty bill">Pick a booking ready for checkout, or add products, services or a gift card.</Empty>}
          </div>

          {recommended.length > 0 && (
            <div className="callout info mt-12" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row"><Lightbulb size={16} /><b>Therapist recommended</b></div>
              {recommended.map((id) => <div key={id} className="row between small"><span>{L.product[id].name}</span><button className="btn xs" onClick={() => addLine({ kind: 'product', refId: id, name: L.product[id].name, price: L.product[id].price, staffId: lines.find((l) => l.staffId)?.staffId })}>Add {naira(L.product[id].price)}</button></div>)}
            </div>
          )}

          {lines.length > 0 && <>
            <div className="form-grid mt-12" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <div className="field"><label>Discount %</label><input className="input sm" type="number" min="0" max="100" value={discountPct} disabled={!!promoObj} onChange={(e) => setDiscount(e.target.value)} /></div>
              <div className="field"><label>Promo code</label><input className="input sm" value={promo} onChange={(e) => setPromo(e.target.value)} placeholder="e.g. FIRSTGLOW" /></div>
              <div className="field"><label>Tip</label><select className="select sm" value={tip} onChange={(e) => setTip(Number(e.target.value))}>{[0, 2000, 3000, 5000, 10000].map((v) => <option key={v} value={v}>{v ? naira(v) : 'None'}</option>)}</select></div>
            </div>
            <div className="hint mt-8">{promo && !promoObj ? 'Unknown or expired promo code.' : promoObj ? `${promoObj.desc} (not stackable with manual discounts)` : needsPin ? `${discountPct}% is above the ${limit}% limit: a manager enters their PIN when you complete the sale.` : `Discounts above ${limit}% need a manager PIN.`}</div>
            <div className="totals">
              <div className="row small"><span className="muted">Subtotal</span><span className="num">{naira(subtotal)}</span></div>
              {discount > 0 && <div className="row small"><span className="muted">Discount{promoObj ? ` (${promoObj.code})` : ` (${discountPct}%)`}</span><span className="num">−{naira(discount)}</span></div>}
              {vat > 0 && <div className="row small"><span className="muted">VAT {state.settings.vatPct}%</span><span className="num">{naira(vat)}</span></div>}
              {tip > 0 && <div className="row small"><span className="muted">Tip (100% to therapist)</span><span className="num">{naira(tip)}</span></div>}
              {deposit > 0 && <div className="row small"><span className="muted">Deposit paid online</span><span className="num">−{naira(deposit)}</span></div>}
              <div className="row"><span className="strong">Total</span><span className="grand num">{naira(total)}</span></div>
            </div>

            <div className="section-title">Payments</div>
            {payments.map((p) => (
              <div key={p.key} className="row" style={{ marginBottom: 6 }}>
                <span className="small" style={{ width: 120 }}>{METHODS[p.method]}</span>
                {p.method === 'giftcard' && <input className="input sm" style={{ width: 130 }} placeholder="Code" value={p.ref} onChange={(e) => setPayments((ps) => ps.map((x) => (x.key === p.key ? { ...x, ref: e.target.value.toUpperCase(), amount: Math.min(Number(x.amount), state.giftCards.find((g) => g.code === e.target.value.toUpperCase())?.balance ?? x.amount) } : x)))} />}
                {(p.method === 'package' || p.method === 'membership') && <select className="select sm" style={{ width: 130 }} value={p.ref} onChange={(e) => setPayments((ps) => ps.map((x) => (x.key === p.key ? { ...x, ref: e.target.value } : x)))}><option value="">Choose…</option>{credits.map((c) => <option key={c.id} value={c.id}>{L.plan[c.planId].name} ({c.creditsLeft})</option>)}</select>}
                <input className="input sm num" type="number" style={{ flex: 1 }} value={p.amount} onChange={(e) => setPayments((ps) => ps.map((x) => (x.key === p.key ? { ...x, amount: e.target.value } : x)))} />
                <button className="btn ghost icon sm" onClick={() => setPayments((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Remove payment"><Trash2 size={14} /></button>
              </div>
            ))}
            {payments.some((p) => p.method === 'giftcard' && p.ref) && payments.filter((p) => p.method === 'giftcard').map((p) => {
              const g = state.giftCards.find((x) => x.code === p.ref);
              return <div key={p.key} className={`hint ${g ? '' : ''}`}>{g ? `${g.code}: balance ${naira(g.balance)} · expires ${g.expiresAt}` : 'Gift card not found'}</div>;
            })}
            <div className="quick mt-8">
              {['cash', 'card', 'transfer', 'online', 'giftcard', ...(credits.length ? ['package', 'membership'] : []), ...(client?.loyaltyPoints >= 100 ? ['points'] : [])].map((m) => (
                <button key={m} className="chip" onClick={() => addPayment(m)}>+ {METHODS[m]}</button>
              ))}
            </div>
            <div className="row between mt-12">
              <span className="strong">{due > 0 ? 'Still to pay' : due < 0 ? 'Change due' : 'Fully paid'}</span>
              <span className="strong num" style={{ color: due > 0 ? 'var(--critical)' : 'var(--good)', fontSize: 18 }}>{naira(Math.abs(due))}</span>
            </div>
            <button className="btn primary block mt-12" style={{ height: 44 }} disabled={busy || due > 0 || (due < 0 && !payments.some((p) => p.method === 'cash'))} onClick={complete}><Check size={18} />{busy ? 'Saving…' : needsPin ? 'Complete sale (needs PIN)' : 'Complete sale'}</button>
          </>}
        </div>
      </div>
    </div>
  );
}

function ReceiptView({ sale, client, onNew }) {
  const { run } = useStore();
  const [rebook, setRebook] = useState(false);
  const svcItem = sale.items.find((i) => i.kind === 'service');
  return (
    <div style={{ maxWidth: 520, margin: '0 auto' }}>
      <div className="card" style={{ padding: 28, textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: 99, background: 'var(--good-soft)', color: 'var(--good)', display: 'grid', placeItems: 'center', margin: '0 auto' }}><Check size={28} /></div>
        <h2 className="serif mt-12" style={{ fontSize: 24 }}>Payment complete</h2>
        <p className="muted">{sale.receipt} · {naira(sale.total)}{sale.change > 0 && ` · Change ${naira(sale.change)}`}</p>
        <div className="divider" />
        <div style={{ textAlign: 'left' }}>
          {sale.items.map((i, n) => <div key={n} className="row between small" style={{ padding: '3px 0' }}><span>{i.qty > 1 ? `${i.qty} × ` : ''}{i.name}</span><span className="num">{naira(i.price * i.qty)}</span></div>)}
          {sale.discount > 0 && <div className="row between small muted"><span>Discount</span><span>−{naira(sale.discount)}</span></div>}
          {sale.tip > 0 && <div className="row between small muted"><span>Tip</span><span>{naira(sale.tip)}</span></div>}
          <div className="divider" />
          {sale.payments.map((p, n) => <div key={n} className="row between small muted"><span>{METHODS[p.method]}</span><span className="num">{naira(p.amount)}</span></div>)}
          {sale.giftCodes?.map((c) => <div key={c} className="callout good mt-8"><Gift size={16} />Gift card issued: <b>{c}</b></div>)}
        </div>
        <div className="row mt-16" style={{ justifyContent: 'center' }}>
          {client && <button className="btn" onClick={() => toast(`Receipt sent to ${client.phone} on WhatsApp`)}><Send size={16} />WhatsApp</button>}
          <button className="btn" onClick={() => window.print()}><Printer size={16} />Print</button>
          <button className="btn primary" onClick={onNew}><Plus size={16} />New sale</button>
        </div>
      </div>
      {client && svcItem && (
        <div className="card mt-16" style={{ padding: 18 }}>
          <div className="row between">
            <div><div className="strong">Rebook {client.name.split(' ')[0]}?</div><div className="small muted">Clients who rebook at checkout come back far more often. Suggest the same treatment in 4 weeks.</div></div>
            <button className="btn primary" onClick={() => setRebook(true)}><CalendarPlus size={16} />Rebook</button>
          </div>
        </div>
      )}
      {rebook && <NewBookingModal initial={{ clientId: client.id, serviceId: svcItem.refId, date: addDays(sale.date, 28), staffId: svcItem.staffId ?? undefined }} onClose={() => setRebook(false)}
        onCreated={() => run('booking.markRebooked', { saleId: sale.id })} />}
    </div>
  );
}

/* ---------------- Sales & refunds ---------------- */
function Sales() {
  const { state, now, toast, role } = useStore();
  const L = useLookups();
  const [day, setDay] = useState(now.today);
  const [refund, setRefund] = useState(null);
  const list = state.sales.filter((s) => s.date === day).sort((a, b) => b.ts - a.ts);
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Sales</div><div className="card-sub">{list.length} receipts · {naira(sum(list, (s) => s.total - (s.refunded || 0)))} incl. tips</div></div>
        <input type="date" className="input sm" style={{ width: 160 }} value={day} max={now.today} onChange={(e) => setDay(e.target.value)} />
      </div>
      <div className="table-wrap mt-12">
        <table className="table">
          <thead><tr><th>Receipt</th><th>Time</th><th>Client</th><th>Items</th><th>Paid by</th><th className="r">Total</th><th /></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td className="strong">{s.receipt}</td>
                <td className="muted nowrap">{new Date(s.ts).toLocaleTimeString('en-GB', { timeStyle: 'short' })}</td>
                <td>{s.clientId ? L.client[s.clientId]?.name : <span className="muted">Walk-in</span>}</td>
                <td className="small" style={{ maxWidth: 260 }}><span className="truncate" style={{ display: 'block' }}>{s.items.map((i) => i.name).join(', ')}</span></td>
                <td className="small muted">{[...new Set(s.payments.map((p) => METHODS[p.method]))].join(' + ')}</td>
                <td className="r num strong">{naira(s.total)}{s.refunded > 0 && <div className="xs" style={{ color: 'var(--critical)' }}>−{naira(s.refunded)} refunded</div>}</td>
                <td className="r"><button className="btn xs" disabled={s.refunded >= s.total} onClick={() => setRefund(s)}><Undo2 size={13} />Refund</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty icon={Receipt} title="No sales on this day" />}
      </div>
      {refund && <RefundModal sale={refund} onClose={() => setRefund(null)} />}
    </div>
  );
}

function RefundModal({ sale, onClose }) {
  const { state, run, toast, role } = useStore();
  const max = sale.total - (sale.refunded || 0);
  const [amount, setAmount] = useState(max);
  const [reason, setReason] = useState('Service complaint');
  const [busy, setBusy] = useState(false);
  const needPin = !['owner', 'manager'].includes(role) && amount > state.settings.refundWithoutManager;
  const go = async () => {
    setBusy(true);
    const r = await run('sale.refund', { id: sale.id, amount: Number(amount), reason });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`Refunded ${naira(amount)} on ${sale.receipt}`); onClose();
  };
  return (
    <Modal size="sm" title={`Refund ${sale.receipt}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger solid" disabled={busy || !amount || amount > max} onClick={go}><RotateCcw size={15} />Refund {naira(amount)}</button></>}>
      <div className="form-grid">
        <div className="field"><label>Amount (max {naira(max)})</label><input className="input" type="number" value={amount} max={max} onChange={(e) => setAmount(Number(e.target.value))} /></div>
        <div className="field"><label>Reason code</label><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>{['Service complaint', 'Product returned', 'Charged twice', 'Wrong item', 'Goodwill'].map((r) => <option key={r}>{r}</option>)}</select></div>
      </div>
      {needPin && <div className="callout warn mt-12">Refunds above {naira(state.settings.refundWithoutManager)} need manager approval.</div>}
      <div className="hint mt-12">Service commission on refunded amounts is reversed automatically.</div>
    </Modal>
  );
}

/* ---------------- Cash-up ---------------- */
function CashUp() {
  const { state, now, run, toast, role } = useStore();
  const L = useLookups();
  const today = state.sales.filter((s) => s.date === now.today);
  const byMethod = (m) => sum(today, (s) => sum(s.payments.filter((p) => p.method === m), (p) => p.amount));
  const float = 50000;
  const expectedCash = float + byMethod('cash');
  const [counted, setCounted] = useState('');
  const [cardCounted, setCardCounted] = useState('');
  const [reason, setReason] = useState('');
  const variance = counted === '' ? 0 : Number(counted) - expectedCash;
  const existing = state.cashups.find((c) => c.date === now.today);
  const submit = async () => {
    const r = await run('cashup.submit', { countedCash: Number(counted), cardCounted, reason });
    if (r.abort) return toast(r.error, 'error');
    toast('Cash-up signed off · owner summary scheduled for 9:00 pm');
  };
  const rows = [['cash', 'Cash (incl. ₦50,000 float)', expectedCash], ['card', 'Card (POS terminal)', byMethod('card')], ['transfer', 'Bank transfer', byMethod('transfer')], ['online', 'Online deposits & links', byMethod('online')], ['giftcard', 'Gift card redemptions', byMethod('giftcard')], ['package', 'Package / membership credits', byMethod('package') + byMethod('membership')]];
  return (
    <div className="grid g-main">
      <div className="card">
        <div className="card-head"><div><div className="card-title">End-of-day cash-up</div><div className="card-sub">{today.length} receipts today · tips {naira(sum(today, (s) => s.tip))}</div></div>{existing && <Badge tone="good">Signed off</Badge>}</div>
        <div className="table-wrap mt-12">
          <table className="table">
            <thead><tr><th>Method</th><th className="r">Expected</th><th className="r">Counted</th><th className="r">Variance</th></tr></thead>
            <tbody>
              {rows.map(([k, label, exp]) => (
                <tr key={k}>
                  <td>{label}</td>
                  <td className="r num">{naira(exp)}</td>
                  <td className="r">{k === 'cash' ? <input className="input sm num" style={{ width: 140, textAlign: 'right' }} type="number" placeholder="Count drawer" value={counted} disabled={!!existing} onChange={(e) => setCounted(e.target.value)} />
                    : k === 'card' ? <input className="input sm num" style={{ width: 140, textAlign: 'right' }} type="number" placeholder="Terminal total" value={cardCounted} disabled={!!existing} onChange={(e) => setCardCounted(e.target.value)} /> : <span className="muted small">Auto-reconciled</span>}</td>
                  <td className="r num strong" style={{ color: k === 'cash' && variance ? 'var(--critical)' : k === 'card' && cardCounted !== '' && Number(cardCounted) !== exp ? 'var(--critical)' : undefined }}>
                    {k === 'cash' ? (counted === '' ? '—' : naira(variance)) : k === 'card' ? (cardCounted === '' ? '—' : naira(Number(cardCounted) - exp)) : '₦0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!existing && (
          <div className="card-body">
            {(variance !== 0 || (cardCounted !== '' && Number(cardCounted) !== byMethod('card'))) && counted !== '' && (
              <div className="field"><label>Reason for variance (required)</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. change given wrongly, petty cash for water…" /></div>
            )}
            <button className="btn primary mt-12" disabled={counted === '' || (variance !== 0 && !reason.trim())} onClick={submit}><Banknote size={16} />{['owner', 'manager'].includes(role) ? 'Sign off cash-up' : 'Submit for manager sign-off'}</button>
          </div>
        )}
        {existing && <div className="card-body"><div className="callout good"><Check size={16} />Counted {naira(existing.countedCash)} · variance {naira(existing.variance)} · signed off by {L.staff[existing.approvedBy]?.name}</div></div>}
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Recent cash-ups</div></div>
        <div className="list mt-8">
          {state.cashups.slice(0, 7).map((c) => (
            <div key={c.id} className="list-item">
              <div style={{ flex: 1 }}><div className="small strong">{new Date(`${c.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</div><div className="xs muted">{c.reason || `By ${L.staff[c.by]?.name.split(' ')[0]} · approved ${L.staff[c.approvedBy]?.name.split(' ')[0]}`}</div></div>
              <Badge tone={c.variance ? 'critical' : 'good'}>{c.variance ? naira(c.variance) : 'Balanced'}</Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
