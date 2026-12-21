/**
 * CRM, loyalty and follow-ups: pure functions shared by the browser and the server.
 *
 *  - Visit rhythm: each client's usual gap between visits, learned from their history, and the
 *    group it puts them in (Regular, New, Due, At risk).
 *  - Loyalty: Silver / Gold / Platinum tiers from the last 12 months' spend, and the bonuses.
 *  - Follow-ups: which thank-you, reminder, birthday and win-back messages are due today.
 *  - Call list: the clients staff should phone today.
 *
 * Nothing here reads the clock: callers pass `today` (YYYY-MM-DD, Lagos time).
 */
import { addDays, diffDays, fmtTime, naira } from './format.js';

/* ---------------- Settings (defaults; the owner changes them in Settings → Business rules) ---------------- */
export const CRM_DEFAULTS = {
  rhythmDefaultDays: 42, // assumed gap until a client has two visits
  atRiskFactor: 2, // "at risk" once the gap is this many times their usual one
  birthdayLeadDays: 7,
  callListSize: 25,
  callCooldownDays: 14,
  tierGold: 300000, // 12-month spend (₦) for Gold
  tierPlatinum: 1000000, // 12-month spend (₦) for Platinum
  bonusTenthVisit: 200,
  bonusReferral: 250,
  bonusNewBranch: 100,
};
export const crmSettings = (state) => {
  const out = { ...CRM_DEFAULTS };
  for (const k of Object.keys(CRM_DEFAULTS)) { const v = Number(state.settings?.[k]); if (Number.isFinite(v) && v >= 0) out[k] = v; }
  return out;
};

/* ---------------- Visit rhythm ---------------- */
export const SEGMENTS = {
  regular: { label: 'Regular', tone: 'good', hint: 'Coming back at their usual rhythm' },
  new: { label: 'New', tone: 'info', hint: 'First visit in the last 60 days' },
  due: { label: 'Due', tone: 'warn', hint: 'Has reached their usual gap between visits' },
  at_risk: { label: 'At risk', tone: 'critical', hint: 'Gone quiet: well past their usual gap' },
};
const UPCOMING = ['pending', 'booked', 'confirmed', 'checked_in', 'in_treatment'];
const counted = (sale) => !(sale.total > 0 && (sale.refunded || 0) >= sale.total);
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * One client's rhythm from their visit dates (sorted, unique).
 * A visit is a completed booking or a purchase in any branch.
 */
export function rhythmOf({ dates, createdAt, upcoming }, today, cfg) {
  const n = dates.length;
  const first = dates[0] ?? null;
  const last = dates[n - 1] ?? null;
  let interval = cfg.rhythmDefaultDays;
  let learned = false;
  if (n >= 2) {
    const gaps = [];
    for (let i = 1; i < n; i++) gaps.push(diffDays(dates[i], dates[i - 1]));
    interval = Math.min(180, Math.max(7, Math.round(median(gaps))));
    learned = true;
  }
  const since = last ? diffDays(today, last) : null;
  const atRiskAfter = Math.max(Math.round(interval * cfg.atRiskFactor), interval + 21);
  const fresh = diffDays(today, first ?? createdAt ?? today) <= 60;
  let segment;
  if (n === 0) segment = fresh ? 'new' : 'at_risk';
  else if (n === 1 && fresh) segment = 'new';
  else if (since > atRiskAfter) segment = 'at_risk';
  else if (since >= interval) segment = 'due';
  else segment = 'regular';
  return {
    segment, interval, learned, visits: n, first, last, since, atRiskAfter, upcoming: upcoming ?? null,
    nextDue: last ? addDays(last, interval) : null,
    atRiskOn: last ? addDays(last, atRiskAfter + 1) : null,
  };
}

/** Rhythm, 12-month spend and tier for every client, in one pass over the history. */
export function clientIndex(state, today) {
  const cfg = crmSettings(state);
  const dates = new Map();
  const spend = new Map();
  const upcoming = new Map();
  const add = (id, d) => { if (!id || !d || d > today) return; let s = dates.get(id); if (!s) dates.set(id, (s = new Set())); s.add(d); };
  const yearAgo = addDays(today, -365);
  for (const b of state.bookings || []) {
    if (b.status === 'completed') add(b.clientId, b.date);
    else if (UPCOMING.includes(b.status) && b.date >= today) { const u = upcoming.get(b.clientId); if (!u || b.date < u) upcoming.set(b.clientId, b.date); }
  }
  for (const x of state.sales || []) {
    if (!x.clientId || !counted(x)) continue;
    add(x.clientId, x.date);
    if (x.date > yearAgo) spend.set(x.clientId, (spend.get(x.clientId) || 0) + Math.max(0, x.total - (x.tip || 0) - (x.refunded || 0)));
  }
  const out = new Map();
  for (const c of state.clients || []) {
    const d = [...(dates.get(c.id) || [])].sort();
    const r = rhythmOf({ dates: d, createdAt: c.createdAt, upcoming: upcoming.get(c.id) }, today, cfg);
    const s12 = spend.get(c.id) || 0;
    out.set(c.id, { ...r, spend12: s12, ...tierFor(s12, cfg) });
  }
  return out;
}

/* ---------------- Loyalty tiers ---------------- */
export const TIERS = {
  silver: { label: 'Silver', mult: 1, tone: '' },
  gold: { label: 'Gold', mult: 1.25, tone: 'sand' },
  platinum: { label: 'Platinum', mult: 1.5, tone: 'brand' },
};
export function tierFor(spend12, cfg) {
  const tier = spend12 >= cfg.tierPlatinum ? 'platinum' : spend12 >= cfg.tierGold ? 'gold' : 'silver';
  const nextTier = tier === 'silver' ? 'gold' : tier === 'gold' ? 'platinum' : null;
  const nextAt = nextTier === 'gold' ? cfg.tierGold : nextTier === 'platinum' ? cfg.tierPlatinum : null;
  return { tier, nextTier, toNext: nextAt != null ? Math.max(0, nextAt - spend12) : 0 };
}

/** The branch a bill line belongs to (gift cards are sold by the spa). */
export function lineBranch(state, line) {
  if (line.kind === 'service') return state.services.find((s) => s.id === line.refId)?.branchId ?? 'br_spa';
  if (line.kind === 'product') return state.products.find((p) => p.id === line.refId)?.branchId ?? 'br_spa';
  return 'br_spa';
}

export const BONUS_LABEL = { tenth: '10th-visit bonus', branch: 'New-branch bonus', referral: 'Referral bonus' };

/**
 * Points for a sale that is about to be recorded (rec is not yet in state.sales).
 * Returns { base, earned, mult, tier, bonuses: [{ kind, pts, label }], referrer: { id, pts } | null }.
 */
export function pointsForSale(state, client, rec, today) {
  const cfg = crmSettings(state);
  const prior = state.sales.filter((x) => x.clientId === client.id && counted(x));
  const yearAgo = addDays(today, -365);
  const s12 = prior.filter((x) => x.date > yearAgo).reduce((t, x) => t + Math.max(0, x.total - (x.tip || 0) - (x.refunded || 0)), 0);
  const { tier } = tierFor(s12, cfg);
  const mult = TIERS[tier].mult;
  const base = Math.floor(((rec.total - (rec.tip || 0)) / 1000) * (Number(state.settings.pointsPerThousand) || 0));
  const earned = Math.floor(base * mult);
  const bonuses = [];

  // Every 10th visit (a visit is a day with a purchase or a completed treatment).
  const own = new Set(rec.items.map((l) => l.bookingId).filter(Boolean));
  const days = new Set(prior.map((x) => x.date));
  for (const b of state.bookings) if (b.clientId === client.id && b.status === 'completed' && !own.has(b.id) && b.date <= today) days.add(b.date);
  if (!days.has(rec.date) && (days.size + 1) % 10 === 0 && cfg.bonusTenthVisit > 0) bonuses.push({ kind: 'tenth', pts: cfg.bonusTenthVisit, label: `${days.size + 1}th visit` });

  // Trying a branch for the first time (not on the very first purchase).
  if (prior.length && cfg.bonusNewBranch > 0) {
    const before = new Set(prior.flatMap((x) => x.items.map((l) => lineBranch(state, l))));
    for (const b of new Set(rec.items.map((l) => lineBranch(state, l)))) {
      if (!before.has(b)) bonuses.push({ kind: 'branch', pts: cfg.bonusNewBranch, label: `First visit to ${state.branches?.find((x) => x.id === b)?.short ?? 'a new branch'}` });
    }
  }

  // Referral: the person who referred them earns a bonus on their first purchase.
  let referrer = null;
  if (!prior.length && client.referredBy && !client.referralRewarded && cfg.bonusReferral > 0) {
    const r = state.clients.find((c) => c.id === client.referredBy);
    if (r) referrer = { id: r.id, pts: cfg.bonusReferral };
  }
  bonuses.forEach((b) => { b.label = `${BONUS_LABEL[b.kind]} · ${b.label}`; });
  return { base, earned, mult, tier, bonuses, referrer };
}

/* ---------------- Birthdays ---------------- */
export function daysToBirthday(mmdd, today) {
  if (!/^\d{2}-\d{2}$/.test(mmdd || '')) return null;
  const y = Number(today.slice(0, 4));
  let d = `${y}-${mmdd}`;
  if (mmdd === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) d = `${y}-02-28`;
  if (d < today) d = `${y + 1}-${mmdd === '02-29' ? '02-28' : mmdd}`;
  return diffDays(d, today);
}

/* ---------------- Follow-ups ---------------- */
export const FOLLOWUPS = {
  review: { label: 'Thank-you after a visit', when: 'The day after a visit' },
  r24: { label: 'Appointment reminder', when: 'The day before a booking' },
  due: { label: 'Time for your next visit', when: 'When a client reaches their usual gap' },
  bday: { label: 'Birthday treat', when: (cfg) => `${cfg.birthdayLeadDays} days before their birthday` },
  winback: { label: 'Win-back offer', when: 'When a client goes quiet (at risk)' },
};
export const BIRTHDAY_CODE = 'BDAY15';
export const WINBACK_CODE = 'WELCOMEBACK';
export const automationOn = (state, key) => (state.automations || {})[key] !== false;

const firstName = (n = '') => n.split(' ')[0] || 'there';

/** Text (SMS-sized) and email subject for one follow-up. */
export function followUpMessage(state, kind, client, ctx = {}) {
  const phone = state.branch?.phone || '';
  const f = firstName(client.name);
  switch (kind) {
    case 'review': return { subject: 'Thank you for visiting ESB Brand', text: `Hi ${f}, thank you for visiting ${ctx.place || 'us'} yesterday! We hope you loved it. Reply to tell us how it went. ESB Brand` };
    case 'r24': return { subject: 'Your appointment tomorrow', text: `Reminder: ${ctx.service} tomorrow at ${ctx.time}${ctx.staff ? ` with ${ctx.staff}` : ''}. To change it, call ${phone}. ESB Brand` };
    case 'due': return { subject: 'Time for your next visit', text: `Hi ${f}, it's about time for your next ${ctx.service || 'treatment'}. Book on ${phone} and we'll find a time that suits you. ESB Brand` };
    case 'bday': return { subject: 'A birthday treat from ESB Brand', text: `Happy early birthday, ${f}! Enjoy 15% off any treatment this month with code ${BIRTHDAY_CODE}. Book on ${phone}. ESB Brand` };
    case 'winback': return { subject: 'We miss you', text: `We miss you, ${f}! Here's ${naira(5000)} off your next visit at any ESB Brand branch. Use code ${WINBACK_CODE}. Book on ${phone}` };
    default: return { subject: 'ESB Brand', text: '' };
  }
}

/** Channels a client agreed to: SMS (with a phone) and email (with an address). */
export function channelsFor(client) {
  const out = [];
  if (client.marketing?.sms && String(client.phone || '').replace(/\D/g, '').length >= 10) out.push({ channel: 'sms', to: client.phone });
  if (client.marketing?.email && /^\S+@\S+\.\S+$/.test(client.email || '')) out.push({ channel: 'email', to: client.email });
  return out;
}

/**
 * Every follow-up that should go out today and has not gone out yet.
 * Each: { kind, clientId, anchor, bookingId?, ctx }. `anchor` marks the cycle (the last visit,
 * the birthday's year or the booking) so the same message is never sent twice.
 * Windows are short on purpose: switching automations on never floods old clients.
 */
export function planFollowUps(state, today, idx = clientIndex(state, today)) {
  const cfg = crmSettings(state);
  const out = [];
  const svc = Object.fromEntries(state.services.map((s) => [s.id, s]));
  const lastService = new Map();
  for (const b of state.bookings) if (b.status === 'completed' && (!lastService.has(b.clientId) || b.date >= lastService.get(b.clientId).date)) lastService.set(b.clientId, b);
  const branchName = (id) => state.branches?.find((b) => b.id === id)?.short;

  for (const c of state.clients) {
    const r = idx.get(c.id);
    if (!r) continue;
    const sent = c.followups || {};
    const lb = lastService.get(c.id);
    if (automationOn(state, 'review') && r.last && r.since >= 1 && r.since <= 2 && sent.review !== r.last) {
      const where = lb?.date === r.last ? branchName(svc[lb.serviceId]?.branchId) : null;
      out.push({ kind: 'review', clientId: c.id, anchor: r.last, ctx: { place: where } });
    }
    if (automationOn(state, 'due') && r.segment === 'due' && !r.upcoming && r.since <= r.interval + 7 && sent.due !== r.last) {
      out.push({ kind: 'due', clientId: c.id, anchor: r.last, ctx: { service: lb ? svc[lb.serviceId]?.name : null } });
    }
    if (automationOn(state, 'winback') && r.segment === 'at_risk' && r.last && !r.upcoming && r.since <= r.atRiskAfter + 30 && sent.winback !== r.last) {
      out.push({ kind: 'winback', clientId: c.id, anchor: r.last, ctx: {} });
    }
    const d = daysToBirthday(c.birthday, today);
    if (automationOn(state, 'bday') && d != null && d <= cfg.birthdayLeadDays) {
      const year = addDays(today, d).slice(0, 4);
      if (sent.bday !== year) out.push({ kind: 'bday', clientId: c.id, anchor: year, ctx: {} });
    }
  }
  if (automationOn(state, 'r24')) {
    const tomorrow = addDays(today, 1);
    const staff = Object.fromEntries(state.staff.map((s) => [s.id, s]));
    for (const b of state.bookings) {
      if (b.date !== tomorrow || !['booked', 'confirmed'].includes(b.status) || b.reminderSent) continue;
      out.push({ kind: 'r24', clientId: b.clientId, anchor: b.id, bookingId: b.id, ctx: { service: svc[b.serviceId]?.name ?? 'your treatment', time: fmtTime(b.start), staff: firstName(staff[b.staffId]?.name) } });
    }
  }
  return out;
}

/* ---------------- Call list ---------------- */
export const CALL_OUTCOMES = {
  booked: { label: 'Booked a visit', tone: 'good' },
  call_back: { label: 'Call back later', tone: 'info' },
  no_answer: { label: 'No answer', tone: 'warn' },
  not_interested: { label: 'Not interested', tone: '' },
  wrong_number: { label: 'Wrong number', tone: 'critical' },
};

/**
 * Today's call list: Due and At-risk clients with no booking, most valuable first, plus anyone
 * who asked to be called back today. Clients called recently, or who said no, are left out.
 */
export function callList(state, today, idx = clientIndex(state, today)) {
  const cfg = crmSettings(state);
  const lastCall = new Map();
  for (const k of state.calls || []) { const p = lastCall.get(k.clientId); if (!p || k.ts > p.ts) lastCall.set(k.clientId, k); }
  const rows = [];
  for (const c of state.clients) {
    const r = idx.get(c.id);
    if (!r || r.upcoming || !String(c.phone || '').replace(/\D/g, '')) continue;
    const call = lastCall.get(c.id);
    if (call?.outcome === 'wrong_number') continue;
    if (call?.outcome === 'not_interested' && diffDays(today, call.date) < 90) continue;
    const callBack = call?.outcome === 'call_back' && call.callBackOn && call.callBackOn <= today;
    if (!callBack) {
      if (!['due', 'at_risk'].includes(r.segment) || r.visits === 0) continue;
      if (call && diffDays(today, call.date) < cfg.callCooldownDays) continue;
    }
    const reason = callBack ? `Asked to be called back${call.note ? `: ${call.note}` : ''}`
      : r.segment === 'due' ? `Due since ${r.nextDue} · usually every ${r.interval} days`
        : `Quiet for ${r.since} days · usually every ${r.interval} days`;
    rows.push({ client: c, r, reason, callBack, lastCall: call ?? null, rank: (callBack ? 3e12 : 0) + (r.segment === 'at_risk' ? 1e12 : 0) + r.spend12 });
  }
  rows.sort((a, b) => b.rank - a.rank);
  return rows.slice(0, cfg.callListSize);
}

/* ---------------- Clinical consent ---------------- */
export const CONSENT_FORMS = {
  iv: 'IV therapy consent',
  weight: 'Weight-loss programme consent',
  aesthetics: 'Aesthetic treatment consent',
  dental: 'Dental treatment consent',
};
/** Treatments that need a note in the client's file, by the skill they take, and the programme the note goes under. */
const NOTE_SKILLS = { facial: 'skin', derma: 'skin', iv: 'iv', dental: 'dental' };
export const programmeFor = (svc) => (svc?.category === 'Weight Loss' ? 'weight' : NOTE_SKILLS[svc?.skill] ?? 'skin');
/** Finished treatments from the last 30 days with no note yet, newest first. */
export function missingNotes(state, { clientId, staffId, today }) {
  const from = addDays(today, -30);
  const svc = Object.fromEntries(state.services.map((x) => [x.id, x]));
  const has = (b) => (state.treatmentRecords || []).some((r) => r.bookingId === b.id || (r.clientId === b.clientId && r.serviceId === b.serviceId && r.date === b.date));
  return state.bookings.filter((b) => b.status === 'completed' && b.date >= from && (!clientId || b.clientId === clientId) && (!staffId || b.staffId === staffId)
    && NOTE_SKILLS[svc[b.serviceId]?.skill] && !has(b)).sort((x, y) => (x.date < y.date ? 1 : -1));
}
/** The consent form a service needs before treatment starts, or null. */
export function consentFormFor(svc) {
  if (!svc) return null;
  if (svc.category === 'IV Treatments') return 'iv';
  if (svc.category === 'Weight Loss' && svc.id !== 'sv_wl_consult') return 'weight';
  if (svc.category === 'Dental') return 'dental';
  return null;
}
export function validConsent(state, clientId, form, today) {
  return (state.consents || []).find((c) => c.clientId === clientId && c.form === form && !c.revokedAt && (!c.expiresAt || c.expiresAt >= today)) ?? null;
}
export const PROGRAMMES = { iv: 'IV treatments', weight: 'Weight-loss programme', skin: 'Skin treatment', dental: 'Dental care' };

/* ---------------- Skincare Kitchen ---------------- */
export const CONCERNS = ['Acne', 'Pimples', 'Discolouration', 'Body scabs & infections', 'Dry & dull skin', 'Other'];

/** Kitchen sales per skin concern between two dates (inclusive). A product counts once, under its main concern. */
export function salesByConcern(state, from, to) {
  const prods = Object.fromEntries(state.products.filter((p) => p.branchId === 'br_kitchen').map((p) => [p.id, p]));
  const out = {};
  for (const s of state.sales) {
    if (s.date < from || s.date > to) continue;
    const gross = s.items.reduce((t, l) => t + l.price * l.qty, 0) || 1;
    const factor = Math.max(0, gross - (s.discount || 0) - (s.refunded || 0)) / gross;
    for (const l of s.items) {
      const p = l.kind === 'product' ? prods[l.refId] : null;
      if (!p) continue;
      const k = p.concerns?.[0] || 'Other';
      const row = (out[k] ||= { concern: k, rev: 0, units: 0, products: {} });
      row.rev += l.price * l.qty * factor;
      row.units += l.qty;
      row.products[p.id] = (row.products[p.id] || 0) + l.qty;
    }
  }
  return Object.values(out).sort((a, b) => b.rev - a.rev);
}

/* ---------------- Equipment ---------------- */
/** Equipment a service needs that is fully in use (or out of order) for the proposed time. */
export function equipmentClashes(state, { serviceId, date, start, duration, buffer = 15, ignoreId }) {
  const svc = state.services.find((s) => s.id === serviceId);
  const need = svc?.equipment || [];
  if (!need.length) return [];
  const end = start + duration + buffer;
  const out = [];
  for (const id of need) {
    const eq = (state.equipment || []).find((e) => e.id === id);
    if (!eq) continue;
    if (eq.status === 'out_of_order') { out.push({ equipment: eq, outOfOrder: true, bookings: [] }); continue; }
    const users = state.bookings.filter((b) => b.id !== ignoreId && b.date === date && ['pending', 'booked', 'confirmed', 'checked_in', 'in_treatment', 'completed'].includes(b.status)
      && b.start < end && start < b.start + b.duration + (b.buffer ?? 15)
      && (state.services.find((s) => s.id === b.serviceId)?.equipment || []).includes(id));
    if (users.length >= Math.max(1, eq.qty || 1)) out.push({ equipment: eq, outOfOrder: false, bookings: users });
  }
  return out;
}
