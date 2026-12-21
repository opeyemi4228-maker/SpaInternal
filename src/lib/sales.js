/**
 * Sales, client ownership and commissions (Internal Platform Specification §5–7), plus the small
 * rules the procedure library (§10) and attendance (§11.9) share. Runs in the browser and on the
 * server; the server is the authority.
 *
 * Commission is earned on money received: a POS sale counts on its date, an online order on the
 * day it was paid, and a refund claws commission back in the month the refund happens.
 */
import { addDays } from './format.js';

/* ---------------- Roles that sell ---------------- */
export const isSeller = (st) => !!st && st.role === 'sales' && st.active !== false;
export const sellers = (s) => (s.staff || []).filter(isSeller);
/** Someone who has sold, even if they have since left: what they earned stays theirs. */
const everSold = (st) => !!st && st.role === 'sales';
/** The advisor looking after a client, or null when there is none or they no longer sell. */
export const activeOwner = (s, client) => { const st = staffById(s, client?.ownerId); return isSeller(st) ? st : null; };
/** Whose turn it is to receive the next client nobody brought in. */
export function nextAdvisor(s) {
  const team = sellers(s);
  return team.length ? team[(team.findIndex((x) => x.id === s.assignCursor) + 1) % team.length] : null;
}
export const staffById = (s, id) => (s.staff || []).find((x) => x.id === id) ?? null;

/* ---------------- Pipeline (§5.3) ---------------- */
export const LEAD_STAGES = [
  { id: 'new', label: 'New lead', tone: 'info' },
  { id: 'contacted', label: 'Contacted', tone: '' },
  { id: 'booked', label: 'Consultation booked', tone: '' },
  { id: 'consulted', label: 'Consultation done', tone: '' },
  { id: 'quoted', label: 'Plan / quote sent', tone: 'warn' },
  { id: 'won', label: 'Won', tone: 'good' },
  { id: 'lost', label: 'Lost', tone: 'bad' },
];
export const OPEN_STAGES = ['new', 'contacted', 'booked', 'consulted', 'quoted'];
export const LEAD_SOURCES = ['Walk-in', 'Instagram', 'Facebook', 'TikTok', 'WhatsApp', 'Website', 'Referral', 'Event', 'Corporate', 'Google', 'Influencer', 'Phone'];
export const LOST_REASONS = ['Price', 'Timing', 'Chose a competitor', 'Medical contraindication', 'No response', 'Not ready'];
export const CREDIT_RULES = {
  owner: { label: 'Owner always credited', desc: 'Every sale to a client is credited to the client’s owner, whoever served them.' },
  seller: { label: 'Seller credited', desc: 'Whoever made the sale gets the credit.' },
  split: { label: 'Split owner and seller', desc: 'When someone other than the owner makes the sale, they share the credit.' },
  channel: { label: 'By channel', desc: 'In-branch sales go to the seller; online orders go to the owner.' },
};

/** Phone numbers compare on their last 10 digits, so +234 803… and 0803… match. */
export const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-10);

/* ---------------- Commission rules (§7.2) ---------------- */
export const COMMISSION_CATEGORIES = { service: 'Treatments', product: 'Products', giftcard: 'Gift cards', online: 'Online orders' };

export function defaultRules(settings = {}, from = '2020-01-01') {
  return {
    from,
    creditRule: 'split', splitOwnerPct: 50, onlineToOwner: true,
    thresholdPct: 0,
    tiers: [{ atPct: 100, extra: 2 }, { atPct: 130, extra: 4 }],
    rates: {
      sales: { service: 10, product: 8, giftcard: 0, online: 5 },
      therapist: { service: settings.serviceCommission ?? 30, product: settings.retailCommission ?? 10 },
    },
    flat: {}, // serviceId -> ₦ per session for the practitioner, instead of a percentage
    note: 'Starting rates',
  };
}

/** The rules in force on a date (rules change without touching past months). */
export function rulesAt(s, date) {
  const versions = s.commissionRules?.versions || [];
  let pick = null;
  for (const v of versions) if (v.from <= date && (!pick || v.from >= pick.from)) pick = v;
  return pick ?? versions[0] ?? defaultRules(s.settings);
}

/* ---------------- Who gets the sales credit (§6.4) ---------------- */
export function creditFor(s, sale, rules) {
  if (Array.isArray(sale.credit) && sale.credit.length) return sale.credit; // a manager-approved split
  const client = sale.clientId ? (s.clients || []).find((c) => c.id === sale.clientId) : null;
  const ownerId = sale.ownerId !== undefined ? sale.ownerId : client?.ownerId ?? null;
  const owner = everSold(staffById(s, ownerId)) ? ownerId : null;
  const seller = everSold(staffById(s, sale.sellerId)) ? sale.sellerId : null;
  const one = (id) => (id ? [{ staffId: id, share: 1 }] : []);
  switch (rules.creditRule) {
    case 'owner': return one(owner || seller);
    case 'seller': return one(seller || owner);
    case 'channel': return one(sale.channel === 'online' ? owner || seller : seller || owner);
    default: {
      if (owner && seller && owner !== seller) { const p = Math.min(1, Math.max(0, (rules.splitOwnerPct ?? 50) / 100)); return [{ staffId: owner, share: p }, { staffId: seller, share: 1 - p }]; }
      return one(owner || seller);
    }
  }
}

const lagosDate = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
export const ORDER_PAID = ['paid', 'packed', 'dispatched', 'delivered'];

/** Commission lines one sale generates (before refunds), dated on the sale. */
export function saleLines(s, sale) {
  const rules = rulesAt(s, sale.date);
  const ratio = sale.subtotal ? Math.max(0, 1 - (sale.discount || 0) / sale.subtotal) : 1;
  const client = (s.clients || []).find((c) => c.id === sale.clientId);
  const who = client?.name ?? 'Walk-in';
  const credit = creditFor(s, sale, rules);
  const out = [];
  for (const i of sale.items) {
    const net = Math.round(i.price * i.qty * ratio);
    const cat = i.kind === 'service' ? 'service' : i.kind === 'product' ? 'product' : 'giftcard';
    const perf = i.staffId ? staffById(s, i.staffId) : null;
    if (perf && perf.role !== 'sales' && (cat === 'service' || cat === 'product')) {
      const flat = cat === 'service' ? rules.flat?.[i.refId] : null;
      const rate = rules.rates?.therapist?.[cat] ?? 0;
      const amount = flat != null ? flat * i.qty : (net * rate) / 100;
      if (amount) out.push({ staffId: perf.id, type: cat === 'service' ? 'performed' : 'recommended', ref: sale.receipt, saleId: sale.id, date: sale.date, client: who, item: i.name, base: net, rate: flat != null ? `₦${flat}` : `${rate}%`, amount });
    }
    const rate = rules.rates?.sales?.[cat] ?? 0;
    for (const c of credit) {
      const base = net * c.share;
      out.push({ staffId: c.staffId, type: 'sold', ref: sale.receipt, saleId: sale.id, date: sale.date, client: who, item: i.name, base, share: c.share, rate: `${rate}%`, amount: (base * rate) / 100 });
    }
  }
  if (sale.tip && sale.tipStaffId) out.push({ staffId: sale.tipStaffId, type: 'tip', ref: sale.receipt, saleId: sale.id, date: sale.date, client: who, item: 'Tip', base: sale.tip, rate: '100%', amount: sale.tip });
  return out;
}

function orderLines(s, o) {
  const date = lagosDate(o.paidAt || o.createdAt);
  const rules = rulesAt(s, date);
  const client = (s.clients || []).find((c) => c.id === o.clientId);
  const ownerId = o.ownerId !== undefined ? o.ownerId : client?.ownerId;
  if (!rules.onlineToOwner || !everSold(staffById(s, ownerId))) return [];
  const base = (o.items || []).reduce((t, i) => t + i.price * i.qty, 0);
  const rate = rules.rates?.sales?.online ?? 0;
  return [{ staffId: ownerId, type: 'sold', ref: `Order #${o.number}`, orderId: o.id, date, client: client?.name ?? '—', item: `${o.items.length} item${o.items.length > 1 ? 's' : ''} online`, base, share: 1, rate: `${rate}%`, amount: (base * rate) / 100, online: true }];
}

export const monthOf = (date) => date.slice(0, 7);
export function monthRange(month) {
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1);
  return [from, to];
}
export const targetFor = (s, staffId, month) => (s.targets || []).find((t) => t.staffId === staffId && t.month === month)?.value ?? 0;

/**
 * Every commission line for a month: sales, sessions, tips, online orders, refund clawbacks,
 * tier bonuses or threshold holds, and manager adjustments.
 */
export function commissionLines(s, month) {
  const [from, to] = monthRange(month);
  const lines = [];
  for (const sale of s.sales || []) {
    const refunds = sale.refunds || (sale.refunded ? [{ amount: sale.refunded, date: sale.date }] : []);
    const inMonth = sale.date >= from && sale.date <= to;
    const refundsIn = refunds.filter((r) => r.date >= from && r.date <= to);
    if (!inMonth && !refundsIn.length) continue;
    const base = saleLines(s, sale);
    if (inMonth) lines.push(...base);
    for (const r of refundsIn) {
      const ratio = sale.total ? r.amount / sale.total : 0;
      for (const l of base) if (l.type !== 'tip') lines.push({ ...l, type: 'clawback', of: l.type, date: r.date, item: `Refund · ${l.item}`, base: -l.base * ratio, amount: -l.amount * ratio });
    }
  }
  for (const o of s.orders || []) {
    if (!ORDER_PAID.includes(o.status)) continue;
    const d = lagosDate(o.paidAt || o.createdAt);
    if (d >= from && d <= to) lines.push(...orderLines(s, o));
  }
  // Tiers and threshold, per seller, on what they sold this month
  const rules = rulesAt(s, to);
  const sold = {};
  for (const l of lines) if (l.type === 'sold' || (l.type === 'clawback' && l.share != null)) sold[l.staffId] = (sold[l.staffId] || 0) + l.base;
  const comm = {};
  for (const l of lines) if (l.type === 'sold' || (l.type === 'clawback' && l.share != null)) comm[l.staffId] = (comm[l.staffId] || 0) + l.amount;
  for (const [staffId, value] of Object.entries(sold)) {
    const target = targetFor(s, staffId, month);
    if (!target) continue;
    const pct = (value / target) * 100;
    if (rules.thresholdPct && pct < rules.thresholdPct) {
      lines.push({ staffId, type: 'threshold', date: to, ref: '—', client: '—', item: `Below the ${rules.thresholdPct}% threshold (${Math.round(pct)}% of target)`, base: 0, rate: '—', amount: -(comm[staffId] || 0) });
      continue;
    }
    const tier = [...(rules.tiers || [])].sort((a, b) => b.atPct - a.atPct).find((t) => pct >= t.atPct);
    if (tier) lines.push({ staffId, type: 'tier', date: to, ref: '—', client: '—', item: `Tier bonus: ${Math.round(pct)}% of target`, base: value, rate: `+${tier.extra}%`, amount: (value * tier.extra) / 100 });
  }
  const period = (s.commissionPeriods || []).find((p) => p.id === month);
  for (const a of period?.adjustments || []) lines.push({ staffId: a.staffId, type: 'adjust', date: lagosDate(a.ts), ref: '—', client: '—', item: `Adjustment: ${a.reason}`, base: 0, rate: '—', amount: a.amount, adjId: a.id });
  return lines;
}

/** Commission lines between two dates (inclusive), across months. A running month's bonus counts on the last day asked for. */
export function commissionBetween(s, from, to) {
  const out = [];
  for (let m = monthOf(from); m <= monthOf(to); m = monthOf(addDays(monthRange(m)[1], 1))) {
    for (const l of commissionLines(s, m)) {
      const date = ['tier', 'threshold'].includes(l.type) && l.date > to ? to : l.date;
      if (date >= from && date <= to) out.push({ ...l, date });
    }
  }
  return out;
}

export const LINE_TYPES = { sold: 'Sold', performed: 'Treatment', recommended: 'Product', tip: 'Tip', clawback: 'Refund', tier: 'Tier bonus', threshold: 'Threshold', adjust: 'Adjustment' };

/** Totals per earner: { staffId: { sold, sessions, products, tips, clawback, bonus, adjust, total, soldValue } } */
export function summarise(lines) {
  const out = {};
  for (const l of lines) {
    const r = (out[l.staffId] ||= { sold: 0, performed: 0, recommended: 0, tip: 0, clawback: 0, tier: 0, threshold: 0, adjust: 0, total: 0, soldValue: 0, count: 0 });
    r[l.type] += l.amount;
    r.total += l.amount;
    if (l.type === 'sold') r.soldValue += l.base;
    if (l.type === 'clawback' && l.share != null) r.soldValue += l.base;
    if (l.type === 'performed') r.count += 1;
  }
  for (const r of Object.values(out)) for (const k of Object.keys(r)) r[k] = Math.round(r[k]);
  return out;
}

/* ---------------- Procedures & certification (§10, §11.12) ---------------- */
export const PROC_CATEGORIES = ['Consultation', 'Facials', 'Advanced facials', 'Chemical peels', 'Skin resurfacing', 'Acne programmes', 'Pigmentation', 'Anti-ageing', 'IV & medical aesthetics', 'Body', 'Massage', 'Hair removal', 'Nails', 'Dental'];

/** A certification counts until the day it expires. */
export const validCert = (c, today) => !!c && (!c.expires || c.expires >= today);
/** Can this person perform the procedure today? Returns null when yes, else the reason. */
export function certificationGap(staff, proc, today) {
  if (!proc?.certification) return null;
  const c = (staff?.certifications || []).find((x) => x.name === proc.certification);
  if (!c) return `Not certified for ${proc.name}`;
  if (!validCert(c, today)) return `${proc.certification} expired ${c.expires}`;
  return null;
}
/** Protocols a person still has to read: the current version of every procedure they are certified for, or perform. */
export function unreadProtocols(s, user) {
  return (s.procedures || []).filter((p) => p.status === 'active'
    && (!p.certification || (user.certifications || []).some((c) => c.name === p.certification))
    && ['therapist', 'manager', 'owner'].includes(user.role)
    && !(p.acks || []).some((a) => a.staffId === user.id && a.version === p.version));
}

/* ---------------- Attendance (§11.9) ---------------- */
export const GRACE_MINS = 10;
export const minsOfDay = (ts) => { const [h, m] = new Date(ts).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number); return h * 60 + m; };

/** Everything that needs HR's attention soon: probation, documents, certifications. */
export function hrAlerts(state, today) {
  const soon = addDays(today, 60);
  const out = [];
  for (const s of state.staff) {
    if (s.active === false) continue;
    if (s.hr && !s.hr.confirmedOn && s.hr.probationEnd && s.hr.probationEnd >= addDays(today, -30) && s.hr.probationEnd <= addDays(today, 30)) out.push({ s, kind: 'probation', date: s.hr.probationEnd, label: 'Probation ends' });
    for (const d of s.hr?.documents || []) if (d.expires && d.expires <= soon) out.push({ s, kind: 'document', date: d.expires, label: d.name });
    for (const c of s.certifications || []) if (c.expires && c.expires <= soon) out.push({ s, kind: 'cert', date: c.expires, label: c.name });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
