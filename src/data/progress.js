/** Treatment plans and progress photos. Safe to run on every start; the sample plans are added once, in demo mode only. */
import { addDays } from '../lib/format.js';

export function migrateProgress(s, { today, demo = true } = {}) {
  let changed = false;
  for (const c of ['treatmentPlans', 'photos']) if (!Array.isArray(s[c])) { s[c] = []; changed = true; }
  if (!demo || s.progressDemo) return changed;
  s.progressDemo = today;

  const plan = (id, clientId, serviceId, programme, by, ago, o) => ({ id, clientId, serviceId, programme, goal: '', startScore: null, sessions: 6, intervalDays: 14, startedOn: addDays(today, -ago), status: 'active', summary: '', closedOn: null, by, ts: Date.now() - ago * 86400000, ...o });
  // The sample weight-loss and IV clients already have notes: put them on plans.
  for (const [recs, id, svc, programme, o] of [
    [['tr_demo_1', 'tr_demo_2', 'tr_demo_3'], 'tp_demo_1', 'sv_wl_inject', 'weight', { goal: 'Lose 10 kg in three months', sessions: 8, intervalDays: 14 }],
    [['tr_demo_5', 'tr_demo_6'], 'tp_demo_2', 'sv_iv_white', 'iv', { goal: 'Even, brighter skin tone', startScore: 7, sessions: 8, intervalDays: 14 }],
  ]) {
    const list = recs.map((x) => s.treatmentRecords?.find((r) => r.id === x)).filter(Boolean);
    if (list.length !== recs.length || !s.services.some((x) => x.id === svc)) continue;
    s.treatmentPlans.push({ ...plan(id, list[0].clientId, svc, programme, list[0].by, 0, o), startedOn: list[0].date, ts: list[0].ts });
    list.forEach((r, i) => { r.planId = id; if (programme === 'iv') r.score = 6 - i; });
  }
  // Acne courses with the lead aesthetician, on clients she has treated.
  const who = [...new Set(s.bookings.filter((b) => b.staffId === 'st_chiamaka' && b.status === 'completed').map((b) => b.clientId))].slice(0, 3);
  if (!s.services.some((x) => x.id === 'sv_acne60')) return true;
  const COURSES = [
    { goal: 'Clear active breakouts on both cheeks', start: 8, from: 58, gap: 14, scores: [7, 5, 4, 3] },
    { goal: 'Calm acne and fade the marks it left', start: 6, from: 47, gap: 14, scores: [6, 5] }, // third session missed: overdue
    { goal: 'Clear forehead acne before her wedding', start: 7, from: 84, gap: 14, scores: [6, 5, 4, 2, 2, 1], done: true },
  ];
  const NOTES = ['First session. Skin analysed, gentle extractions, routine for home explained.', 'Fewer new spots. Tolerated the exfoliation well.', 'Redness down, texture smoother. Continue the night cream.', 'Marks are fading. Client very happy.', 'Only two small spots left.', 'Skin clear. Moved to a monthly maintenance facial.'];
  who.forEach((clientId, i) => {
    const c = COURSES[i];
    const id = `tp_demo_${i + 3}`;
    const end = addDays(today, -c.from + (c.scores.length - 1) * c.gap);
    s.treatmentPlans.push(plan(id, clientId, 'sv_acne60', 'skin', 'st_chiamaka', c.from, { goal: c.goal, startScore: c.start, intervalDays: c.gap, ...(c.done ? { status: 'completed', closedOn: end, summary: 'Goal reached. Maintenance facial every month.' } : {}) }));
    c.scores.forEach((score, n) => {
      const date = addDays(today, -c.from + n * c.gap);
      s.treatmentRecords.push({ id: `tr_demo_p${i}_${n}`, planId: id, score, clientId, programme: 'skin', date, serviceId: 'sv_acne60', bookingId: null, note: NOTES[n], weightKg: null, waistCm: null, followUpOn: null, followUpDone: false, area: 'Face', used: 'Salicylic exfoliation, calming mask', reaction: n ? '' : 'Mild redness, settled in 20 minutes', aftercare: true, by: 'st_chiamaka', ts: new Date(`${date}T14:00:00+01:00`).getTime() });
    });
  });
  return true;
}
