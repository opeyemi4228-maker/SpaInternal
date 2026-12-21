/**
 * Domain actions — the only way data changes.
 *
 * The same file runs in the browser (for previews like bill totals) and on the server, which is
 * the authority: it checks permissions, verifies manager PINs, runs the action against the
 * database state inside one synchronous step (so two people can never take the same slot), and
 * broadcasts the change to every open screen.
 *
 * Each action: { cap, edit?, check?(s, user, args) -> error | null, approval?(s, user, args) -> reason | null, run(s, h, args) }
 *   h = { user, now, audit(action, entity, before, after), approvedBy, hashSecret?, revokeSessions? }
 *   Return { abort: true, error } to reject without saving anything.
 */
import { nowTs } from '../lib/clock.js';
import { CLINICAL_SKILLS, PLAN_STATUS } from '../lib/progress.js';
import { isSeller, activeOwner } from '../lib/sales.js';
import { validate, findSlots, shiftRecord } from '../lib/availability.js';
import { uid, fmtTime, naira, addDays, diffDays, isoDate, randomCode } from '../lib/format.js';
import { access, can, ROLES, REQUEST_ROLES } from '../lib/permissions.js';
import { hrRecord } from '../data/esb2.js';
import { ESB_ACTIONS, giveAdvisor, releaseBook } from './actionsEsb.js';
import { PRIORITY, REPEAT, canSeeTask, dayLabel, isOpen, managesTasks, nextDue, timeToMins } from '../lib/tasks.js';
import {
  pointsForSale, TIERS, planFollowUps, followUpMessage, channelsFor, CALL_OUTCOMES, CONSENT_FORMS, PROGRAMMES, CONCERNS,
  consentFormFor, validConsent,
} from '../lib/crm.js';

const fail = (error) => ({ abort: true, error });
const byId = (arr, id) => arr.find((x) => x.id === id);
const staffName = (s, id) => byId(s.staff, id)?.name ?? '—';
const first = (name = '') => name.split(' ')[0];
const nextRef = (s) => `RS-${Math.max(4100, ...s.bookings.map((b) => Number(b.ref.slice(3)) || 0)) + 1}`;
const isManager = (u) => u.role === 'owner' || u.role === 'manager';

/** A line in a client's loyalty-points history. */
export function pointsLog(s, clientId, pts, kind, note, ref = null, by = null) {
  if (!pts) return;
  (s.loyaltyLog ||= []).unshift({ id: uid('lp'), clientId, ts: nowTs(), pts, kind, note: String(note || '').slice(0, 120), ref, by });
  if (s.loyaltyLog.length > 5000) s.loyaltyLog.length = 5000;
}

/** WhatsApp entries are notes unless `opened` is set: nothing is sent by itself. */
export function logMessage(s, client, channel, text, extra = {}) {
  if (!client) return;
  (s.messageLog ||= []).unshift({ id: uid('ml'), clientId: client.id, channel, text, ts: nowTs(), dir: 'out', ...extra });
  if (s.messageLog.length > 2000) s.messageLog.length = 2000;
}

/* ====================================================================
   Bookings
   ==================================================================== */
export function createBooking(s, h, p) {
  const v = validate(s, p);
  if (!v.ok) return { abort: true, error: v.errors[0], errors: v.errors };
  const svc = byId(s.services, p.serviceId);
  const client = byId(s.clients, p.clientId);
  if (!client) return fail('Choose a client.');
  const addOns = (p.addOns || []).map((id) => byId(s.addOns, id)).filter(Boolean);
  const mustPrepay = client.noShows >= s.settings.noShowsForPrepay;
  const price = svc.price + addOns.reduce((a, x) => a + x.price, 0);
  const pending = !!(p.depositRequested || mustPrepay);
  const b = {
    id: uid('bk'), ref: nextRef(s), clientId: p.clientId, serviceId: svc.id, staffId: p.staffId, roomId: p.roomId, date: p.date, start: p.start,
    duration: svc.duration + addOns.reduce((a, x) => a + x.duration, 0), buffer: svc.buffer, price, addOns: addOns.map((a) => a.id),
    status: pending ? 'pending' : 'booked', source: p.source || 'frontdesk',
    deposit: mustPrepay ? price : pending ? Math.round((price * s.settings.depositPct) / 100) : 0, depositPaid: 0,
    holdUntil: pending ? nowTs() + s.settings.holdMins * 60000 : null,
    notes: String(p.notes || '').slice(0, 500), createdAt: nowTs(), createdBy: h.user.id, groupId: p.groupId || null,
    completedAt: null, checkedOut: false, treatmentNotes: '', recommended: [],
  };
  s.bookings.push(b);
  logMessage(s, client, 'whatsapp', pending
    ? `Deposit of ${naira(b.deposit)} due for ${svc.name} ${fmtTime(b.start)} — slot held ${s.settings.holdMins} min`
    : `Booking confirmed: ${svc.name} ${b.date} ${fmtTime(b.start)} with ${first(staffName(s, b.staffId))}`);
  if (!client.intake) logMessage(s, client, 'whatsapp', 'Health form still to fill in');
  h.audit('booking.create', `${b.ref} · ${client.name}`, '—', `${svc.name} ${b.date} ${fmtTime(b.start)}`);
  return { booking: b, warnings: v.warnings, mustPrepay };
}

export function rescheduleBooking(s, h, id, patch) {
  const b = byId(s.bookings, id);
  if (!b) return fail('Booking not found.');
  if (['completed', 'cancelled', 'no_show', 'in_treatment'].includes(b.status)) return fail('This booking can no longer be moved.');
  const clean = {};
  for (const k of ['date', 'start', 'staffId', 'roomId']) if (patch[k] !== undefined) clean[k] = patch[k];
  const next = { ...b, ...clean };
  const v = validate(s, { ...next, ignoreId: id });
  if (!v.ok) return { abort: true, error: v.errors[0], errors: v.errors };
  h.audit('booking.reschedule', b.ref, `${b.date} ${fmtTime(b.start)} · ${staffName(s, b.staffId)}`, `${next.date} ${fmtTime(next.start)} · ${staffName(s, next.staffId)}`);
  Object.assign(b, clean);
  logMessage(s, byId(s.clients, b.clientId), 'whatsapp', `Booking moved to ${next.date} ${fmtTime(next.start)}`);
  return { booking: b, warnings: v.warnings };
}

const TRANSITIONS = {
  pending: ['booked', 'cancelled'],
  booked: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_treatment', 'cancelled'],
  in_treatment: ['completed'],
};

export function setBookingStatus(s, h, id, status, opts = {}) {
  const b = byId(s.bookings, id);
  if (!b) return fail('Booking not found.');
  const before = b.status;
  if (!TRANSITIONS[before]?.includes(status)) return fail(`Can’t change ${before.replace('_', ' ')} to ${status.replace('_', ' ')}.`);
  if (status === 'in_treatment') {
    const form = consentFormFor(byId(s.services, b.serviceId));
    if (form && !validConsent(s, b.clientId, form, h.now.today)) return fail(`Record the client’s signed ${CONSENT_FORMS[form].toLowerCase()} before starting this treatment.`);
  }
  b.status = status;
  const room = byId(s.rooms, b.roomId);
  const client = byId(s.clients, b.clientId);
  const svc = byId(s.services, b.serviceId);
  const out = {};
  if (status === 'booked' && before === 'pending') { b.depositPaid = b.deposit; b.holdUntil = null; logMessage(s, client, 'whatsapp', `Deposit received · ${svc.name} confirmed for ${b.date} ${fmtTime(b.start)}`); }
  if (status === 'checked_in') b.checkedInAt = nowTs();
  if (status === 'in_treatment' && room) room.status = 'in_use';
  if (status === 'completed') {
    b.completedAt = nowTs();
    if (opts.notes != null) b.treatmentNotes = String(opts.notes).slice(0, 2000);
    if (Array.isArray(opts.recommended)) b.recommended = opts.recommended.filter((x) => byId(s.products, x));
    if (room) room.status = 'needs_cleaning';
    out.lowStock = [];
    for (const r of svc.recipe) {
      const p = byId(s.products, r.productId);
      if (!p) continue;
      p.stock = Math.max(0, p.stock - r.qty);
      s.stockMoves.unshift({ id: uid('sm'), ts: nowTs(), productId: p.id, qty: -r.qty, reason: 'treatment', ref: b.ref, by: h.user.id });
      if (p.stock <= p.reorder) out.lowStock.push(p.name);
    }
  }
  if (status === 'no_show') {
    client.noShows = (client.noShows || 0) + 1;
    if (client.noShows >= s.settings.noShowsForPrepay && !client.tags.includes('No-show risk')) client.tags.push('No-show risk');
    if (b.depositPaid) b.depositOutcome = 'forfeited';
  }
  if (status === 'cancelled') {
    b.cancelReason = String(opts.reason || '').slice(0, 200);
    const hoursBefore = (new Date(`${b.date}T00:00:00`).getTime() + b.start * 60000 - nowTs()) / 3600000;
    b.depositOutcome = b.depositPaid ? (hoursBefore > s.settings.freeCancelHours ? (opts.refundChoice === 'refunded' ? 'refunded' : 'credit') : 'forfeited') : null;
    b.holdUntil = null;
    const w = s.waitlist.find((x) => x.status === 'waiting' && !x.slotOpen && x.date === b.date && byId(s.services, x.serviceId)?.skill === svc.skill);
    if (w) { w.slotOpen = b.start; out.waitlisted = byId(s.clients, w.clientId)?.name; out.waitlistedId = w.clientId; logMessage(s, byId(s.clients, w.clientId), 'whatsapp', `A ${svc.category.toLowerCase()} slot opened on ${b.date} at ${fmtTime(b.start)} — reply to book`); }
    if (!opts.system) logMessage(s, client, 'whatsapp', `Booking ${b.ref} cancelled${b.depositOutcome ? ` · deposit ${b.depositOutcome}` : ''}`);
  }
  h.audit(`booking.${status}`, `${b.ref} · ${client?.name}`, before, status + (opts.reason ? ` (${opts.reason})` : ''));
  return out;
}

/* ====================================================================
   Checkout — the bill is always priced from the catalog, never trusted from the browser
   ==================================================================== */
export function priceBill(s, a) {
  const lines = [];
  for (const it of a.items || []) {
    const qty = Math.max(1, Math.floor(Number(it.qty) || 1));
    if (it.kind === 'service' && it.bookingId) {
      const b = byId(s.bookings, it.bookingId);
      if (!b) return fail('Booking not found.');
      lines.push({ kind: 'service', refId: b.serviceId, bookingId: b.id, name: byId(s.services, b.serviceId).name, price: b.price, qty: 1, staffId: b.staffId });
    } else if (it.kind === 'service') {
      const sv = byId(s.services, it.refId);
      if (!sv) return fail('Unknown service.');
      lines.push({ kind: 'service', refId: sv.id, name: sv.name, price: sv.price, qty, staffId: it.staffId && byId(s.staff, it.staffId) ? it.staffId : null });
    } else if (it.kind === 'product') {
      const p = byId(s.products, it.refId);
      if (!p || p.type !== 'retail') return fail('Unknown product.');
      lines.push({ kind: 'product', refId: p.id, name: p.name, price: p.price, qty, staffId: it.staffId && byId(s.staff, it.staffId) ? it.staffId : null });
    } else if (it.kind === 'giftcard') {
      const v = Math.round(Number(it.price));
      if (!(v >= 5000 && v <= 1000000)) return fail('Gift card value must be between ₦5,000 and ₦1,000,000.');
      lines.push({ kind: 'giftcard', refId: 'giftcard', name: `Gift card ${naira(v)}`, price: v, qty: 1, recipient: String(it.recipient || '').slice(0, 80) });
    }
  }
  const subtotal = lines.reduce((x, l) => x + l.price * l.qty, 0);
  const promo = a.promo ? s.promotions.find((p) => p.active && p.code === String(a.promo).trim().toUpperCase() && p.ends >= isoDate(nowTs()) && (!p.limit || p.uses < p.limit)) : null;
  const discountPct = promo ? null : Math.max(0, Math.min(100, Number(a.discountPct) || 0));
  const discount = promo ? (promo.type === 'percent' ? Math.round((subtotal * promo.value) / 100) : Math.min(subtotal, promo.value)) : Math.round((subtotal * discountPct) / 100);
  const vat = s.settings.vatEnabled ? Math.round(((subtotal - discount) * s.settings.vatPct) / 100) : 0;
  const tip = Math.max(0, Math.round(Number(a.tip) || 0));
  const deposit = lines.filter((l) => l.bookingId).reduce((x, l) => x + (byId(s.bookings, l.bookingId)?.depositPaid || 0), 0);
  const total = subtotal - discount + vat + tip;
  return { lines, subtotal, promo, discountPct, discount, vat, tip, deposit, total };
}

export function checkout(s, h, a) {
  const bill = priceBill(s, a);
  if (bill.abort) return bill;
  if (!bill.lines.length) return fail('The bill is empty.');
  const paid = (a.payments || []).map((p) => ({ method: String(p.method), amount: Math.max(0, Math.round(Number(p.amount) || 0)), ref: p.ref ? String(p.ref) : undefined }));
  const VALID = ['cash', 'card', 'transfer', 'online', 'giftcard', 'package', 'membership', 'points'];
  if (paid.some((p) => !VALID.includes(p.method))) return fail('Unknown payment method.');
  const due = bill.total - bill.deposit;
  const sumPaid = paid.reduce((x, p) => x + p.amount, 0);
  if (sumPaid < due) return fail(`${naira(due - sumPaid)} still to pay.`);
  const change = sumPaid - due;
  if (change > 0) {
    const cash = [...paid].reverse().find((p) => p.method === 'cash');
    if (!cash || cash.amount < change) return fail('Overpayment is only allowed in cash (change given).');
    cash.amount -= change;
  }
  const client = a.clientId ? byId(s.clients, a.clientId) : null;
  if (a.clientId && !client) return fail('Client not found.');
  for (const l of bill.lines) {
    if (l.kind === 'product') {
      const p = byId(s.products, l.refId);
      if (p.stock < l.qty) return fail(`Only ${p.stock} × ${p.name} in stock.`);
    }
    if (l.bookingId) {
      const b = byId(s.bookings, l.bookingId);
      if (b.checkedOut) return fail(`${b.ref} is already paid.`);
      if (!['completed', 'in_treatment', 'checked_in'].includes(b.status)) return fail(`${b.ref} hasn’t been checked in.`);
    }
  }
  for (const p of paid) {
    if (p.method === 'giftcard') {
      const g = s.giftCards.find((x) => x.code === String(p.ref || '').toUpperCase());
      if (!g || g.status !== 'active') return fail('Gift card not found or not active.');
      if (g.expiresAt < isoDate(nowTs())) return fail('That gift card has expired.');
      if (g.balance < p.amount) return fail(`Gift card balance is only ${naira(g.balance)}.`);
    }
    if (p.method === 'points') {
      if (!client) return fail('Choose the client to redeem points.');
      if (client.loyaltyPoints < Math.ceil(p.amount / s.settings.pointValue)) return fail('Not enough loyalty points.');
    }
    if (p.method === 'package' || p.method === 'membership') {
      const cr = byId(s.credits, p.ref);
      if (!cr || cr.clientId !== client?.id || cr.status !== 'active' || cr.creditsLeft < 1) return fail('Choose a valid package or membership credit.');
    }
  }
  // All checks passed — apply.
  const rec = {
    id: uid('sa'), receipt: `RC-${Math.max(20500, ...s.sales.map((x) => Number(x.receipt.slice(3)) || 0)) + 1}`,
    date: h.now.today, ts: nowTs(), cashierId: h.user.id, channel: 'desk', refunded: 0, rebooked: false,
    clientId: client?.id ?? null, ownerId: activeOwner(s, client)?.id ?? null,
    sellerId: isSeller(byId(s.staff, a.sellerId)) ? a.sellerId : h.user.role === 'sales' ? h.user.id : activeOwner(s, client)?.id ?? null,
    items: bill.lines, subtotal: bill.subtotal, discount: bill.discount, discountPct: bill.discountPct, promo: bill.promo?.code ?? null,
    discountApprovedBy: h.approvedBy ?? null, vat: bill.vat, tip: bill.tip, tipStaffId: bill.lines.find((l) => l.staffId)?.staffId ?? null, total: bill.total,
    payments: [...(bill.deposit ? [{ method: 'online', amount: bill.deposit }] : []), ...paid.filter((p) => p.amount > 0)],
  };
  for (const l of bill.lines) {
    if (l.kind === 'product') {
      const p = byId(s.products, l.refId);
      p.stock -= l.qty;
      s.stockMoves.unshift({ id: uid('sm'), ts: nowTs(), productId: p.id, qty: -l.qty, reason: 'sale', ref: rec.receipt, by: h.user.id });
    }
    if (l.bookingId) {
      const b = byId(s.bookings, l.bookingId);
      b.checkedOut = true;
      if (b.status !== 'completed') { b.status = 'completed'; b.completedAt = nowTs(); }
    }
  }
  for (const p of paid) {
    if (p.method === 'giftcard') { const g = s.giftCards.find((x) => x.code === p.ref.toUpperCase()); g.balance -= p.amount; if (g.balance === 0) g.status = 'redeemed'; }
    if (p.method === 'points') {
      const used = Math.ceil(p.amount / s.settings.pointValue);
      client.loyaltyPoints -= used;
      pointsLog(s, client.id, -used, 'redeem', `Paid ${naira(p.amount)} with points`, rec.receipt, h.user.id);
    }
    if (p.method === 'package' || p.method === 'membership') byId(s.credits, p.ref).creditsLeft -= 1;
  }
  const giftCodes = [];
  bill.lines.filter((l) => l.kind === 'giftcard').forEach((l) => {
    let code;
    do code = `RJV-${randomCode(4)}-${randomCode(4)}`; while (s.giftCards.some((g) => g.code === code));
    s.giftCards.unshift({ id: uid('gc'), code, value: l.price, balance: l.price, buyer: client?.name ?? 'Walk-in', recipient: l.recipient || '—', issuedAt: h.now.today, expiresAt: addDays(h.now.today, s.settings.giftCardMonths * 30), channel: 'desk', status: 'active' });
    giftCodes.push(code);
  });
  if (bill.promo) bill.promo.uses += 1;
  if (client) {
    // Points on every naira in any branch, multiplied by the client's tier, plus any bonuses.
    const pts = pointsForSale(s, client, rec, h.now.today);
    const bonus = pts.bonuses.reduce((t, b) => t + b.pts, 0);
    client.loyaltyPoints += pts.earned + bonus;
    rec.loyalty = { earned: pts.earned, base: pts.base, tier: pts.tier, mult: pts.mult, bonuses: pts.bonuses };
    pointsLog(s, client.id, pts.earned, 'earn', `${rec.receipt}${pts.mult > 1 ? ` · ${TIERS[pts.tier].label} ×${pts.mult}` : ''}`, rec.receipt, h.user.id);
    for (const b of pts.bonuses) pointsLog(s, client.id, b.pts, b.kind, b.label, rec.receipt, h.user.id);
    if (pts.referrer) {
      const r = byId(s.clients, pts.referrer.id);
      r.loyaltyPoints += pts.referrer.pts;
      client.referralRewarded = true;
      rec.loyalty.referrer = { id: r.id, name: r.name, pts: pts.referrer.pts };
      pointsLog(s, r.id, pts.referrer.pts, 'referral', `Referral bonus · ${client.name}'s first visit`, rec.receipt, h.user.id);
    }
  }
  s.sales.push(rec);
  if (client) logMessage(s, client, 'whatsapp', `Receipt ${rec.receipt} · ${naira(rec.total)}`);
  if (rec.discountApprovedBy) h.audit('discount.approve', rec.receipt, '—', `${rec.discountPct}% by ${staffName(s, rec.discountApprovedBy)}`);
  h.audit('sale.create', rec.receipt, '—', naira(rec.total));
  return { sale: { ...rec, change, giftCodes } };
}

/* ====================================================================
   Inventory
   ==================================================================== */
export function adjustStock(s, h, productId, delta, reason) {
  const p = byId(s.products, productId);
  if (!p) return fail('Product not found.');
  const before = p.stock;
  p.stock = Math.max(0, p.stock + delta);
  s.stockMoves.unshift({ id: uid('sm'), ts: nowTs(), productId, qty: p.stock - before, reason, by: h.user.id });
  h.audit('stock.adjust', p.name, before, `${p.stock} (${reason})`);
  return {};
}

function draftPO(s, h, supplierId, items) {
  const n = Math.max(231, ...s.purchaseOrders.map((p) => Number(p.number.slice(3)) || 0)) + 1;
  const po = { id: uid('po'), number: `PO-${String(n).padStart(4, '0')}`, supplierId, status: 'draft', createdAt: nowTs(), expected: null, items };
  s.purchaseOrders.unshift(po);
  h.audit('po.create', po.number, '—', `${items.length} lines`);
  return po;
}

/* ====================================================================
   Follow-ups: queue today's thank-yous, reminders, birthday treats and win-backs.
   The server delivers the queue (server/messaging.js); this only decides what goes out.
   ==================================================================== */
export function queueFollowUps(s, h, today) {
  const plan = planFollowUps(s, today);
  let queued = 0;
  let skipped = 0;
  s.outbox ||= [];
  for (const f of plan) {
    const client = byId(s.clients, f.clientId);
    if (!client) continue;
    if (f.kind === 'r24') { const b = byId(s.bookings, f.bookingId); if (b) b.reminderSent = today; }
    else client.followups = { ...(client.followups || {}), [f.kind]: f.anchor };
    const chans = channelsFor(client);
    if (!chans.length) { skipped += 1; continue; }
    const msg = followUpMessage(s, f.kind, client, f.ctx);
    for (const ch of chans) {
      s.outbox.unshift({ id: uid('ob'), clientId: client.id, kind: f.kind, channel: ch.channel, to: ch.to, subject: msg.subject, text: msg.text, status: 'queued', date: today, createdAt: nowTs(), bookingId: f.bookingId ?? null, attempts: 0 });
      queued += 1;
    }
  }
  if (s.outbox.length > 5000) s.outbox.length = 5000;
  s.followupsRunFor = today;
  if (queued || skipped) h.audit('followups.run', `Follow-ups ${today}`, '—', `${queued} message${queued === 1 ? '' : 's'} queued${skipped ? ` · ${skipped} client${skipped === 1 ? '' : 's'} without SMS or email consent` : ''}`);
  return { queued, skipped, planned: plan.length };
}

/** Treatment records: managers, or clinical staff for clients booked with them. */
export function clinicalError(s, u, clientId) {
  if (isManager(u)) return null;
  if (u.role !== 'therapist' || !(u.skills || []).some((k) => CLINICAL_SKILLS.includes(k))) return 'Only the clinical team and managers keep treatment records.';
  if (clientId && !s.bookings.some((b) => b.clientId === clientId && b.staffId === u.id)) return 'You can only add records for clients booked with you.';
  return null;
}
const seatStatuses = ['active', 'paused', 'graduated'];
function intakeSeatsError(s, course, intakeId, studentId) {
  const it = (course.intakes || []).find((x) => x.id === intakeId);
  if (!it) return 'Choose an intake for this course.';
  const taken = (s.students || []).filter((x) => x.id !== studentId && x.intakeId === it.id && seatStatuses.includes(x.status)).length;
  return taken >= it.capacity ? `The ${it.start} intake is full (${it.capacity} seats).` : null;
}

/* ====================================================================
   Helpers for the registry
   ==================================================================== */
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
const sum0 = (list = []) => list.reduce((t, x) => t + (Number(x.amount) || 0), 0);
const roomEditor = (u) => ['owner', 'manager', 'attendant'].includes(u.role);
const ROOM_STATUS = ['available', 'in_use', 'needs_cleaning', 'out_of_order'];
const TEMPLATES = { early: [540, 1020], mid: [600, 1140], late: [750, 1260] };
const CYCLE = ['early', 'mid', 'late', 'off', 'leave'];
function setShift(s, staffId, date, patch) {
  let sh = s.shifts.find((x) => x.staffId === staffId && x.date === date);
  if (!sh) { const v = shiftRecord(s, staffId, date); sh = { id: uid('sh'), staffId, date, type: v.type, start: v.start ?? 600, end: v.end ?? 1140, tmpl: v.tmpl ?? 'mid' }; s.shifts.push(sh); }
  Object.assign(sh, patch);
  return sh;
}
export function lastVisit(s, clientId) {
  let last = null;
  for (const b of s.bookings) if (b.clientId === clientId && b.status === 'completed' && (!last || b.date > last)) last = b.date;
  return last;
}
export const SEGMENTS = {
  all: ['All opted-in clients', () => true],
  vip: ['VIP clients', (c) => c.tags.includes('VIP')],
  lapsed: ['Lapsed (no visit in 60+ days)', (c, last, today) => !last || diffDays(today, last) > 60],
  members: ['Members', (c) => c.tags.includes('Member')],
  bday: ['Birthday this month', (c, last, today) => c.birthday?.slice(0, 2) === today.slice(5, 7)],
};
export function campaignAudience(s, segment, channel, today) {
  const key = channel === 'WhatsApp' ? 'whatsapp' : channel === 'SMS' ? 'sms' : 'email';
  const seg = SEGMENTS[segment];
  if (!seg) return [];
  return s.clients.filter((c) => c.marketing?.[key] && seg[1](c, lastVisit(s, c.id), today));
}


/* ---- Tasks ---- */
const TASK_LOG_MAX = 120;
function taskLog(t, h, kind, text = '') {
  t.activity ||= [];
  t.activity.push({ id: uid('ta'), ts: nowTs(), by: h.user.id, kind, text });
  if (t.activity.length > TASK_LOG_MAX) t.activity.splice(0, t.activity.length - TASK_LOG_MAX);
}
/** Who a user may give work to: managers anyone active (the manager not the owner), others only themselves. */
function assignableError(s, user, staffId) {
  const st = byId(s.staff, staffId);
  if (!st || st.active === false) return 'Choose someone on the team.';
  if (!managesTasks(user.role)) return staffId === user.id ? null : 'You can only add tasks for yourself.';
  if (user.role !== 'owner' && st.role === 'owner') return 'Only the owner can give tasks to the owner.';
  return null;
}
function cleanChecklist(list, old = []) {
  if (!Array.isArray(list)) return old;
  const out = [];
  for (const x of list.slice(0, 30)) {
    const label = str(typeof x === 'string' ? x : x?.label, 120);
    if (!label) continue;
    const prev = x && typeof x === 'object' && x.id ? old.find((o) => o.id === x.id) : null;
    out.push({ id: prev?.id ?? uid('ck'), label, done: prev ? prev.done : false, doneBy: prev?.doneBy ?? null });
  }
  return out;
}
/** The task, if this user may see it. Hidden tasks look the same as missing ones. */
const taskFor = (s, user, id) => { const t = byId(s.tasks || [], id); return t && canSeeTask(t, user) ? t : null; };
const isAssignee = (t, user) => t.assignee === user.id;
function finishTask(s, h, t) {
  t.status = 'done';
  t.completedAt = nowTs();
  t.completedOn = h.now.today;
  t.extension = t.extension?.status === 'pending' ? { ...t.extension, status: 'dropped' } : t.extension;
  if (t.repeat && t.repeat !== 'none') {
    const due = nextDue(t.due, t.repeat, h.now.today);
    const next = {
      ...structuredClone(t), id: uid('tk'), status: 'todo', due, createdAt: nowTs(), completedAt: null, completedOn: null, startedAt: null,
      reviewedBy: null, extension: null, activity: [], previousId: t.id,
      checklist: (t.checklist || []).map((c) => ({ ...c, id: uid('ck'), done: false, doneBy: null })),
    };
    taskLog(next, h, 'repeat', `Repeats ${REPEAT[t.repeat].toLowerCase()}`);
    s.tasks.unshift(next);
    return next;
  }
  return null;
}

/* ====================================================================
   The registry
   ==================================================================== */
export const ACTIONS = {
  ...ESB_ACTIONS, // sales & ownership, commissions, procedures, ERM (actionsEsb.js)
  /* ---- Bookings ---- */
  'booking.create': { cap: 'bookings', run: (s, h, a) => createBooking(s, h, a) },
  'booking.createGroup': {
    cap: 'bookings',
    run: (s, h, a) => {
      if (!Array.isArray(a.bookings) || a.bookings.length < 2 || a.bookings.length > 8) return fail('A group booking needs 2–8 guests.');
      const groupId = uid('grp');
      const made = [];
      for (const p of a.bookings) {
        const r = createBooking(s, h, { ...p, groupId });
        if (r.abort) return r;
        made.push(r.booking);
      }
      return { booking: made[0], bookings: made };
    },
  },
  'booking.reschedule': { cap: 'bookings', run: (s, h, a) => rescheduleBooking(s, h, a.id, a.patch || {}) },
  'booking.status': {
    cap: null,
    check: (s, u, a) => {
      if (can(u.role, 'bookings')) return null;
      const b = byId(s.bookings, a.id);
      if (u.role === 'therapist' && b?.staffId === u.id && ['in_treatment', 'completed'].includes(a.status)) return null;
      return 'You can’t change this booking.';
    },
    run: (s, h, a) => setBookingStatus(s, h, a.id, a.status, { reason: a.reason, refundChoice: a.refundChoice, notes: a.notes, recommended: a.recommended }),
  },
  'booking.checkIn': {
    cap: 'bookings',
    run: (s, h, a) => {
      const b = byId(s.bookings, a.id);
      if (!b) return fail('Booking not found.');
      const locker = Number(a.lockerNo) || null;
      if (locker && s.bookings.some((x) => x.id !== b.id && x.date === b.date && x.lockerNo === locker && ['checked_in', 'in_treatment'].includes(x.status))) return fail(`Locker ${locker} is already in use.`);
      const r = setBookingStatus(s, h, a.id, 'checked_in');
      if (r.abort) return r;
      b.lockerNo = locker;
      b.robe = str(a.robe, 4);
      const c = byId(s.clients, b.clientId);
      if (a.intakeSigned && (!c.intake || c.intake.expiresAt < h.now.today)) c.intake = { signedAt: h.now.today, expiresAt: addDays(h.now.today, 365) };
      return {};
    },
  },
  'booking.markRebooked': { cap: 'payments', run: (s, h, a) => { const x = byId(s.sales, a.saleId); if (x) x.rebooked = true; return {}; } },
  'block.create': {
    cap: 'bookings',
    run: (s, h, a) => {
      if (!isDate(a.date) || !(Number(a.end) > Number(a.start)) || !str(a.label)) return fail('Give the block a date, a time range and a label.');
      if (!a.staffId && !a.roomId) return fail('Choose a therapist or a room.');
      const bl = { id: uid('bl'), date: a.date, start: Number(a.start), end: Number(a.end), staffId: a.staffId || undefined, roomId: a.roomId || undefined, label: str(a.label, 60) };
      s.blocks.push(bl);
      h.audit('block.create', bl.label, '—', `${bl.date} ${fmtTime(bl.start)}–${fmtTime(bl.end)}`);
      return { block: bl };
    },
  },
  'block.delete': { cap: 'bookings', run: (s, h, a) => { const i = s.blocks.findIndex((b) => b.id === a.id); if (i < 0) return fail('Block not found.'); h.audit('block.delete', s.blocks[i].label); s.blocks.splice(i, 1); return {}; } },
  'waitlist.add': {
    cap: 'bookings',
    run: (s, h, a) => {
      if (!byId(s.clients, a.clientId) || !byId(s.services, a.serviceId) || !isDate(a.date)) return fail('Choose a client, service and date.');
      s.waitlist.push({ id: uid('wt'), clientId: a.clientId, serviceId: a.serviceId, date: a.date, window: str(a.window || 'Any time', 40), createdAt: nowTs(), status: 'waiting' });
      return {};
    },
  },
  /* A WhatsApp chat was opened with this message typed. Kept on the client's history. */
  'message.log': {
    cap: 'clients',
    // advisors record messages to their own clients only
    check: (s, u, a) => (access(u.role, 'clients') === 'full' || (u.role === 'sales' && byId(s.clients, a.clientId)?.ownerId === u.id) ? null : 'You can only message clients in your own book.'),
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      const text = str(a.text, 1000);
      if (!c || !text) return fail('Nothing to record.');
      logMessage(s, c, 'whatsapp', text, { opened: true, by: h.user.id, bookingId: byId(s.bookings, a.bookingId)?.id ?? null, campaignId: byId(s.campaigns || [], a.campaignId)?.id ?? null });
      return {};
    },
  },
  'waitlist.set': {
    cap: 'bookings',
    run: (s, h, a) => {
      const w = byId(s.waitlist, a.id);
      if (!w || !['waiting', 'notified', 'booked', 'removed'].includes(a.status)) return fail('Not found.');
      w.status = a.status;
      return {};
    },
  },

  /* ---- Front desk ---- */
  'sale.checkout': {
    cap: 'payments',
    approval: (s, u, a) => {
      if (isManager(u)) return null;
      const pct = Number(a.discountPct) || 0;
      return !a.promo && pct > s.settings.frontDeskDiscountLimit ? `Discount of ${pct}% is above the ${s.settings.frontDeskDiscountLimit}% limit` : null;
    },
    run: (s, h, a) => checkout(s, h, a),
  },
  'sale.refund': {
    cap: 'payments',
    approval: (s, u, a) => (!isManager(u) && Number(a.amount) > s.settings.refundWithoutManager ? `Refund above ${naira(s.settings.refundWithoutManager)}` : null),
    run: (s, h, a) => {
      const sale = byId(s.sales, a.id);
      if (!sale) return fail('Sale not found.');
      const amount = Math.round(Number(a.amount) || 0);
      const max = sale.total - (sale.refunded || 0);
      if (!(amount > 0) || amount > max) return fail(`Refund must be between ₦1 and ${naira(max)}.`);
      sale.refunded = (sale.refunded || 0) + amount;
      sale.refundReason = str(a.reason, 80);
      (sale.refunds ||= []).push({ amount, date: h.now.today, by: h.user.id }); // commission is clawed back in this month
      const client = byId(s.clients, sale.clientId);
      if (client) {
        const earned = sale.loyalty?.earned ?? Math.floor(((sale.total - (sale.tip || 0)) / 1000) * s.settings.pointsPerThousand);
        const back = Math.min(client.loyaltyPoints, Math.floor((earned * amount) / Math.max(1, sale.total - (sale.tip || 0))));
        if (back > 0) { client.loyaltyPoints -= back; pointsLog(s, client.id, -back, 'refund', `Refund on ${sale.receipt}`, sale.receipt, h.user.id); }
      }
      h.audit('sale.refund', sale.receipt, naira(sale.total), `Refunded ${naira(amount)} · ${sale.refundReason}${h.approvedBy ? ` · approved by ${staffName(s, h.approvedBy)}` : ''}`);
      return {};
    },
  },
  'cashup.submit': {
    cap: 'payments',
    approval: (s, u) => (isManager(u) ? null : 'Cash-up needs manager sign-off'),
    run: (s, h, a) => {
      if (s.cashups.some((c) => c.date === h.now.today)) return fail('Today’s cash-up is already signed off.');
      const cash = s.sales.filter((x) => x.date === h.now.today).reduce((t, x) => t + x.payments.filter((p) => p.method === 'cash').reduce((y, p) => y + p.amount, 0), 0);
      const float = 50000;
      const expectedCash = float + cash;
      const counted = Math.round(Number(a.countedCash));
      if (!(counted >= 0)) return fail('Enter the counted cash.');
      const variance = counted - expectedCash;
      if (variance !== 0 && !str(a.reason)) return fail('Give a reason for the variance.');
      s.cashups.unshift({ id: uid('cu'), date: h.now.today, float, expectedCash, countedCash: counted, cardCounted: a.cardCounted === '' || a.cardCounted == null ? null : Number(a.cardCounted), variance, reason: str(a.reason), by: h.user.id, approvedBy: h.approvedBy ?? h.user.id, ts: nowTs() });
      h.audit('cashup.signoff', `Cash-up ${h.now.today}`, naira(expectedCash), `${naira(counted)} · variance ${naira(variance)}`);
      return {};
    },
  },

  /* ---- Clients ---- */
  'client.save': {
    cap: 'clients', // advisors (own) add clients and edit their own book; the check is in run
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      const digits = String(f.phone || '').replace(/\D/g, '');
      if (!name) return fail('Enter the client’s name.');
      if (digits.length < 10) return fail('Enter a valid WhatsApp number.');
      const email = str(f.email, 120).toLowerCase();
      if (email && !/^\S+@\S+\.\S+$/.test(email)) return fail('Enter a valid email address.');
      const dupe = s.clients.find((c) => c.id !== a.id && (c.phone.replace(/\D/g, '').endsWith(digits.slice(-10)) || (email && c.email === email)));
      if (dupe) return fail(`${dupe.name} already has this phone number or email${dupe.ownerId ? ` (client of ${staffName(s, dupe.ownerId)})` : ''}.`);
      let c = a.id ? byId(s.clients, a.id) : null;
      if (a.id && !c) return fail('Client not found.');
      if (access(h.user.role, 'clients') === 'own' && (h.user.role !== 'sales' || (c && c.ownerId !== h.user.id))) return fail('You can only edit clients in your own book.');
      if (!c) { c = { id: uid('cl'), createdAt: h.now.today, source: str(f.source || 'Front desk', 30), tags: [], loyaltyPoints: 0, noShows: 0, intake: null, preferences: {}, marketing: {}, conditions: [], allergies: [], notes: '' }; s.clients.push(c); giveAdvisor(s, h, c, h.user.role === 'sales' ? h.user.id : can(h.user.role, 'ownership') ? f.ownerId : null, h.user.role === 'sales' ? 'Registered the client' : 'Chosen when the client was added'); }
      const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => str(x, 60)).filter(Boolean);
      Object.assign(c, { name, phone: str(f.phone, 30), email, gender: str(f.gender, 10), birthday: /^\d{2}-\d{2}$/.test(f.birthday || '') ? f.birthday : '', notes: str(f.notes, 500) });
      const health = can(h.user.role, 'health'); // someone who can’t see health details can’t blank them either
      if (health && f.allergies !== undefined) c.allergies = list(f.allergies);
      if (health && f.conditions !== undefined) c.conditions = list(f.conditions).map((x) => x.toLowerCase());
      if (f.preferences) c.preferences = { ...c.preferences, ...f.preferences, therapistId: f.preferences.therapistId && byId(s.staff, f.preferences.therapistId) ? f.preferences.therapistId : null };
      if (f.marketing) c.marketing = { whatsapp: !!f.marketing.whatsapp, sms: !!f.marketing.sms, email: !!f.marketing.email };
      if (f.vip !== undefined) { c.tags = c.tags.filter((t) => t !== 'VIP'); if (f.vip) c.tags.unshift('VIP'); }
      if (f.referredBy !== undefined && !c.referralRewarded) {
        const ref = f.referredBy ? byId(s.clients, f.referredBy) : null;
        if (f.referredBy && (!ref || ref.id === c.id)) return fail('Choose who referred this client.');
        if (ref?.referredBy === c.id) return fail(`${ref.name} was referred by this client.`);
        c.referredBy = ref?.id ?? null;
      }
      h.audit(a.id ? 'client.update' : 'client.create', c.name);
      return { client: c };
    },
  },

  /* ---- Inbox ---- */
  'convo.read': { cap: 'inbox', run: (s, h, a) => { const c = byId(s.conversations, a.id); if (c) c.unread = 0; return {}; } },
  'convo.reply': {
    cap: 'inbox',
    run: (s, h, a) => {
      const c = byId(s.conversations, a.id);
      const text = str(a.text, 2000);
      if (!c || !text) return fail('Type a message.');
      c.messages.push({ dir: 'out', text, ts: nowTs(), by: h.user.id });
      if (!c.assignee) c.assignee = h.user.id;
      if (c.status === 'resolved') c.status = 'open';
      return {};
    },
  },
  'convo.assign': { cap: 'inbox', run: (s, h, a) => { const c = byId(s.conversations, a.id); if (!c) return fail('Not found.'); c.assignee = a.staffId && byId(s.staff, a.staffId) ? a.staffId : null; return {}; } },
  'convo.status': { cap: 'inbox', run: (s, h, a) => { const c = byId(s.conversations, a.id); if (!c || !['open', 'resolved'].includes(a.status)) return fail('Not found.'); c.status = a.status; return {}; } },

  /* ---- Orders ---- */
  'order.advance': {
    cap: 'orders', edit: true,
    run: (s, h, a) => {
      const FLOW = ['placed', 'paid', 'packed', 'dispatched', 'delivered'];
      const o = byId(s.orders, a.id);
      if (!o) return fail('Order not found.');
      const next = FLOW[FLOW.indexOf(o.status) + 1];
      if (!next) return fail('Order is already complete.');
      const before = o.status;
      o.status = next;
      if (next === 'dispatched' && o.delivery === 'delivery') o.courier = str(a.courier || 'GIG Logistics', 40);
      logMessage(s, byId(s.clients, o.clientId), 'whatsapp', `Order #${o.number}: ${o.delivery === 'pickup' && next === 'dispatched' ? 'ready for pickup' : next}`);
      h.audit('order.status', `#${o.number}`, before, next === 'paid' ? 'paid (marked manually)' : next);
      return {};
    },
  },

  /* ---- Staff ---- */
  'leave.request': {
    cap: null,
    run: (s, h, a) => {
      if (!isDate(a.from) || !isDate(a.to) || a.to < a.from) return fail('Choose valid dates.');
      if (!str(a.reason)) return fail('Give a reason.');
      s.leaveRequests.unshift({ id: uid('lv'), staffId: h.user.id, from: a.from, to: a.to, reason: str(a.reason), status: 'pending', createdAt: nowTs() });
      return {};
    },
  },
  'swap.request': {
    cap: null,
    run: (s, h, a) => {
      if (!isDate(a.date) || !byId(s.staff, a.toStaff) || a.toStaff === h.user.id) return fail('Choose a colleague and a date.');
      s.swaps.unshift({ id: uid('sw'), fromStaff: h.user.id, toStaff: a.toStaff, date: a.date, reason: str(a.reason), status: 'pending', createdAt: nowTs() });
      return {};
    },
  },
  'leave.decide': {
    cap: 'approve',
    run: (s, h, a) => {
      const l = byId(s.leaveRequests, a.id);
      if (!l || l.status !== 'pending' || !['approved', 'rejected'].includes(a.status)) return fail('Request not found.');
      l.status = a.status;
      if (a.status === 'approved') for (let d = l.from; d <= l.to; d = addDays(d, 1)) setShift(s, l.staffId, d, { type: 'leave' });
      h.audit(`leave.${a.status}`, staffName(s, l.staffId), `${l.from} – ${l.to}`, a.status);
      const affected = s.bookings.filter((b) => b.staffId === l.staffId && b.date >= l.from && b.date <= l.to && ['booked', 'confirmed', 'pending'].includes(b.status)).length;
      return { affected: a.status === 'approved' ? affected : 0 };
    },
  },
  'swap.decide': {
    cap: 'approve',
    run: (s, h, a) => {
      const w = byId(s.swaps, a.id);
      if (!w || w.status !== 'pending' || !['approved', 'rejected'].includes(a.status)) return fail('Request not found.');
      w.status = a.status;
      if (a.status === 'approved') {
        const pick = (r) => ({ type: r.type, start: r.start ?? 600, end: r.end ?? 1140, tmpl: r.tmpl ?? 'mid' });
        const px = pick(shiftRecord(s, w.fromStaff, w.date));
        const py = pick(shiftRecord(s, w.toStaff, w.date));
        setShift(s, w.fromStaff, w.date, py);
        setShift(s, w.toStaff, w.date, px);
      }
      h.audit(`swap.${a.status}`, `${staffName(s, w.fromStaff)} ↔ ${staffName(s, w.toStaff)}`, w.date, a.status);
      return {};
    },
  },
  'roster.cycle': {
    cap: 'rosters', check: (s, u) => (access(u.role, 'rosters') === 'full' ? null : 'Only managers edit the roster.'),
    run: (s, h, a) => {
      if (!byId(s.staff, a.staffId) || !isDate(a.date)) return fail('Not found.');
      const cur = shiftRecord(s, a.staffId, a.date);
      const curKey = cur.type === 'work' ? cur.tmpl ?? 'mid' : cur.type;
      const nxt = CYCLE[(CYCLE.indexOf(curKey) + 1) % CYCLE.length];
      setShift(s, a.staffId, a.date, TEMPLATES[nxt] ? { type: 'work', tmpl: nxt, start: TEMPLATES[nxt][0], end: TEMPLATES[nxt][1] } : { type: nxt });
      h.audit('roster.change', `${staffName(s, a.staffId)} ${a.date}`, curKey, nxt);
      const clash = nxt === 'off' || nxt === 'leave' ? s.bookings.filter((b) => b.staffId === a.staffId && b.date === a.date && ['booked', 'confirmed', 'pending'].includes(b.status)).length : 0;
      return { clash };
    },
  },
  'roster.copyWeek': {
    cap: 'rosters', check: (s, u) => (access(u.role, 'rosters') === 'full' ? null : 'Only managers edit the roster.'),
    run: (s, h, a) => {
      if (!isDate(a.monday)) return fail('Choose a week.');
      for (const st of s.staff.filter((x) => x.role !== 'owner' && x.active)) for (let i = 0; i < 7; i++) {
        const date = addDays(a.monday, i);
        const prev = shiftRecord(s, st.id, addDays(date, -7));
        setShift(s, st.id, date, { type: prev.type, start: prev.start ?? 600, end: prev.end ?? 1140, tmpl: prev.tmpl ?? 'mid' });
      }
      h.audit('roster.copy', `Week of ${a.monday}`, '—', 'Copied from previous week');
      return {};
    },
  },
  'staff.save': {
    cap: 'settings',
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      const email = str(f.email, 120).toLowerCase();
      if (!name || !/^\S+@\S+\.\S+$/.test(email)) return fail('Enter a name and a valid email.');
      if (!Object.hasOwn(ROLES, f.role)) return fail('Choose a role.');
      if (s.staff.some((x) => x.id !== a.id && x.email.toLowerCase() === email)) return fail('Another user already has this email.');
      let st = a.id ? byId(s.staff, a.id) : null;
      if (a.id && !st) return fail('User not found.');
      if (st && st.id === h.user.id && (f.role !== 'owner' || f.active === false)) return fail('You can’t remove your own owner access.');
      if (f.password && String(f.password).length < 8) return fail('Passwords need at least 8 characters.');
      if (f.pin && !/^\d{4}$/.test(String(f.pin))) return fail('The PIN must be 4 digits.');
      if (!st) {
        if (!f.password) return fail('Set a password of at least 8 characters.');
        st = { id: uid('st'), joined: h.now.today, certifications: [], commissionPlan: null, pattern: { tmpl: 'mid', start: 600, end: 1140, off: [0] } };
        s.staff.push(st);
      }
      const sold = isSeller(st);
      Object.assign(st, {
        name, email, role: f.role, title: str(f.title, 60) || f.role, phone: str(f.phone, 30), active: f.active !== false,
        skills: f.role === 'therapist' ? (Array.isArray(f.skills) ? f.skills : []).filter((k) => ['massage', 'prenatal', 'facial', 'body', 'nails', 'waxing', 'mens', 'iv', 'derma', 'dental'].includes(k)) : [],
        level: f.role === 'therapist' ? (f.level === 'Senior' ? 'Senior' : 'Junior') : undefined,
      });
      if (f.role === 'therapist' && !st.commissionPlan) st.commissionPlan = 'standard';
      st.hr ||= hrRecord(s, st, h.now.today);
      const released = sold && !isSeller(st) ? releaseBook(s, h, st) : 0;
      if (f.password) { st.passwordHash = h.hashSecret(String(f.password)); if (st.id !== h.user.id) h.revokeSessions?.(st.id); }
      if (f.pin) st.pinHash = h.hashSecret(String(f.pin));
      if (!st.active) h.revokeSessions?.(st.id);
      h.audit(a.id ? 'user.update' : 'user.create', `${name} (${f.role})`, '—', `${st.active ? 'active' : 'disabled'}${f.password ? ' · password set' : ''}${f.pin ? ' · PIN set' : ''}`);
      return { staffId: st.id, released };
    },
  },

  /* ---- Access requests (from the sign-in page) ---- */
  'access.approve': {
    cap: 'settings',
    run: (s, h, a) => {
      const r = byId(s.accessRequests || [], a.id);
      if (!r || r.status !== 'pending') return fail('This request was already handled.');
      if (r.kind === 'signup') {
        const role = a.role ?? r.role;
        if (!REQUEST_ROLES.includes(role)) return fail('Choose a role. Owner access can only be given from Users.');
        if (s.staff.some((x) => x.email.toLowerCase() === r.email)) return fail('Someone already signs in with this email.');
        if (!r.passwordHash) return fail('This request has no password. Ask them to request access again.');
        s.staff.push({
          id: uid('st'), name: r.name, email: r.email, phone: r.phone || '', role, title: str(a.title, 60) || role, active: true,
          joined: h.now.today, certifications: [], skills: [], commissionPlan: role === 'therapist' ? 'standard' : null,
          level: role === 'therapist' ? 'Junior' : undefined, pattern: { tmpl: 'mid', start: 600, end: 1140, off: [0] },
          passwordHash: r.passwordHash,
        });
        const st = s.staff[s.staff.length - 1];
        st.hr = hrRecord(s, st, h.now.today);
        h.audit('access.approve', `${r.name} (${role})`, r.role, role);
      } else {
        const st = byId(s.staff, r.staffId);
        if (!st) return fail('That user no longer exists.');
        if (String(a.password ?? '').length < 8) return fail('Set a temporary password of at least 8 characters.');
        st.passwordHash = h.hashSecret(String(a.password));
        h.revokeSessions?.(st.id);
        h.audit('access.reset', st.name, '—', 'Temporary password set');
      }
      delete r.passwordHash;
      Object.assign(r, { status: 'approved', decidedBy: h.user.id, decidedAt: nowTs(), grantedRole: r.kind === 'signup' ? (a.role ?? r.role) : undefined });
      return {};
    },
  },
  'access.decline': {
    cap: 'settings',
    run: (s, h, a) => {
      const r = byId(s.accessRequests || [], a.id);
      if (!r || r.status !== 'pending') return fail('This request was already handled.');
      delete r.passwordHash;
      Object.assign(r, { status: 'declined', decidedBy: h.user.id, decidedAt: nowTs() });
      h.audit(r.kind === 'signup' ? 'access.decline' : 'access.reset-dismiss', r.name, '—', 'Declined');
      return {};
    },
  },

  /* ---- Catalog ---- */
  'service.save': {
    cap: 'prices', check: (s, u) => (access(u.role, 'prices') === 'full' ? null : 'Only the owner edits services.'),
    run: (s, h, a) => {
      const f = a.fields || {};
      const price = Math.round(Number(f.price));
      const duration = Math.round(Number(f.duration));
      const buffer = Math.round(Number(f.buffer));
      if (!(price > 0) || !(duration >= 15 && duration <= 480) || !(buffer >= 0 && buffer <= 60)) return fail('Check the price, duration (15–480 min) and buffer (0–60 min).');
      let sv = a.id ? byId(s.services, a.id) : null;
      if (!sv) {
        const name = str(f.name, 80);
        if (!name || !str(f.category) || !f.skill || !Array.isArray(f.roomTypes) || !f.roomTypes.length) return fail('Name, category, skill and at least one room type are required.');
        sv = { id: uid('sv'), branchId: byId(s.branches || [], f.branchId) ? f.branchId : 'br_spa', name, category: str(f.category, 40), skill: f.skill, roomTypes: f.roomTypes, recipe: [], contraindications: [], online: true, deposit: 'none', description: '' };
        s.services.push(sv);
        h.audit('service.create', name, '—', naira(price));
      } else if (sv.price !== price) h.audit('price.change', `${sv.name} ${sv.duration}`, naira(sv.price), naira(price));
      Object.assign(sv, { price, duration, buffer, online: f.online !== false, deposit: f.deposit === 'online' ? 'online' : 'none', description: str(f.description, 1000) });
      if (f.contraindications !== undefined) sv.contraindications = String(f.contraindications).split(',').map((x) => str(x, 40).toLowerCase()).filter(Boolean);
      if (Array.isArray(f.equipment)) sv.equipment = [...new Set(f.equipment)].filter((id) => byId(s.equipment || [], id));
      return { serviceId: sv.id };
    },
  },
  'service.online': {
    cap: 'prices', check: (s, u) => (access(u.role, 'prices') === 'full' ? null : 'Only the owner changes what is bookable online.'),
    run: (s, h, a) => {
      const sv = byId(s.services, a.id);
      if (!sv) return fail('Service not found.');
      const before = sv.online;
      sv.online = !!a.online;
      h.audit('service.online', `${sv.name} ${sv.duration}`, before ? 'live' : 'hidden', sv.online ? 'live' : 'hidden');
      return {};
    },
  },
  'price.propose': {
    cap: 'prices',
    run: (s, h, a) => {
      const sv = byId(s.services, a.serviceId);
      const to = Math.round(Number(a.to));
      if (!sv || !(to > 0)) return fail('Enter a valid price.');
      (s.proposals ||= []).unshift({ id: uid('pp'), serviceId: sv.id, from: sv.price, to, by: h.user.id, status: 'pending', ts: nowTs() });
      h.audit('price.propose', `${sv.name} ${sv.duration}`, naira(sv.price), naira(to));
      return {};
    },
  },
  'price.decide': {
    cap: 'prices', check: (s, u) => (access(u.role, 'prices') === 'full' ? null : 'Only the owner approves prices.'),
    run: (s, h, a) => {
      const p = byId(s.proposals || [], a.id);
      if (!p || p.status !== 'pending') return fail('Proposal not found.');
      p.status = a.status === 'approved' ? 'approved' : 'rejected';
      if (p.status === 'approved') { const sv = byId(s.services, p.serviceId); h.audit('price.change', `${sv.name} ${sv.duration}`, naira(sv.price), naira(p.to)); sv.price = p.to; }
      return {};
    },
  },

  /* ---- Memberships ---- */
  'credit.retry': {
    cap: 'memberships', edit: true,
    run: (s, h, a) => {
      const c = byId(s.credits, a.id);
      if (!c || c.status !== 'payment_failed') return fail('Nothing to retry.');
      // Production: call the Paystack subscription API; the result arrives by webhook.
      c.status = 'active'; c.creditsLeft += 1; c.renewsAt = addDays(h.now.today, 30);
      h.audit('membership.charge', byId(s.clients, c.clientId)?.name, 'payment_failed', 'active');
      return {};
    },
  },
  'credit.pause': { cap: 'memberships', edit: true, run: (s, h, a) => { const c = byId(s.credits, a.id); if (!c || c.status !== 'active' || c.kind !== 'membership') return fail('Only active memberships can be paused.'); c.status = 'paused'; c.pausedAt = h.now.today; h.audit('membership.pause', byId(s.clients, c.clientId)?.name); return {}; } },
  'credit.resume': { cap: 'memberships', edit: true, run: (s, h, a) => { const c = byId(s.credits, a.id); if (!c || c.status !== 'paused') return fail('Not paused.'); c.status = 'active'; h.audit('membership.resume', byId(s.clients, c.clientId)?.name); return {}; } },

  /* ---- Rooms ---- */
  'room.status': {
    cap: 'rooms', check: (s, u) => (roomEditor(u) ? null : 'Only attendants and managers change room status.'),
    run: (s, h, a) => { const r = byId(s.rooms, a.id); if (!r || !ROOM_STATUS.includes(a.status)) return fail('Not found.'); h.audit('room.status', r.name, r.status, a.status); r.status = a.status; return {}; },
  },
  'room.turnover': {
    cap: 'rooms', check: (s, u) => (roomEditor(u) ? null : 'Only attendants and managers sign turnovers.'),
    run: (s, h, a) => { const r = byId(s.rooms, a.id); if (!r) return fail('Not found.'); r.status = 'available'; s.checklists.unshift({ id: uid('ck'), type: 'Turnover', roomId: r.id, items: (a.items || []).map((x) => str(x, 80)), by: h.user.id, ts: nowTs() }); return {}; },
  },
  'wet.log': {
    cap: 'rooms', check: (s, u) => (roomEditor(u) ? null : 'Only attendants and managers log readings.'),
    run: (s, h, a) => {
      if (!['Jacuzzi', 'Sauna', 'Steam room'].includes(a.area)) return fail('Unknown area.');
      const rec = { id: uid('wl'), area: a.area, ts: nowTs(), by: h.user.id };
      for (const k of ['chlorine', 'ph', 'temp']) if (a[k] !== undefined && a[k] !== '') { const v = Number(a[k]); if (!isFinite(v)) return fail(`Invalid ${k}.`); rec[k] = v; }
      s.wetLogs.push(rec);
      return {};
    },
  },
  'ticket.create': {
    cap: null,
    run: (s, h, a) => {
      if (!byId(s.rooms, a.target) || !str(a.title)) return fail('Choose the room and describe the problem.');
      s.tickets.unshift({ id: uid('tk'), target: a.target, title: str(a.title, 120), priority: ['low', 'medium', 'high'].includes(a.priority) ? a.priority : 'medium', status: 'open', assignee: null, createdAt: nowTs(), notes: '', by: h.user.id });
      return {};
    },
  },
  'ticket.take': { cap: 'rooms', check: (s, u) => (roomEditor(u) ? null : 'Not allowed.'), run: (s, h, a) => { const t = byId(s.tickets, a.id); if (!t) return fail('Not found.'); t.assignee = h.user.id; return {}; } },
  'ticket.advance': {
    cap: 'rooms', check: (s, u) => (roomEditor(u) ? null : 'Not allowed.'),
    run: (s, h, a) => { const t = byId(s.tickets, a.id); const NX = { open: 'in_progress', in_progress: 'fixed' }; if (!t || !NX[t.status]) return fail('Not found.'); h.audit('ticket.status', t.title, t.status, NX[t.status]); t.status = NX[t.status]; return {}; },
  },
  'checklist.sign': {
    cap: 'rooms', check: (s, u) => (roomEditor(u) || u.role === 'frontdesk' ? null : 'Not allowed.'),
    run: (s, h, a) => {
      if (!['Opening', 'Closing'].includes(a.type)) return fail('Unknown checklist.');
      if (s.checklists.some((c) => c.type === a.type && isoDate(c.ts) === h.now.today)) return fail(`${a.type} checklist already signed today.`);
      s.checklists.unshift({ id: uid('ck'), type: a.type, items: (a.items || []).map((x) => str(x, 80)), by: h.user.id, ts: nowTs() });
      return {};
    },
  },

  /* ---- Inventory ---- */
  'stock.adjust': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => { const d = Math.round(Number(a.delta)); if (!d) return fail('Enter a change.'); if (!str(a.reason)) return fail('Give a reason.'); return adjustStock(s, h, a.productId, d, str(a.reason, 60)); },
  },
  'stock.count': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => {
      let n = 0;
      for (const [id, v] of Object.entries(a.counts || {})) {
        const p = byId(s.products, id); const q = Math.round(Number(v));
        if (!p || !(q >= 0) || v === '' || v == null) continue;
        if (q !== p.stock) adjustStock(s, h, id, q - p.stock, 'Stock count correction');
        n += 1;
      }
      if (!n) return fail('Enter at least one count.');
      return { counted: n };
    },
  },
  'product.save': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      if (!name || !['retail', 'backbar', 'consumable'].includes(f.type)) return fail('Enter a name and type.');
      if (!byId(s.suppliers, f.supplierId)) return fail('Choose a supplier.');
      const num = (v) => Math.max(0, Number(v) || 0);
      let p = a.id ? byId(s.products, a.id) : null;
      if (!p) { p = { id: uid('pr'), stock: 0 }; s.products.push(p); h.audit('product.create', name); }
      else if (p.price !== num(f.price)) h.audit('product.price', name, naira(p.price), naira(num(f.price)));
      p.branchId = byId(s.branches || [], f.branchId) ? f.branchId : p.branchId || 'br_spa';
      Object.assign(p, { name, brand: str(f.brand, 60), type: f.type, category: str(f.category, 40), unit: ['pcs', 'ml', 'g'].includes(f.unit) ? f.unit : 'pcs', price: f.type === 'retail' ? num(f.price) : 0, cost: num(f.cost), reorder: num(f.reorder), supplierId: f.supplierId, expiresAt: isDate(f.expiresAt) ? f.expiresAt : null });
      return { productId: p.id };
    },
  },
  'po.autoDraft': {
    cap: 'inventory', edit: true,
    run: (s, h) => {
      const open = new Set(s.purchaseOrders.filter((po) => po.status !== 'received').flatMap((po) => po.items.filter((i) => i.received < i.qty).map((i) => i.productId)));
      const bySupplier = {};
      s.products.filter((p) => p.stock <= p.reorder && !open.has(p.id)).forEach((p) => { (bySupplier[p.supplierId] ||= []).push({ productId: p.id, qty: Math.max(p.reorder * 2 - p.stock, p.reorder), cost: p.cost, received: 0 }); });
      const made = Object.entries(bySupplier).map(([sup, items]) => draftPO(s, h, sup, items));
      return { count: made.length };
    },
  },
  'po.create': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => {
      if (!byId(s.suppliers, a.supplierId)) return fail('Choose a supplier.');
      const items = [];
      for (const it of Array.isArray(a.items) ? a.items.slice(0, 60) : []) {
        const p = byId(s.products, it.productId);
        const qty = Math.round(Number(it.qty));
        if (!p || !(qty > 0) || qty > 100000 || items.some((x) => x.productId === p.id)) continue;
        const cost = Number(it.cost) > 0 ? Math.round(Number(it.cost)) : p.cost;
        items.push({ productId: p.id, qty, cost, received: 0 });
      }
      if (!items.length) return fail('Add at least one product with a quantity.');
      const po = draftPO(s, h, a.supplierId, items);
      if (str(a.note)) po.note = str(a.note, 200);
      return { id: po.id, number: po.number };
    },
  },
  'po.discard': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => {
      const i = s.purchaseOrders.findIndex((p) => p.id === a.id);
      if (i < 0 || s.purchaseOrders[i].status !== 'draft') return fail('Only drafts can be discarded.');
      const [po] = s.purchaseOrders.splice(i, 1);
      h.audit('po.discard', po.number, 'draft', 'discarded');
      return {};
    },
  },
  'po.approve': {
    cap: 'inventory', check: (s, u) => (isManager(u) ? null : 'Purchase orders need a manager’s approval.'),
    run: (s, h, a) => {
      const po = byId(s.purchaseOrders, a.id);
      if (!po || po.status !== 'draft') return fail('Only drafts can be approved.');
      po.status = 'sent'; po.approvedBy = h.user.id;
      po.expected = addDays(h.now.today, byId(s.suppliers, po.supplierId)?.leadDays ?? 5);
      h.audit('po.approve', po.number, 'draft', 'sent');
      return {};
    },
  },
  'po.receive': {
    cap: 'inventory', edit: true,
    run: (s, h, a) => {
      const po = byId(s.purchaseOrders, a.id);
      if (!po || !['sent', 'partial'].includes(po.status)) return fail('This order isn’t awaiting delivery.');
      let any = false;
      po.items.forEach((it, i) => {
        const q = Math.min(it.qty - it.received, Math.max(0, Math.round(Number(a.qtys?.[i]) || 0)));
        if (!q) return;
        any = true;
        it.received += q;
        const p = byId(s.products, it.productId);
        p.stock += q; p.cost = it.cost;
        s.stockMoves.unshift({ id: uid('sm'), ts: nowTs(), productId: p.id, qty: q, reason: 'delivery', ref: po.number, by: h.user.id });
      });
      if (!any) return fail('Enter at least one received quantity.');
      po.status = po.items.every((it) => it.received >= it.qty) ? 'received' : 'partial';
      h.audit('po.receive', po.number, '—', po.status);
      return {};
    },
  },

  /* ---- ESB Brand: Skincare Kitchen production ---- */
  'batch.make': {
    cap: 'production', edit: true,
    run: (s, h, a) => {
      const p = byId(s.products, a.productId);
      if (!p || p.branchId !== 'br_kitchen') return fail('Choose a Skincare Kitchen product.');
      const qty = Math.round(Number(a.qty));
      if (!(qty > 0 && qty <= 5000)) return fail('Enter how many units were made (1–5,000).');
      const expiresAt = isDate(a.expiresAt) ? a.expiresAt : null;
      if (expiresAt && expiresAt <= h.now.today) return fail('The expiry date must be in the future.');
      s.batches ||= [];
      const n = Math.max(100, ...s.batches.map((b) => Number(String(b.number).slice(3)) || 0)) + 1;
      const batch = { id: uid('bt'), number: `KB-${String(n).padStart(4, '0')}`, productId: p.id, qty, madeAt: h.now.today, expiresAt, by: h.user.id, note: str(a.note, 200), cost: qty * (p.cost || 0) };
      s.batches.unshift(batch);
      p.stock += qty;
      if (expiresAt && (!p.expiresAt || p.stock === qty)) p.expiresAt = expiresAt;
      s.stockMoves.unshift({ id: uid('sm'), ts: nowTs(), productId: p.id, qty, reason: 'production', ref: batch.number, by: h.user.id });
      h.audit('batch.make', `${batch.number} · ${p.name}`, '—', `${qty} ${p.unit}`);
      return { number: batch.number };
    },
  },
  'product.formula': {
    cap: 'production', edit: true,
    run: (s, h, a) => {
      const p = byId(s.products, a.id);
      if (!p || p.branchId !== 'br_kitchen') return fail('Choose a Skincare Kitchen product.');
      p.formula = str(a.formula, 400);
      const size = Math.round(Number(a.batchSize));
      if (size > 0 && size <= 5000) p.batchSize = size;
      if (Array.isArray(a.concerns)) p.concerns = [...new Set(a.concerns)].filter((c) => CONCERNS.includes(c));
      h.audit('product.formula', p.name);
      return {};
    },
  },

  /* ---- ESB Brand: Skin Institute ---- */
  'course.save': {
    cap: 'institute', edit: true,
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      const weeks = Math.round(Number(f.weeks));
      const fee = Math.round(Number(f.fee));
      if (!name || !(weeks >= 1 && weeks <= 104) || !(fee >= 0)) return fail('Enter a name, a length of 1–104 weeks and a fee.');
      s.courses ||= [];
      let c = a.id ? byId(s.courses, a.id) : null;
      if (!c) { c = { id: uid('co') }; s.courses.push(c); h.audit('course.create', name, '—', naira(fee)); } else if (c.fee !== fee) h.audit('course.fee', name, naira(c.fee), naira(fee));
      Object.assign(c, { name, weeks, fee, level: str(f.level, 30) || 'Beginner', sessionsPerWeek: Math.max(1, Math.min(7, Math.round(Number(f.sessionsPerWeek) || 1))), desc: str(f.desc, 500), topics: String(f.topics ?? '').split(',').map((t) => str(t, 60)).filter(Boolean) });
      return { id: c.id };
    },
  },
  'student.save': {
    cap: 'institute',
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      const course = byId(s.courses || [], f.courseId);
      if (!name || !course) return fail('Enter the student’s name and choose a course.');
      if (!str(f.phone) && !str(f.email)) return fail('Add a phone number or an email so we can reach them.');
      const status = ['enquiry', 'active', 'paused', 'graduated', 'withdrawn'].includes(f.status) ? f.status : 'enquiry';
      s.students ||= [];
      let st = a.id ? byId(s.students, a.id) : null;
      if (!st) { st = { id: uid('stu'), payments: [], attendance: [], createdAt: h.now.today, fee: course.fee }; s.students.unshift(st); h.audit('student.create', name, '—', course.name); }
      const intakeId = f.intakeId ? str(f.intakeId, 40) : null;
      if (intakeId) {
        const err = (course.intakes || []).some((x) => x.id === intakeId) ? (seatStatuses.includes(status) ? intakeSeatsError(s, course, intakeId, st.id) : null) : 'Choose an intake for this course.';
        if (err) return fail(err); // abort: nothing above is saved
      }
      if (st.courseId && st.courseId !== f.courseId && !st.payments.length) st.fee = course.fee;
      const intakeChanged = (st.intakeId ?? null) !== intakeId;
      Object.assign(st, { name, phone: str(f.phone, 30), email: str(f.email, 80).toLowerCase(), courseId: course.id, status, notes: str(f.notes, 500), intakeId });
      const intake = (course.intakes || []).find((x) => x.id === intakeId);
      if (status === 'active' && intake && (intakeChanged || !st.startedAt) && !(st.attendance || []).length) st.startedAt = intake.start;
      if (status === 'active' && !st.startedAt) st.startedAt = isDate(f.startedAt) ? f.startedAt : h.now.today;
      return { id: st.id };
    },
  },
  'student.status': {
    cap: 'institute',
    run: (s, h, a) => {
      const st = byId(s.students || [], a.id);
      const to = a.status;
      if (!st || !['enquiry', 'active', 'paused', 'graduated', 'withdrawn'].includes(to)) return fail('Student not found.');
      if (to === 'graduated' && st.fee - sum0(st.payments) > 0 && !isManager(h.user)) return fail('Fees are still owed. A manager can graduate a student with a balance.');
      if (to === 'active' && st.intakeId && !seatStatuses.includes(st.status)) {
        const course = byId(s.courses || [], st.courseId);
        const err = course && intakeSeatsError(s, course, st.intakeId, st.id);
        if (err) return fail(err);
        const it = course?.intakes?.find((x) => x.id === st.intakeId);
        if (it && !st.startedAt) st.startedAt = it.start;
      }
      const before = st.status;
      st.status = to;
      if (to === 'active' && !st.startedAt) st.startedAt = h.now.today;
      if (to === 'graduated') { st.graduatedAt = h.now.today; st.certificate = `ESB-SI-${h.now.today.slice(0, 4)}-${String((s.students || []).filter((x) => x.certificate).length + 1).padStart(3, '0')}`; }
      h.audit('student.status', st.name, before, to);
      return { certificate: st.certificate };
    },
  },
  'student.pay': {
    cap: 'institute',
    run: (s, h, a) => {
      const st = byId(s.students || [], a.id);
      if (!st) return fail('Student not found.');
      const amount = Math.round(Number(a.amount));
      const owed = st.fee - sum0(st.payments);
      if (!(amount > 0) || amount > owed) return fail(owed > 0 ? `Enter an amount between ₦1 and ${naira(owed)}.` : 'Fees are fully paid.');
      const method = ['cash', 'card', 'transfer'].includes(a.method) ? a.method : 'transfer';
      st.payments.push({ id: uid('fp'), date: h.now.today, amount, method, by: h.user.id, ref: str(a.ref, 40) });
      h.audit('student.payment', st.name, naira(owed), `${naira(amount)} by ${method}`);
      return { owed: owed - amount };
    },
  },
  'student.attend': {
    cap: 'institute',
    run: (s, h, a) => {
      const st = byId(s.students || [], a.id);
      if (!st || st.status !== 'active') return fail('Only active students have classes.');
      const date = isDate(a.date) ? a.date : h.now.today;
      if (date > h.now.today) return fail('You can’t mark attendance for a future class.');
      const i = st.attendance.findIndex((x) => x.date === date);
      if (a.present == null) { if (i >= 0) st.attendance.splice(i, 1); } else if (i >= 0) st.attendance[i].present = !!a.present; else st.attendance.push({ date, present: !!a.present });
      st.attendance.sort((x, y) => (x.date < y.date ? -1 : 1));
      return {};
    },
  },

  /* ---- ESB Brand: Dental Clinic launch ---- */
  'dental.task': {
    cap: 'dental', edit: true,
    run: (s, h, a) => {
      const b = byId(s.branches || [], 'br_dental');
      if (!b) return fail('Dental Clinic not found.');
      b.launch ||= [];
      if (a.remove) { b.launch = b.launch.filter((t) => t.id !== a.id); return {}; }
      if (a.label !== undefined && !a.id) {
        const label = str(a.label, 100);
        if (!label) return fail('Describe the task.');
        b.launch.push({ id: uid('lt'), label, done: false, doneAt: null });
        return {};
      }
      const t = b.launch.find((x) => x.id === a.id);
      if (!t) return fail('Task not found.');
      t.done = !!a.done; t.doneAt = t.done ? h.now.today : null; t.by = t.done ? h.user.id : null;
      h.audit('dental.task', t.label, t.done ? 'to do' : 'done', t.done ? 'done' : 'to do');
      return {};
    },
  },
  'dental.plan': {
    cap: 'dental', edit: true,
    run: (s, h, a) => {
      const b = byId(s.branches || [], 'br_dental');
      if (!b || b.status !== 'setup') return fail('Treatments can be planned only before the clinic opens. Edit them in Services & pricing.');
      const list = (Array.isArray(a.planned) ? a.planned : []).slice(0, 40).map((x) => ({ id: str(x.id, 30) || uid('pl'), name: str(x.name, 80), duration: Math.round(Number(x.duration)), price: Math.round(Number(x.price)) }));
      if (list.some((x) => !x.name || !(x.duration >= 15 && x.duration <= 240) || !(x.price > 0))) return fail('Each treatment needs a name, 15–240 minutes and a price.');
      b.planned = list;
      h.audit('dental.plan', 'Dental treatments', '—', `${list.length} planned`);
      return {};
    },
  },
  'recruit.save': {
    cap: 'dental', edit: true,
    run: (s, h, a) => {
      const f = a.fields || {};
      const name = str(f.name, 80);
      if (!name) return fail('Enter the candidate’s name.');
      s.recruits ||= [];
      let r = a.id ? byId(s.recruits, a.id) : null;
      if (!r) { r = { id: uid('rc'), stage: 'applied', createdAt: h.now.today, history: [{ stage: 'applied', date: h.now.today }] }; s.recruits.unshift(r); h.audit('recruit.create', name, '—', str(f.role, 40)); }
      Object.assign(r, { name, role: str(f.role, 40) || 'Dentist', phone: str(f.phone, 30), email: str(f.email, 80).toLowerCase(), licence: str(f.licence, 40), interviewAt: isDate(f.interviewAt) ? f.interviewAt : null, note: str(f.note, 400) });
      return { id: r.id };
    },
  },
  'recruit.stage': {
    cap: 'dental', edit: true,
    run: (s, h, a) => {
      const r = byId(s.recruits || [], a.id);
      if (!r || !['applied', 'interview', 'offer', 'hired', 'declined'].includes(a.stage)) return fail('Candidate not found.');
      const before = r.stage;
      r.stage = a.stage;
      (r.history ||= []).push({ stage: a.stage, date: h.now.today });
      if (a.stage === 'hired') {
        const b = byId(s.branches || [], 'br_dental');
        const t = b?.launch?.find((x) => /dentist/i.test(x.label) && /hire/i.test(x.label) && (r.role || '').toLowerCase().includes('dentist'));
        if (t && !t.done) { t.done = true; t.doneAt = h.now.today; }
        const t2 = b?.launch?.find((x) => /assistant/i.test(x.label) && /hire/i.test(x.label) && /assistant|nurse/i.test(r.role || ''));
        if (t2 && !t2.done) { t2.done = true; t2.doneAt = h.now.today; }
      }
      h.audit('recruit.stage', r.name, before, a.stage);
      return {};
    },
  },
  'branch.open': {
    cap: 'settings', edit: true,
    run: (s, h, a) => {
      const b = byId(s.branches || [], a.id);
      if (!b || b.status !== 'setup') return fail('This branch is already open.');
      if (b.id === 'br_dental') {
        if (!(s.recruits || []).some((r) => r.stage === 'hired' && /dentist/i.test(r.role || ''))) return fail('Hire a dentist before opening the clinic.');
        if (!b.planned?.length) return fail('Plan at least one treatment first.');
        if (!s.rooms.some((r) => r.type === 'dental')) s.rooms.push({ id: 'rm_dental', name: 'Pearl', type: 'dental', label: 'Dental Surgery', status: 'available' });
        for (const p of b.planned) {
          const id = `sv_dental_${p.id}`;
          if (s.services.some((x) => x.id === id)) continue;
          s.services.push({ id, branchId: b.id, name: p.name, category: 'Dental', duration: p.duration, price: p.price, buffer: 15, skill: 'dental', roomTypes: ['dental'], online: false, deposit: 'none', contraindications: [], description: '', recipe: [], equipment: byId(s.equipment || [], 'eq_dental_chair') ? ['eq_dental_chair'] : [] });
        }
        // The hired dentist gets a staff account so appointments can be booked from day one.
        const rec = s.recruits.find((r) => r.stage === 'hired' && /dentist/i.test(r.role || ''));
        let st = s.staff.find((x) => x.recruitId === rec.id || (rec.email && x.email.toLowerCase() === rec.email));
        if (!st) {
          const base = rec.email || `${rec.name.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '') || 'dentist'}.dental@esbbrand.ng`;
          let email = base;
          for (let n = 2; s.staff.some((x) => x.email.toLowerCase() === email); n++) email = base.replace('@', `${n}@`);
          st = {
            id: uid('st'), recruitId: rec.id, name: rec.name, role: 'therapist', title: 'Dentist', level: 'Senior', gender: '', skills: ['dental'], active: true,
            phone: rec.phone || '', email, certifications: rec.licence ? [{ name: `Dental licence ${rec.licence}`, expires: null }] : [], joined: h.now.today,
            commissionPlan: 'standard', pattern: { tmpl: 'early', start: 540, end: 1020, off: [0] },
          };
          if (h.hashSecret) st.passwordHash = h.hashSecret(`${uid('pw')}${Math.random()}`);
          st.hr = hrRecord(s, st, h.now.today);
          s.staff.push(st);
          h.audit('user.create', `${st.name} (Dentist)`, '—', 'Created on opening · set a password in Users & roles');
        } else if (!st.skills.includes('dental')) st.skills = [...st.skills, 'dental'];
      }
      b.status = 'open';
      b.openedAt = h.now.today;
      h.audit('branch.open', b.name, 'setting up', 'open');
      return {};
    },
  },

  /* ---- CRM: follow-ups, call list, loyalty ---- */
  'followups.run': { cap: 'marketing', edit: true, run: (s, h) => queueFollowUps(s, h, h.now.today) },
  'outbox.retry': {
    cap: 'marketing', edit: true,
    run: (s, h, a) => {
      const ids = new Set(Array.isArray(a.ids) ? a.ids : [a.id]);
      let n = 0;
      for (const m of s.outbox || []) if (ids.has(m.id) && m.status === 'failed') { m.status = 'queued'; m.error = null; n += 1; }
      return n ? { retried: n } : fail('Nothing to retry.');
    },
  },
  'outbox.cancel': {
    cap: 'marketing', edit: true,
    run: (s, h, a) => { const m = byId(s.outbox || [], a.id); if (!m || m.status !== 'queued') return fail('Only queued messages can be cancelled.'); m.status = 'cancelled'; m.by = h.user.id; return {}; },
  },
  'call.log': {
    cap: 'clients', edit: true,
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      if (!c) return fail('Client not found.');
      if (!CALL_OUTCOMES[a.outcome]) return fail('Choose how the call went.');
      const today = h.now.today;
      const callBackOn = a.outcome === 'call_back' ? (isDate(a.callBackOn) && a.callBackOn > today ? a.callBackOn : addDays(today, 3)) : null;
      const note = str(a.note, 200);
      (s.calls ||= []).unshift({ id: uid('call'), clientId: c.id, date: today, ts: nowTs(), by: h.user.id, outcome: a.outcome, note, callBackOn });
      if (s.calls.length > 5000) s.calls.length = 5000;
      (s.messageLog ||= []).unshift({ id: uid('ml'), clientId: c.id, channel: 'call', text: `Phone call · ${CALL_OUTCOMES[a.outcome].label}${note ? ` · ${note}` : ''}${callBackOn ? ` · call back ${callBackOn}` : ''}`, ts: nowTs(), dir: 'out' });
      if (a.outcome === 'wrong_number') h.audit('client.wrongNumber', c.name, c.phone, 'reported wrong');
      return { callBackOn };
    },
  },
  'loyalty.adjust': {
    cap: 'approve',
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      const pts = Math.round(Number(a.pts));
      const reason = str(a.reason, 100);
      if (!c) return fail('Client not found.');
      if (!pts || Math.abs(pts) > 100000) return fail('Enter the points to add or remove.');
      if (!reason) return fail('Give a reason.');
      if (c.loyaltyPoints + pts < 0) return fail(`${c.name.split(' ')[0]} only has ${c.loyaltyPoints} points.`);
      const before = c.loyaltyPoints;
      c.loyaltyPoints += pts;
      pointsLog(s, c.id, pts, 'adjust', reason, null, h.user.id);
      h.audit('loyalty.adjust', c.name, `${before} pts`, `${c.loyaltyPoints} pts · ${reason}`);
      return { points: c.loyaltyPoints };
    },
  },

  /* ---- Clinical records: consent forms and treatment notes (Derma, Dental) ---- */
  'consent.record': {
    cap: null,
    check: (s, u, a) => (u.role === 'frontdesk' ? null : clinicalError(s, u, a.clientId)),
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      if (!c) return fail('Choose the client.');
      if (!CONSENT_FORMS[a.form]) return fail('Choose the consent form.');
      const signedAt = isDate(a.signedAt) ? a.signedAt : h.now.today;
      if (signedAt > h.now.today) return fail('The signing date can’t be in the future.');
      if (signedAt < addDays(h.now.today, -365)) return fail('That form is over a year old. Ask the client to sign a new one.');
      const rec = { id: uid('cs'), clientId: c.id, form: a.form, signedAt, expiresAt: addDays(signedAt, 365), method: a.method === 'tablet' ? 'tablet' : 'paper', notes: str(a.notes, 300), by: h.user.id, ts: nowTs(), revokedAt: null };
      (s.consents ||= []).unshift(rec);
      h.audit('consent.record', c.name, '—', `${CONSENT_FORMS[a.form]} · valid to ${rec.expiresAt}`);
      return { id: rec.id };
    },
  },
  'consent.revoke': {
    cap: null,
    check: (s, u, a) => clinicalError(s, u, byId(s.consents || [], a.id)?.clientId),
    run: (s, h, a) => {
      const rec = byId(s.consents || [], a.id);
      if (!rec || rec.revokedAt) return fail('Consent not found.');
      rec.revokedAt = h.now.today; rec.revokedBy = h.user.id; rec.revokeReason = str(a.reason, 200);
      h.audit('consent.revoke', byId(s.clients, rec.clientId)?.name, CONSENT_FORMS[rec.form], 'withdrawn');
      return {};
    },
  },
  /* The client's medical and skin form, filled in with them and signed. Valid for a year. */
  'client.intake': {
    cap: null,
    check: (s, u, a) => clinicalError(s, u, a.clientId),
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      if (!c) return fail('Client not found.');
      const f = a.fields || {};
      if (!f.signed) return fail('The client must confirm and sign the form.');
      const list = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map((x) => str(x, 60)).filter(Boolean))].slice(0, 30);
      c.conditions = list(f.conditions).map((x) => x.toLowerCase());
      c.allergies = list(f.allergies);
      c.skinProfile = {
        type: ['I', 'II', 'III', 'IV', 'V', 'VI'].includes(f.type) ? f.type : null, concerns: str(f.concerns, 300), medications: str(f.medications, 300),
        products: str(f.products, 300), history: str(f.history, 500), by: h.user.id, updatedAt: nowTs(),
      };
      c.intake = { signedAt: h.now.today, expiresAt: addDays(h.now.today, 365) };
      h.audit('client.intake', c.name, '—', `signed · valid until ${c.intake.expiresAt}`);
      return {};
    },
  },
  'treatment.save': {
    cap: null,
    check: (s, u, a) => clinicalError(s, u, a.id ? byId(s.treatmentRecords || [], a.id)?.clientId : a.fields?.clientId),
    run: (s, h, a) => {
      const f = a.fields || {};
      let rec = a.id ? byId(s.treatmentRecords || [], a.id) : null;
      if (a.id && !rec) return fail('Record not found.');
      if (rec && rec.by !== h.user.id && !isManager(h.user)) return fail('Only the author or a manager can change this record.');
      const c = byId(s.clients, rec ? rec.clientId : f.clientId);
      if (!c) return fail('Choose the client.');
      if (!PROGRAMMES[f.programme]) return fail('Choose the programme.');
      const date = isDate(f.date) ? f.date : h.now.today;
      if (date > h.now.today) return fail('The treatment date can’t be in the future.');
      const note = str(f.note, 2000);
      if (!note) return fail('Write a progress note.');
      const numIn = (v, lo, hi, label) => { if (v === '' || v == null) return { v: null }; const x = Number(v); return x >= lo && x <= hi ? { v: Math.round(x * 10) / 10 } : { err: `${label} must be between ${lo} and ${hi}.` }; };
      const w = numIn(f.weightKg, 20, 400, 'Weight');
      const wc = numIn(f.waistCm, 30, 300, 'Waist');
      if (w.err || wc.err) return fail(w.err || wc.err);
      const followUpOn = isDate(f.followUpOn) ? f.followUpOn : null;
      if (followUpOn && followUpOn < date) return fail('The follow-up must be after the treatment.');
      const svc = f.serviceId ? byId(s.services, f.serviceId) : null;
      const bk = f.bookingId ? byId(s.bookings, f.bookingId) : null;
      // Tie the note to the approved protocol in force, and record which safety checks were done.
      const older = rec && !rec.procedureId && rec.serviceId === svc?.id; // written before notes were tied to protocols
      const proc = svc && !older ? (s.procedures || []).find((p) => p.serviceId === svc.id && p.status === 'active') : null;
      const sameProc = rec && proc && rec.procedureId === proc.id && rec.serviceId === svc.id;
      const list = sameProc && rec.checklist ? rec.checklist.map((x) => x.text) : proc?.checklist || []; // an old note keeps the list it was signed against
      const ticked = new Set(Array.isArray(f.checks) ? f.checks : []);
      const checklist = proc ? list.map((text) => ({ text, done: ticked.has(text) })) : [];
      const missed = checklist.filter((x) => !x.done).length;
      const exception = str(f.exception, 300);
      if (missed && !exception) return fail(`${missed} protocol check${missed > 1 ? 's are' : ' is'} not ticked. Tick ${missed > 1 ? 'them' : 'it'}, or say why ${missed > 1 ? 'they were' : 'it was'} not done.`);
      const plan = f.planId ? byId(s.treatmentPlans || [], f.planId) : null;
      if (f.planId && (!plan || plan.clientId !== c.id)) return fail('That treatment plan belongs to another client.');
      if (plan && plan.status !== 'active' && rec?.planId !== plan.id) return fail('That treatment plan is closed. Reopen it to add a session.');
      const score = numIn(f.score, 0, 10, 'The severity score');
      if (score.err) return fail(score.err);
      if (!rec) { rec = { id: uid('tr'), clientId: c.id, by: h.user.id, ts: nowTs(), followUpDone: false }; (s.treatmentRecords ||= []).unshift(rec); }
      const nextFollow = followUpOn !== rec.followUpOn;
      Object.assign(rec, { programme: f.programme, date, serviceId: svc?.id ?? null, bookingId: bk && bk.clientId === c.id ? bk.id : null, note, weightKg: w.v, waistCm: wc.v, followUpOn, updatedAt: nowTs(),
        procedureId: proc?.id ?? null, procedureVersion: proc ? (sameProc ? rec.procedureVersion : proc.version) : null, checklist, exception: missed ? exception : '',
        area: str(f.area, 120), planId: plan?.id ?? null, score: score.v, used: str(f.used, 300), reaction: str(f.reaction, 300), aftercare: !!f.aftercare });
      if (nextFollow) rec.followUpDone = false;
      h.audit(a.id ? 'treatment.update' : 'treatment.record', `Treatment record · ${c.name}`, '—', followUpOn ? `follow-up ${followUpOn}` : '—');
      return { id: rec.id };
    },
  },
  /* A course of treatment with a goal. Notes written on it count as its sessions. */
  'plan.save': {
    cap: 'progress',
    check: (s, u, a) => clinicalError(s, u, a.id ? byId(s.treatmentPlans || [], a.id)?.clientId : a.fields?.clientId),
    run: (s, h, a) => {
      const f = a.fields || {};
      let p = a.id ? byId(s.treatmentPlans || [], a.id) : null;
      if (a.id && !p) return fail('Plan not found.');
      const c = byId(s.clients, p ? p.clientId : f.clientId);
      const svc = byId(s.services, f.serviceId);
      if (!c) return fail('Choose the client.');
      if (!svc) return fail('Choose the treatment.');
      if (!PROGRAMMES[f.programme]) return fail('Choose the programme.');
      const goal = str(f.goal, 300);
      if (!goal) return fail('Write the goal, so everyone knows what this plan is for.');
      const sessions = Math.round(Number(f.sessions));
      const intervalDays = Math.round(Number(f.intervalDays));
      if (!(sessions >= 1 && sessions <= 60)) return fail('Sessions must be between 1 and 60.');
      if (!(intervalDays >= 1 && intervalDays <= 365)) return fail('Days between sessions must be between 1 and 365.');
      const blank = f.startScore === '' || f.startScore == null;
      const start = Number(f.startScore);
      if (!blank && !(start >= 0 && start <= 10)) return fail('The severity score is from 0 (clear) to 10 (severe).');
      const startedOn = isDate(f.startedOn) ? f.startedOn : h.now.today;
      if (!p) {
        if ((s.treatmentPlans || []).some((x) => x.clientId === c.id && x.serviceId === svc.id && x.status === 'active')) return fail(`${first(c.name)} already has a plan running for ${svc.name}.`);
        p = { id: uid('tp'), clientId: c.id, status: 'active', summary: '', closedOn: null, by: h.user.id, ts: nowTs() };
        (s.treatmentPlans ||= []).unshift(p);
      }
      Object.assign(p, { serviceId: svc.id, programme: f.programme, goal, sessions, intervalDays, startScore: blank ? null : Math.round(start), startedOn });
      h.audit(a.id ? 'plan.update' : 'plan.create', `Treatment plan · ${c.name}`, '—', `${svc.name} · ${sessions} sessions`);
      return { id: p.id };
    },
  },
  'plan.status': {
    cap: 'progress',
    check: (s, u, a) => clinicalError(s, u, byId(s.treatmentPlans || [], a.id)?.clientId),
    run: (s, h, a) => {
      const p = byId(s.treatmentPlans || [], a.id);
      if (!p) return fail('Plan not found.');
      if (!Object.hasOwn(PLAN_STATUS, a.status) || a.status === p.status) return fail('Nothing to change.');
      const summary = str(a.summary, 1000);
      if (a.status !== 'active' && !summary) return fail(a.status === 'completed' ? 'Write the result, so the next person knows how it went.' : 'Say why the plan was stopped.');
      h.audit('plan.status', `Treatment plan · ${byId(s.clients, p.clientId)?.name}`, PLAN_STATUS[p.status], PLAN_STATUS[a.status]);
      Object.assign(p, { status: a.status, summary: a.status === 'active' ? '' : summary, closedOn: a.status === 'active' ? null : h.now.today });
      return {};
    },
  },

  'treatment.followUp': {
    cap: null,
    check: (s, u, a) => clinicalError(s, u, byId(s.treatmentRecords || [], a.id)?.clientId),
    run: (s, h, a) => {
      const rec = byId(s.treatmentRecords || [], a.id);
      if (!rec || !rec.followUpOn) return fail('No follow-up on this record.');
      rec.followUpDone = a.done !== false; rec.followUpDoneAt = rec.followUpDone ? h.now.today : null;
      return {};
    },
  },

  /* ---- Equipment (checked before a slot is offered) ---- */
  'equipment.save': {
    cap: 'rooms', check: (s, u) => (isManager(u) ? null : 'Only managers change equipment.'),
    run: (s, h, a) => {
      s.equipment ||= [];
      if (a.remove) {
        const i = s.equipment.findIndex((e) => e.id === a.id);
        if (i < 0) return fail('Equipment not found.');
        const [eq] = s.equipment.splice(i, 1);
        for (const sv of s.services) if (sv.equipment?.includes(eq.id)) sv.equipment = sv.equipment.filter((x) => x !== eq.id);
        h.audit('equipment.remove', eq.name);
        return {};
      }
      const f = a.fields || {};
      const name = str(f.name, 80);
      const qty = Math.round(Number(f.qty));
      if (!name || !(qty >= 1 && qty <= 50)) return fail('Enter a name and how many you have (1–50).');
      let eq = a.id ? byId(s.equipment, a.id) : null;
      if (a.id && !eq) return fail('Equipment not found.');
      if (!eq) { eq = { id: uid('eq') }; s.equipment.push(eq); h.audit('equipment.create', name, '—', `${qty}`); }
      const status = f.status === 'out_of_order' ? 'out_of_order' : 'ok';
      if (eq.status && eq.status !== status) h.audit('equipment.status', name, eq.status, status);
      Object.assign(eq, { name, qty, status, branchId: byId(s.branches || [], f.branchId) ? f.branchId : eq.branchId || 'br_spa', note: str(f.note, 200) });
      return { id: eq.id };
    },
  },

  /* ---- Skin Institute intakes (dates and capacity) ---- */
  'intake.save': {
    cap: 'institute', edit: true,
    check: (s, u) => (access(u.role, 'institute') === 'full' ? null : 'Only managers plan intakes.'),
    run: (s, h, a) => {
      const c = byId(s.courses || [], a.courseId);
      if (!c) return fail('Course not found.');
      c.intakes ||= [];
      if (a.remove) {
        if ((s.students || []).some((x) => x.intakeId === a.id)) return fail('Students are booked on this intake. Move them first.');
        c.intakes = c.intakes.filter((x) => x.id !== a.id);
        return {};
      }
      const capacity = Math.round(Number(a.capacity));
      if (!isDate(a.start)) return fail('Choose the start date.');
      if (!(capacity >= 1 && capacity <= 200)) return fail('Capacity must be 1–200 seats.');
      let it = a.id ? c.intakes.find((x) => x.id === a.id) : null;
      if (a.id && !it) return fail('Intake not found.');
      const taken = it ? (s.students || []).filter((x) => x.intakeId === it.id && seatStatuses.includes(x.status)).length : 0;
      if (capacity < taken) return fail(`${taken} students already have seats. Capacity can’t be lower.`);
      if (!it) { it = { id: uid('in') }; c.intakes.push(it); }
      Object.assign(it, { start: a.start, capacity });
      c.intakes.sort((x, y) => (x.start < y.start ? -1 : 1));
      h.audit('intake.save', c.name, '—', `${a.start} · ${capacity} seats`);
      return { id: it.id };
    },
  },

  /* ---- Dental Clinic: patient files and appointment requests ---- */
  'dentalFile.save': {
    cap: 'dentalRecords',
    check: (s, u) => (u.role === 'therapist' && !(u.skills || []).includes('dental') ? 'Only the dental team keeps dental files.' : null),
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      if (!c) return fail('Choose the patient.');
      const f = a.fields || {};
      s.dentalFiles ||= [];
      let file = s.dentalFiles.find((x) => x.clientId === c.id);
      if (!file) { file = { id: uid('df'), clientId: c.id, createdAt: h.now.today, by: h.user.id }; s.dentalFiles.unshift(file); h.audit('dentalFile.create', c.name); }
      Object.assign(file, {
        medicalHistory: str(f.medicalHistory, 1000), medications: str(f.medications, 500), dentalHistory: str(f.dentalHistory, 1000),
        concerns: str(f.concerns, 500), lastDentalVisit: str(f.lastDentalVisit, 40), notes: str(f.notes, 1000), updatedAt: nowTs(), updatedBy: h.user.id,
      });
      return { id: file.id };
    },
  },
  'dentalRequest.save': {
    cap: 'dentalRecords', edit: true,
    run: (s, h, a) => {
      const c = byId(s.clients, a.clientId);
      const b = byId(s.branches || [], 'br_dental');
      if (!c) return fail('Choose the patient.');
      if (!b?.planned?.some((p) => p.id === a.plannedId)) return fail('Choose a treatment.');
      if (a.preferredDate && (!isDate(a.preferredDate) || a.preferredDate < h.now.today)) return fail('The preferred date must be today or later.');
      (s.dentalRequests ||= []).unshift({ id: uid('dr'), clientId: c.id, plannedId: a.plannedId, preferredDate: a.preferredDate || null, timeOfDay: ['morning', 'afternoon', 'evening'].includes(a.timeOfDay) ? a.timeOfDay : 'any', note: str(a.note, 300), status: 'waiting', createdAt: h.now.today, by: h.user.id, bookingId: null });
      h.audit('dentalRequest.create', c.name);
      return {};
    },
  },
  'dentalRequest.status': {
    cap: 'dentalRecords', edit: true,
    run: (s, h, a) => {
      const r = byId(s.dentalRequests || [], a.id);
      if (!r || !['waiting', 'booked', 'cancelled'].includes(a.status)) return fail('Request not found.');
      if (a.status === 'booked') { const bk = byId(s.bookings, a.bookingId); if (!bk || bk.clientId !== r.clientId) return fail('Book the appointment first.'); r.bookingId = bk.id; }
      r.status = a.status;
      return {};
    },
  },

  /* ---- Marketing ---- */
  'automation.toggle': { cap: 'marketing', edit: true, run: (s, h, a) => { s.automations = { ...(s.automations || {}), [str(a.key, 20)]: !!a.on }; h.audit('automation.toggle', a.key, '—', a.on ? 'on' : 'off'); return {}; } },
  'promo.toggle': { cap: 'marketing', edit: true, run: (s, h, a) => { const p = byId(s.promotions, a.id); if (!p) return fail('Not found.'); p.active = !p.active; h.audit('promo.toggle', p.code, !p.active, p.active); return {}; } },
  'promo.create': {
    cap: 'marketing', edit: true,
    run: (s, h, a) => {
      const code = str(a.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const value = Number(a.value);
      if (code.length < 3) return fail('Codes need at least 3 letters or numbers.');
      if (s.promotions.some((p) => p.code === code)) return fail('That code already exists.');
      if (!(value > 0) || (a.type === 'percent' && value > 100)) return fail('Enter a valid discount.');
      if (!isDate(a.ends) || a.ends < h.now.today) return fail('Choose an end date in the future.');
      s.promotions.unshift({ id: uid('pm'), code, type: a.type === 'fixed' ? 'fixed' : 'percent', value, desc: str(a.desc, 120) || code, limit: Math.max(0, Math.round(Number(a.limit) || 0)), ends: a.ends, uses: 0, active: true });
      h.audit('promo.create', code);
      return {};
    },
  },
  'review.followUp': { cap: 'marketing', edit: true, run: (s, h, a) => { const r = byId(s.reviews, a.id); if (!r) return fail('Not found.'); r.followedUp = true; r.followedUpBy = h.user.id; return {}; } },
  'campaign.send': {
    cap: 'marketing', edit: true,
    run: (s, h, a) => {
      const message = str(a.message, 1000);
      if (!str(a.name) || !message) return fail('Add a name and a message.');
      if (!['WhatsApp', 'SMS', 'Email'].includes(a.channel)) return fail('Choose a channel.');
      const audience = campaignAudience(s, a.segment, a.channel, h.now.today);
      if (!audience.length) return fail('No opted-in clients in this segment.');
      (s.campaigns ||= []).unshift({ id: uid('cp'), name: str(a.name, 80), segment: a.segment, channel: a.channel, message, people: audience.length, to: audience.map((c) => c.id), ts: nowTs(), by: h.user.id });
      // SMS and email go through the same queue as follow-ups. WhatsApp is sent by hand from the campaign's list.
      if (a.channel !== 'WhatsApp') {
        const sms = a.channel === 'SMS';
        for (const c of audience) (s.outbox ||= []).unshift({ id: uid('ob'), clientId: c.id, kind: 'campaign', channel: sms ? 'sms' : 'email', to: sms ? c.phone : c.email, subject: str(a.name, 80), text: message, status: 'queued', date: h.now.today, createdAt: nowTs(), bookingId: null, campaignId: s.campaigns[0].id, attempts: 0 });
        if (s.outbox.length > 5000) s.outbox.length = 5000;
      }
      h.audit('campaign.send', str(a.name, 80), '—', `${audience.length} recipients`);
      return { people: audience.length, id: s.campaigns[0].id };
    },
  },

  /* ---- Tasks & deadlines ---- */
  'task.save': {
    cap: 'tasks',
    run: (s, h, a) => {
      const f = a.fields || {};
      const u = h.user;
      const full = managesTasks(u.role);
      const title = str(f.title, 120);
      if (!title) return fail('Give the task a title.');
      if (!isDate(f.due)) return fail('Choose a deadline.');
      const dueTime = f.dueTime && timeToMins(f.dueTime) != null ? f.dueTime : null;
      const priority = PRIORITY[f.priority] ? f.priority : 'normal';
      const repeat = REPEAT[f.repeat] ? f.repeat : 'none';
      const branchId = f.branchId && (s.branches || []).some((b) => b.id === f.branchId) ? f.branchId : null;
      const desc = str(f.desc, 2000);
      s.tasks ||= [];

      if (a.id) {
        const t = taskFor(s, u, a.id);
        if (!t) return fail('Task not found.');
        if (!full && t.createdBy !== u.id) return fail('Only a manager can change a task they gave you. Ask for more time instead.');
        if (!isOpen(t)) return fail('This task is finished. Reopen it to change it.');
        const assignee = f.assignee ?? t.assignee;
        if (assignee !== t.assignee) {
          const err = assignableError(s, u, assignee);
          if (err) return fail(err);
          taskLog(t, h, 'assign', `${staffName(s, t.assignee)} → ${staffName(s, assignee)}`);
          h.audit('task.reassign', title, staffName(s, t.assignee), staffName(s, assignee));
          t.assignee = assignee;
          if (t.status === 'review') t.status = 'doing';
        }
        if (t.due !== f.due || (t.dueTime ?? null) !== dueTime) {
          taskLog(t, h, 'due', `Deadline ${dayLabel(t.due, t.dueTime)} → ${dayLabel(f.due, dueTime)}`);
          if (t.extension?.status === 'pending') t.extension = { ...t.extension, status: 'dropped' };
        }
        if (t.priority !== priority) taskLog(t, h, 'priority', `${PRIORITY[t.priority]?.label ?? t.priority} → ${PRIORITY[priority].label}`);
        Object.assign(t, { title, desc, due: f.due, dueTime, priority, repeat, branchId, checklist: cleanChecklist(f.checklist, t.checklist || []) });
        if (full) t.review = t.assignee !== u.id && f.review !== false;
        return { id: t.id };
      }

      if (f.due < h.now.today) return fail('The deadline is in the past.');
      const people = [...new Set(Array.isArray(f.assignees) && f.assignees.length ? f.assignees : [u.id])].slice(0, 30);
      for (const p of people) { const err = assignableError(s, u, p); if (err) return fail(err); }
      const ids = [];
      for (const p of people) {
        const t = {
          id: uid('tk'), title, desc, assignee: p, createdBy: u.id, createdAt: nowTs(), due: f.due, dueTime, priority, repeat, branchId,
          status: 'todo', review: full && p !== u.id && f.review !== false, checklist: cleanChecklist(f.checklist), activity: [],
          startedAt: null, completedAt: null, completedOn: null, reviewedBy: null, extension: null,
        };
        taskLog(t, h, 'create', p === u.id ? 'Added a to-do' : `Gave this to ${staffName(s, p)}`);
        s.tasks.unshift(t);
        ids.push(t.id);
      }
      if (people.some((p) => p !== u.id)) h.audit('task.assign', title, '—', people.map((p) => staffName(s, p)).join(', '));
      return { ids, count: ids.length };
    },
  },
  'task.status': {
    cap: 'tasks',
    run: (s, h, a) => {
      const u = h.user;
      const t = taskFor(s, u, a.id);
      if (!t) return fail('Task not found.');
      const full = managesTasks(u.role);
      const mine = isAssignee(t, u) || (t.createdBy === u.id && t.assignee === u.id);
      const note = str(a.note, 500);
      const from = t.status;
      switch (a.to) {
        case 'doing':
          if (!(mine || full) || !['todo', 'done'].includes(from)) return fail('This task can’t be started now.');
          if (from === 'done' && t.review && !full) return fail('Ask a manager to reopen signed-off work.');
          t.status = 'doing';
          t.startedAt ||= nowTs();
          if (from === 'done') { t.completedAt = null; t.completedOn = null; t.reviewedBy = null; }
          taskLog(t, h, 'status', from === 'done' ? 'Reopened' : 'Started');
          return {};
        case 'todo':
          if (!(mine || full) || from !== 'doing') return fail('Not possible.');
          t.status = 'todo';
          taskLog(t, h, 'status', 'Moved back to to do');
          return {};
        case 'done': {
          if (!(mine || full) || !['todo', 'doing'].includes(from)) return fail('This task can’t be finished now.');
          if ((t.checklist || []).some((c) => !c.done) && !a.force) return { abort: true, error: 'Some checklist steps are not ticked yet.', unticked: t.checklist.filter((c) => !c.done).length };
          if (t.review && !full) {
            t.status = 'review';
            t.submittedAt = nowTs();
            taskLog(t, h, 'status', note ? `Sent for sign-off: ${note}` : 'Sent for sign-off');
            return { review: true };
          }
          if (note) taskLog(t, h, 'comment', note);
          taskLog(t, h, 'status', 'Marked done');
          const next = finishTask(s, h, t);
          return { next: next?.due ?? null };
        }
        case 'approve': {
          if (!full || from !== 'review') return fail('Only a manager can sign off work.');
          t.reviewedBy = u.id;
          taskLog(t, h, 'status', note ? `Signed off: ${note}` : 'Signed off');
          h.audit('task.approve', t.title, staffName(s, t.assignee), 'done');
          const next = finishTask(s, h, t);
          return { next: next?.due ?? null };
        }
        case 'sendBack':
          if (!full || from !== 'review') return fail('Only a manager can send work back.');
          if (!note) return fail('Say what needs to change.');
          t.status = 'doing';
          t.submittedAt = null;
          taskLog(t, h, 'sendBack', note);
          return {};
        case 'cancel':
          if (!(full || t.createdBy === u.id) || !isOpen(t)) return fail('Only a manager can cancel this task.');
          t.status = 'cancelled';
          taskLog(t, h, 'status', note ? `Cancelled: ${note}` : 'Cancelled');
          if (t.assignee !== u.id) h.audit('task.cancel', t.title, staffName(s, t.assignee), 'cancelled');
          return {};
        default:
          return fail('Unknown status.');
      }
    },
  },
  'task.check': {
    cap: 'tasks',
    run: (s, h, a) => {
      const t = taskFor(s, h.user, a.id);
      if (!t || !(isAssignee(t, h.user) || managesTasks(h.user.role))) return fail('Task not found.');
      if (!['todo', 'doing'].includes(t.status)) return fail('Start or reopen the task to tick steps.');
      const c = (t.checklist || []).find((x) => x.id === a.itemId);
      if (!c) return fail('Step not found.');
      c.done = !c.done;
      c.doneBy = c.done ? h.user.id : null;
      if (c.done && t.status === 'todo') { t.status = 'doing'; t.startedAt ||= nowTs(); }
      return { done: c.done };
    },
  },
  'task.comment': {
    cap: 'tasks',
    run: (s, h, a) => {
      const t = taskFor(s, h.user, a.id);
      if (!t) return fail('Task not found.');
      const text = str(a.text, 1000);
      if (!text) return fail('Write a comment first.');
      taskLog(t, h, 'comment', text);
      return {};
    },
  },
  'task.extend': {
    cap: 'tasks',
    run: (s, h, a) => {
      const u = h.user;
      const t = taskFor(s, u, a.id);
      if (!t || !isOpen(t)) return fail('Task not found.');
      if (!isAssignee(t, u) && !managesTasks(u.role)) return fail('Only the person doing the task can ask for more time.');
      if (!isDate(a.date) || a.date <= t.due || a.date < h.now.today) return fail('Choose a new deadline after the current one.');
      const reason = str(a.reason, 300);
      if (managesTasks(u.role) || t.createdBy === u.id) {
        taskLog(t, h, 'due', `Deadline ${dayLabel(t.due)} → ${dayLabel(a.date)}${reason ? `: ${reason}` : ''}`);
        t.due = a.date;
        t.extension = null;
        return { applied: true };
      }
      if (!reason) return fail('Say why you need more time.');
      t.extension = { date: a.date, reason, status: 'pending', at: nowTs(), by: u.id };
      taskLog(t, h, 'extension', `Asked to move the deadline to ${dayLabel(a.date)}: ${reason}`);
      return { applied: false };
    },
  },
  'task.extendDecide': {
    cap: 'tasks',
    check: (s, u) => (managesTasks(u.role) ? null : 'Only a manager can decide this.'),
    run: (s, h, a) => {
      const t = taskFor(s, h.user, a.id);
      if (!t || t.extension?.status !== 'pending') return fail('No request to decide.');
      const ok = !!a.approve;
      if (ok) { taskLog(t, h, 'due', `More time given: ${dayLabel(t.due)} → ${dayLabel(t.extension.date)}`); t.due = t.extension.date; }
      else taskLog(t, h, 'extension', `More time refused${str(a.note, 300) ? `: ${str(a.note, 300)}` : ''}`);
      h.audit(`task.extension.${ok ? 'approved' : 'refused'}`, t.title, staffName(s, t.assignee), ok ? t.due : 'refused');
      t.extension = { ...t.extension, status: ok ? 'approved' : 'refused', decidedBy: h.user.id };
      return {};
    },
  },
  'task.delete': {
    cap: 'tasks',
    run: (s, h, a) => {
      const t = taskFor(s, h.user, a.id);
      if (!t) return fail('Task not found.');
      const full = managesTasks(h.user.role);
      if (!full && !(t.createdBy === h.user.id && t.assignee === h.user.id)) return fail('Only a manager can delete a task they gave you.');
      s.tasks.splice(s.tasks.indexOf(t), 1);
      if (t.assignee !== h.user.id) h.audit('task.delete', t.title, staffName(s, t.assignee), 'deleted');
      return {};
    },
  },

  /* ---- Finance & settings ---- */
  'expense.add': {
    cap: 'finance', edit: true,
    run: (s, h, a) => {
      const amount = Math.round(Number(a.amount));
      if (!isDate(a.date) || !(amount > 0) || !str(a.category)) return fail('Enter a date, category and amount.');
      s.expenses.unshift({ id: uid('ex'), date: a.date, category: str(a.category, 40), amount, note: str(a.note, 120), by: h.user.id });
      h.audit('expense.add', str(a.category, 40), '—', naira(amount));
      return {};
    },
  },
  'settings.save': {
    cap: 'settings',
    run: (s, h, a) => {
      const NUM = ['minNoticeMins', 'maxAdvanceDays', 'bufferMins', 'slotInterval', 'holdMins', 'maxTreatmentMins', 'noShowAfterMins', 'depositPct', 'freeCancelHours', 'noShowsForPrepay', 'serviceCommission', 'retailCommission', 'frontDeskDiscountLimit', 'refundWithoutManager', 'pointsPerThousand', 'pointValue', 'vatPct', 'giftCardMonths', 'packageMonths',
        'rhythmDefaultDays', 'atRiskFactor', 'birthdayLeadDays', 'callListSize', 'callCooldownDays', 'tierGold', 'tierPlatinum', 'bonusTenthVisit', 'bonusReferral', 'bonusNewBranch'];
      const RANGE = { rhythmDefaultDays: [7, 365], atRiskFactor: [1.2, 6], birthdayLeadDays: [0, 30], callListSize: [5, 200], callCooldownDays: [1, 90] };
      const ch = a.changes || {};
      for (const [k, [lo, hi]] of Object.entries(RANGE)) if (ch[k] !== undefined && !(Number(ch[k]) >= lo && Number(ch[k]) <= hi)) return fail(`${k} must be between ${lo} and ${hi}.`);
      const gold = Number(ch.tierGold ?? s.settings.tierGold ?? 300000);
      const plat = Number(ch.tierPlatinum ?? s.settings.tierPlatinum ?? 1000000);
      if (!(plat > gold)) return fail('Platinum must need more spend than Gold.');
      const BOOL = ['vatEnabled', 'autoNoShow'];
      let n = 0;
      for (const [k, v] of Object.entries(a.changes || {})) {
        if (NUM.includes(k)) { const x = Number(v); if (!(x >= 0)) return fail(`Invalid value for ${k}.`); h.audit('settings.change', k, s.settings[k], x); s.settings[k] = x; n += 1; }
        else if (BOOL.includes(k)) { h.audit('settings.change', k, s.settings[k], !!v); s.settings[k] = !!v; n += 1; }
      }
      return { changed: n };
    },
  },
};

/** Server-side guard used before running an action. Returns an error string or null. */
export function permissionError(def, s, user, args) {
  if (!def) return 'Unknown action.';
  if (def.cap) {
    const lvl = access(user.role, def.cap);
    if (lvl === 'none' || lvl === 'view' || lvl === 'flags') return 'You don’t have permission to do that.';
    if (def.edit && lvl === 'own') return 'You don’t have permission to do that.';
  }
  return def.check ? def.check(s, user, args) : null;
}

export { findSlots };
