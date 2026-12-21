/**
 * ESB Brand: the parent brand and its five branches.
 *
 * `migrateEsb(state, opts)` brings any database (new or existing) up to the ESB Brand structure.
 * It only adds what is missing, so it is safe to run on every start.
 */
import { addDays } from '../lib/format.js';
import { migrateTasks } from './tasks.js';
import { migrateEsb2 } from './esb2.js';

export const BRAND = { name: 'ESB Brand', tagline: 'Skin, wellness and beauty under one brand' };

export const BRANCHES = [
  {
    id: 'br_derma', key: 'derma', order: 1, path: '/derma', icon: 'Syringe', tone: 3,
    name: 'Derma Aesthetics & Pharmaceuticals', short: 'Derma Aesthetics', aka: [],
    tagline: 'Pharmaceutical products, weight-loss programmes and IV skin treatments',
    offers: ['Weight-loss products & injections', 'IV skin whitening', 'IV glow', 'IV brightening', 'Pharmaceutical skincare'],
    status: 'open',
  },
  {
    id: 'br_kitchen', key: 'kitchen', order: 2, path: '/kitchen', icon: 'FlaskConical', tone: 2,
    name: 'Skincare Kitchen', short: 'Skincare Kitchen', aka: ['Skin Clinic'],
    tagline: 'Our own handmade creams and treatments for skin problems',
    offers: ['Acne', 'Body scabs & infections', 'Pimples', 'Discolouration', 'Other skin conditions'],
    status: 'open',
  },
  {
    id: 'br_spa', key: 'spa', order: 3, path: '/', icon: 'Flower2', tone: 1,
    name: 'Rejuvenating Spa & Aesthetics', short: 'Rejuvenating Spa', aka: [],
    tagline: 'Massage, scrubs, steaming, skin analysis, facials and waxing',
    offers: ['Body massage', 'Body scrub', 'Body steaming', 'Skin analysis', 'Facials', 'Waxing'],
    status: 'open',
  },
  {
    id: 'br_dental', key: 'dental', order: 4, path: '/dental', icon: 'Smile', tone: 5,
    name: 'Dental Clinic', short: 'Dental Clinic', aka: [],
    tagline: 'Dental procedures and patient care',
    offers: ['Check-ups', 'Scaling & polishing', 'Fillings', 'Whitening', 'Extractions'],
    status: 'setup',
    launch: [
      ['Treatment room prepared', true], ['Dental chair and unit installed', true], ['Sterilisation equipment in place', true], ['Dental X-ray in place', true],
      ['Hire a licensed dentist', false], ['Hire a dental assistant', false], ['Register the clinic with the regulator', false], ['Stock dental consumables', false],
      ['Confirm treatment prices', false], ['Announce the opening to clients', false],
    ],
    equipment: ['Dental chair & delivery unit', 'Autoclave (steriliser)', 'Intra-oral X-ray', 'Ultrasonic scaler', 'Curing light', 'Suction unit'],
    planned: [
      ['Dental check-up & consultation', 30, 15000], ['Scaling & polishing', 45, 35000], ['Tooth-coloured filling', 45, 40000],
      ['Teeth whitening', 60, 120000], ['Simple extraction', 30, 30000],
    ],
  },
  {
    id: 'br_institute', key: 'institute', order: 5, path: '/institute', icon: 'GraduationCap', tone: 4,
    name: 'Skin Institute', short: 'Skin Institute', aka: ['Skin Clinic Institute'],
    tagline: 'Training and teaching students about skin',
    offers: ['Skincare foundations', 'Professional aesthetics', 'Product formulation'],
    status: 'open',
  },
];

export const branchOf = (state, id) => state.branches?.find((b) => b.id === id) ?? null;

/* ---------------- Catalogue additions ---------------- */
const svc = (o) => ({ buffer: 15, online: true, deposit: o.price >= 40000 ? 'online' : 'none', contraindications: [], description: '', recipe: [], ...o, recipe: (o.recipe ?? []).map(([productId, qty]) => ({ productId, qty })) });

const NEW_SERVICES = [
  // Derma Aesthetics & Pharmaceuticals
  svc({ id: 'sv_iv_white', branchId: 'br_derma', name: 'IV Skin Whitening Drip', category: 'IV Treatments', duration: 45, price: 85000, skill: 'iv', roomTypes: ['clinic'], contraindications: ['pregnancy', 'kidney disease'], recipe: [['pr_iv_gluta', 1], ['pr_iv_kit', 1]], description: 'Glutathione infusion given by our aesthetic nurse. A course of 6–10 sessions is usual.' }),
  svc({ id: 'sv_iv_glow', branchId: 'br_derma', name: 'IV Glow Drip', category: 'IV Treatments', duration: 45, price: 65000, skill: 'iv', roomTypes: ['clinic'], contraindications: ['pregnancy'], recipe: [['pr_iv_vitc', 1], ['pr_iv_kit', 1]], description: 'Vitamin C and biotin drip for radiance and hydration.' }),
  svc({ id: 'sv_iv_bright', branchId: 'br_derma', name: 'IV Brightening Drip', category: 'IV Treatments', duration: 45, price: 75000, skill: 'iv', roomTypes: ['clinic'], contraindications: ['pregnancy'], recipe: [['pr_iv_gluta', 1], ['pr_iv_vitc', 1], ['pr_iv_kit', 1]], description: 'Combined glutathione and vitamin C drip to even out skin tone.' }),
  svc({ id: 'sv_wl_consult', branchId: 'br_derma', name: 'Weight-Loss Consultation', category: 'Weight Loss', duration: 30, price: 15000, skill: 'iv', roomTypes: ['clinic'], description: 'Weigh-in, health questions and a personal plan. Needed before starting injections.' }),
  svc({ id: 'sv_wl_inject', branchId: 'br_derma', name: 'Weight-Loss Injection (weekly)', category: 'Weight Loss', duration: 15, price: 45000, skill: 'iv', roomTypes: ['clinic'], buffer: 10, contraindications: ['pregnancy', 'diabetes on insulin'], recipe: [['pr_wl_pen', 1]], description: 'Weekly injection with a weigh-in, as part of a supervised programme.' }),
  // Skincare Kitchen
  svc({ id: 'sv_kitchen_consult', branchId: 'br_kitchen', name: 'Skin Problem Consultation', category: 'Skin Clinic', duration: 30, price: 10000, skill: 'derma', roomTypes: ['clinic'], description: 'We look at the problem (acne, scabs, pimples, discolouration) and prescribe creams from the Skincare Kitchen.' }),
  // Rejuvenating Spa: the two offers from the voice note that were missing
  svc({ id: 'sv_steam30', branchId: 'br_spa', name: 'Body Steaming', category: 'Body Treatments', duration: 30, price: 15000, skill: 'body', roomTypes: ['treatment'], recipe: [['pr_sheets', 1], ['pr_tea', 1]], description: 'Herbal steam to open the pores and relax the body. Lovely before a scrub.' }),
  svc({ id: 'sv_analysis30', branchId: 'br_spa', name: 'Skin Analysis', category: 'Facials', duration: 30, price: 10000, skill: 'facial', roomTypes: ['facial'], description: 'A close look at your skin type and concerns, with a written routine to follow.' }),
];

const prod = (o) => ({ unit: 'pcs', price: 0, stock: 0, reorder: 5, ...o });
const NEW_PRODUCTS = [
  // Derma Aesthetics & Pharmaceuticals: retail
  prod({ id: 'pr_wl_caps', branchId: 'br_derma', name: 'Slim-Fit Weight-Loss Capsules (30 days)', brand: 'ESB Derma', type: 'retail', category: 'Weight Loss', price: 38000, cost: 16000, stock: 18, reorder: 8, supplierId: 'sp_pharma', shelfDays: 300 }),
  prod({ id: 'pr_detox_tea', branchId: 'br_derma', name: 'Metabolic Detox Tea (28 sachets)', brand: 'ESB Derma', type: 'retail', category: 'Weight Loss', price: 18000, cost: 6500, stock: 24, reorder: 10, supplierId: 'sp_pharma', shelfDays: 360 }),
  prod({ id: 'pr_gluta_caps', branchId: 'br_derma', name: 'Glutathione Skin Brightening Capsules', brand: 'ESB Derma', type: 'retail', category: 'Skin Supplements', price: 42000, cost: 19000, stock: 12, reorder: 6, supplierId: 'sp_pharma', shelfDays: 400 }),
  prod({ id: 'pr_collagen', branchId: 'br_derma', name: 'Collagen Beauty Drink (14 shots)', brand: 'ESB Derma', type: 'retail', category: 'Skin Supplements', price: 35000, cost: 15500, stock: 5, reorder: 6, supplierId: 'sp_pharma', shelfDays: 200 }),
  prod({ id: 'pr_tranex', branchId: 'br_derma', name: 'Tranexamic Acid Brightening Cream', brand: 'ESB Derma', type: 'retail', category: 'Pharma Skincare', price: 27000, cost: 11000, stock: 15, reorder: 6, supplierId: 'sp_pharma', shelfDays: 540 }),
  // Derma: clinical stock used in treatments
  prod({ id: 'pr_iv_gluta', branchId: 'br_derma', name: 'Glutathione IV Vials (1,200 mg)', brand: 'MedLine Pharma', type: 'backbar', category: 'IV Supplies', price: 0, cost: 14000, stock: 40, reorder: 20, supplierId: 'sp_pharma', shelfDays: 240 }),
  prod({ id: 'pr_iv_vitc', branchId: 'br_derma', name: 'Vitamin C IV Ampoules (500 mg)', brand: 'MedLine Pharma', type: 'backbar', category: 'IV Supplies', price: 0, cost: 6500, stock: 26, reorder: 20, supplierId: 'sp_pharma', shelfDays: 200 }),
  prod({ id: 'pr_iv_kit', branchId: 'br_derma', name: 'IV Giving Set & Cannula Kit', brand: 'MedLine Pharma', type: 'consumable', category: 'IV Supplies', price: 0, cost: 2500, stock: 90, reorder: 40, supplierId: 'sp_pharma' }),
  prod({ id: 'pr_wl_pen', branchId: 'br_derma', name: 'Weight-Loss Injection Pen (weekly dose)', brand: 'MedLine Pharma', type: 'backbar', category: 'Weight Loss', price: 0, cost: 21000, stock: 14, reorder: 10, supplierId: 'sp_pharma', shelfDays: 120 }),
  // Skincare Kitchen: made in-house
  prod({ id: 'pr_k_acne', branchId: 'br_kitchen', name: 'Acne Clear Cream', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Acne & Pimples', price: 15000, cost: 3800, stock: 22, reorder: 10, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 120, formula: 'Tea tree, niacinamide, zinc, aloe vera base', batchSize: 20 }),
  prod({ id: 'pr_k_pimple', branchId: 'br_kitchen', name: 'Pimple Spot Serum', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Acne & Pimples', price: 12000, cost: 2900, stock: 7, reorder: 8, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 90, formula: 'Salicylic acid, witch hazel, green tea', batchSize: 24 }),
  prod({ id: 'pr_k_scab', branchId: 'br_kitchen', name: 'Body Scab & Infection Healing Balm', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Body Healing', price: 16500, cost: 4200, stock: 14, reorder: 8, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 150, formula: 'Shea butter, neem, black seed oil, sulphur', batchSize: 20 }),
  prod({ id: 'pr_k_fade', branchId: 'br_kitchen', name: 'Even Tone Fade Cream', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Discolouration', price: 22000, cost: 5600, stock: 3, reorder: 8, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 120, formula: 'Kojic acid, alpha arbutin, licorice root, vitamin C', batchSize: 20 }),
  prod({ id: 'pr_k_glow', branchId: 'br_kitchen', name: 'Glow Body Butter', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Body Healing', price: 18000, cost: 4500, stock: 19, reorder: 8, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 180, formula: 'Shea and cocoa butter, turmeric, carrot seed oil', batchSize: 16 }),
  prod({ id: 'pr_k_soap', branchId: 'br_kitchen', name: 'Clarifying Black Soap', brand: 'ESB Skincare Kitchen', type: 'retail', category: 'Acne & Pimples', price: 7500, cost: 1600, stock: 36, reorder: 12, supplierId: 'sp_kitchen', madeInHouse: true, shelfDays: 365, formula: 'African black soap, honey, activated charcoal', batchSize: 30 }),
];

const NEW_SUPPLIERS = [
  { id: 'sp_pharma', name: 'MedLine Pharma Distributors', contact: 'Pharm. Kunle Ade', phone: '+234 806 555 3030', email: 'orders@medlinepharma.ng', leadDays: 4 },
  { id: 'sp_kitchen', name: 'ESB Skincare Kitchen (in-house)', contact: 'Adaeze Okoro', phone: '+234 809 555 0142', email: 'kitchen@esbbrand.ng', leadDays: 2 },
];

const NEW_ROOMS = [{ id: 'rm_derma', name: 'Orchid', type: 'clinic', label: 'Derma Clinic Room', status: 'available' }];

const NURSE = { id: 'st_nkechi', name: 'Nkechi Umeh', role: 'therapist', title: 'Aesthetic Nurse (Derma & Skin Clinic)', level: 'Senior', gender: 'F', skills: ['iv', 'derma'], active: true, phone: '+234 807 555 2211', email: 'nkechi@rejuvenatingspa.ng', certifications: [{ name: 'Registered Nurse (RN)', expires: null }, { name: 'IV Therapy Certificate', expires: null }], joined: '2025-03-01', commissionPlan: 'standard' };

const COURSES = [
  { id: 'co_found', name: 'Foundation in Skincare', weeks: 4, fee: 150000, level: 'Beginner', sessionsPerWeek: 2, desc: 'Skin types, the skin barrier, cleansing and routines, and how to talk to clients about their skin.', topics: ['Skin anatomy', 'Skin types & concerns', 'Daily routines', 'Product ingredients'] },
  { id: 'co_aesth', name: 'Professional Aesthetics & Facials', weeks: 8, fee: 350000, level: 'Intermediate', sessionsPerWeek: 2, desc: 'Hands-on facials, skin analysis, extractions and treatment plans, practised on real clients.', topics: ['Skin analysis', 'Facial protocols', 'Extractions', 'Hygiene & consent', 'Treatment plans'] },
  { id: 'co_formula', name: 'Skincare Formulation (Cosmetic Making)', weeks: 6, fee: 280000, level: 'Intermediate', sessionsPerWeek: 1, desc: 'Make creams, butters, serums and soaps the Skincare Kitchen way, with safe preservation and labelling.', topics: ['Raw materials', 'Emulsions', 'Preservatives & shelf life', 'Batch records', 'Labelling'] },
];

/** Bring a state up to the ESB Brand structure. Returns true when anything changed. */
export function migrateEsb(s, { today, demo = true, staffSecret } = {}) {
  let changed = false;
  const add = (coll, items) => {
    s[coll] ||= [];
    for (const it of items) if (!s[coll].some((x) => x.id === it.id)) { s[coll].push(structuredClone(it)); changed = true; }
  };
  if (!s.brand || s.brand.name !== BRAND.name) { s.brand = { ...BRAND }; changed = true; }

  // Branches (dental gets its launch checklist, equipment and planned treatments)
  s.branches ||= [];
  for (const b of BRANCHES) {
    if (s.branches.some((x) => x.id === b.id)) continue;
    const { launch, equipment, planned, ...rest } = b;
    const out = { ...rest, createdAt: today };
    if (launch) out.launch = launch.map(([label, done], i) => ({ id: `lt_${i + 1}`, label, done, doneAt: done ? today : null }));
    if (equipment) out.equipment = equipment.map((name, i) => ({ id: `eq_${i + 1}`, name, status: 'installed' }));
    if (planned) out.planned = planned.map(([name, duration, price], i) => ({ id: `pl_${i + 1}`, name, duration, price }));
    s.branches.push(out);
    changed = true;
  }

  // Everything that existed before belongs to the spa
  for (const sv of s.services) if (!sv.branchId) { sv.branchId = 'br_spa'; changed = true; }
  for (const p of s.products) if (!p.branchId) { p.branchId = 'br_spa'; changed = true; }

  add('suppliers', NEW_SUPPLIERS);
  add('rooms', NEW_ROOMS);
  const fresh = NEW_PRODUCTS.filter((p) => !s.products.some((x) => x.id === p.id));
  add('products', NEW_PRODUCTS.map(({ shelfDays, ...p }) => ({ ...p, expiresAt: shelfDays ? addDays(today, Math.round(shelfDays * 0.7)) : null })));
  add('services', NEW_SERVICES);

  if (!s.staff.some((x) => x.id === NURSE.id)) {
    s.staff.push({ ...structuredClone(NURSE), ...(staffSecret ? staffSecret(NURSE) : {}) });
    changed = true;
  }
  // Give the nurse shifts so Derma treatments can be booked
  s.shifts ||= [];
  for (let d = -7; d <= 21; d++) {
    const date = addDays(today, d);
    const id = `sh_st_nkechi_${date}`;
    if (s.shifts.some((x) => x.id === id)) continue;
    const dow = new Date(`${date}T00:00:00`).getDay();
    s.shifts.push({ id, staffId: 'st_nkechi', date, type: dow === 0 ? 'off' : 'work', start: 9 * 60, end: 18 * 60, tmpl: 'early' });
    changed = true;
  }

  add('courses', COURSES);
  s.students ||= [];
  s.batches ||= [];
  s.recruits ||= [];

  if (demo && !s.students.length) {
    const start = addDays(today, -20);
    const att = [];
    for (let d = 0; d <= 20; d++) { const date = addDays(start, d); const dow = new Date(`${date}T00:00:00`).getDay(); if (dow === 2 || dow === 4) att.push({ date, present: d !== 9 }); }
    s.students.push(
      { id: 'stu_1', name: 'Precious Okafor', phone: '+234 813 220 4471', email: 'precious.okafor@gmail.com', courseId: 'co_aesth', status: 'active', startedAt: start, fee: 350000, payments: [{ id: 'sp_1', date: start, amount: 200000, method: 'transfer' }], attendance: att, notes: 'Very good with clients. Wants to open her own studio.', createdAt: start },
      { id: 'stu_2', name: 'Fatima Sule', phone: '+234 806 310 9932', email: '', courseId: 'co_formula', status: 'enquiry', startedAt: null, fee: 280000, payments: [], attendance: [], notes: 'Asked on WhatsApp about the next intake.', createdAt: addDays(today, -3) },
      { id: 'stu_3', name: 'Joy Inyang', phone: '+234 905 441 1208', email: 'joyinyang@yahoo.com', courseId: 'co_found', status: 'enquiry', startedAt: null, fee: 150000, payments: [], attendance: [], notes: '', createdAt: addDays(today, -1) },
    );
    changed = true;
  }
  if (demo && !s.batches.length) {
    const made = [['pr_k_acne', 20, -26], ['pr_k_scab', 20, -19], ['pr_k_glow', 16, -12], ['pr_k_pimple', 24, -33], ['pr_k_soap', 30, -40], ['pr_k_fade', 20, -45]];
    made.forEach(([productId, qty, ago], i) => {
      const p = s.products.find((x) => x.id === productId);
      const madeAt = addDays(today, ago);
      s.batches.push({ id: `bt_seed_${i + 1}`, number: `KB-${String(101 + i).padStart(4, '0')}`, productId, qty, madeAt, expiresAt: addDays(madeAt, NEW_PRODUCTS.find((x) => x.id === productId)?.shelfDays ?? 120), by: 'st_adaeze', note: '', cost: qty * (p?.cost ?? 0) });
    });
    s.batches.sort((a, b) => (a.madeAt < b.madeAt ? 1 : -1));
    changed = true;
  }

  // Demo history: sales for the two product branches so the brand overview has real figures
  if (demo && fresh.length && s.sales && s.clients?.length) {
    let n = Math.max(20500, ...s.sales.map((x) => Number(String(x.receipt).slice(3)) || 0));
    let seed = Number(today.replace(/-/g, '')) % 2147483647;
    const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    const pick = (a) => a[Math.floor(r() * a.length)];
    const retail = NEW_PRODUCTS.filter((p) => p.type === 'retail');
    const derma = NEW_SERVICES.filter((x) => x.branchId !== 'br_spa');
    const added = [];
    for (let d = 1; d <= 30; d++) {
      const date = addDays(today, -d);
      const count = 1 + Math.floor(r() * 3);
      for (let k = 0; k < count; k++) {
        const items = [];
        if (r() < 0.45) { const x = pick(derma); items.push({ kind: 'service', refId: x.id, name: x.name, price: x.price, qty: 1, staffId: 'st_nkechi' }); }
        const lines = 1 + Math.floor(r() * 2);
        for (let j = 0; j < lines; j++) { const p = pick(retail); if (!items.some((i) => i.refId === p.id)) items.push({ kind: 'product', refId: p.id, name: p.name, price: p.price, qty: 1 + (r() < 0.2 ? 1 : 0), staffId: null }); }
        const subtotal = items.reduce((t, i) => t + i.price * i.qty, 0);
        const ts = new Date(`${date}T00:00:00`).getTime() + (10 + Math.floor(r() * 9)) * 3600000 + Math.floor(r() * 60) * 60000;
        n += 1;
        added.push({
          id: `sa_esb_${d}_${k}`, receipt: `RC-${n}`, date, ts, cashierId: pick(['st_blessing', 'st_joy']), channel: 'desk', refunded: 0, rebooked: false,
          clientId: pick(s.clients).id, items, subtotal, discount: 0, discountPct: 0, promo: null, discountApprovedBy: null, vat: 0, tip: 0, tipStaffId: null, total: subtotal,
          payments: [{ method: pick(['card', 'transfer', 'cash', 'transfer']), amount: subtotal }],
        });
      }
    }
    s.sales.push(...added);
    changed = true;
  }
  // Tasks & deadlines
  if (migrateTasks(s, { today, demo })) changed = true;
  // Sales & ownership, commissions, procedure library, ERM core
  if (migrateEsb2(s, { today, demo, staffSecret })) changed = true;
  return changed;
}
