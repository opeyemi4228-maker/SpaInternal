import { addDays, isoDate } from '../lib/format.js';
import { getNow } from '../lib/clock.js';
import { clashes } from '../lib/availability.js';

/* Deterministic RNG so the demo looks the same on every reset for a given day. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BRANCH = {
  id: 'br_lekki',
  name: 'Rejuvenating Spa — Lekki',
  address: '14 Admiralty Way, Lekki Phase 1, Lagos',
  phone: '+234 809 555 0142',
  timezone: 'Africa/Lagos',
};

export const SETTINGS = {
  minNoticeMins: 120,
  maxAdvanceDays: 90,
  bufferMins: 15,
  slotInterval: 15,
  holdMins: 10,
  maxTreatmentMins: 360,
  noShowAfterMins: 15,
  depositPct: 50,
  freeCancelHours: 24,
  noShowsForPrepay: 2,
  serviceCommission: 30,
  retailCommission: 10,
  frontDeskDiscountLimit: 10,
  refundWithoutManager: 10000,
  vatPct: 7.5,
  vatEnabled: false,
  pointsPerThousand: 1,
  pointValue: 50,
  giftCardMonths: 12,
  packageMonths: 6,
  dailySummaryAt: '21:00',
};

const SERVICES = [
  // Massage
  { id: 'sv_swe60', name: 'Swedish Massage', category: 'Massage', duration: 60, price: 35000, skill: 'massage', roomTypes: ['massage', 'couples'], recipe: [['pr_almond', 30], ['pr_sheets', 1], ['pr_tea', 1]] },
  { id: 'sv_swe90', name: 'Swedish Massage', category: 'Massage', duration: 90, price: 48000, skill: 'massage', roomTypes: ['massage', 'couples'], recipe: [['pr_almond', 45], ['pr_sheets', 1], ['pr_tea', 1]] },
  { id: 'sv_dt60', name: 'Deep Tissue Massage', category: 'Massage', duration: 60, price: 40000, skill: 'massage', roomTypes: ['massage', 'couples'], recipe: [['pr_almond', 35], ['pr_sheets', 1], ['pr_tea', 1]], popular: true },
  { id: 'sv_dt90', name: 'Deep Tissue Massage', category: 'Massage', duration: 90, price: 55000, skill: 'massage', roomTypes: ['massage', 'couples'], recipe: [['pr_almond', 50], ['pr_sheets', 1], ['pr_tea', 1]] },
  { id: 'sv_hot75', name: 'Hot Stone Massage', category: 'Massage', duration: 75, price: 52000, skill: 'massage', roomTypes: ['massage'], contraindications: ['high blood pressure', 'pregnancy'], recipe: [['pr_almond', 40], ['pr_sheets', 1]], buffer: 20 },
  { id: 'sv_aro60', name: 'Aromatherapy Massage', category: 'Massage', duration: 60, price: 38000, skill: 'massage', roomTypes: ['massage', 'couples'], recipe: [['pr_almond', 30], ['pr_lavender', 3], ['pr_sheets', 1]] },
  { id: 'sv_pre60', name: 'Prenatal Massage', category: 'Massage', duration: 60, price: 42000, skill: 'prenatal', roomTypes: ['massage'], recipe: [['pr_almond', 30], ['pr_sheets', 1]] },
  { id: 'sv_cpl60', name: 'Couples Massage (per guest)', category: 'Massage', duration: 60, price: 38000, skill: 'massage', roomTypes: ['couples'], recipe: [['pr_almond', 30], ['pr_sheets', 1]], couples: true },
  // Facials
  { id: 'sv_glow60', name: 'Signature Glow Facial', category: 'Facials', duration: 60, price: 45000, skill: 'facial', roomTypes: ['facial'], recipe: [['pr_enzyme', 10], ['pr_clay', 20], ['pr_sheets', 1]], popular: true },
  { id: 'sv_hydra45', name: 'HydraFacial', category: 'Facials', duration: 45, price: 60000, skill: 'facial', roomTypes: ['facial'], recipe: [['pr_enzyme', 8], ['pr_sheets', 1]], equipment: 'HydraFacial machine' },
  { id: 'sv_acne60', name: 'Acne Clarifying Facial', category: 'Facials', duration: 60, price: 40000, skill: 'facial', roomTypes: ['facial'], recipe: [['pr_enzyme', 10], ['pr_clay', 25], ['pr_sheets', 1]] },
  { id: 'sv_gold75', name: 'Anti-Ageing Gold Facial', category: 'Facials', duration: 75, price: 70000, skill: 'facial', roomTypes: ['facial'], recipe: [['pr_enzyme', 12], ['pr_clay', 20], ['pr_sheets', 1]] },
  // Body
  { id: 'sv_scrub75', name: 'Body Scrub & Wrap', category: 'Body Treatments', duration: 75, price: 50000, skill: 'body', roomTypes: ['treatment', 'massage'], recipe: [['pr_scrub', 150], ['pr_sheets', 2]] },
  { id: 'sv_mud60', name: 'Detox Mud Wrap', category: 'Body Treatments', duration: 60, price: 46000, skill: 'body', roomTypes: ['treatment', 'massage'], contraindications: ['pregnancy'], recipe: [['pr_clay', 120], ['pr_sheets', 2]] },
  // Nails
  { id: 'sv_mani45', name: 'Classic Manicure', category: 'Nails', duration: 45, price: 12000, skill: 'nails', roomTypes: ['nails'], recipe: [], buffer: 10 },
  { id: 'sv_pedi60', name: 'Spa Pedicure', category: 'Nails', duration: 60, price: 18000, skill: 'nails', roomTypes: ['nails'], recipe: [['pr_scrub', 40]], buffer: 10, popular: true },
  { id: 'sv_gel60', name: 'Gel Manicure', category: 'Nails', duration: 60, price: 20000, skill: 'nails', roomTypes: ['nails'], recipe: [], buffer: 10 },
  // Waxing
  { id: 'sv_wleg45', name: 'Full Leg Wax', category: 'Waxing', duration: 45, price: 18000, skill: 'waxing', roomTypes: ['treatment'], recipe: [['pr_wax', 120]], buffer: 10 },
  { id: 'sv_wbr30', name: 'Brazilian Wax', category: 'Waxing', duration: 30, price: 20000, skill: 'waxing', roomTypes: ['treatment'], recipe: [['pr_wax', 60]], buffer: 10 },
  // Men's
  { id: 'sv_gent60', name: "Gentleman's Facial", category: "Men's Grooming", duration: 60, price: 38000, skill: 'mens', roomTypes: ['facial'], recipe: [['pr_enzyme', 10], ['pr_sheets', 1]] },
  { id: 'sv_beard45', name: 'Beard & Scalp Ritual', category: "Men's Grooming", duration: 45, price: 22000, skill: 'mens', roomTypes: ['facial', 'treatment'], recipe: [] },
].map((s) => ({
  buffer: 15, online: true, deposit: s.price >= 40000 ? 'online' : 'none', contraindications: [], description: '', ...s,
  recipe: s.recipe.map(([productId, qty]) => ({ productId, qty })),
}));

const ADDONS = [
  { id: 'ad_stone', name: 'Hot stones', price: 8000, duration: 0 },
  { id: 'ad_scalp', name: 'Scalp massage (15 min)', price: 7000, duration: 15 },
  { id: 'ad_eye', name: 'Eye treatment', price: 9000, duration: 0 },
  { id: 'ad_aroma', name: 'Aromatherapy upgrade', price: 5000, duration: 0 },
];

const ROOMS = [
  { id: 'rm_jas', name: 'Jasmine', type: 'massage', label: 'Massage Room 1' },
  { id: 'rm_lav', name: 'Lavender', type: 'massage', label: 'Massage Room 2' },
  { id: 'rm_euc', name: 'Eucalyptus', type: 'massage', label: 'Massage Room 3' },
  { id: 'rm_rose', name: 'Rose', type: 'facial', label: 'Facial Suite 1' },
  { id: 'rm_cam', name: 'Camellia', type: 'facial', label: 'Facial Suite 2' },
  { id: 'rm_ser', name: 'Serenity', type: 'couples', label: 'Couples Suite' },
  { id: 'rm_sage', name: 'Sage', type: 'treatment', label: 'Wax & Body Room' },
  { id: 'rm_nail1', name: 'Nail Station 1', type: 'nails', label: 'Nail Lounge' },
  { id: 'rm_nail2', name: 'Nail Station 2', type: 'nails', label: 'Nail Lounge' },
].map((r) => ({ status: 'available', ...r }));

const STAFF = [
  { id: 'st_adaeze', name: 'Adaeze Okoro', role: 'owner', title: 'Owner' },
  { id: 'st_funmi', name: 'Funmi Adebayo', role: 'manager', title: 'Spa Manager' },
  { id: 'st_blessing', name: 'Blessing Okon', role: 'frontdesk', title: 'Front Desk Lead' },
  { id: 'st_joy', name: 'Joy Ekanem', role: 'frontdesk', title: 'Receptionist' },
  { id: 'st_tolu', name: 'Tolu Adeyemi', role: 'therapist', title: 'Senior Massage Therapist', level: 'Senior', gender: 'F', skills: ['massage', 'prenatal', 'body'] },
  { id: 'st_ifeoma', name: 'Ifeoma Nwosu', role: 'therapist', title: 'Massage & Skin Therapist', level: 'Junior', gender: 'F', skills: ['massage', 'prenatal', 'facial'] },
  { id: 'st_daniel', name: 'Daniel Okafor', role: 'therapist', title: 'Massage Therapist', level: 'Senior', gender: 'M', skills: ['massage', 'mens', 'body'] },
  { id: 'st_chiamaka', name: 'Chiamaka Eze', role: 'therapist', title: 'Lead Aesthetician', level: 'Senior', gender: 'F', skills: ['facial', 'waxing', 'body'] },
  { id: 'st_aisha', name: 'Aisha Bello', role: 'therapist', title: 'Aesthetician', level: 'Junior', gender: 'F', skills: ['facial', 'mens', 'waxing'] },
  { id: 'st_kemi', name: 'Kemi Bakare', role: 'therapist', title: 'Nail Technician', level: 'Junior', gender: 'F', skills: ['nails', 'waxing'] },
  { id: 'st_grace', name: 'Grace Udo', role: 'therapist', title: 'Nail & Massage Therapist', level: 'Junior', gender: 'F', skills: ['nails', 'massage'] },
  { id: 'st_sade', name: 'Sade Lawal', role: 'attendant', title: 'Spa Attendant' },
  { id: 'st_musa', name: 'Musa Ibrahim', role: 'attendant', title: 'Spa Attendant' },
  { id: 'st_emeka', name: 'Emeka Obi', role: 'inventory', title: 'Inventory Officer' },
  { id: 'st_bisi', name: 'Bisi Ogunleye', role: 'accountant', title: 'Accountant' },
].map((s, i) => ({
  active: true, skills: [], phone: `+234 80${3 + (i % 6)} ${String(1000 + i * 137).slice(0, 3)} ${String(4000 + i * 311).slice(0, 4)}`,
  email: `${s.name.split(' ')[0].toLowerCase()}@rejuvenatingspa.ng`, pin: String(1000 + i * 7).slice(-4),
  certifications: s.role === 'therapist' ? [{ name: s.skills?.includes('massage') ? 'Diploma in Massage Therapy' : 'CIDESCO Aesthetics', expires: null }] : [],
  joined: `20${20 + (i % 5)}-0${1 + (i % 9)}-15`, commissionPlan: s.role === 'therapist' ? 'standard' : null, ...s,
}));

const PRODUCTS = [
  // Retail
  { id: 'pr_rose', name: 'Rose Hydrating Serum', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Skincare', unit: 'pcs', price: 28500, cost: 14000, stock: 14, reorder: 6, expiryDays: 45 },
  { id: 'pr_vitc', name: 'Vitamin C Brightening Serum', brand: 'Lumière Lab', type: 'retail', category: 'Skincare', unit: 'pcs', price: 32000, cost: 17500, stock: 4, reorder: 6 },
  { id: 'pr_clean', name: 'Gentle Foaming Cleanser', brand: 'Lumière Lab', type: 'retail', category: 'Skincare', unit: 'pcs', price: 16500, cost: 8200, stock: 22, reorder: 8 },
  { id: 'pr_spf', name: 'SPF 50 Daily Fluid', brand: 'Lumière Lab', type: 'retail', category: 'Skincare', unit: 'pcs', price: 22000, cost: 11000, stock: 0, reorder: 6 },
  { id: 'pr_butter', name: 'Shea & Baobab Body Butter', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Body Care', unit: 'pcs', price: 15000, cost: 6000, stock: 31, reorder: 10 },
  { id: 'pr_blacksoap', name: 'African Black Soap Bar', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Body Care', unit: 'pcs', price: 5500, cost: 1800, stock: 48, reorder: 15 },
  { id: 'pr_mist', name: 'Lavender Pillow Mist', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Aromatherapy', unit: 'pcs', price: 9500, cost: 3500, stock: 17, reorder: 6 },
  { id: 'pr_salts', name: 'Eucalyptus Bath Salts', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Aromatherapy', unit: 'pcs', price: 12000, cost: 4500, stock: 9, reorder: 6 },
  { id: 'pr_candle', name: 'Lemongrass Soy Candle', brand: 'Rejuvenate Home', type: 'retail', category: 'Home & Candles', unit: 'pcs', price: 18000, cost: 7000, stock: 2, reorder: 5 },
  { id: 'pr_robe', name: 'Plush Waffle Robe', brand: 'Rejuvenate Home', type: 'retail', category: 'Home & Candles', unit: 'pcs', price: 45000, cost: 21000, stock: 7, reorder: 3 },
  { id: 'pr_slip', name: 'Spa Slippers', brand: 'Rejuvenate Home', type: 'retail', category: 'Home & Candles', unit: 'pcs', price: 6500, cost: 2200, stock: 26, reorder: 10 },
  { id: 'pr_gift', name: 'Self-Care Gift Set', brand: 'Rejuvenate Botanicals', type: 'retail', category: 'Gift Sets', unit: 'pcs', price: 55000, cost: 26000, stock: 6, reorder: 4 },
  // Back-bar
  { id: 'pr_almond', name: 'Sweet Almond Massage Oil', brand: 'ProBar', type: 'backbar', category: 'Oils', unit: 'ml', price: 0, cost: 9, stock: 4200, reorder: 2000 },
  { id: 'pr_lavender', name: 'Lavender Essential Oil', brand: 'ProBar', type: 'backbar', category: 'Oils', unit: 'ml', price: 0, cost: 120, stock: 160, reorder: 200 },
  { id: 'pr_enzyme', name: 'Papaya Enzyme Exfoliant', brand: 'Lumière Pro', type: 'backbar', category: 'Facial', unit: 'ml', price: 0, cost: 45, stock: 880, reorder: 400, expiryDays: 140 },
  { id: 'pr_clay', name: 'Kaolin Clay Mask', brand: 'Lumière Pro', type: 'backbar', category: 'Facial', unit: 'g', price: 0, cost: 12, stock: 2600, reorder: 1000 },
  { id: 'pr_scrub', name: 'Brown Sugar Body Scrub', brand: 'ProBar', type: 'backbar', category: 'Body', unit: 'g', price: 0, cost: 6, stock: 3400, reorder: 1500 },
  { id: 'pr_wax', name: 'Hard Wax Beads', brand: 'ProBar', type: 'backbar', category: 'Waxing', unit: 'g', price: 0, cost: 8, stock: 2100, reorder: 1000 },
  // Consumables
  { id: 'pr_sheets', name: 'Disposable Bed Sheets', brand: 'CleanCare', type: 'consumable', category: 'Disposables', unit: 'pcs', price: 0, cost: 350, stock: 280, reorder: 150 },
  { id: 'pr_tea', name: 'Hibiscus Herbal Tea Bags', brand: 'Zobo House', type: 'consumable', category: 'Refreshments', unit: 'pcs', price: 0, cost: 90, stock: 140, reorder: 100 },
  { id: 'pr_water', name: 'Bottled Water 50cl', brand: 'Eva', type: 'consumable', category: 'Refreshments', unit: 'pcs', price: 0, cost: 200, stock: 36, reorder: 60 },
];

const SUPPLIERS = [
  { id: 'sp_rb', name: 'Rejuvenate Botanicals Ltd', contact: 'Uche Nnaji', phone: '+234 802 111 4455', email: 'orders@rbotanicals.ng', leadDays: 5 },
  { id: 'sp_ll', name: 'Lumière Lab Distributors', contact: 'Tayo Akin', phone: '+234 803 222 7788', email: 'sales@lumierelab.ng', leadDays: 7 },
  { id: 'sp_pb', name: 'ProBar Spa Supplies', contact: 'Nkechi Ade', phone: '+234 809 333 9900', email: 'hello@probar.ng', leadDays: 3 },
  { id: 'sp_cc', name: 'CleanCare Hospitality', contact: 'Segun Bello', phone: '+234 805 444 1212', email: 'sales@cleancare.ng', leadDays: 2 },
];
const SUPPLIER_OF = { 'Rejuvenate Botanicals': 'sp_rb', 'Rejuvenate Home': 'sp_rb', 'Lumière Lab': 'sp_ll', 'Lumière Pro': 'sp_ll', ProBar: 'sp_pb', CleanCare: 'sp_cc', 'Zobo House': 'sp_cc', Eva: 'sp_cc' };

const CLIENT_NAMES = [
  ['Ada Okonkwo', 'F'], ['Ngozi Eze', 'F'], ['Tunde Bakare', 'M'], ['Folake Adeyemi', 'F'], ['Chidi Nwankwo', 'M'],
  ['Amaka Obi', 'F'], ['Yetunde Alade', 'F'], ['Emeka Uzor', 'M'], ['Zainab Musa', 'F'], ['Kunle Ogundipe', 'M'],
  ['Funke Akindele', 'F'], ['Bisola Johnson', 'F'], ['Ifeanyi Okeke', 'M'], ['Halima Yusuf', 'F'], ['Temi Oladipo', 'F'],
  ['Segun Arinze', 'M'], ['Nkechi Ibe', 'F'], ['Dayo Fashola', 'M'], ['Uche Madu', 'F'], ['Lara Benson', 'F'],
  ['Kelechi Ama', 'M'], ['Simi Coker', 'F'], ['Bukola Martins', 'F'], ['Obinna Chukwu', 'M'], ['Rita Danjuma', 'F'],
  ['Tobi Ajayi', 'F'], ['Hauwa Garba', 'F'], ['Femi Oduya', 'M'], ['Chioma Agu', 'F'], ['Ireti Doyle', 'F'],
  ['Mobolaji Shittu', 'M'], ['Eniola Badmus', 'F'],
];
const FIRST_F = ['Adaora', 'Bimpe', 'Chiamaka', 'Damilola', 'Ebele', 'Fisayo', 'Gbemi', 'Ijeoma', 'Jumoke', 'Kemi', 'Lola', 'Moji', 'Nneka', 'Ozioma', 'Peju', 'Ronke', 'Sade', 'Tola', 'Uju', 'Wura', 'Yemisi', 'Zara', 'Aisha', 'Bola', 'Efe', 'Ese', 'Ifunanya', 'Kike', 'Mariam', 'Ngozi'];
const FIRST_M = ['Ade', 'Bayo', 'Chuka', 'Deji', 'Ebuka', 'Gbenga', 'Ikenna', 'Jide', 'Kola', 'Lanre', 'Nnamdi', 'Seun', 'Tayo', 'Uchenna', 'Wale', 'Yinka'];
const LAST = ['Adeleke', 'Balogun', 'Chukwuma', 'Dike', 'Ekwueme', 'Fagbemi', 'Igwe', 'Jaiyeola', 'Kalu', 'Lawal', 'Mbah', 'Nwachukwu', 'Odu', 'Ogunleye', 'Okafor', 'Oni', 'Popoola', 'Salami', 'Tinubu', 'Udeh', 'Williams', 'Yakubu', 'Ezeh', 'Akande', 'Bassey', 'Etim', 'Ibrahim', 'Okon'];

export function buildSeed() {
  const { today, mins: nowMins, ts: nowTs } = getNow();
  const r = rng(Number(today.replace(/-/g, '')));
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const weighted = (pairs) => {
    const total = pairs.reduce((a, [, w]) => a + w, 0);
    let x = r() * total;
    for (const [v, w] of pairs) if ((x -= w) <= 0) return v;
    return pairs[0][0];
  };
  const day = (n) => addDays(today, n);
  const tsOf = (date, mins) => { const d = new Date(`${date}T00:00:00`); d.setMinutes(mins); return d.getTime(); };

  /* ---------------- Clients ---------------- */
  const therapists = STAFF.filter((s) => s.role === 'therapist');
  const extra = [];
  const seen = new Set(CLIENT_NAMES.map(([n]) => n));
  while (extra.length < 368) {
    const g = r() < 0.72 ? 'F' : 'M';
    const n = `${pick(g === 'F' ? FIRST_F : FIRST_M)} ${pick(LAST)}`;
    if (!seen.has(n)) { seen.add(n); extra.push([n, g]); }
  }
  const clients = [...CLIENT_NAMES, ...extra].map(([name, gender], i) => {
    const first = name.split(' ')[0].toLowerCase();
    const conditions = i === 3 ? ['high blood pressure'] : i === 14 ? ['pregnancy'] : i === 22 ? ['eczema'] : [];
    const allergies = i === 1 ? ['nuts (almond oil)'] : i === 8 ? ['lavender'] : i === 19 ? ['latex'] : [];
    const created = i >= 27 && i < 36 ? day(-Math.floor(2 + r() * 20)) : day(-Math.floor(40 + r() * 600));
    return {
      id: `cl_${i + 1}`,
      name, gender,
      phone: `+234 ${pick(['803', '806', '813', '816', '703', '706', '810', '902'])} ${String(100 + Math.floor(r() * 899))} ${String(1000 + Math.floor(r() * 8999))}`,
      email: `${first}.${name.split(' ')[1].toLowerCase()}@${pick(['gmail.com', 'yahoo.com', 'outlook.com'])}`,
      birthday: i === 0 ? today.slice(5) : i === 5 ? addDays(today, 4).slice(5) : `${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`,
      birthYear: 1975 + Math.floor(r() * 26),
      source: pick(['Instagram', 'Referral', 'Google', 'Walk-in', 'Corporate', 'WhatsApp']),
      createdAt: created,
      tags: [],
      conditions, allergies,
      preferences: {
        therapistId: r() < 0.5 ? pick(therapists).id : null,
        pressure: pick(['Light', 'Medium', 'Firm', 'Medium']),
        therapistGender: r() < 0.3 ? (gender === 'F' ? 'Female' : 'Any') : 'Any',
        music: pick(['Ambient', 'Afro-chill', 'Silence', 'Nature sounds']),
        temperature: pick(['Warm', 'Neutral', 'Cool']),
        refreshment: pick(['Hibiscus tea', 'Ginger tea', 'Water', 'Fresh juice']),
      },
      notes: i === 0 ? 'Prefers Room 2 (Lavender). Usually adds scalp massage.' : i === 3 ? 'Checks BP before treatment; avoid hot stones.' : '',
      marketing: { whatsapp: r() > 0.1, sms: r() > 0.5, email: r() > 0.3 },
      loyaltyPoints: 0,
      noShows: i === 17 ? 2 : i === 24 ? 1 : 0,
      intake: i % 7 === 6 ? null : (() => { const signed = day(-Math.floor(10 + r() * 390)); return { signedAt: signed, expiresAt: addDays(signed, 365) }; })(),
      corporateId: i === 9 || i === 15 ? 'co_zenith' : null,
    };
  });
  clients[0].tags.push('VIP');
  clients[4].tags.push('VIP');
  clients[11].tags.push('VIP');

  /* ---------------- Shifts ---------------- */
  const shifts = [];
  const SHIFT_T = { early: [9 * 60, 17 * 60], mid: [10 * 60, 19 * 60], late: [12 * 60 + 30, 21 * 60] };
  STAFF.forEach((s, si) => {
    for (let d = -66; d <= 14; d++) {
      const date = day(d);
      const dow = new Date(`${date}T00:00:00`).getDay();
      const offDay = (si * 3) % 7;
      let type = dow === offDay ? 'off' : 'work';
      if (s.id === 'st_grace' && (d === 3 || d === 4)) type = 'leave';
      if (s.role === 'owner' || s.role === 'accountant') type = dow === 0 || dow === 6 ? 'off' : 'work';
      const tmpl = s.role === 'therapist' ? ['early', 'mid', 'late'][(si + Math.floor((d + 70) / 7)) % 3] : s.role === 'frontdesk' ? (s.id === 'st_blessing' ? 'early' : 'late') : 'mid';
      const [start, end] = SHIFT_T[tmpl];
      shifts.push({ id: `sh_${s.id}_${d + 70}`, staffId: s.id, date, type, start, end, tmpl });
    }
  });
  const onShift = (staffId, date) => shifts.find((x) => x.staffId === staffId && x.date === date && x.type === 'work');
  // Default weekly pattern used beyond the explicit roster
  STAFF.forEach((s, si) => {
    const tmpl = s.role === 'therapist' ? ['early', 'mid', 'late'][si % 3] : s.role === 'frontdesk' ? (s.id === 'st_blessing' ? 'early' : 'late') : 'mid';
    const off = s.role === 'owner' || s.role === 'accountant' ? [0, 6] : [(si * 3) % 7];
    s.pattern = { tmpl, start: SHIFT_T[tmpl][0], end: SHIFT_T[tmpl][1], off };
  });

  /* ---------------- Bookings ---------------- */
  const bookings = [];
  const state = { bookings, blocks: [], shifts };
  const services = SERVICES.filter((s) => !s.couples);
  let ref = 4100;
  const mkRef = () => `RS-${ref++}`;
  const SOURCES = [['frontdesk', 22], ['phone', 14], ['walkin', 9], ['website', 33], ['whatsapp', 22]];

  const blocks = [
    { id: 'bl_1', date: today, start: 13 * 60, end: 13 * 60 + 45, staffId: 'st_chiamaka', label: 'Lunch break' },
    { id: 'bl_2', date: today, start: 9 * 60, end: 11 * 60, roomId: 'rm_euc', label: 'Steam line maintenance' },
    { id: 'bl_3', date: day(2), start: 15 * 60, end: 17 * 60, staffId: 'st_aisha', label: 'HydraFacial training' },
  ];
  state.blocks = blocks;

  // A couples booking later today if space permits
  const cpl = SERVICES.find((s) => s.couples);
  for (let t = Math.max(nowMins + 90, 16 * 60); t <= 19 * 60; t += 15) {
    const pair = therapists.filter((th) => th.skills.includes('massage') && onShift(th.id, today) && t >= onShift(th.id, today).start && t + 60 <= onShift(th.id, today).end &&
      !clashes(state, { staffId: th.id, date: today, start: t, duration: 60, buffer: 15 }).length);
    if (pair.length >= 2 && !clashes(state, { roomId: 'rm_ser', date: today, start: t, duration: 60, buffer: 15 }).length) {
      const groupId = 'grp_couples_1';
      [[clients[5], pair[0]], [clients[4], pair[1]]].forEach(([c, th]) => bookings.push({
        id: `bk_${bookings.length + 1}`, ref: mkRef(), clientId: c.id, serviceId: cpl.id, staffId: th.id, roomId: 'rm_ser', date: today, start: t,
        duration: 60, buffer: 15, price: cpl.price, addOns: [], status: 'confirmed', source: 'website', deposit: 19000, depositPaid: 19000,
        notes: 'Anniversary — rose petals & sparkling juice', createdAt: nowTs - 3 * 86400000, groupId, completedAt: null, checkedOut: false, treatmentNotes: '', recommended: [],
      }));
      break;
    }
  }

  for (let d = -65; d <= 10; d++) {
    const date = day(d);
    const dow = new Date(`${date}T00:00:00`).getDay();
    const load = d < 0 ? (dow === 6 || dow === 5 ? 0.93 : 0.8) : d === 0 ? 0.55 : Math.max(0.15, 0.6 - d * 0.06);
    for (const th of therapists) {
      const sh = onShift(th.id, date);
      if (!sh) continue;
      let t = sh.start + Math.floor(r() * 3) * 15;
      while (t < sh.end - 30) {
        if (r() > load) { t += pick([30, 45, 60]); continue; }
        const opts = services.filter((s) => th.skills.includes(s.skill) && t + s.duration <= sh.end);
        if (!opts.length) break;
        const svc = weighted(opts.map((s) => [s, s.popular ? 3 : 1]));
        const room = ROOMS.find((rm) => svc.roomTypes.includes(rm.type) &&
          !clashes(state, { roomId: rm.id, date, start: t, duration: svc.duration, buffer: svc.buffer }).length);
        if (!room || clashes(state, { staffId: th.id, date, start: t, duration: svc.duration, buffer: svc.buffer }).length) { t += 15; continue; }
        let client = r() < 0.12 ? clients[Math.floor(r() * 32)] : pick(clients);
        if (client.preferences.therapistId && client.preferences.therapistId !== th.id && r() < 0.6) client = pick(clients);
        if (svc.contraindications.some((c) => client.conditions.includes(c))) client = clients[2];
        const source = weighted(SOURCES);
        const end = t + svc.duration;
        let status;
        if (d < 0) status = weighted([['completed', 88], ['no_show', 4], ['cancelled', 8]]);
        else if (d === 0) {
          if (end <= nowMins) status = r() < 0.96 ? 'completed' : 'no_show';
          else if (t <= nowMins) status = 'in_treatment';
          else if (t - nowMins <= 25) status = r() < 0.6 ? 'checked_in' : 'confirmed';
          else status = weighted([['confirmed', 60], ['booked', 34], ['pending', 6]]);
        } else status = d === 1 ? weighted([['confirmed', 55], ['booked', 45]]) : weighted([['booked', 85], ['confirmed', 10], ['cancelled', 5]]);
        const deposit = ['website', 'whatsapp'].includes(source) && svc.price >= 40000 ? Math.round(svc.price / 2) : 0;
        const addOns = r() < 0.18 ? [pick(ADDONS)] : [];
        bookings.push({
          id: `bk_${bookings.length + 1}`, ref: mkRef(), clientId: client.id, serviceId: svc.id, staffId: th.id, roomId: room.id,
          date, start: t, duration: svc.duration, buffer: svc.buffer, price: svc.price + addOns.reduce((a, x) => a + x.price, 0),
          addOns: addOns.map((a) => a.id), status, source, deposit, depositPaid: status !== 'pending' ? deposit : 0,
          notes: '', createdAt: tsOf(addDays(date, -Math.floor(r() * 6)), 9 * 60 + Math.floor(r() * 600)),
          completedAt: status === 'completed' ? tsOf(date, end) : null,
          checkedOut: status === 'completed' && !(d === 0 && end > nowMins - 20 && r() < 0.5),
          treatmentNotes: status === 'completed' && r() < 0.5 ? pick(['Tension in upper traps; recommended weekly sessions.', 'Skin dehydrated — recommended Rose Hydrating Serum.', 'Client fell asleep, very relaxed. Medium pressure worked well.', 'Mild congestion on T-zone. Recommend clarifying facial in 4 weeks.']) : '',
          recommended: status === 'completed' && r() < 0.35 ? [pick(['pr_rose', 'pr_butter', 'pr_mist', 'pr_vitc', 'pr_clean'])] : [],
        });
        t = end + svc.buffer + pick([0, 0, 15, 30, 45]);
      }
    }
  }

  // Flags on notable bookings today
  const todays = bookings.filter((b) => b.date === today);
  const firstUpcoming = todays.filter((b) => b.start > nowMins).sort((a, b) => a.start - b.start);
  if (firstUpcoming[0]) firstUpcoming[0].notes = 'First visit — referred by Ada Okonkwo';
  if (firstUpcoming[2]) firstUpcoming[2].notes = 'Birthday this week — complimentary mimosa';

  /* ---------------- Sales (completed + checked-out visits) ---------------- */
  const retail = PRODUCTS.filter((p) => p.type === 'retail');
  const sales = [];
  let rcpt = 20500;
  const byVisit = {};
  bookings.filter((b) => b.status === 'completed' && b.checkedOut).forEach((b) => {
    (byVisit[`${b.date}|${b.clientId}`] ||= []).push(b);
  });
  Object.values(byVisit).forEach((visit) => {
    const last = visit.reduce((a, b) => (b.start > a.start ? b : a));
    const items = visit.map((b) => ({ kind: 'service', refId: b.serviceId, bookingId: b.id, name: SERVICES.find((s) => s.id === b.serviceId).name, price: b.price, qty: 1, staffId: b.staffId }));
    if (r() < 0.32) { const p = pick(retail); items.push({ kind: 'product', refId: p.id, name: p.name, price: p.price, qty: 1, staffId: last.staffId }); }
    const subtotal = items.reduce((a, x) => a + x.price * x.qty, 0);
    const discount = r() < 0.08 ? Math.round(subtotal * 0.1) : 0;
    const tip = r() < 0.38 ? pick([2000, 3000, 5000, 5000, 10000]) : 0;
    const total = subtotal - discount + tip;
    const deposit = visit.reduce((a, b) => a + (b.depositPaid || 0), 0);
    const method = weighted([['card', 40], ['transfer', 36], ['cash', 18], ['giftcard', 3], ['package', 3]]);
    const payments = [];
    if (deposit) payments.push({ method: 'online', amount: deposit });
    payments.push({ method, amount: total - deposit });
    sales.push({
      id: `sa_${sales.length + 1}`, receipt: `RC-${rcpt++}`, date: last.date, ts: tsOf(last.date, last.start + last.duration + 10),
      clientId: last.clientId, items, subtotal, discount, tip, tipStaffId: last.staffId, total, payments, cashierId: pick(['st_blessing', 'st_joy']), channel: 'desk', refunded: 0, rebooked: r() < 0.38,
    });
  });
  // Walk-in retail-only sales
  for (let d = -65; d <= 0; d++) {
    const n = Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const p = pick(retail);
      const date = day(d);
      const at = 10 * 60 + Math.floor(r() * 600);
      if (d === 0 && at > nowMins) continue;
      sales.push({
        id: `sa_${sales.length + 1}`, receipt: `RC-${rcpt++}`, date, ts: tsOf(date, at), clientId: r() < 0.5 ? pick(clients).id : null,
        items: [{ kind: 'product', refId: p.id, name: p.name, price: p.price, qty: 1, staffId: null }], subtotal: p.price, discount: 0, tip: 0, total: p.price,
        payments: [{ method: weighted([['card', 50], ['transfer', 30], ['cash', 20]]), amount: p.price }], cashierId: 'st_joy', channel: 'desk', refunded: 0,
      });
    }
  }

  /* ---------------- Online orders ---------------- */
  const ORDER_FLOW = ['placed', 'paid', 'packed', 'dispatched', 'delivered'];
  const orders = Array.from({ length: 11 }, (_, i) => {
    const items = [pick(retail), ...(r() < 0.45 ? [pick(retail)] : [])].map((p) => ({ productId: p.id, name: p.name, price: p.price, qty: r() < 0.2 ? 2 : 1 }));
    const delivery = r() < 0.7 ? 'delivery' : 'pickup';
    const fee = delivery === 'delivery' ? pick([2500, 3500, 4500]) : 0;
    const stIdx = i < 3 ? 1 : i < 5 ? 2 : i < 7 ? 3 : 4;
    const ageDays = i < 3 ? 0 : i < 5 ? 0 : i < 7 ? 1 : 2 + i;
    return {
      id: `or_${i + 1}`, number: 1042 + i, clientId: pick(clients).id, items, delivery, fee,
      zone: delivery === 'delivery' ? pick(['Lekki / Ajah', 'Victoria Island', 'Ikoyi', 'Ikeja', 'Yaba']) : null,
      address: delivery === 'delivery' ? pick(['12 Bourdillon Rd, Ikoyi', '5 Adeola Odeku St, VI', 'Plot 7, Chevron Dr, Lekki', '22 Allen Ave, Ikeja']) : null,
      giftMessage: i === 1 ? 'Happy birthday, sis! Treat yourself. — Ngozi' : '',
      status: ORDER_FLOW[stIdx], createdAt: nowTs - ageDays * 86400000 - (i + 1) * 47 * 60000, courier: stIdx >= 3 ? pick(['GIG Logistics', 'Kwik']) : null,
      total: items.reduce((a, x) => a + x.price * x.qty, 0) + fee,
    };
  });

  /* ---------------- Gift cards, plans, credits ---------------- */
  const giftCards = [
    ['RJV-7Q4K-2M9P', 50000, 50000, 'Ngozi Eze', 'Amaka Obi', -5], ['RJV-3H8D-6T1X', 100000, 42000, 'Zenith Bank HR', 'Kunle Ogundipe', -60],
    ['RJV-9B2N-4R7C', 25000, 25000, 'Femi Oduya', 'Ireti Doyle', -2], ['RJV-5K6W-8L3Z', 75000, 0, 'Lara Benson', 'Simi Coker', -120],
    ['RJV-2P9F-1V5Q', 40000, 15000, 'Tunde Bakare', 'Folake Adeyemi', -200], ['RJV-8Y3J-7S2E', 60000, 60000, 'Dayo Fashola', 'Rita Danjuma', -340],
  ].map(([code, value, balance, buyer, recipient, d], i) => ({
    id: `gc_${i + 1}`, code, value, balance, buyer, recipient, issuedAt: day(d), expiresAt: addDays(day(d), 365), channel: i % 2 ? 'desk' : 'website',
    status: balance === 0 ? 'redeemed' : addDays(day(d), 365) < today ? 'expired' : 'active',
  }));
  const plans = [
    { id: 'mp_unwind', kind: 'membership', name: 'Unwind Monthly', price: 55000, period: 'month', includes: '1 × 60-min massage per month', discount: 10, minTerm: 3, active: 14 },
    { id: 'mp_glow', kind: 'membership', name: 'Glow Monthly', price: 60000, period: 'month', includes: '1 × Signature Glow Facial per month', discount: 10, minTerm: 3, active: 11 },
    { id: 'mp_total', kind: 'membership', name: 'Total Renewal', price: 150000, period: 'month', includes: '3 treatments per month + 15% off retail', discount: 15, minTerm: 3, active: 4 },
    { id: 'pk_5mass', kind: 'package', name: '5 Massages for the price of 4', price: 140000, credits: 5, validity: 6, includes: '5 × 60-min Swedish or Deep Tissue', sold: 23 },
    { id: 'pk_bridal', kind: 'package', name: 'Bridal Glow Day', price: 180000, credits: 1, validity: 6, includes: 'Glow facial, body scrub, massage, mani-pedi, lunch', sold: 7 },
    { id: 'pk_couples', kind: 'package', name: 'Couples Retreat', price: 120000, credits: 1, validity: 6, includes: 'Couples massage 60, jacuzzi, sparkling juice', sold: 12 },
    { id: 'pk_mens', kind: 'package', name: "Men's Reset", price: 75000, credits: 1, validity: 6, includes: "Deep tissue 60, gentleman's facial, beard ritual", sold: 9 },
  ];
  const credits = [
    { id: 'cr_1', clientId: 'cl_1', planId: 'mp_unwind', kind: 'membership', creditsLeft: 1, startedAt: day(-150), renewsAt: day(9), status: 'active' },
    { id: 'cr_2', clientId: 'cl_5', planId: 'mp_total', kind: 'membership', creditsLeft: 2, startedAt: day(-95), renewsAt: day(4), status: 'active' },
    { id: 'cr_3', clientId: 'cl_12', planId: 'mp_glow', kind: 'membership', creditsLeft: 0, startedAt: day(-62), renewsAt: day(-1), status: 'payment_failed' },
    { id: 'cr_4', clientId: 'cl_7', planId: 'pk_5mass', kind: 'package', creditsLeft: 2, startedAt: day(-160), expiresAt: day(20), status: 'active' },
    { id: 'cr_5', clientId: 'cl_16', planId: 'pk_5mass', kind: 'package', creditsLeft: 4, startedAt: day(-30), expiresAt: day(150), status: 'active' },
    { id: 'cr_6', clientId: 'cl_9', planId: 'mp_glow', kind: 'membership', creditsLeft: 1, startedAt: day(-40), renewsAt: day(20), status: 'paused' },
  ];
  credits.forEach((c) => { const cl = clients.find((x) => x.id === c.clientId); if (c.kind === 'membership' && !cl.tags.includes('Member')) cl.tags.push('Member'); });

  /* ---------------- Inbox ---------------- */
  const m = (dir, text, minsAgo, by) => ({ dir, text, ts: nowTs - minsAgo * 60000, by });
  const conversations = [
    { id: 'cv_1', clientId: 'cl_2', status: 'open', assignee: 'st_blessing', unread: 2, label: 'Booking', messages: [
      m('in', 'Good afternoon! Please do you have space for a facial this Saturday?', 34),
      m('out', 'Good afternoon Ngozi 😊 Yes we do! Chiamaka is free at 11:00 am and 2:30 pm for the Signature Glow Facial (60 min, ₦45,000). Which works?', 30, 'st_blessing'),
      m('in', '2:30 is perfect', 8),
      m('in', 'Also, I am allergic to almond oil, please note', 7),
    ] },
    { id: 'cv_2', clientId: 'cl_10', status: 'open', assignee: null, unread: 1, label: 'Corporate', messages: [
      m('in', 'Hi, this is Kunle from Zenith Bank HR. We want to book a wellness day for 12 staff in January. Can you send rates?', 52),
    ] },
    { id: 'cv_3', clientId: 'cl_18', status: 'open', assignee: 'st_joy', unread: 0, label: 'Reschedule', messages: [
      m('in', 'I need to move my massage from tomorrow to Friday please', 140),
      m('out', 'No problem Dayo. Friday we have 10:00 am or 4:15 pm with Daniel. Note: our system shows 2 missed appointments, so Friday will need full prepayment.', 128, 'st_joy'),
      m('in', 'Ok 4:15. Send the payment link', 120),
      { dir: 'system', text: 'Payment link sent · ₦40,000 · awaiting payment', ts: nowTs - 118 * 60000 },
    ] },
    { id: 'cv_4', clientId: 'cl_15', status: 'open', assignee: null, unread: 1, label: 'Question', messages: [
      m('in', 'Hello, I am 24 weeks pregnant. Is the prenatal massage safe? And do you have parking?', 12),
    ] },
    { id: 'cv_5', clientId: 'cl_21', status: 'resolved', assignee: 'st_blessing', unread: 0, label: 'Order', messages: [
      m('in', 'Has my order been shipped?', 380),
      m('out', 'Hi Kelechi, yes! Order #1048 is with GIG Logistics, arriving today. Track: rjv.ng/t/1048', 372, 'st_blessing'),
      m('in', 'Thank you!', 370),
    ] },
    { id: 'cv_6', clientId: 'cl_1', status: 'resolved', assignee: 'st_blessing', unread: 0, label: 'Booking', messages: [
      m('out', 'Hi Ada, your Deep Tissue Massage (60 min) is confirmed for tomorrow at 3:00 pm with Tolu. Manage booking: rjv.ng/b/RS-4108', 1440, 'system'),
      m('in', '1', 1430),
      { dir: 'system', text: 'Client confirmed via reminder reply', ts: nowTs - 1430 * 60000 },
    ] },
  ];

  /* ---------------- Rooms: tickets, logs, checklists ---------------- */
  const tickets = [
    { id: 'tk_1', target: 'rm_euc', title: 'Steam generator pressure dropping', priority: 'high', status: 'in_progress', assignee: 'st_musa', createdAt: nowTs - 26 * 3600000, notes: 'Technician from AquaTherm booked for today 9–11 am.' },
    { id: 'tk_2', target: 'rm_nail2', title: 'Pedicure chair footbath leaking', priority: 'medium', status: 'open', assignee: null, createdAt: nowTs - 5 * 3600000, notes: '' },
    { id: 'tk_3', target: 'rm_rose', title: 'Replace LED magnifying lamp bulb', priority: 'low', status: 'fixed', assignee: 'st_sade', createdAt: nowTs - 4 * 86400000, notes: 'Replaced with spare bulb.' },
  ];
  const wetLogs = [];
  for (let d = -2; d <= 0; d++) {
    [9 * 60 + 15, 12 * 60 + 15, 15 * 60 + 15, 18 * 60 + 15].forEach((t, i) => {
      if (d === 0 && t > nowMins) return;
      const off = d === 0 && i === 2;
      wetLogs.push({ id: `wl_${wetLogs.length + 1}`, area: 'Jacuzzi', ts: tsOf(day(d), t), chlorine: off ? 0.6 : +(1.2 + r() * 1.4).toFixed(1), ph: +(7.2 + r() * 0.4).toFixed(1), temp: 37 + Math.floor(r() * 2), by: pick(['st_sade', 'st_musa']) });
      wetLogs.push({ id: `wl_${wetLogs.length + 1}`, area: 'Sauna', ts: tsOf(day(d), t + 5), temp: 78 + Math.floor(r() * 8), by: pick(['st_sade', 'st_musa']) });
      wetLogs.push({ id: `wl_${wetLogs.length + 1}`, area: 'Steam room', ts: tsOf(day(d), t + 8), temp: d === 0 ? 38 : 44 + Math.floor(r() * 3), by: pick(['st_sade', 'st_musa']) });
    });
  }
  // Room status reflects bookings in progress right now
  const rooms = ROOMS.map((rm) => {
    const inUse = bookings.find((b) => b.roomId === rm.id && b.date === today && b.status === 'in_treatment');
    const justDone = bookings.find((b) => b.roomId === rm.id && b.date === today && b.status === 'completed' && nowMins - (b.start + b.duration) < 12 && nowMins >= b.start + b.duration);
    return { ...rm, status: rm.id === 'rm_nail2' ? 'out_of_order' : inUse ? 'in_use' : justDone ? 'needs_cleaning' : 'available' };
  });

  /* ---------------- Misc ---------------- */
  const waitlist = [
    { id: 'wt_1', clientId: 'cl_14', serviceId: 'sv_dt60', date: today, window: 'After 5 pm', createdAt: nowTs - 5 * 3600000, status: 'waiting' },
    { id: 'wt_2', clientId: 'cl_20', serviceId: 'sv_glow60', date: day(1), window: 'Any time', createdAt: nowTs - 20 * 3600000, status: 'waiting' },
    { id: 'wt_3', clientId: 'cl_26', serviceId: 'sv_hot75', date: day(2), window: 'Morning', createdAt: nowTs - 30 * 3600000, status: 'waiting' },
  ];
  const leaveRequests = [
    { id: 'lv_1', staffId: 'st_daniel', from: day(9), to: day(11), reason: 'Family wedding in Enugu', status: 'pending', createdAt: nowTs - 8 * 3600000 },
    { id: 'lv_2', staffId: 'st_grace', from: day(3), to: day(4), reason: 'Medical appointment', status: 'approved', createdAt: nowTs - 5 * 86400000 },
  ];
  const swaps = [
    { id: 'sw_1', fromStaff: 'st_ifeoma', toStaff: 'st_tolu', date: day(2), reason: 'Exam at school', status: 'pending', createdAt: nowTs - 3 * 3600000 },
  ];
  const promotions = [
    { id: 'pm_1', code: 'FIRSTGLOW', type: 'percent', value: 15, desc: 'First visit — 15% off any treatment', uses: 64, limit: 0, active: true, ends: day(60) },
    { id: 'pm_2', code: 'DECEMBERJOY', type: 'percent', value: 10, desc: 'December gifting — 10% off gift sets & cards', uses: 18, limit: 200, active: true, ends: day(23) },
    { id: 'pm_3', code: 'WELCOMEBACK', type: 'fixed', value: 5000, desc: 'Win-back — ₦5,000 off next visit', uses: 9, limit: 0, active: true, ends: day(90) },
    { id: 'pm_4', code: 'VAL2026', type: 'percent', value: 20, desc: "Valentine's couples offer", uses: 41, limit: 50, active: false, ends: day(-290) },
  ];
  const reviews = Array.from({ length: 22 }, (_, i) => {
    const score = weighted([[10, 40], [9, 25], [8, 14], [7, 9], [6, 5], [4, 4], [3, 3]]);
    return {
      id: `rv_${i + 1}`, clientId: pick(clients).id, staffId: pick(therapists).id, score, date: day(-Math.floor(r() * 28)),
      comment: score >= 9 ? pick(['Absolutely heavenly. Tolu has magic hands!', 'Best facial in Lagos, my skin is glowing.', 'So calm and clean. Will be back.', 'Lovely staff, booking online was easy.']) : score >= 7 ? pick(['Good massage but the room was a bit warm.', 'Nice, though I waited a few minutes.']) : pick(['Waited 20 min past my appointment time.', 'Steam room was not hot enough.', 'Therapist seemed rushed.']),
      followedUp: score > 6 || r() < 0.4,
    };
  });
  const expenses = [
    { id: 'ex_1', date: day(-30), category: 'Rent', amount: 1500000, note: 'Monthly rent' },
    { id: 'ex_2', date: day(-25), category: 'Utilities', amount: 420000, note: 'Electricity + diesel' },
    { id: 'ex_3', date: day(-20), category: 'Supplies', amount: 380000, note: 'Back-bar restock' },
    { id: 'ex_4', date: day(-7), category: 'Marketing', amount: 150000, note: 'Instagram ads' },
    { id: 'ex_5', date: day(-3), category: 'Utilities', amount: 95000, note: 'Internet & water' },
  ];
  const purchaseOrders = [
    { id: 'po_1', number: 'PO-0231', supplierId: 'sp_ll', status: 'sent', createdAt: nowTs - 2 * 86400000, expected: day(3), items: [{ productId: 'pr_spf', qty: 12, cost: 11000, received: 0 }, { productId: 'pr_vitc', qty: 10, cost: 17500, received: 0 }] },
    { id: 'po_2', number: 'PO-0230', supplierId: 'sp_pb', status: 'partial', createdAt: nowTs - 6 * 86400000, expected: day(-1), items: [{ productId: 'pr_almond', qty: 5000, cost: 9, received: 5000 }, { productId: 'pr_lavender', qty: 500, cost: 120, received: 0 }] },
    { id: 'po_3', number: 'PO-0229', supplierId: 'sp_cc', status: 'received', createdAt: nowTs - 12 * 86400000, expected: day(-9), items: [{ productId: 'pr_sheets', qty: 300, cost: 350, received: 300 }] },
  ];
  const cashups = [];
  for (let d = -6; d <= -1; d++) {
    const date = day(d);
    const daySales = sales.filter((s) => s.date === date);
    const cash = daySales.reduce((a, s) => a + s.payments.filter((p) => p.method === 'cash').reduce((x, p) => x + p.amount, 0), 0);
    const variance = d === -3 ? -2000 : 0;
    cashups.push({ id: `cu_${d}`, date, float: 50000, expectedCash: cash + 50000, countedCash: cash + 50000 + variance, variance, reason: variance ? 'Change given wrongly to walk-in client' : '', by: 'st_joy', approvedBy: 'st_funmi', ts: tsOf(date, 21 * 60 + 10) });
  }

  // Loyalty points and lapsed / high-spender tags derived from history
  clients.forEach((c) => {
    const spent = sales.filter((s) => s.clientId === c.id).reduce((a, s) => a + s.total, 0);
    c.loyaltyPoints = Math.floor(spent / 1000) + Math.floor(r() * 120);
    if (spent > 450000 && !c.tags.includes('High spender')) c.tags.push('High spender');
    if (c.noShows >= 2) c.tags.push('No-show risk');
    if (c.corporateId) c.tags.push('Corporate');
  });

  const audit = [
    { id: 'au_1', ts: nowTs - 2 * 86400000, userId: 'st_adaeze', action: 'price.change', entity: 'Signature Glow Facial', before: '₦42,000', after: '₦45,000' },
    { id: 'au_2', ts: nowTs - 30 * 3600000, userId: 'st_funmi', action: 'discount.approve', entity: 'RC-20811', before: '—', after: '15% (VIP)' },
    { id: 'au_3', ts: nowTs - 20 * 3600000, userId: 'st_emeka', action: 'stock.adjust', entity: 'Lemongrass Soy Candle', before: '4', after: '2 (damaged)' },
    { id: 'au_4', ts: nowTs - 6 * 3600000, userId: 'st_funmi', action: 'cashup.signoff', entity: 'Cash-up yesterday', before: '—', after: 'Variance ₦0' },
  ];

  return {
    version: 4,
    seededFor: today,
    branch: BRANCH,
    settings: { ...SETTINGS },
    services: SERVICES,
    addOns: ADDONS,
    rooms,
    staff: STAFF,
    products: PRODUCTS.map((p) => ({ ...p, supplierId: SUPPLIER_OF[p.brand], expiresAt: p.expiryDays ? day(p.expiryDays) : null })),
    suppliers: SUPPLIERS,
    clients,
    shifts,
    blocks,
    bookings,
    sales,
    orders,
    giftCards,
    plans,
    credits,
    conversations,
    tickets,
    wetLogs,
    checklists: [],
    waitlist,
    leaveRequests,
    swaps,
    promotions,
    reviews,
    expenses,
    purchaseOrders,
    cashups,
    stockMoves: [],
    clock: [],
    audit,
    corporates: [{ id: 'co_zenith', name: 'Zenith Bank HR', contact: 'Kunle Ogundipe', rate: '15% off list', credit: 2000000, terms: 'Net 30' }],
    createdAt: today,
  };
}
