/**
 * System 1 upgrade: CRM rhythm and follow-ups, loyalty tiers, clinical records, equipment,
 * skin concerns, course intakes and dental patient files.
 *
 * `migrateSystem1(state, opts)` only adds what is missing, so it is safe to run on every start.
 * Sample records are added in demo mode only, once.
 */
import { migrateProgress } from './progress.js';
import { addDays } from '../lib/format.js';
import { CRM_DEFAULTS } from '../lib/crm.js';

const EQUIPMENT = [
  { id: 'eq_hydra', name: 'HydraFacial machine', branchId: 'br_spa', qty: 1, status: 'ok', note: '' },
  { id: 'eq_steam', name: 'Herbal steam tent', branchId: 'br_spa', qty: 1, status: 'ok', note: '' },
  { id: 'eq_iv', name: 'IV drip stand & infusion pump', branchId: 'br_derma', qty: 2, status: 'ok', note: '' },
  { id: 'eq_dental_chair', name: 'Dental chair & delivery unit', branchId: 'br_dental', qty: 1, status: 'ok', note: '' },
];
const SERVICE_EQUIPMENT = { sv_hydra45: ['eq_hydra'], sv_steam30: ['eq_steam'], sv_iv_white: ['eq_iv'], sv_iv_glow: ['eq_iv'], sv_iv_bright: ['eq_iv'] };
const CONCERNS = {
  pr_k_acne: ['Acne', 'Pimples'], pr_k_pimple: ['Pimples', 'Acne'], pr_k_scab: ['Body scabs & infections'],
  pr_k_fade: ['Discolouration'], pr_k_glow: ['Dry & dull skin', 'Discolouration'], pr_k_soap: ['Acne'],
};
const COLLECTIONS = ['outbox', 'calls', 'loyaltyLog', 'consents', 'treatmentRecords', 'equipment', 'dentalFiles', 'dentalRequests'];

/** Next Monday on or after a date. */
const monday = (d) => { const dow = new Date(`${d}T00:00:00`).getDay(); return addDays(d, (8 - dow) % 7); };

export function migrateSystem1(s, opts = {}) {
  const base = migrateBase(s, opts);
  return migrateProgress(s, opts) || base;
}

function migrateBase(s, { today, demo = true } = {}) {
  let changed = false;
  for (const c of COLLECTIONS) if (!Array.isArray(s[c])) { s[c] = []; changed = true; }
  s.settings ||= {};
  for (const [k, v] of Object.entries(CRM_DEFAULTS)) if (s.settings[k] === undefined) { s.settings[k] = v; changed = true; }

  // Promo codes used by the birthday and win-back messages
  s.promotions ||= [];
  if (!s.promotions.some((p) => p.code === 'BDAY15')) {
    s.promotions.push({ id: 'pm_bday15', code: 'BDAY15', type: 'percent', value: 15, desc: 'Birthday treat — 15% off any treatment', uses: 0, limit: 0, active: true, ends: addDays(today, 3650) });
    changed = true;
  }
  const wb = s.promotions.find((p) => p.code === 'WELCOMEBACK');
  if (!wb) { s.promotions.push({ id: 'pm_welcomeback', code: 'WELCOMEBACK', type: 'fixed', value: 5000, desc: 'Win-back — ₦5,000 off next visit', uses: 0, limit: 0, active: true, ends: addDays(today, 3650) }); changed = true; }
  else if (wb.ends < addDays(today, 60)) { wb.ends = addDays(today, 3650); changed = true; }

  // Equipment, and which services need it
  for (const e of EQUIPMENT) if (!s.equipment.some((x) => x.id === e.id)) { s.equipment.push({ ...e }); changed = true; }
  for (const sv of s.services) {
    if (Array.isArray(sv.equipment)) continue;
    sv.equipment = SERVICE_EQUIPMENT[sv.id] ?? (sv.category === 'Dental' ? ['eq_dental_chair'] : []);
    changed = true;
  }

  // Skin concerns on Skincare Kitchen products
  for (const p of s.products) {
    if (p.branchId !== 'br_kitchen' || Array.isArray(p.concerns)) continue;
    p.concerns = CONCERNS[p.id] ?? ['Other'];
    changed = true;
  }

  // Course intakes (dates and seats)
  for (const [i, c] of (s.courses || []).entries()) {
    if (Array.isArray(c.intakes)) continue;
    const first = monday(addDays(today, 7 + i * 7));
    c.intakes = [
      { id: `in_${c.id}_1`, start: first, capacity: [12, 10, 8][i % 3] },
      { id: `in_${c.id}_2`, start: addDays(first, Math.max(6, c.weeks || 4) * 7 + 14), capacity: [12, 10, 8][i % 3] },
    ];
    changed = true;
  }
  for (const st of s.students || []) {
    if (st.intakeId !== undefined) continue;
    const c = (s.courses || []).find((x) => x.id === st.courseId);
    if (c && st.startedAt) {
      // Students who already started get an intake for their start date.
      let it = c.intakes.find((x) => x.start === st.startedAt);
      if (!it) { it = { id: `in_${c.id}_${st.startedAt}`, start: st.startedAt, capacity: 10 }; c.intakes.push(it); c.intakes.sort((a, b) => (a.start < b.start ? -1 : 1)); }
      st.intakeId = it.id;
    } else st.intakeId = null;
    changed = true;
  }

  if (demo && !s.system1Demo) {
    s.system1Demo = today;
    const cl = s.clients || [];
    const pick = (i) => cl[i % Math.max(1, cl.length)];
    // Referrals: clients who came by referral were referred by a regular.
    const referrers = [pick(0), pick(4), pick(11)].filter(Boolean);
    cl.filter((c) => c.source === 'Referral' && !c.referredBy).slice(0, 6).forEach((c, i) => {
      const r = referrers[i % referrers.length];
      if (r && r.id !== c.id) { c.referredBy = r.id; c.referralRewarded = (s.sales || []).some((x) => x.clientId === c.id); }
    });

    // Derma: consent forms and treatment notes
    const nurse = 'st_nkechi';
    const [a, b, c2, d] = [pick(2), pick(6), pick(8), pick(13)];
    const consent = (client, form, ago) => ({ id: `cs_demo_${client.id}_${form}`, clientId: client.id, form, signedAt: addDays(today, -ago), expiresAt: addDays(today, 365 - ago), method: 'paper', notes: '', by: nurse, ts: Date.now() - ago * 86400000, revokedAt: null });
    if (a && b && c2 && d) {
      s.consents.push(consent(a, 'weight', 35), consent(b, 'weight', 21), consent(c2, 'iv', 28), consent(d, 'iv', 350)); // the last one expires in about two weeks
      const rec = (id, client, programme, ago, note, extra = {}) => ({ id, clientId: client.id, programme, date: addDays(today, -ago), serviceId: null, bookingId: null, note, weightKg: null, waistCm: null, followUpOn: null, followUpDone: false, by: nurse, ts: Date.now() - ago * 86400000, ...extra });
      s.treatmentRecords.push(
        rec('tr_demo_1', a, 'weight', 35, 'Starting weight recorded. Diet plan and weekly injection explained. No side effects reported.', { serviceId: 'sv_wl_consult', weightKg: 94.2, waistCm: 104, followUpDone: true, followUpOn: addDays(today, -28) }),
        rec('tr_demo_2', a, 'weight', 28, 'First injection given. Mild nausea for a day, now fine.', { serviceId: 'sv_wl_inject', weightKg: 92.8, waistCm: 102, followUpOn: addDays(today, -21), followUpDone: true }),
        rec('tr_demo_3', a, 'weight', 14, 'Good progress. Eating smaller portions. Continue weekly dose.', { serviceId: 'sv_wl_inject', weightKg: 90.1, waistCm: 99, followUpOn: addDays(today, -2) }),
        rec('tr_demo_4', b, 'weight', 21, 'Consultation done. BP normal. Started programme.', { serviceId: 'sv_wl_consult', weightKg: 101.5, waistCm: 110, followUpOn: addDays(today, 3) }),
        rec('tr_demo_5', c2, 'iv', 28, 'Session 1 of 8, glutathione drip. Tolerated well, cannula left arm.', { serviceId: 'sv_iv_white', followUpOn: addDays(today, -14), followUpDone: true }),
        rec('tr_demo_6', c2, 'iv', 14, 'Session 2 of 8. Client reports brighter skin on face. Next session in 2 weeks.', { serviceId: 'sv_iv_white', followUpOn: today }),
      );
    }

    // Dental: files and appointment requests waiting for the opening
    const dental = s.branches?.find((x) => x.id === 'br_dental');
    const [p1, p2, p3] = [pick(3), pick(9), pick(15)];
    if (dental?.planned?.length && p1 && p2 && p3) {
      s.dentalFiles.push(
        { id: 'df_demo_1', clientId: p1.id, createdAt: addDays(today, -6), by: 'st_blessing', medicalHistory: 'High blood pressure, controlled.', medications: 'Amlodipine 5 mg daily', dentalHistory: 'Last check-up about 3 years ago. One filling.', concerns: 'Sensitive lower teeth, wants a check-up and cleaning.', lastDentalVisit: '2023', notes: '', updatedAt: Date.now() - 6 * 86400000 },
        { id: 'df_demo_2', clientId: p2.id, createdAt: addDays(today, -2), by: 'st_joy', medicalHistory: 'None reported.', medications: 'None', dentalHistory: 'Braces as a teenager.', concerns: 'Wants teeth whitening before her wedding in March.', lastDentalVisit: '2025', notes: '', updatedAt: Date.now() - 2 * 86400000 },
      );
      const planned = (i) => dental.planned[i % dental.planned.length].id;
      s.dentalRequests.push(
        { id: 'dr_demo_1', clientId: p1.id, plannedId: planned(0), preferredDate: null, timeOfDay: 'morning', note: 'Check-up and scaling together if possible.', status: 'waiting', createdAt: addDays(today, -6), by: 'st_blessing', bookingId: null },
        { id: 'dr_demo_2', clientId: p2.id, plannedId: planned(3), preferredDate: null, timeOfDay: 'afternoon', note: 'Before March.', status: 'waiting', createdAt: addDays(today, -2), by: 'st_joy', bookingId: null },
        { id: 'dr_demo_3', clientId: p3.id, plannedId: planned(0), preferredDate: null, timeOfDay: 'any', note: 'Asked at the spa desk.', status: 'waiting', createdAt: addDays(today, -1), by: 'st_joy', bookingId: null },
      );
    }
    changed = true;
  }
  return changed;
}
