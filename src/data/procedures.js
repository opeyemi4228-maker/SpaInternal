/**
 * Starting protocols for the procedure library (§10). Written as sample content for the demo:
 * ESB Brand's clinical team must review and approve the real settings, concentrations and timings.
 */
const P = (serviceId, code, category, o) => ({ serviceId, code, category, ...o });

export const PROTOCOLS = [
  P('sv_glow60', 'FC-01', 'Facials', {
    desc: 'Our signature brightening facial: deep cleanse, gentle exfoliation, extractions where needed, a brightening mask and massage.',
    indications: ['Dull skin', 'Uneven tone', 'Dehydration'], contraindications: ['Active cold sores', 'Open wounds or broken skin', 'Recent chemical peel (7 days)', 'Sunburn'],
    fitzpatrick: 'I–VI', prep: ['Stop retinoids 3 days before', 'No waxing of the face 3 days before'],
    checklist: ['Medical history up to date', 'Allergies checked against products', 'Skin today: no sunburn or open lesions', 'Consent on file'],
    steps: [['Double cleanse', 5], ['Skin analysis under the lamp', 5], ['Enzyme exfoliation', 8], ['Steam and extractions (only where needed)', 10], ['Brightening serum and mask', 15], ['Face, neck and shoulder massage', 10], ['Moisturiser and SPF 50', 4]],
    products: [['pr_rose', 0.05], ['pr_spf', 0.03]], aftercare: 'Avoid make-up for 6 hours. Use SPF 50 every morning. No scrubs or acids for 48 hours.',
    warning: 'Swelling, blistering or a rash that is getting worse after 24 hours.', homeCare: ['pr_rose', 'pr_spf'], photos: true, sessions: 1, intervalDays: 28, downtime: 'None. Slight redness for up to 1 hour.',
  }),
  P('sv_hydra45', 'FC-02', 'Advanced facials', {
    desc: 'Machine-assisted cleanse, exfoliation, extraction and hydration in one treatment.',
    indications: ['Congestion', 'Dehydration', 'Fine lines'], contraindications: ['Active cold sores', 'Rosacea flare', 'Isotretinoin in the last 6 months', 'Pregnancy (some serums)'],
    fitzpatrick: 'I–VI', certification: 'HydraFacial Certified', equipment: 'HydraFacial machine', settings: ['Vacuum level', 'Serum used per step'],
    prep: ['Stop retinoids 5 days before'], checklist: ['Medical history up to date', 'No isotretinoin in 6 months', 'Machine cleaned and tips sterile', 'Consent on file'],
    steps: [['Cleanse and peel', 8], ['Extraction with vortex tip', 10], ['Hydrating serum infusion', 10], ['LED (optional)', 10], ['SPF', 2]],
    aftercare: 'No make-up for 6 hours, no exfoliants for 72 hours, SPF daily.', warning: 'Bruising or a burning feeling after 24 hours.', photos: true, sessions: 6, intervalDays: 14, downtime: 'None.',
  }),
  P('sv_acne60', 'AC-01', 'Acne programmes', {
    desc: 'Clarifying facial for active acne: antibacterial cleanse, salicylic exfoliation, careful extractions and a calming mask.',
    indications: ['Acne (grade 1–3)', 'Blackheads', 'Oily skin'], contraindications: ['Grade 4 cystic acne (refer to a doctor)', 'Isotretinoin in the last 6 months', 'Allergy to aspirin (salicylic acid)'],
    fitzpatrick: 'I–VI (care with post-inflammatory marks on IV–VI)', patchTest: { required: true, waitHours: 48 },
    checklist: ['Acne grade recorded', 'Patch test passed', 'Photos taken (front, left, right)', 'Consent on file'],
    steps: [['Antibacterial cleanse', 5], ['Salicylic exfoliation (timed)', 6], ['Steam', 6], ['Extractions with sterile tools', 15], ['High-frequency', 5], ['Calming clay mask', 15], ['Oil-free moisturiser and SPF', 3]],
    products: [['pr_k_acne', 0.1]], aftercare: 'Do not pick. Use the Skincare Kitchen acne cream at night. SPF every morning.', warning: 'Spreading redness, pus or fever.', homeCare: ['pr_k_acne', 'pr_k_pimple'], photos: true, sessions: 6, intervalDays: 14, downtime: 'Redness for up to 24 hours.',
  }),
  P('sv_iv_glow', 'IV-01', 'IV & medical aesthetics', {
    desc: 'Intravenous vitamin and antioxidant drip, given by a registered nurse.',
    indications: ['Dull skin', 'Tiredness', 'Before events'], contraindications: ['Pregnancy or breastfeeding', 'Kidney disease', 'G6PD deficiency', 'Heart failure', 'Allergy to any ingredient'],
    fitzpatrick: 'I–VI', certification: 'IV Therapy Certificate', patchTest: { required: false },
    checklist: ['Blood pressure and pulse recorded', 'G6PD status known', 'Not pregnant (asked and recorded)', 'Cannula site checked', 'Consent on file', 'Doctor’s order on file'],
    steps: [['Vital signs', 5], ['Prepare the drip (check batch and expiry)', 5], ['Insert cannula', 5], ['Infuse at the prescribed rate', 30], ['Remove cannula, dress the site', 3], ['Observe for 15 minutes', 15]],
    products: [['pr_iv_glow', 1]], aftercare: 'Drink water. Keep the dressing on for 1 hour. Call us if the arm swells or you feel unwell.', warning: 'Swelling or pain at the needle site, rash, breathlessness, dizziness: call immediately.', photos: false, sessions: 4, intervalDays: 7, downtime: 'None.',
  }),
  P('sv_iv_white', 'IV-02', 'IV & medical aesthetics', {
    desc: 'Glutathione-based drip for brightening, given by a registered nurse under a doctor’s order.',
    indications: ['Uneven tone', 'Dark marks'], contraindications: ['Pregnancy or breastfeeding', 'Kidney or liver disease', 'G6PD deficiency', 'Asthma (sulphite sensitivity)'],
    fitzpatrick: 'I–VI', certification: 'IV Therapy Certificate',
    checklist: ['Vital signs recorded', 'G6PD status known', 'Not pregnant', 'Consent on file', 'Doctor’s order on file'],
    steps: [['Vital signs', 5], ['Prepare the drip', 5], ['Insert cannula', 5], ['Infuse slowly', 25], ['Remove cannula', 3], ['Observe for 15 minutes', 15]],
    aftercare: 'Use SPF daily. Drink water.', warning: 'Rash, breathlessness or dizziness: call immediately.', photos: true, sessions: 8, intervalDays: 7, downtime: 'None.',
  }),
  P('sv_dt60', 'MS-02', 'Massage', {
    desc: 'Firm pressure massage working on the deeper muscle layers.',
    indications: ['Muscle tension', 'Back and shoulder pain'], contraindications: ['Blood clots or varicose veins in the area', 'Recent surgery', 'Fever', 'Pregnancy (use prenatal massage)', 'Blood thinners (lighter pressure)'],
    fitzpatrick: 'Not relevant', certification: 'Diploma in Massage Therapy',
    checklist: ['Pressure preference asked', 'Areas to avoid noted', 'Room temperature and linen ready'],
    steps: [['Consultation and pressure check', 5], ['Back and shoulders', 20], ['Legs', 15], ['Arms, neck and scalp', 15], ['Rest and water', 5]],
    aftercare: 'Drink water. Avoid hard exercise today. Some soreness for a day is normal.', warning: 'Bruising or pain that gets worse after 48 hours.', photos: false, sessions: 1, intervalDays: 14, downtime: 'None.',
  }),
  P('sv_pre60', 'MS-05', 'Massage', {
    desc: 'Side-lying massage for pregnant clients after the first trimester.',
    indications: ['Pregnancy back pain', 'Swollen legs', 'Stress'], contraindications: ['First trimester', 'High-risk pregnancy without doctor’s note', 'Pre-eclampsia', 'Bleeding'],
    fitzpatrick: 'Not relevant', certification: 'Prenatal Massage Certificate',
    checklist: ['Weeks of pregnancy recorded (must be over 12)', 'Doctor’s note if high-risk', 'Side-lying pillows ready'],
    steps: [['Consultation', 5], ['Side-lying back massage', 20], ['Legs (light, upward strokes)', 15], ['Arms, neck and scalp', 15], ['Rest', 5]],
    aftercare: 'Drink water and rest.', warning: 'Any bleeding, cramps or dizziness: contact your doctor.', photos: false, sessions: 1, intervalDays: 14, downtime: 'None.',
  }),
  P('sv_wbr30', 'WX-02', 'Hair removal', {
    desc: 'Hot-wax hair removal of the bikini area.',
    indications: ['Unwanted hair'], contraindications: ['Retinoid use on the area', 'Broken skin', 'Recent sunburn', 'Diabetes (care with healing)'],
    fitzpatrick: 'I–VI (care with ingrown hairs and marks on IV–VI)', patchTest: { required: false },
    checklist: ['Hair length at least 5 mm', 'No retinoids on the area', 'Fresh spatula for every dip'],
    steps: [['Cleanse', 3], ['Pre-wax oil', 2], ['Wax in sections', 20], ['Tweeze strays', 3], ['Soothing lotion', 2]],
    aftercare: 'No tight clothes, swimming, sauna or gym for 24 hours. Exfoliate gently from day 3.', warning: 'Pus, spreading redness or many ingrown hairs.', photos: false, sessions: 1, intervalDays: 28, downtime: 'Redness for a few hours.',
  }),
];

/** Every other service gets a draft entry so the library covers the whole menu. */
export function draftProtocol(sv) {
  const CAT = { Massage: 'Massage', Facials: 'Facials', 'Body Treatments': 'Body', Nails: 'Nails', Waxing: 'Hair removal', "Men's Grooming": 'Facials', 'IV Treatments': 'IV & medical aesthetics', 'Weight Loss': 'IV & medical aesthetics', 'Skin Clinic': 'Consultation' };
  return {
    serviceId: sv.id, code: '', category: CAT[sv.category] ?? 'Facials', desc: sv.desc || '', indications: [], contraindications: (sv.contraindications || []).slice(), fitzpatrick: '',
    prep: [], checklist: ['Medical history up to date', 'Consent on file'], steps: [[sv.name, sv.duration]], products: [], aftercare: '', warning: '', photos: false, sessions: 1, intervalDays: 0, downtime: '',
    draft: true,
  };
}
