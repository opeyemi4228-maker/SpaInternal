/**
 * Internal Platform Specification, phase 1: sales & client ownership, commissions, procedure
 * library and ERM core. `migrateEsb2(state, opts)` only adds what is missing, so it is safe to run
 * on every start. Sample data is added in demo mode only, once.
 */
import { addDays } from '../lib/format.js';
import { defaultRules } from '../lib/sales.js';
import { PROTOCOLS, draftProtocol } from './procedures.js';

const COLLECTIONS = ['leads', 'ownershipLog', 'commissionPeriods', 'targets', 'procedures', 'attendance'];

const NEW_STAFF = [
  { id: 'st_amaka', name: 'Amaka Eze', role: 'sales', title: 'Senior Client Advisor', level: 'Senior', gender: 'F', phone: '+234 802 555 3101', email: 'amaka@rejuvenatingspa.ng', joined: '2023-06-01' },
  { id: 'st_kunle', name: 'Kunle Bakare', role: 'sales', title: 'Client Advisor', level: 'Associate', gender: 'M', phone: '+234 803 555 3102', email: 'kunle@rejuvenatingspa.ng', joined: '2025-02-10' },
  { id: 'st_ngozi', name: 'Ngozi Obi', role: 'hr', title: 'HR Manager', level: 'Manager', gender: 'F', phone: '+234 806 555 3103', email: 'ngozi@rejuvenatingspa.ng', joined: '2024-01-08' },
];

const DEPT = { owner: 'Management', manager: 'Operations', frontdesk: 'Operations', therapist: 'Clinical', attendant: 'Operations', inventory: 'Procurement & Stores', accountant: 'Finance', sales: 'Sales & Client Relations', hr: 'Human Resources' };
export const DEPARTMENTS = ['Management', 'Sales & Client Relations', 'Clinical', 'Operations', 'Marketing & Digital', 'Finance', 'Human Resources', 'Procurement & Stores', 'Customer Experience', 'Training & Academy'];
export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'NYSC'];

/** A new employee's HR record (§11.4), so documents, probation and reporting lines work from day one. */
export function hrRecord(s, st, today) {
  const manager = s.staff.find((x) => x.role === 'manager')?.id ?? null;
  const owner = s.staff.find((x) => x.role === 'owner')?.id ?? null;
  return {
    department: DEPT[st.role] ?? 'Operations', branchId: (st.skills || []).includes('iv') ? 'br_derma' : 'br_spa',
    managerId: st.role === 'owner' ? null : ['manager', 'hr', 'accountant'].includes(st.role) ? owner : manager,
    type: 'Full-time', startDate: st.joined ?? today, probationEnd: addDays(st.joined ?? today, 90),
    status: 'active', emergency: { name: '', phone: '' }, documents: [], grade: st.level ?? '',
  };
}

export function migrateEsb2(s, { today, demo = true, staffSecret } = {}) {
  let changed = false;
  for (const c of COLLECTIONS) if (!Array.isArray(s[c])) { s[c] = []; changed = true; }
  if (!s.commissionRules) { s.commissionRules = { versions: [defaultRules(s.settings || {}, '2020-01-01')] }; changed = true; }

  // People the specification adds: client advisors and HR
  for (const n of NEW_STAFF) {
    if (s.staff.some((x) => x.id === n.id)) continue;
    s.staff.push({ active: true, skills: [], certifications: [], commissionPlan: null, pattern: { tmpl: 'early', start: 540, end: 1020, off: [0] }, ...n, ...(staffSecret ? staffSecret(n) : {}) });
    changed = true;
  }

  // Every employee gets an HR record (§11.4)
  const owner = s.staff.find((x) => x.role === 'owner')?.id ?? null;
  for (const st of s.staff) {
    if (st.hr) continue;
    st.hr = hrRecord(s, st, today);
    // Probation that ended before this record existed counts as passed.
    if (st.hr.probationEnd < today) st.hr.confirmedOn = st.hr.probationEnd;
    changed = true;
  }

  // Procedure library: every service has an entry (§10)
  for (const sv of s.services || []) {
    if (s.procedures.some((p) => p.serviceId === sv.id)) continue;
    const base = PROTOCOLS.find((p) => p.serviceId === sv.id) ?? draftProtocol(sv);
    s.procedures.push({
      id: `pc_${sv.id}`, name: sv.name, version: 1, status: base.draft ? 'draft' : 'active', certification: null, equipment: '', settings: [], patchTest: { required: false, waitHours: 0 }, homeCare: [],
      ...structuredClone(base), steps: base.steps.map(([text, mins]) => ({ text, mins })), products: (base.products || []).map(([productId, qty]) => ({ productId, qty })),
      approvedBy: base.draft ? null : owner, effectiveFrom: today, history: [], acks: [],
    });
    delete s.procedures[s.procedures.length - 1].draft;
    changed = true;
  }

  if (!demo || s.esb2Seeded) return changed;
  s.esb2Seeded = true;

  // Certifications the sample protocols ask for
  const cert = (id, name, expires = null) => { const st = s.staff.find((x) => x.id === id); if (st && !st.certifications.some((c) => c.name === name)) st.certifications.push({ name, expires }); };
  cert('st_chiamaka', 'HydraFacial Certified', addDays(today, 240));
  cert('st_aisha', 'HydraFacial Certified', addDays(today, 21)); // expiring soon: shows up in HR alerts
  cert('st_tolu', 'Prenatal Massage Certificate', addDays(today, 400));
  cert('st_ifeoma', 'Prenatal Massage Certificate', addDays(today, -5)); // lapsed: can no longer be booked for it
  const nk = s.staff.find((x) => x.id === 'st_nkechi');
  if (nk?.hr) nk.hr.documents = [{ id: 'doc_rn', name: 'Nursing & Midwifery Council licence', expires: addDays(today, 26) }];
  for (const st of s.staff) if (st.hr && !st.hr.emergency.name) st.hr.emergency = { name: 'Next of kin on file', phone: '+234 800 000 0000' };
  const kunle = s.staff.find((x) => x.id === 'st_kunle');
  if (kunle?.hr) { kunle.hr.probationEnd = addDays(today, 12); kunle.hr.confirmedOn = null; }

  // Client ownership: every client has an advisor; the newest few wait in the unassigned queue (§6)
  const advisors = ['st_amaka', 'st_kunle'];
  const newest = [...s.clients].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 6).map((c) => c.id);
  s.clients.forEach((c, i) => { if (c.ownerId === undefined) c.ownerId = newest.includes(c.id) ? null : advisors[i % 3 === 2 ? 1 : 0]; });
  // Sales made by the advisors at the desk (so split credit shows)
  for (const sale of s.sales) {
    if (sale.sellerId !== undefined) continue;
    const owner = s.clients.find((c) => c.id === sale.clientId)?.ownerId ?? null;
    sale.ownerId = owner;
    const n = Number(String(sale.receipt).slice(3)) || 0;
    sale.sellerId = n % 9 === 0 ? (owner === 'st_amaka' ? 'st_kunle' : 'st_amaka') : owner;
  }

  // Targets this month and last (§5.6)
  const month = today.slice(0, 7);
  const prev = addDays(`${month}-01`, -1).slice(0, 7);
  for (const m of [prev, month]) for (const [id, v] of [['st_amaka', 18000000], ['st_kunle', 11000000]]) s.targets.push({ id: `tg_${id}_${m}`, staffId: id, month: m, value: v });

  // Pipeline (§5.3)
  const LEADS = [
    ['Temi Adewale', '+234 809 111 2001', 'Instagram', 'new', 'Acne and dark marks', 0, null, 0],
    ['Ifeanyi Nwachukwu', '+234 809 111 2002', 'WhatsApp', 'new', 'Wants the IV glow drip before her wedding', 0, 'st_amaka', 0],
    ['Bukola Salami', '+234 809 111 2003', 'Website', 'contacted', 'Melasma on cheeks', 180000, 'st_amaka', -1],
    ['Hauwa Musa', '+234 809 111 2004', 'Referral', 'booked', 'Ageing skin, referred by a VIP client', 350000, 'st_kunle', 1],
    ['Chinonso Obi', '+234 809 111 2005', 'TikTok', 'consulted', 'Back acne', 240000, 'st_kunle', 0],
    ['Lola Bankole', '+234 809 111 2006', 'Walk-in', 'quoted', 'Hydrafacial course (6 sessions)', 420000, 'st_amaka', 2],
    ['Grace Etim', '+234 809 111 2007', 'Event', 'quoted', 'Weight-loss programme', 600000, 'st_amaka', -2],
    ['Sandra Ugo', '+234 809 111 2008', 'Instagram', 'won', 'Glow facial package', 210000, 'st_kunle', null],
    ['Patience Okoro', '+234 809 111 2009', 'Facebook', 'lost', 'Laser hair removal', 300000, 'st_kunle', null],
  ];
  LEADS.forEach(([name, phone, source, stage, concern, value, ownerId, next], i) => {
    s.leads.push({
      id: `ld_demo_${i + 1}`, name, phone, email: '', source, stage, concern, value, ownerId, branchId: 'br_spa', clientId: null,
      nextAction: next == null ? null : { date: addDays(today, next), text: ['Call back', 'Send the treatment plan', 'Confirm consultation', 'Follow up on quote'][i % 4] },
      lostReason: stage === 'lost' ? 'Price' : null, createdAt: new Date(`${addDays(today, -(i + 1))}T10:00:00+01:00`).getTime(), history: [{ stage, ts: Date.now(), by: ownerId }],
    });
  });

  // Attendance for the last 10 days (§11.9)
  let seed = 7;
  const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let d = -10; d <= -1; d++) {
    const date = addDays(today, d);
    const dow = new Date(`${date}T00:00:00`).getDay();
    for (const st of s.staff) {
      if (st.role === 'owner' || st.active === false) continue;
      const shift = s.shifts?.find((x) => x.staffId === st.id && x.date === date);
      const start = shift ? (shift.type === 'work' ? shift.start : null) : (st.pattern && !(st.pattern.off || []).includes(dow) ? st.pattern.start : null);
      if (start == null) continue;
      const roll = r();
      if (roll < 0.03) continue; // absent
      const late = roll > 0.9 ? 15 + Math.round(r() * 30) : 0;
      const inM = start - 8 + Math.round(r() * 12) + late;
      const ts = (m) => new Date(`${date}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00+01:00`).getTime();
      s.attendance.push({ id: `at_${st.id}_${date}`, staffId: st.id, date, in: ts(inM), out: ts(inM + 8 * 60 + Math.round(r() * 60)), lateMins: Math.max(0, inM - start - 10), status: inM - start > 10 ? (roll > 0.95 ? 'excused' : 'late') : 'ok', note: roll > 0.95 ? 'Traffic on Third Mainland Bridge' : '' });
    }
  }
  return true;
}
