/**
 * Actions for the Internal Platform Specification: client ownership & sales credit (§6), leads (§5.3),
 * commissions (§7), procedure library (§10) and ERM core (§11). Merged into ACTIONS in actions.js;
 * same contract: { cap, edit?, check?, run(s, h, a) }.
 */
import { nowTs } from '../lib/clock.js';
import { uid, naira, addDays } from '../lib/format.js';
import { can, access } from '../lib/permissions.js';
import { LEAD_STAGES, LOST_REASONS, LEAD_SOURCES, isSeller, sellers, activeOwner, nextAdvisor, phoneKey, commissionLines, summarise, monthOf, PROC_CATEGORIES, minsOfDay, GRACE_MINS } from '../lib/sales.js';
import { shiftRecord } from '../lib/availability.js';

const fail = (error) => ({ abort: true, error });
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
const isMonth = (v) => /^\d{4}-\d{2}$/.test(String(v));
const byId = (arr, id) => (arr || []).find((x) => x.id === id);
const name = (s, id) => byId(s.staff, id)?.name ?? 'Unassigned';
const lines = (v, max = 30) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => str(x, 300)).filter(Boolean).slice(0, max);
const own = (u, cap) => access(u.role, cap) === 'own';
const roleIn = (...roles) => (s, u) => (roles.includes(u.role) ? null : 'You don’t have permission to do that.');

/** Give a new client their advisor: the one named, or the next in turn. */
export function giveAdvisor(s, h, client, toId, reason) {
  const to = isSeller(byId(s.staff, toId)) ? byId(s.staff, toId) : nextAdvisor(s);
  client.ownerId = to?.id ?? null;
  if (!to) return;
  if (to.id !== toId) s.assignCursor = to.id;
  logOwner(s, h, client.id, null, to.id, to.id === toId ? reason : 'Assigned in turn');
}
/** Someone stopped selling: their clients wait for a new advisor and their open leads are freed. */
export function releaseBook(s, h, st) {
  let n = 0;
  for (const c of s.clients) if (c.ownerId === st.id) { logOwner(s, h, c.id, st.id, null, `${st.name} no longer sells`); c.ownerId = null; n += 1; }
  for (const l of s.leads || []) if (l.ownerId === st.id && OPEN(l)) { l.history.push({ stage: l.stage, ts: nowTs(), by: h.user.id, note: `${st.name} no longer sells` }); l.ownerId = null; }
  if (n) h.audit('client.release', st.name, `${n} clients`, 'waiting for a new advisor');
  return n;
}
function logOwner(s, h, clientId, from, to, reason) {
  (s.ownershipLog ||= []).unshift({ id: uid('ow'), clientId, from: from ?? null, to: to ?? null, reason, by: h.user.id, ts: nowTs() });
  if (s.ownershipLog.length > 3000) s.ownershipLog.length = 3000;
}
const period = (s, month) => {
  s.commissionPeriods ||= [];
  let p = s.commissionPeriods.find((x) => x.id === month);
  if (!p) { p = { id: month, status: 'open', adjustments: [], queries: [], totals: null }; s.commissionPeriods.push(p); }
  return p;
};
const lockedMonth = (s, month) => ['closed', 'approved'].includes((s.commissionPeriods || []).find((p) => p.id === month)?.status);

export const ESB_ACTIONS = {
  /* ---------- Client ownership (§6) ---------- */
  'client.assign': {
    cap: 'ownership',
    run: (s, h, a) => {
      const to = a.to || null;
      if (to && !isSeller(byId(s.staff, to))) return fail('Choose an active client advisor.');
      const reason = str(a.reason, 200);
      if (!reason) return fail('Give a reason. Every change of owner is recorded.');
      const ids = [...new Set(Array.isArray(a.ids) ? a.ids : [a.id])].filter(Boolean).slice(0, 2000);
      let n = 0;
      for (const id of ids) {
        const c = byId(s.clients, id);
        if (!c || (c.ownerId ?? null) === to) continue;
        logOwner(s, h, c.id, c.ownerId, to, reason);
        c.ownerId = to;
        n += 1;
      }
      if (!n) return fail('Nothing to change.');
      h.audit('client.owner', `${n} client${n > 1 ? 's' : ''}`, '—', `${name(s, to)} · ${reason}`);
      return { count: n };
    },
  },
  'client.autoAssign': {
    cap: 'ownership',
    run: (s, h) => {
      const team = sellers(s);
      if (!team.length) return fail('There are no active client advisors.');
      const open = s.clients.filter((c) => !activeOwner(s, c));
      if (!open.length) return fail('Every client already has an advisor.');
      for (const c of open) giveAdvisor(s, h, c, null);
      h.audit('client.autoAssign', `${open.length} clients`, '—', 'round robin');
      return { count: open.length };
    },
  },
  'sale.setSeller': {
    cap: 'ownership',
    run: (s, h, a) => {
      const sale = byId(s.sales, a.id);
      if (!sale) return fail('Sale not found.');
      if (lockedMonth(s, monthOf(sale.date))) return fail('That month’s commission is closed. Reopen it first.');
      if (!isSeller(byId(s.staff, a.sellerId))) return fail('Choose a client advisor.');
      const reason = str(a.reason, 200);
      if (!reason) return fail('Give a reason.');
      const before = sale.credit?.length ? sale.credit.map((c) => `${name(s, c.staffId)} ${Math.round(c.share * 100)}%`).join(' + ') : name(s, sale.sellerId);
      sale.sellerId = a.sellerId;
      const pct = Math.round(Number(a.splitPct));
      if (a.splitWith && a.splitWith !== a.sellerId) {
        if (!isSeller(byId(s.staff, a.splitWith)) || !(pct > 0 && pct < 100)) return fail('Choose who to split with and a share between 1 and 99%.');
        sale.credit = [{ staffId: a.sellerId, share: pct / 100 }, { staffId: a.splitWith, share: 1 - pct / 100 }];
      } else delete sale.credit;
      const after = sale.credit ? sale.credit.map((c) => `${name(s, c.staffId)} ${Math.round(c.share * 100)}%`).join(' + ') : name(s, a.sellerId);
      (sale.creditLog ||= []).push({ ts: nowTs(), by: h.user.id, before, after, reason });
      h.audit('sale.seller', sale.receipt, before, `${after} · ${reason}`);
      return {};
    },
  },

  /* ---------- Leads & pipeline (§5.3) ---------- */
  'lead.save': {
    cap: 'leads',
    run: (s, h, a) => {
      const f = a.fields || {};
      const u = h.user;
      const lname = str(f.name, 80);
      const key = phoneKey(f.phone);
      if (!lname) return fail('Enter the person’s name.');
      if (key.length < 10) return fail('Enter a valid WhatsApp number.');
      s.leads ||= [];
      let l = a.id ? byId(s.leads, a.id) : null;
      if (a.id && (!l || (own(u, 'leads') && l.ownerId !== u.id))) return fail('Lead not found.');
      const client = s.clients.find((c) => phoneKey(c.phone) === key);
      if (client && !l) return fail(`${client.name} is already a client${client.ownerId ? ` of ${name(s, client.ownerId)}` : ''}. Book or sell to them from their record.`);
      const other = s.leads.find((x) => x.id !== l?.id && phoneKey(x.phone) === key && !['won', 'lost'].includes(x.stage));
      if (other) return fail(`This number is already an open lead (${other.name}, ${name(s, other.ownerId)}).`);
      let ownerId = own(u, 'leads') ? u.id : f.ownerId || null;
      if (ownerId && !isSeller(byId(s.staff, ownerId))) ownerId = u.role === 'sales' ? u.id : null;
      if (!l) {
        l = { id: uid('ld'), stage: 'new', createdAt: nowTs(), clientId: null, lostReason: null, history: [{ stage: 'new', ts: nowTs(), by: u.id }], ownerId };
        s.leads.unshift(l);
      } else if (!own(u, 'leads') && (l.ownerId ?? null) !== ownerId) l.history.push({ stage: l.stage, ts: nowTs(), by: u.id, note: `Owner → ${name(s, ownerId)}` });
      Object.assign(l, {
        name: lname, phone: str(f.phone, 30), email: str(f.email, 120).toLowerCase(), source: LEAD_SOURCES.includes(f.source) ? f.source : 'Walk-in',
        concern: str(f.concern, 300), value: Math.max(0, Math.round(Number(f.value) || 0)), branchId: str(f.branchId, 30) || 'br_spa',
        nextAction: isDate(f.nextDate) ? { date: f.nextDate, text: str(f.nextText, 120) || 'Follow up' } : null,
      });
      if (!own(u, 'leads')) l.ownerId = ownerId;
      return { id: l.id };
    },
  },
  'lead.stage': {
    cap: 'leads',
    run: (s, h, a) => {
      const l = byId(s.leads, a.id);
      if (!l || (own(h.user, 'leads') && l.ownerId !== h.user.id)) return fail('Lead not found.');
      if (!LEAD_STAGES.some((x) => x.id === a.stage)) return fail('Unknown stage.');
      if (a.stage === 'lost' && !LOST_REASONS.includes(a.lostReason)) return fail('Choose why the lead was lost.');
      l.stage = a.stage;
      l.lostReason = a.stage === 'lost' ? a.lostReason : null;
      if (['won', 'lost'].includes(a.stage)) l.nextAction = null;
      l.history.push({ stage: a.stage, ts: nowTs(), by: h.user.id, note: l.lostReason || '' });
      return {};
    },
  },
  'lead.convert': {
    cap: 'leads',
    run: (s, h, a) => {
      const l = byId(s.leads, a.id);
      if (!l || (own(h.user, 'leads') && l.ownerId !== h.user.id)) return fail('Lead not found.');
      if (l.clientId) return fail('This lead is already a client.');
      const existing = s.clients.find((c) => phoneKey(c.phone) === phoneKey(l.phone));
      if (existing) return fail(`${existing.name} is already a client${existing.ownerId ? ` of ${name(s, existing.ownerId)}` : ''}.`);
      const owner = l.ownerId || (h.user.role === 'sales' ? h.user.id : null);
      const c = { id: uid('cl'), name: l.name, phone: l.phone, email: l.email, gender: '', birthday: '', createdAt: h.now.today, source: l.source, tags: [], loyaltyPoints: 0, noShows: 0, intake: null, preferences: {}, marketing: { whatsapp: true, sms: false, email: !!l.email }, conditions: [], allergies: [], notes: l.concern, ownerId: null };
      s.clients.push(c);
      giveAdvisor(s, h, c, owner, `Converted from lead (${l.source})`);
      l.ownerId ||= c.ownerId;
      l.clientId = c.id;
      if (OPEN(l)) { l.stage = l.stage === 'new' || l.stage === 'contacted' ? 'booked' : l.stage; }
      l.history.push({ stage: l.stage, ts: nowTs(), by: h.user.id, note: 'Became a client' });
      return { clientId: c.id };
    },
  },

  /* ---------- Commissions (§7) ---------- */
  'commission.rules': {
    cap: 'settings',
    run: (s, h, a) => {
      const r = a.rules || {};
      const from = isDate(a.from) ? a.from : `${h.now.today.slice(0, 7)}-01`;
      if (from < `${h.now.today.slice(0, 7)}-01`) return fail('New rates can only start this month or later, so past months don’t change.');
      const pct = (v) => { const x = Number(v); return x >= 0 && x <= 100 ? Math.round(x * 100) / 100 : null; };
      const rates = { sales: {}, therapist: {} };
      for (const k of ['service', 'product', 'giftcard', 'online']) { const v = pct(r.rates?.sales?.[k]); if (v == null) return fail('Sales rates must be between 0 and 100%.'); rates.sales[k] = v; }
      for (const k of ['service', 'product']) { const v = pct(r.rates?.therapist?.[k]); if (v == null) return fail('Practitioner rates must be between 0 and 100%.'); rates.therapist[k] = v; }
      const tiers = (r.tiers || []).map((t) => ({ atPct: Math.round(Number(t.atPct)), extra: pct(t.extra) })).filter((t) => t.atPct > 0 && t.extra != null).sort((x, y) => x.atPct - y.atPct).slice(0, 5);
      const flat = {};
      for (const [k, v] of Object.entries(r.flat || {})) if (byId(s.services, k) && Number(v) > 0) flat[k] = Math.round(Number(v));
      const v = {
        from, creditRule: ['owner', 'seller', 'split', 'channel'].includes(r.creditRule) ? r.creditRule : 'split',
        splitOwnerPct: Math.min(100, Math.max(0, Math.round(Number(r.splitOwnerPct) || 50))), onlineToOwner: r.onlineToOwner !== false,
        thresholdPct: Math.min(100, Math.max(0, Math.round(Number(r.thresholdPct) || 0))), tiers, rates, flat, note: str(a.note, 120), by: h.user.id, ts: nowTs(),
      };
      s.commissionRules ||= { versions: [] };
      s.commissionRules = { versions: [...s.commissionRules.versions.filter((x) => x.from !== from), v].sort((x, y) => (x.from < y.from ? -1 : 1)) };
      h.audit('commission.rules', `from ${from}`, '—', v.note || 'rates changed');
      return {};
    },
  },
  'target.save': {
    cap: 'commissionRun',
    run: (s, h, a) => {
      if (!isMonth(a.month) || !byId(s.staff, a.staffId)) return fail('Choose a person and a month.');
      const value = Math.round(Number(a.value));
      if (!(value >= 0)) return fail('Enter a target in naira.');
      s.targets ||= [];
      const t = s.targets.find((x) => x.staffId === a.staffId && x.month === a.month);
      if (t) { h.audit('target.change', name(s, a.staffId), naira(t.value), naira(value)); t.value = value; } else s.targets.push({ id: uid('tg'), staffId: a.staffId, month: a.month, value });
      return {};
    },
  },
  'commission.close': {
    cap: 'commissionRun',
    run: (s, h, a) => {
      if (!isMonth(a.month) || a.month >= h.now.today.slice(0, 7)) return fail('Only a month that has ended can be closed.');
      const p = period(s, a.month);
      if (p.status !== 'open') return fail('This month is already closed.');
      const totals = summarise(commissionLines(s, a.month));
      p.totals = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.total]));
      Object.assign(p, { status: 'closed', closedAt: nowTs(), closedBy: h.user.id });
      h.audit('commission.close', a.month, 'open', naira(Object.values(p.totals).reduce((x, y) => x + y, 0)));
      return {};
    },
  },
  'commission.approve': {
    cap: null, check: roleIn('owner', 'accountant'),
    run: (s, h, a) => {
      const p = (s.commissionPeriods || []).find((x) => x.id === a.month);
      if (!p || p.status !== 'closed') return fail('Close the month before approving it.');
      const open = (p.queries || []).filter((q) => q.status === 'open').length;
      if (open) return fail(`${open} quer${open > 1 ? 'ies are' : 'y is'} still open. Answer ${open > 1 ? 'them' : 'it'} first.`);
      Object.assign(p, { status: 'approved', approvedAt: nowTs(), approvedBy: h.user.id });
      h.audit('commission.approve', a.month, 'closed', 'approved for payroll');
      return {};
    },
  },
  'commission.reopen': {
    cap: null, check: roleIn('owner'),
    run: (s, h, a) => {
      const p = (s.commissionPeriods || []).find((x) => x.id === a.month);
      if (!p || p.status === 'open') return fail('This month is open.');
      const before = p.status;
      Object.assign(p, { status: 'open', totals: null, approvedAt: null, approvedBy: null });
      h.audit('commission.reopen', a.month, before, 'open');
      return {};
    },
  },
  'commission.adjust': {
    cap: 'commissionRun',
    run: (s, h, a) => {
      if (!isMonth(a.month) || !byId(s.staff, a.staffId)) return fail('Choose a person and a month.');
      const amount = Math.round(Number(a.amount));
      const reason = str(a.reason, 200);
      if (!amount || !reason) return fail('Enter an amount (negative to deduct) and a reason.');
      const p = period(s, a.month);
      if (p.status === 'approved') return fail('This month is approved. The owner must reopen it first.');
      p.adjustments.push({ id: uid('adj'), staffId: a.staffId, amount, reason, by: h.user.id, ts: nowTs() });
      if (p.status === 'closed') p.totals[a.staffId] = (p.totals[a.staffId] || 0) + amount;
      h.audit('commission.adjust', `${name(s, a.staffId)} · ${a.month}`, '—', `${naira(amount)} · ${reason}`);
      return {};
    },
  },
  'commission.query': {
    cap: 'commissions',
    run: (s, h, a) => {
      if (!isMonth(a.month)) return fail('Choose a month.');
      const staffId = own(h.user, 'commissions') ? h.user.id : a.staffId || h.user.id;
      const text = str(a.text, 500);
      if (!text) return fail('Say what looks wrong.');
      const p = period(s, a.month);
      if (p.status === 'approved') return fail('This month is approved and paid. Talk to Finance.');
      p.queries.push({ id: uid('cq'), staffId, ref: str(a.ref, 60), item: str(a.item, 120), text, status: 'open', by: h.user.id, ts: nowTs(), answer: null });
      return {};
    },
  },
  'commission.resolve': {
    cap: 'commissionRun',
    run: (s, h, a) => {
      const p = (s.commissionPeriods || []).find((x) => x.id === a.month);
      const q = p?.queries.find((x) => x.id === a.queryId);
      if (!q || q.status !== 'open') return fail('Query not found.');
      const answer = str(a.answer, 500);
      if (!answer) return fail('Write an answer.');
      const amount = Math.round(Number(a.amount) || 0);
      if (amount) {
        p.adjustments.push({ id: uid('adj'), staffId: q.staffId, amount, reason: `Query: ${q.text.slice(0, 60)}`, by: h.user.id, ts: nowTs() });
        if (p.status === 'closed') p.totals[q.staffId] = (p.totals[q.staffId] || 0) + amount;
      }
      Object.assign(q, { status: amount ? 'adjusted' : 'answered', answer, answeredBy: h.user.id, answeredAt: nowTs(), amount });
      h.audit('commission.query', `${name(s, q.staffId)} · ${a.month}`, q.text.slice(0, 40), amount ? naira(amount) : 'no change');
      return {};
    },
  },

  /* ---------- Procedure library (§10) ---------- */
  'procedure.save': {
    cap: 'procedures', edit: true,
    run: (s, h, a) => {
      const f = a.fields || {};
      const p = byId(s.procedures, a.id);
      if (!p) return fail('Procedure not found.');
      const steps = (Array.isArray(f.steps) ? f.steps : []).map((x) => ({ text: str(x.text, 300), mins: Math.max(0, Math.round(Number(x.mins) || 0)) })).filter((x) => x.text).slice(0, 40);
      if (!steps.length) return fail('Add at least one step.');
      const status = f.status === 'draft' ? 'draft' : 'active';
      if (status === 'active' && !str(f.aftercare)) return fail('Add aftercare instructions before approving the protocol.');
      const note = str(f.note, 200);
      if (p.status === 'active' && !note) return fail('Say what changed. Staff see this when they read the new version.');
      p.history = [...(p.history || []), { version: p.version, approvedBy: p.approvedBy, effectiveFrom: p.effectiveFrom, note: p.changeNote || 'First version', steps: p.steps.length }].slice(-20);
      Object.assign(p, {
        code: str(f.code, 20), category: PROC_CATEGORIES.includes(f.category) ? f.category : p.category, desc: str(f.desc, 1500),
        indications: lines(f.indications), contraindications: lines(f.contraindications), fitzpatrick: str(f.fitzpatrick, 60),
        certification: str(f.certification, 80) || null, equipment: str(f.equipment, 120), prep: lines(f.prep), checklist: lines(f.checklist), steps,
        aftercare: str(f.aftercare, 2000), warning: str(f.warning, 500), downtime: str(f.downtime, 200),
        patchTest: { required: !!f.patchRequired, waitHours: Math.max(0, Math.round(Number(f.patchWait) || 0)) },
        photos: !!f.photos, sessions: Math.max(1, Math.round(Number(f.sessions) || 1)), intervalDays: Math.max(0, Math.round(Number(f.intervalDays) || 0)),
        status, version: p.version + 1, approvedBy: status === 'active' ? h.user.id : null, effectiveFrom: h.now.today, changeNote: note || 'First approved version',
      });
      h.audit('procedure.version', p.name, `v${p.version - 1}`, `v${p.version} · ${p.changeNote}`);
      return { version: p.version };
    },
  },
  'procedure.ack': {
    cap: null, check: (s, u) => (can(u.role, 'procedures') ? null : 'Not allowed.'),
    run: (s, h, a) => {
      const p = byId(s.procedures, a.id);
      if (!p || p.status !== 'active') return fail('Procedure not found.');
      if ((p.acks || []).some((x) => x.staffId === h.user.id && x.version === p.version)) return {};
      (p.acks ||= []).push({ staffId: h.user.id, version: p.version, ts: nowTs() });
      return {};
    },
  },

  /* ---------- ERM core (§11) ---------- */
  'staff.hr': {
    cap: 'hr', edit: true,
    run: (s, h, a) => {
      const st = byId(s.staff, a.id);
      if (!st) return fail('Person not found.');
      const f = a.fields || {};
      const hr = (st.hr ||= {});
      const before = JSON.stringify({ title: st.title, ...hr });
      if (str(f.title)) st.title = str(f.title, 80);
      Object.assign(hr, {
        department: str(f.department, 60) || hr.department, branchId: (s.branches || []).some((b) => b.id === f.branchId) ? f.branchId : hr.branchId,
        managerId: f.managerId && byId(s.staff, f.managerId) && f.managerId !== st.id ? f.managerId : f.managerId === '' ? null : hr.managerId,
        type: str(f.type, 30) || hr.type, grade: str(f.grade, 30), startDate: isDate(f.startDate) ? f.startDate : hr.startDate,
        probationEnd: isDate(f.probationEnd) ? f.probationEnd : hr.probationEnd, emergency: { name: str(f.emergencyName, 80), phone: str(f.emergencyPhone, 30) },
      });
      if (JSON.stringify({ title: st.title, ...hr }) !== before) h.audit('staff.record', st.name, '—', 'HR record updated');
      return {};
    },
  },
  'staff.doc': {
    cap: 'hr', edit: true,
    run: (s, h, a) => {
      const st = byId(s.staff, a.id);
      if (!st?.hr) return fail('Person not found.');
      st.hr.documents ||= [];
      if (a.remove) { st.hr.documents = st.hr.documents.filter((d) => d.id !== a.remove); return {}; }
      const dname = str(a.name, 100);
      if (!dname) return fail('Name the document.');
      st.hr.documents.push({ id: uid('doc'), name: dname, expires: isDate(a.expires) ? a.expires : null, added: h.now.today });
      h.audit('staff.document', st.name, '—', dname);
      return {};
    },
  },
  'staff.cert': {
    cap: null, check: roleIn('owner', 'hr', 'manager'),
    run: (s, h, a) => {
      const st = byId(s.staff, a.id);
      if (!st) return fail('Person not found.');
      st.certifications ||= [];
      if (a.remove) { st.certifications = st.certifications.filter((c) => c.name !== a.remove); h.audit('staff.cert.remove', st.name, a.remove, '—'); return {}; }
      const cname = str(a.name, 80);
      if (!cname) return fail('Name the certification.');
      const expires = isDate(a.expires) ? a.expires : null;
      const c = st.certifications.find((x) => x.name === cname);
      if (c) c.expires = expires; else st.certifications.push({ name: cname, expires });
      h.audit('staff.cert', st.name, '—', `${cname}${expires ? ` until ${expires}` : ''}`);
      return {};
    },
  },
  'staff.probation': {
    cap: 'hr', edit: true,
    run: (s, h, a) => {
      const st = byId(s.staff, a.id);
      if (!st?.hr || st.hr.confirmedOn) return fail('Not on probation.');
      if (a.outcome === 'confirm') { st.hr.confirmedOn = h.now.today; h.audit('staff.confirmed', st.name, 'probation', 'confirmed'); return {}; }
      if (a.outcome === 'extend') {
        if (st.hr.probationExtended) return fail('Probation can only be extended once.');
        st.hr.probationEnd = addDays(st.hr.probationEnd || h.now.today, 90); st.hr.probationExtended = true;
        h.audit('staff.probation.extend', st.name, '—', st.hr.probationEnd); return {};
      }
      return fail('Choose confirm or extend.');
    },
  },
  'attendance.clock': {
    cap: 'attendance',
    run: (s, h) => {
      const u = h.user;
      s.attendance ||= [];
      const today = h.now.today;
      const rec = s.attendance.find((x) => x.staffId === u.id && x.date === today);
      const ts = nowTs();
      if (rec && !rec.out) { rec.out = ts; return { out: true }; }
      if (rec) return fail('You have already clocked out today.');
      const sh = shiftRecord(s, u.id, today);
      const start = sh?.type === 'work' ? sh.start : null;
      const late = start == null ? 0 : Math.max(0, minsOfDay(ts) - start - GRACE_MINS);
      s.attendance.unshift({ id: uid('at'), staffId: u.id, date: today, in: ts, out: null, lateMins: late, status: start == null ? 'unscheduled' : late ? 'late' : 'ok', note: '' });
      return { late, unscheduled: start == null };
    },
  },
  'attendance.explain': {
    cap: 'attendance',
    run: (s, h, a) => {
      const r = byId(s.attendance, a.id);
      if (!r || r.staffId !== h.user.id) return fail('Record not found.');
      const note = str(a.note, 300);
      if (!note) return fail('Write a short explanation.');
      r.note = note; r.explained = true;
      return {};
    },
  },
  'attendance.decide': {
    cap: null, check: roleIn('owner', 'manager', 'hr'),
    run: (s, h, a) => {
      const r = byId(s.attendance, a.id);
      if (!r || !['late', 'unscheduled'].includes(r.status)) return fail('Nothing to decide.');
      r.status = a.approve ? 'excused' : 'unexcused';
      r.decidedBy = h.user.id;
      h.audit('attendance.decide', `${name(s, r.staffId)} · ${r.date}`, `${r.lateMins} min late`, r.status);
      return {};
    },
  },
};

function OPEN(l) { return !['won', 'lost'].includes(l.stage); }
