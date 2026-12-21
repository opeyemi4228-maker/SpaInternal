'use client';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from '../lib/router';
import {
  AlertTriangle, FlaskConical, Scale, Smile, Syringe, Banknote, CalendarPlus, Check, ChevronLeft, ChevronRight, Coins, CreditCard, Download, Droplets, Flower2, Gem, Gift, Hand, Landmark, Leaf, Lightbulb,
  PauseCircle, Plus, Printer, Receipt, RotateCcw, Scissors, Send, ShoppingBag, Smartphone, Sparkles, Star, Ticket, Undo2, UserCheck, Wallet, X,
} from 'lucide-react';
import { activeOwner, sellers } from '../lib/sales';
import { TIERS } from '../lib/crm';
import { useClientIndex } from '../lib/useCrm';
import { useStore, useLookups } from '../store/store';
import { Badge, Drawer, Locked, Modal, Person, StatusBadge, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { BranchPills, Pills, SearchBox, Stepper, catColor, downloadCsv } from '../components/commerce';
import { BRAND_NAME, lineBranchId, useBranchFilter, useBranches } from '../lib/brand';
import { BookingDrawer, ClientFlags, ClientPicker, NewBookingModal } from '../components/booking';
import { addDays, fmtTime, naira, num, sum, uid } from '../lib/format';
import { priceBill } from '../store/actions';
import { can } from '../lib/permissions';
import { hello, useWhatsApp } from '../lib/whatsapp';

export const METHODS = {
  cash: 'Cash', card: 'Card (POS)', transfer: 'Bank transfer', online: 'Online / payment link', giftcard: 'Gift card', package: 'Package credit', membership: 'Membership credit', points: 'Loyalty points',
};

export default function FrontDesk() {
  const { role, state, now } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('checkout') ? 'pos' : params.get('tab') || 'arrivals';
  const setTab = (t) => setParams({ tab: t });
  if (!can(role, 'payments')) return <Locked what="the front desk" />;
  const ready = state.bookings.filter((b) => b.date === now.today && b.status === 'completed' && !b.checkedOut).length;
  const lede = { arrivals: 'Who is expected, who is here and who is ready to pay.', pos: 'Ring up treatments, retail and gift cards. Press / to search, Cmd/Ctrl + Enter to charge.', sales: "Every receipt for the day, with refunds and reprints.", cashup: 'Count the drawer and sign off the day.' }[tab];
  return (
    <div className="cx">
      <header className="cx-head">
        <div><h1 className="cx-title">Front desk</h1><p className="cx-lede">{lede}</p></div>
      </header>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'arrivals', label: 'Arrivals' }, { id: 'pos', label: 'Point of sale', count: ready || undefined }, { id: 'sales', label: 'Sales & refunds' }, { id: 'cashup', label: 'Cash-up' }]} />
      {tab === 'arrivals' && <div><Arrivals /></div>}
      {tab === 'pos' && <POS key={params.get('checkout') || 'pos'} bookingId={params.get('checkout')} />}
      {tab === 'sales' && <Sales />}
      {tab === 'cashup' && <CashUp />}
    </div>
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
        toast(`${c.name.split(' ')[0]} checked in for ${L.staff[b.staffId].name.split(' ')[0]}`); onClose();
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
/* ---------------- Point of sale ---------------- */
const METHOD_ICON = { cash: Banknote, card: CreditCard, transfer: Landmark, online: Smartphone, giftcard: Gift, package: Ticket, membership: Star, points: Coins };
const METHOD_SHORT = { cash: 'Cash', card: 'Card', transfer: 'Transfer', online: 'Link', giftcard: 'Gift card', package: 'Package', membership: 'Member', points: 'Points' };
const METHOD_COLOR = { cash: 'var(--cat-1)', card: 'var(--cat-3)', transfer: 'var(--cat-5)', online: 'var(--cat-4)', giftcard: 'var(--cat-2)', package: 'var(--cat-6)', membership: 'var(--cat-2)', points: 'var(--cat-4)' };
const SVC_ICON = [[/iv/i, Syringe], [/weight/i, Scale], [/dental/i, Smile], [/clinic/i, FlaskConical], [/massage/i, Hand], [/facial|skin/i, Sparkles], [/body|scrub|wrap/i, Droplets], [/nail|mani|pedi/i, Gem], [/wax/i, Leaf], [/men|groom/i, Scissors]];
const svcIcon = (c) => SVC_ICON.find(([r]) => r.test(c))?.[1] ?? Flower2;
const GIFT_VALUES = [25000, 50000, 75000, 100000, 150000, 250000];
const initialsOf = (name) => name.split(/\s+/).filter((w) => /[a-z]/i.test(w[0])).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const heldKey = (uid) => `rjv-held-${uid}`;
const readHeld = (uid) => { try { return JSON.parse(localStorage.getItem(heldKey(uid)) || '[]'); } catch { return []; } };

function POS({ bookingId }) {
  const { state, run, toast, role, now, user } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const searchRef = useRef(null);
  const initialBooking = bookingId ? state.bookings.find((b) => b.id === bookingId) : null;
  const visit = initialBooking ? state.bookings.filter((b) => b.date === initialBooking.date && b.clientId === initialBooking.clientId && !b.checkedOut && ['completed', 'in_treatment', 'checked_in'].includes(b.status)) : [];
  const [clientId, setClientId] = useState(initialBooking?.clientId ?? '');
  const [soldBy, setSoldBy] = useState(''); // '' = automatic: the advisor at the till, else the client's advisor
  const [lines, setLines] = useState(() => visit.map((b) => ({ key: b.id, kind: 'service', refId: b.serviceId, bookingId: b.id, name: L.service[b.serviceId].name, price: b.price, qty: 1, staffId: b.staffId })));
  const [section, setSection] = useState('services');
  const [sub, setSub] = useState('all');
  const [q, setQ] = useState('');
  const [discountPct, setDiscountPct] = useState(0);
  const [promo, setPromo] = useState('');
  const [tip, setTip] = useState(0);
  const [payments, setPayments] = useState([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [gift, setGift] = useState({ amount: 50000, custom: '', recipient: '' });
  const [held, setHeld] = useState([]);
  const [branch, setBranch] = useBranchFilter();
  useEffect(() => { setHeld(readHeld(user?.id)); }, [user?.id]);
  const saveHeld = (h) => { setHeld(h); try { localStorage.setItem(heldKey(user?.id), JSON.stringify(h)); } catch { /* storage full or blocked */ } };

  const client = L.client[clientId];
  const autoSeller = role === 'sales' ? L.staff[user.id] : activeOwner(state, client);
  const items = lines.map(({ key, name, ...l }) => l);
  // Same pricing the server uses; the server prices again from the catalog when the sale is saved.
  const bill = priceBill(state, { items, promo, discountPct, tip });
  const { deposit = 0, subtotal = 0, discount = 0, vat = 0, total = 0 } = bill.abort ? {} : bill;
  const promoObj = bill.abort ? null : bill.promo;
  const paid = deposit + sum(payments, (p) => Number(p.amount) || 0);
  const due = total - paid;
  const limit = state.settings.frontDeskDiscountLimit;
  const manager = ['owner', 'manager'].includes(role);
  const needsPin = !promoObj && discountPct > limit && !manager;
  const recommended = [...new Set(lines.filter((l) => l.bookingId).flatMap((l) => state.bookings.find((b) => b.id === l.bookingId)?.recommended ?? []))].filter((id) => L.product[id] && !lines.some((l) => l.refId === id));
  const credits = client ? state.credits.filter((c) => c.clientId === client.id && c.status === 'active' && c.creditsLeft > 0) : [];
  const pointsValue = client ? client.loyaltyPoints * state.settings.pointValue : 0;
  const crmIdx = useClientIndex();
  const tier = client ? crmIdx.get(client.id) : null;
  const readyList = state.bookings.filter((b) => b.date === now.today && b.status === 'completed' && !b.checkedOut);
  const therapists = state.staff.filter((s) => s.role === 'therapist' && s.active !== false);
  const tipStaff = lines.find((l) => l.staffId)?.staffId;
  const inCart = (kind, id) => sum(lines.filter((l) => l.kind === kind && l.refId === id && !l.bookingId), (l) => l.qty);
  const hasCash = payments.some((p) => p.method === 'cash');
  const canComplete = lines.length > 0 && !busy && due <= 0 && (due === 0 || hasCash);

  const addLine = (l) => setLines((ls) => {
    const ex = ls.find((x) => x.kind === l.kind && x.refId === l.refId && !x.bookingId && l.kind !== 'giftcard');
    if (ex) return ls.map((x) => (x === ex ? { ...x, qty: x.qty + 1 } : x));
    return [...ls, { key: uid('ln'), qty: 1, ...l }];
  });
  const addProduct = (p) => {
    if (inCart('product', p.id) >= p.stock) return toast(`Only ${p.stock} × ${p.name} in stock`, 'error');
    addLine({ kind: 'product', refId: p.id, name: p.name, price: p.price, staffId: tipStaff ?? null });
  };
  const addService = (s) => addLine({ kind: 'service', refId: s.id, name: `${s.name} ${s.duration}m`, price: s.price, staffId: null });
  const setLine = (key, patch) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const clear = () => { setLines([]); setPayments([]); setDiscountPct(0); setPromo(''); setTip(0); setClientId(''); setSoldBy(''); };

  const addPayment = (method) => {
    let amount = Math.max(0, due);
    if (method === 'points') amount = Math.min(amount, pointsValue);
    setPayments((p) => [...p, { key: uid('p'), method, amount, ref: method === 'package' || method === 'membership' ? (credits.find((c) => c.kind === method)?.id ?? credits[0]?.id ?? '') : '' }]);
  };
  const setPay = (key, patch) => setPayments((ps) => ps.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const hold = () => {
    if (!lines.length) return;
    saveHeld([{ id: uid('hb'), ts: Date.now(), clientId, soldBy, lines, discountPct, promo, tip, total }, ...held].slice(0, 8));
    clear();
    if (bookingId) nav('/front-desk?tab=pos', { replace: true });
    toast('Sale parked · pick it up from the ticket when the guest is ready');
  };
  const resume = (h) => {
    const rest = held.filter((x) => x.id !== h.id);
    saveHeld(lines.length ? [{ id: uid('hb'), ts: Date.now(), clientId, soldBy, lines, discountPct, promo, tip, total }, ...rest] : rest);
    setLines(h.lines); setClientId(h.clientId || ''); setSoldBy(h.soldBy || ''); setDiscountPct(h.discountPct || 0); setPromo(h.promo || ''); setTip(h.tip || 0); setPayments([]);
  };

  const complete = async () => {
    if (!canComplete) return;
    setBusy(true);
    const res = await run('sale.checkout', {
      clientId: clientId || null, sellerId: soldBy || undefined, items, discountPct: promoObj ? 0 : discountPct, promo: promoObj?.code ?? null, tip,
      payments: payments.map((p) => ({ method: p.method, amount: Number(p.amount) || 0, ref: p.ref || undefined })),
    });
    setBusy(false);
    if (res.abort) return toast(res.error, 'error');
    setDone({ sale: res.sale, client });
  };
  useEffect(() => {
    const h = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); complete(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  if (done) return <ReceiptView sale={done.sale} client={done.client} onNew={() => { setDone(null); clear(); nav('/front-desk?tab=pos', { replace: true }); }} />;

  const needle = q.trim().toLowerCase();
  const inBranch = (x) => branch === 'all' || x.branchId === branch;
  const retail = state.products.filter((p) => p.type === 'retail' && inBranch(p));
  const branchServices = state.services.filter(inBranch);
  const svcCats = [...new Set(branchServices.map((s) => s.category))];
  const prodCats = [...new Set(retail.map((p) => p.category))];
  const products = retail.filter((p) => (sub === 'all' || p.category === sub) && (!needle || `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(needle)));
  const services = branchServices.filter((s) => (sub === 'all' || s.category === sub) && (!needle || `${s.name} ${s.category}`.toLowerCase().includes(needle)));
  const pickSection = (s) => { setSection(s); setSub('all'); };
  const enterAdd = () => {
    if (section === 'retail' && products[0]) addProduct(products[0]);
    if (section === 'services' && services[0]) addService(services[0]);
  };
  const giftValue = gift.custom ? Math.round(Number(gift.custom)) : gift.amount;
  const methods = ['cash', 'card', 'transfer', 'online', 'giftcard', 'package', 'membership', 'points'];
  const methodOk = (m) => (m === 'package' ? credits.some((c) => c.kind === 'package') : m === 'membership' ? credits.some((c) => c.kind === 'membership') : m === 'points' ? pointsValue >= state.settings.pointValue * 100 : true);
  const cashLine = [...payments].reverse().find((p) => p.method === 'cash');
  const cashDue = cashLine ? Math.max(0, total - (paid - (Number(cashLine.amount) || 0))) : 0;
  const quickCash = cashLine ? [...new Set([cashDue, Math.ceil(cashDue / 1000) * 1000, Math.ceil(cashDue / 5000) * 5000, Math.ceil(cashDue / 10000) * 10000, Math.ceil(cashDue / 20000) * 20000])].filter((v) => v > 0).slice(0, 5) : [];

  return (
    <div className="cx-pos">
      <div className="cx" style={{ gap: 16 }}>
        {readyList.length > 0 && !lines.some((l) => l.bookingId) && (
          <div>
            <p className="cx-section-label" style={{ marginBottom: 8 }}>Ready for checkout · {readyList.length}</p>
            <div className="cx-ready">
              {readyList.map((b) => (
                <button key={b.id} className="cx-ready-card" onClick={() => nav(`/front-desk?checkout=${b.id}`)}>
                  <div className="row1"><span className="cx-live" /><Person name={L.client[b.clientId]?.name ?? 'Guest'} sub={L.service[b.serviceId]?.name} size="sm" /></div>
                  <div className="row2"><span>with {L.staff[b.staffId]?.name.split(' ')[0]}{b.depositPaid ? ` · ${naira(b.depositPaid, { compact: true })} paid` : ''}</span><b className="cx-num">{naira(b.price)}</b></div>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="cx-toolbar">
          <SearchBox value={q} onChange={setQ} inputRef={searchRef} placeholder={section === 'retail' ? 'Search products · Enter adds' : 'Search treatments · Enter adds'} onEnter={enterAdd} />
          <Pills label="Section" value={section} onChange={pickSection} options={[{ value: 'services', label: 'Treatments', icon: Sparkles, count: branchServices.length }, { value: 'retail', label: 'Retail', icon: ShoppingBag, count: retail.length }, { value: 'gift', label: 'Gift card', icon: Gift }]} />
        </div>
        <BranchPills value={branch} onChange={(v) => { setBranch(v); setSub('all'); }} />
        {section !== 'gift' && <Pills label="Category" value={sub} onChange={setSub} options={[{ value: 'all', label: 'All' }, ...(section === 'retail' ? prodCats : svcCats).map((c, i) => ({ value: c, label: c, color: catColor(i) }))]} />}

        {section === 'services' && (
          <div className="cx-tiles">
            {services.map((s) => {
              const Icon = svcIcon(s.category);
              const n = inCart('service', s.id);
              return (
                <button key={s.id} className={`cx-tile ${n ? 'in' : ''}`} onClick={() => addService(s)}>
                  {n > 0 && <span className="cx-tile-qty">{n}</span>}
                  <span className="cx-glyph sm" style={{ '--c': catColor(svcCats.indexOf(s.category)) }}><Icon size={16} /></span>
                  <span className="cx-tile-name">{s.name}</span>
                  <span className="cx-tile-meta">{s.duration} min · {s.category}</span>
                  <span className="cx-tile-foot"><b className="cx-num">{naira(s.price)}</b></span>
                </button>
              );
            })}
            {!services.length && <div className="cx-empty" style={{ gridColumn: '1 / -1' }}><b>No treatments match</b></div>}
          </div>
        )}
        {section === 'retail' && (
          <div className="cx-tiles">
            {products.map((p) => {
              const n = inCart('product', p.id);
              const left = p.stock - n;
              return (
                <button key={p.id} className={`cx-tile ${n ? 'in' : ''}`} disabled={left <= 0 && !n} onClick={() => addProduct(p)}>
                  {n > 0 && <span className="cx-tile-qty">{n}</span>}
                  <span className="cx-glyph sm txt" style={{ '--c': catColor(prodCats.indexOf(p.category)) }}>{initialsOf(p.name)}</span>
                  <span className="cx-tile-name">{p.name}</span>
                  <span className="cx-tile-meta">{p.brand}</span>
                  <span className="cx-tile-foot"><b className="cx-num">{naira(p.price)}</b><span className={`cx-stock ${p.stock <= 0 ? 'out' : p.stock <= p.reorder ? 'low' : ''}`}>{p.stock <= 0 ? 'Sold out' : `${left} left`}</span></span>
                </button>
              );
            })}
            {!products.length && <div className="cx-empty" style={{ gridColumn: '1 / -1' }}><b>No products match</b></div>}
          </div>
        )}
        {section === 'gift' && (
          <div className="dx-card">
            <div className="dx-card-head"><div><div className="dx-title"><Gift size={16} />Sell a gift card</div><div className="dx-sub">Recorded as a liability until redeemed · valid {state.settings.giftCardMonths} months · code printed on the receipt</div></div></div>
            <div className="cx-gift">
              {GIFT_VALUES.map((v) => <button key={v} className={!gift.custom && gift.amount === v ? 'on' : ''} onClick={() => setGift({ ...gift, amount: v, custom: '' })}><small>Gift card</small>{naira(v)}</button>)}
            </div>
            <div className="form-grid">
              <div className="field"><label htmlFor="gc-c">Or another amount (₦5,000 – ₦1,000,000)</label><input id="gc-c" className="input num" type="number" min="5000" step="1000" value={gift.custom} onChange={(e) => setGift({ ...gift, custom: e.target.value })} placeholder="e.g. 60000" /></div>
              <div className="field"><label htmlFor="gc-r">Recipient (optional)</label><input id="gc-r" className="input" value={gift.recipient} onChange={(e) => setGift({ ...gift, recipient: e.target.value })} placeholder="Name printed on the card" /></div>
            </div>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={!(giftValue >= 5000 && giftValue <= 1000000)}
              onClick={() => { addLine({ kind: 'giftcard', refId: 'giftcard', name: `Gift card ${naira(giftValue)}`, price: giftValue, recipient: gift.recipient }); toast(`Gift card ${naira(giftValue)} added`); }}>
              <Plus size={15} />Add {naira(giftValue || 0)} gift card</button>
          </div>
        )}
      </div>

      <aside className="dx-card cx-ticket" aria-label="Current sale">
        <div className="cx-ticket-head">
          <div><div className="dx-title"><Receipt size={16} />Current sale</div><div className="dx-sub">{lines.length ? `${sum(lines, (l) => l.qty)} item${sum(lines, (l) => l.qty) === 1 ? '' : 's'}` : 'Nothing added yet'}</div></div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn xs" disabled={!lines.length} onClick={hold} title="Park this sale and serve someone else"><PauseCircle size={13} />Hold</button>
            <button className="btn xs ghost" disabled={!lines.length && !clientId} onClick={() => { clear(); if (bookingId) nav('/front-desk?tab=pos', { replace: true }); }}>Clear</button>
          </div>
        </div>
        <div className="cx-ticket-body">
          {held.length > 0 && <div className="cx-held" style={{ marginBottom: 12 }}>{held.map((h) => (
            <button key={h.id} onClick={() => resume(h)} title="Pick this sale back up">{h.clientId ? L.client[h.clientId]?.name.split(' ')[0] ?? 'Guest' : 'Walk-in'} · {new Date(h.ts).toLocaleTimeString('en-GB', { timeStyle: 'short' })}<i className="cx-num">{naira(h.total, { compact: true })}</i></button>
          ))}</div>}
          <ClientPicker value={clientId} onChange={setClientId} label="Client (optional for retail)" />
          <div className="field"><label htmlFor="pos-seller">Sold by</label>
            <select id="pos-seller" className="select" value={soldBy} onChange={(e) => setSoldBy(e.target.value)}>
              <option value="">{autoSeller ? `${autoSeller.name} (automatic)` : 'No advisor'}</option>
              {sellers(state).filter((x) => x.id !== autoSeller?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          {client && <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            <span className="cx-tag"><Coins size={12} />{num(client.loyaltyPoints)} pts · {naira(pointsValue, { compact: true })}</span>
            {tier && <span className={`cx-tag ${tier.tier === 'silver' ? '' : 'warn'}`} title={`${naira(tier.spend12)} spent in 12 months`}>{TIERS[tier.tier].label}{TIERS[tier.tier].mult > 1 ? ` · ×${TIERS[tier.tier].mult} points` : ''}</span>}
            {credits.map((c) => <span key={c.id} className="cx-tag info"><Ticket size={12} />{L.plan[c.planId]?.name} · {c.creditsLeft} left</span>)}
            {client.tags.slice(0, 2).map((t) => <span key={t} className="cx-tag">{t}</span>)}
          </div>}

          <div style={{ marginTop: 12 }}>
            {lines.map((l) => (
              <div key={l.key} className="cx-line">
                <div style={{ minWidth: 0 }}>
                  <b>{l.name}</b>
                  {l.kind === 'giftcard' ? <small>Gift card{l.recipient ? ` for ${l.recipient}` : ''}</small>
                    : l.bookingId ? <small>with {L.staff[l.staffId]?.name} · booked</small>
                      : <select value={l.staffId ?? ''} onChange={(e) => setLine(l.key, { staffId: e.target.value || null })} aria-label={`Therapist for ${l.name}`}>
                        <option value="">{l.kind === 'service' ? 'Choose therapist…' : 'No therapist commission'}</option>
                        {therapists.map((t) => <option key={t.id} value={t.id}>{l.kind === 'service' ? '' : 'Sold by '}{t.name}</option>)}
                      </select>}
                </div>
                {l.kind === 'giftcard' || l.bookingId ? <span /> : <Stepper value={l.qty} min={1} max={l.kind === 'product' ? L.product[l.refId]?.stock ?? 1 : 10} onChange={(v) => setLine(l.key, { qty: v })} label={l.name} />}
                <span className="amt cx-num">{naira(l.price * l.qty)}</span>
                <button className="cx-x" disabled={!!l.bookingId} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove ${l.name}`}><X size={14} /></button>
              </div>
            ))}
            {!lines.length && <div className="cx-empty" style={{ padding: '28px 10px' }}><Receipt size={28} strokeWidth={1.5} /><b>Empty ticket</b><span className="small">Tap a treatment or product, or pick a guest ready for checkout. Press <kbd>/</kbd> to search.</span></div>}
          </div>

          {recommended.length > 0 && (
            <div className="cx-reco">
              <div className="cx-reco-head"><Lightbulb size={15} />{L.staff[tipStaff]?.name.split(' ')[0] ?? 'Therapist'} recommended</div>
              {recommended.map((id) => <div key={id} className="cx-reco-row"><span>{L.product[id].name}</span><button className="btn xs" disabled={L.product[id].stock <= 0} onClick={() => addProduct(L.product[id])}><Plus size={12} />{naira(L.product[id].price)}</button></div>)}
            </div>
          )}

          {lines.length > 0 && <>
            <div className="cx-adjust">
              <div className="cx-adjust-row"><span>Discount</span>
                {[0, 5, 10, 15].map((v) => <button key={v} type="button" className={`cx-mini ${!promoObj && discountPct === v ? 'on' : ''}`} disabled={!!promoObj} onClick={() => setDiscountPct(v)}>{v ? `${v}%` : 'None'}</button>)}
                <input className="cx-mini-input" style={{ width: 64 }} type="number" min="0" max="100" aria-label="Custom discount percent" placeholder="%" disabled={!!promoObj} value={[0, 5, 10, 15].includes(discountPct) ? '' : discountPct} onChange={(e) => setDiscountPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
              </div>
              <div className="cx-adjust-row"><span>Promo</span>
                <input className="cx-mini-input" style={{ width: 130, textTransform: 'uppercase' }} value={promo} onChange={(e) => setPromo(e.target.value)} placeholder="Code" aria-label="Promo code" />
                {promo && (promoObj ? <span className="cx-tag good"><Check size={12} />{promoObj.desc}</span> : <span className="cx-tag bad">Not valid</span>)}
              </div>
              <div className="cx-adjust-row"><span>Tip</span>
                {[0, 5, 10, 15].map((pc) => { const v = Math.round((subtotal - discount) * pc / 100 / 500) * 500; return <button key={pc} type="button" className={`cx-mini ${tip === v && (pc || !tip) ? 'on' : ''}`} onClick={() => setTip(v)} title={pc ? naira(v) : undefined}>{pc ? `${pc}%` : 'None'}</button>; })}
                <input className="cx-mini-input" style={{ width: 80 }} type="number" min="0" step="500" placeholder="₦" aria-label="Tip amount" value={tip || ''} onChange={(e) => setTip(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
              </div>
              <div className="hint" style={{ margin: 0 }}>{needsPin ? `${discountPct}% is above your ${limit}% limit: a manager enters their PIN when you charge.` : promoObj ? 'Promo codes replace manual discounts.' : tip ? `Tip goes 100% to ${L.staff[tipStaff]?.name ?? 'the therapist on the bill'}.` : `Discounts above ${limit}% need a manager PIN.`}</div>
            </div>

            <div className="cx-totals">
              <div><span>Subtotal</span><b className="cx-num">{naira(subtotal)}</b></div>
              {discount > 0 && <div><span>Discount {promoObj ? `· ${promoObj.code}` : `· ${discountPct}%`}</span><b className="cx-num">−{naira(discount)}</b></div>}
              {vat > 0 && <div><span>VAT {state.settings.vatPct}%</span><b className="cx-num">{naira(vat)}</b></div>}
              {tip > 0 && <div><span>Tip</span><b className="cx-num">{naira(tip)}</b></div>}
              {deposit > 0 && <div><span>Deposit paid online</span><b className="cx-num">−{naira(deposit)}</b></div>}
              <div className="cx-grand"><span>Total</span><b className="cx-num">{naira(total)}</b></div>
            </div>

            <p className="cx-section-label" style={{ margin: '12px 0 8px' }}>Take payment</p>
            <div className="cx-methods">
              {methods.map((m) => { const I = METHOD_ICON[m]; return <button key={m} type="button" className="cx-method" disabled={!methodOk(m) || (due <= 0 && m !== 'cash')} onClick={() => addPayment(m)} title={METHODS[m]}><I size={17} />{METHOD_SHORT[m]}</button>; })}
            </div>
            <div style={{ marginTop: 8 }}>
              {payments.map((p) => {
                const I = METHOD_ICON[p.method];
                const g = p.method === 'giftcard' && p.ref ? state.giftCards.find((x) => x.code === p.ref) : null;
                return (
                  <div key={p.key}>
                    <div className="cx-pay">
                      <span className="cx-glyph" style={{ '--c': METHOD_COLOR[p.method] }}><I size={15} /></span>
                      <span className="lbl">{METHODS[p.method]}{p.method === 'points' && <small>max {naira(pointsValue)}</small>}{p.method === 'giftcard' && <small>{g ? `balance ${naira(g.balance)}` : p.ref ? 'code not found' : 'enter the code'}</small>}</span>
                      <input className="cx-num" type="number" min="0" value={p.amount} aria-label={`${METHODS[p.method]} amount`} onChange={(e) => setPay(p.key, { amount: e.target.value })} onFocus={(e) => e.target.select()} />
                      <button className="cx-x" onClick={() => setPayments((ps) => ps.filter((x) => x.key !== p.key))} aria-label={`Remove ${METHODS[p.method]} payment`}><X size={14} /></button>
                    </div>
                    {p.method === 'giftcard' && <div className="cx-pay" style={{ paddingTop: 0 }}><span /><input className="ref" placeholder="RJV-XXXX-XXXX" value={p.ref} aria-label="Gift card code" onChange={(e) => { const code = e.target.value.toUpperCase(); const gc = state.giftCards.find((x) => x.code === code && x.status === 'active'); setPay(p.key, { ref: code, ...(gc ? { amount: Math.min(Number(p.amount) || 0, gc.balance) } : {}) }); }} /></div>}
                    {(p.method === 'package' || p.method === 'membership') && <div className="cx-pay" style={{ paddingTop: 0 }}><span /><select className="ref" value={p.ref} aria-label="Credit to use" onChange={(e) => setPay(p.key, { ref: e.target.value })}>{credits.filter((c) => c.kind === p.method).map((c) => <option key={c.id} value={c.id}>{L.plan[c.planId]?.name} · {c.creditsLeft} left</option>)}</select></div>}
                  </div>
                );
              })}
              {quickCash.length > 0 && <div className="cx-adjust-row" style={{ marginTop: 4 }}><span>Given</span>{quickCash.map((v) => <button key={v} type="button" className={`cx-mini ${Number(cashLine.amount) === v ? 'on' : ''}`} onClick={() => setPay(cashLine.key, { amount: v })}>{naira(v, { compact: v >= 10000 })}</button>)}</div>}
            </div>
          </>}
        </div>
        {lines.length > 0 && (
          <div className="cx-ticket-foot">
            <div className={`cx-due ${due === 0 ? 'ok' : due < 0 ? 'change' : ''}`} style={{ marginTop: 0 }}>
              <span>{due > 0 ? (payments.length ? 'Still to pay' : 'To pay') : due < 0 ? (hasCash ? 'Change to give' : 'Overpaid (only cash gives change)') : 'Fully paid'}</span><b className="cx-num">{naira(Math.abs(due))}</b>
            </div>
            <button className="cx-charge" disabled={!canComplete} onClick={complete}>
              <span>{busy ? 'Saving…' : due > 0 && !payments.length ? 'Choose a payment method' : needsPin ? `Charge ${naira(total - deposit)} · needs PIN` : `Charge ${naira(total - deposit)}`}</span><kbd>⌘ ↵</kbd>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

function ReceiptPaper({ sale, client }) {
  const { state } = useStore();
  const L = useLookups();
  const branches = useBranches();
  const ids = new Set(sale.items.map((l) => lineBranchId(l, L.service, L.product)));
  const branchNames = branches.filter((b) => ids.has(b.id)).map((b) => b.name).join(' · ');
  return (
    <div className="cx-receipt">
      <h3>{BRAND_NAME}</h3>
      <div className="c">{branchNames || 'Rejuvenating Spa & Aesthetics'}<br />{state.branch?.address}<br />{state.branch?.phone}</div>
      <hr />
      <div className="r m"><span>{sale.receipt}</span><span>{new Date(sale.ts).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
      <div className="r m"><span>Served by {L.staff[sale.cashierId]?.name.split(' ')[0] ?? '—'}{sale.sellerId && sale.sellerId !== sale.cashierId ? ` · sold by ${L.staff[sale.sellerId]?.name.split(' ')[0] ?? '—'}` : ''}</span><span>{client ? client.name : 'Walk-in'}</span></div>
      <hr />
      {sale.items.map((i, n) => <div key={n} className="r"><span>{i.qty > 1 ? `${i.qty} × ` : ''}{i.name}</span><span>{naira(i.price * i.qty)}</span></div>)}
      <hr />
      <div className="r m"><span>Subtotal</span><span>{naira(sale.subtotal)}</span></div>
      {sale.discount > 0 && <div className="r m"><span>Discount{sale.promo ? ` (${sale.promo})` : sale.discountPct ? ` (${sale.discountPct}%)` : ''}</span><span>−{naira(sale.discount)}</span></div>}
      {sale.vat > 0 && <div className="r m"><span>VAT</span><span>{naira(sale.vat)}</span></div>}
      {sale.tip > 0 && <div className="r m"><span>Tip</span><span>{naira(sale.tip)}</span></div>}
      <div className="r big"><span>Total</span><span>{naira(sale.total)}</span></div>
      <hr />
      {sale.payments.map((p, n) => <div key={n} className="r m"><span>{METHODS[p.method]}</span><span>{naira(p.amount)}</span></div>)}
      {sale.change > 0 && <div className="r m"><span>Change</span><span>{naira(sale.change)}</span></div>}
      {sale.refunded > 0 && <div className="r m"><span>Refunded</span><span>−{naira(sale.refunded)}</span></div>}
      {sale.giftCodes?.map((c) => <div key={c} className="code">GIFT CARD · {c}</div>)}
      <hr />
      <div className="c">Thank you for relaxing with us.</div>
    </div>
  );
}

function ReceiptView({ sale, client, onNew }) {
  const { write } = useWhatsApp();
  const { run, state } = useStore();
  const [rebook, setRebook] = useState(false);
  const [rebooked, setRebooked] = useState(false);
  const svcItem = sale.items.find((i) => i.kind === 'service');
  const points = sale.loyalty?.earned ?? (client ? Math.floor(((sale.total - sale.tip) / 1000) * state.settings.pointsPerThousand) : 0);
  const bonuses = sale.loyalty?.bonuses ?? [];
  useEffect(() => {
    const h = (e) => { if (e.key === 'Enter' && !(e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName))) onNew(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onNew]);
  return (
    <div className="cx-done">
      <div className="dx-card cx-success">
        <span className="cx-check"><Check size={28} /></span>
        <div><div className="cx-title" style={{ fontSize: 30 }}>Paid {naira(sale.total)}</div><p className="cx-lede">{sale.receipt}{sale.change > 0 ? ` · give ${naira(sale.change)} change` : ''}</p></div>
        {sale.change > 0 && <div className="cx-due change" style={{ margin: 0 }}><span>Change to give</span><b className="cx-num">{naira(sale.change)}</b></div>}
        <div className="row wrap" style={{ gap: 6 }}>
                    {points > 0 && <span className="cx-tag"><Coins size={12} />+{points} loyalty points{sale.loyalty?.mult > 1 ? ` (${TIERS[sale.loyalty.tier].label} ×${sale.loyalty.mult})` : ''}</span>}
          {bonuses.map((b) => <span key={b.label} className="cx-tag good"><Coins size={12} />+{b.pts} · {b.label}</span>)}
          {sale.loyalty?.referrer && <span className="cx-tag good"><Coins size={12} />+{sale.loyalty.referrer.pts} to {sale.loyalty.referrer.name.split(' ')[0]} for the referral</span>}
          {sale.giftCodes?.length > 0 && <span className="cx-tag warn"><Gift size={12} />{sale.giftCodes.length} gift card{sale.giftCodes.length > 1 ? 's' : ''} issued</span>}
        </div>
        {client && svcItem && (
          <div className="cx-reco" style={{ margin: 0 }}>
            <div className="cx-reco-head"><CalendarPlus size={15} />Rebook {client.name.split(' ')[0]} before they leave?</div>
            <div className="cx-reco-row"><span className="small">Guests who rebook at checkout come back far more often. Same treatment in 4 weeks?</span>
              {rebooked ? <span className="cx-tag good"><Check size={12} />Booked</span> : <button className="btn sm primary" onClick={() => setRebook(true)}>Rebook</button>}</div>
          </div>
        )}
        <div className="row wrap" style={{ gap: 8, marginTop: 'auto' }}>
          <button className="btn" onClick={() => window.print()}><Printer size={15} />Print receipt</button>
          {client && <button className="btn" onClick={() => write(client, hello(client, `thank you for visiting. Receipt ${sale.receipt}:\n${sale.items.map((i) => `• ${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join('\n')}\nTotal paid: ${naira(sale.total)}`))}><Send size={15} />WhatsApp receipt</button>}
          <button className="btn primary" onClick={onNew}><Plus size={15} />New sale <kbd style={{ marginLeft: 6, opacity: .7, font: 'inherit', fontSize: 11 }}>↵</kbd></button>
        </div>
      </div>
      <ReceiptPaper sale={sale} client={client} />
      {rebook && <NewBookingModal initial={{ clientId: client.id, serviceId: svcItem.refId, date: addDays(sale.date, 28), staffId: svcItem.staffId ?? undefined }} onClose={() => setRebook(false)}
        onCreated={() => { setRebooked(true); run('booking.markRebooked', { saleId: sale.id }); }} />}
    </div>
  );
}

/* ---------------- Sales & refunds ---------------- */
function Sales() {
  const { state, now } = useStore();
  const L = useLookups();
  const [day, setDay] = useState(now.today);
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('all');
  const [open, setOpen] = useState(null);
  const dayList = state.sales.filter((s) => s.date === day).sort((a, b) => b.ts - a.ts);
  const needle = q.trim().toLowerCase();
  const list = dayList.filter((s) => (method === 'all' || s.payments.some((p) => p.method === method))
    && (!needle || `${s.receipt} ${s.clientId ? L.client[s.clientId]?.name ?? '' : 'walk-in'} ${s.items.map((i) => i.name).join(' ')}`.toLowerCase().includes(needle)));
  const gross = sum(dayList, (s) => s.total);
  const refunds = sum(dayList, (s) => s.refunded || 0);
  const byMethod = Object.entries(dayList.reduce((m, s) => { s.payments.forEach((p) => { m[p.method] = (m[p.method] || 0) + p.amount; }); return m; }, {})).sort((a, b) => b[1] - a[1]);
  const prev = state.sales.filter((s) => s.date === addDays(day, -7));
  const prevNet = sum(prev, (s) => s.total - (s.refunded || 0));
  const exportCsv = () => downloadCsv(`sales-${day}.csv`, [['Receipt', 'Time', 'Client', 'Items', 'Subtotal', 'Discount', 'Tip', 'Total', 'Refunded', 'Paid by'],
    ...list.map((s) => [s.receipt, new Date(s.ts).toLocaleTimeString('en-GB'), s.clientId ? L.client[s.clientId]?.name ?? '' : 'Walk-in', s.items.map((i) => `${i.qty}x ${i.name}`).join('; '), s.subtotal, s.discount, s.tip, s.total, s.refunded || 0, s.payments.map((p) => `${METHODS[p.method]} ${p.amount}`).join('; ')])]);
  return (
    <>
      <div className="cx-toolbar">
        <div className="row" style={{ gap: 6 }}>
          <button className="cx-iconbtn" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}><ChevronLeft size={16} /></button>
          <input type="date" className="cx-select" style={{ backgroundImage: 'none', paddingRight: 14 }} value={day} max={now.today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <button className="cx-iconbtn" aria-label="Next day" disabled={day >= now.today} onClick={() => setDay(addDays(day, 1))}><ChevronRight size={16} /></button>
          {day !== now.today && <button className="cx-pill" onClick={() => setDay(now.today)}>Today</button>}
        </div>
        <SearchBox value={q} onChange={setQ} placeholder="Receipt, client or item" />
        <span className="grow" />
        <Pills label="Payment method" value={method} onChange={setMethod} options={[{ value: 'all', label: 'All methods' }, ...byMethod.slice(0, 4).map(([m]) => ({ value: m, label: METHOD_SHORT[m] ?? m }))]} />
        <button className="cx-iconbtn" onClick={exportCsv} title="Export CSV" aria-label="Export CSV" disabled={!list.length}><Download size={15} /></button>
      </div>
      <section className="dx-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Net takings" value={naira(gross - refunds, { compact: true })} delta={prevNet ? ((gross - refunds - prevNet) / prevNet) * 100 : null} deltaTitle="vs the same day last week" sub="after refunds, incl. tips" icon={Wallet} />
        <KpiCard label="Receipts" value={num(dayList.length)} sub={`${dayList.filter((s) => !s.clientId).length} walk-in`} icon={Receipt} />
        <KpiCard label="Average ticket" value={dayList.length ? naira(gross / dayList.length, { compact: true }) : '—'} sub={`tips ${naira(sum(dayList, (s) => s.tip), { compact: true })}`} icon={ShoppingBag} />
        <KpiCard label="Refunds" value={naira(refunds, { compact: true })} sub={`${dayList.filter((s) => s.refunded > 0).length} receipt${dayList.filter((s) => s.refunded > 0).length === 1 ? '' : 's'}`} icon={Undo2} />
      </section>
      {byMethod.length > 0 && (
        <div className="dx-card" style={{ padding: '16px 20px' }}>
          <div className="dx-strip" aria-hidden>{byMethod.map(([m, v]) => <span key={m} className="dx-strip-seg" style={{ flex: v, background: METHOD_COLOR[m], borderRadius: 8 }} title={`${METHODS[m]} ${naira(v)}`} />)}</div>
          <div className="row wrap" style={{ gap: 14, marginTop: 10 }}>{byMethod.map(([m, v]) => <span key={m} className="row xs" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: METHOD_COLOR[m] }} /><b>{METHODS[m]}</b><span className="muted cx-num">{naira(v)} · {Math.round((v / gross) * 100) || 0}%</span></span>)}</div>
        </div>
      )}
      <div className="dx-card cx-sales">
        <div className="cx-sale head" aria-hidden><span>Receipt</span><span className="hide-m">Time</span><span className="hide-m">Client</span><span className="hide-m">Items</span><span className="hide-l hide-m">Paid by</span><span style={{ textAlign: 'right' }}>Total</span><span /></div>
        {list.map((s) => (
          <div key={s.id} className="cx-sale" role="button" tabIndex={0} onClick={() => setOpen(s.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(s.id)}>
            <span><b>{s.receipt}</b>{s.refunded > 0 && <span className="cx-tag bad" style={{ marginLeft: 6, height: 20 }}>{s.refunded >= s.total ? 'Refunded' : 'Part refund'}</span>}</span>
            <span className="hide-m cx-muted cx-num">{new Date(s.ts).toLocaleTimeString('en-GB', { timeStyle: 'short' })}</span>
            <span className="hide-m t">{s.clientId ? L.client[s.clientId]?.name : <span className="cx-muted">Walk-in</span>}</span>
            <span className="hide-m t cx-muted">{s.items.map((i) => i.name).join(', ')}</span>
            <span className="hide-l hide-m row" style={{ gap: 4 }}>{[...new Set(s.payments.map((p) => p.method))].map((m) => { const I = METHOD_ICON[m] ?? Wallet; return <span key={m} className="cx-glyph sm" style={{ '--c': METHOD_COLOR[m], width: 26, height: 26, borderRadius: 8 }} title={METHODS[m]}><I size={13} /></span>; })}</span>
            <b className="cx-num" style={{ textAlign: 'right' }}>{naira(s.total)}</b>
            <ChevronRight size={15} className="cx-muted" />
          </div>
        ))}
        {!list.length && <div className="cx-empty"><Receipt size={30} strokeWidth={1.5} /><b>{dayList.length ? 'No receipts match' : 'No sales on this day'}</b></div>}
      </div>
      {open && <SaleDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function SaleDrawer({ id, onClose }) {
  const { state } = useStore();
  const L = useLookups();
  const [refund, setRefund] = useState(false);
  const sale = state.sales.find((s) => s.id === id);
  if (!sale) return null;
  const left = sale.total - (sale.refunded || 0);
  return (
    <Drawer title={sale.receipt} sub={`${new Date(sale.ts).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · ${sale.clientId ? L.client[sale.clientId]?.name : 'Walk-in'}`} onClose={onClose}
      footer={<><button className="btn" onClick={() => window.print()}><Printer size={15} />Print</button><button className="btn danger" style={{ marginLeft: 'auto' }} disabled={left <= 0} onClick={() => setRefund(true)}><Undo2 size={15} />{left <= 0 ? 'Fully refunded' : 'Refund'}</button></>}>
      <div className="stack" style={{ gap: 16 }}>
        {sale.refunded > 0 && <div className="callout warn small"><RotateCcw size={16} />{naira(sale.refunded)} refunded{sale.refundReason ? ` · ${sale.refundReason}` : ''}</div>}
        {sale.discountApprovedBy && <div className="callout info small">{sale.discountPct}% discount approved by {L.staff[sale.discountApprovedBy]?.name}</div>}
        <ReceiptPaper sale={sale} client={sale.clientId ? L.client[sale.clientId] : null} />
      </div>
      {refund && <RefundModal sale={sale} onClose={() => setRefund(false)} />}
    </Drawer>
  );
}

const REFUND_REASONS = ['Service complaint', 'Product returned', 'Charged twice', 'Wrong item', 'Goodwill'];
function RefundModal({ sale, onClose }) {
  const { state, run, toast, role } = useStore();
  const max = sale.total - (sale.refunded || 0);
  const [amount, setAmount] = useState(max);
  const [reason, setReason] = useState(REFUND_REASONS[0]);
  const [busy, setBusy] = useState(false);
  const needPin = !['owner', 'manager'].includes(role) && amount > state.settings.refundWithoutManager;
  const lineAmounts = [...new Set(sale.items.map((i) => i.price * i.qty).filter((v) => v <= max && v !== max))].slice(0, 3);
  const go = async () => {
    setBusy(true);
    const r = await run('sale.refund', { id: sale.id, amount: Number(amount), reason });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`Refunded ${naira(amount)} on ${sale.receipt}`);
    onClose();
  };
  return (
    <Modal size="sm" title={`Refund ${sale.receipt}`} sub={`Up to ${naira(max)} can be refunded.`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger solid" disabled={busy || !(amount > 0) || amount > max} onClick={go}><RotateCcw size={15} />Refund {naira(amount || 0)}{needPin ? ' · PIN' : ''}</button></>}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className={`cx-mini ${amount === max ? 'on' : ''}`} onClick={() => setAmount(max)}>Everything · {naira(max)}</button>
          {lineAmounts.map((v) => <button key={v} className={`cx-mini ${amount === v ? 'on' : ''}`} onClick={() => setAmount(v)}>{naira(v)}</button>)}
        </div>
        <div className="field"><label htmlFor="rf-a">Amount (₦)</label><input id="rf-a" className="input num" type="number" min="1" max={max} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
        <div><p className="cx-section-label">Reason</p><div className="row wrap mt-8" style={{ gap: 6 }}>{REFUND_REASONS.map((r) => <button key={r} className={`cx-mini ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div></div>
        {needPin && <div className="callout warn small">Refunds above {naira(state.settings.refundWithoutManager)} need a manager's PIN.</div>}
        <div className="hint" style={{ margin: 0 }}>Commission on refunded services is reversed automatically.{reason === 'Product returned' ? ' Put returned stock back with an Inventory adjustment.' : ''}</div>
      </div>
    </Modal>
  );
}

/* ---------------- Cash-up ---------------- */
const NOTES = [1000, 500, 200, 100, 50, 20, 10, 5];
const FLOAT = 50000;
function CashUp() {
  const { state, now, run, toast, role } = useStore();
  const L = useLookups();
  const today = state.sales.filter((s) => s.date === now.today);
  const byMethod = (m) => sum(today, (s) => sum(s.payments.filter((p) => p.method === m), (p) => p.amount));
  const expectedCash = FLOAT + byMethod('cash');
  const [mode, setMode] = useState('notes');
  const [notes, setNotes] = useState({});
  const [typed, setTyped] = useState('');
  const [cardCounted, setCardCounted] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const fromNotes = sum(NOTES, (n) => n * (notes[n] || 0));
  const counted = mode === 'notes' ? (Object.values(notes).some(Boolean) ? fromNotes : '') : typed;
  const variance = counted === '' ? 0 : Number(counted) - expectedCash;
  const cardVar = cardCounted === '' ? 0 : Number(cardCounted) - byMethod('card');
  const existing = state.cashups.find((c) => c.date === now.today);
  const submit = async () => {
    setBusy(true);
    const r = await run('cashup.submit', { countedCash: Number(counted), cardCounted, reason });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast('Cash-up signed off · the owner gets the day summary at 9:00 pm');
  };
  const recon = [['cash', 'Cash in drawer', expectedCash, `incl. ${naira(FLOAT)} float`], ['card', 'Card terminal', byMethod('card'), 'check the Z-report'], ['transfer', 'Bank transfers', byMethod('transfer'), 'matched by bank'], ['online', 'Online & links', byMethod('online'), 'settled by gateway'], ['giftcard', 'Gift cards', byMethod('giftcard'), 'redeemed'], ['package', 'Credits used', byMethod('package') + byMethod('membership'), 'packages & memberships']];
  return (
    <div className="dx-grid dx-main">
      <div className="cx" style={{ gap: 'var(--dx-gap)' }}>
        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title">Today's expected takings</div><div className="dx-sub">{today.length} receipts · tips {naira(sum(today, (s) => s.tip))}</div></div>{existing && <span className="cx-tag good"><Check size={12} />Signed off</span>}</div>
          <div className="cx-recon">
            {recon.map(([m, label, v, note]) => { const I = METHOD_ICON[m]; return (
              <div key={m} className="cx-stat"><span className="row" style={{ gap: 6 }}><I size={13} />{label}</span><b className="cx-num">{naira(v)}</b><small>{note}</small></div>
            ); })}
          </div>
        </section>
        {existing ? (
          <section className="dx-card"><div className="callout good"><Check size={16} />Counted {naira(existing.countedCash)} · variance {naira(existing.variance)} · signed off by {L.staff[existing.approvedBy]?.name}{existing.reason ? ` · ${existing.reason}` : ''}</div></section>
        ) : (
          <section className="dx-card">
            <div className="dx-card-head">
              <div><div className="dx-title"><Banknote size={16} />Count the drawer</div><div className="dx-sub">Expected {naira(expectedCash)} including the float</div></div>
              <Pills label="Count method" value={mode} onChange={setMode} options={[{ value: 'notes', label: 'By note' }, { value: 'total', label: 'Total only' }]} />
            </div>
            {mode === 'notes' ? (
              <div className="cx-denoms">
                {NOTES.map((n) => (
                  <div key={n} className="cx-denom"><div><b>₦{num(n)}</b><small className="cx-num">{naira(n * (notes[n] || 0))}</small></div><Stepper value={notes[n] || 0} onChange={(v) => setNotes({ ...notes, [n]: v })} max={9999} edit label={`₦${n} notes`} /></div>
                ))}
              </div>
            ) : (
              <div className="field"><label htmlFor="cu-t">Cash counted (₦)</label><input id="cu-t" className="input num" type="number" min="0" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Count the drawer" /></div>
            )}
            <div className="field"><label htmlFor="cu-c">Card terminal total (₦, optional)</label><input id="cu-c" className="input num" type="number" min="0" value={cardCounted} onChange={(e) => setCardCounted(e.target.value)} placeholder={`Expected ${naira(byMethod('card'))}`} /></div>
            {counted !== '' && (
              <div className={`cx-due ${variance === 0 ? 'ok' : ''}`} style={{ margin: 0 }}>
                <span>{variance === 0 ? 'Drawer balances' : variance > 0 ? 'Drawer is over' : 'Drawer is short'}{cardCounted !== '' && cardVar !== 0 ? ` · card ${cardVar > 0 ? 'over' : 'short'} ${naira(Math.abs(cardVar))}` : ''}</span>
                <b className="cx-num">{naira(counted)}{variance !== 0 ? ` (${variance > 0 ? '+' : '−'}${naira(Math.abs(variance))})` : ''}</b>
              </div>
            )}
            {(variance !== 0 || cardVar !== 0) && counted !== '' && (
              <div className="field"><label htmlFor="cu-r">Reason for the difference (required)</label><input id="cu-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. change given wrongly, petty cash for water…" /></div>
            )}
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy || counted === '' || (variance !== 0 && !reason.trim())} onClick={submit}><Banknote size={16} />{['owner', 'manager'].includes(role) ? 'Sign off cash-up' : 'Submit for manager sign-off'}</button>
          </section>
        )}
      </div>
      <section className="dx-card">
        <div className="dx-card-head"><div><div className="dx-title">Recent cash-ups</div><div className="dx-sub">Last 7 days</div></div></div>
        <div className="cx-rows">
          {state.cashups.slice(0, 7).map((c) => (
            <div key={c.id} className="cx-row">
              <span className="cx-glyph sm" style={{ '--c': c.variance ? 'var(--critical)' : 'var(--sage-700)' }}>{c.variance ? <AlertTriangle size={15} /> : <Check size={15} />}</span>
              <div className="grow"><b>{new Date(`${c.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>{c.reason || `By ${L.staff[c.by]?.name.split(' ')[0] ?? '—'} · approved ${L.staff[c.approvedBy]?.name.split(' ')[0] ?? '—'}`}</small></div>
              <span className={`cx-tag ${c.variance ? 'bad' : 'good'}`}>{c.variance ? naira(c.variance) : 'Balanced'}</span>
            </div>
          ))}
          {!state.cashups.length && <p className="small muted">No cash-ups yet.</p>}
        </div>
      </section>
    </div>
  );
}
