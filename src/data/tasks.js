/**
 * Tasks & deadlines: sample work for demo mode, dated around today so there is always something
 * overdue, due today, waiting sign-off and done. Added once; deleting tasks never brings them back.
 */
import { addDays } from '../lib/format.js';
import { dayLabel } from '../lib/tasks.js';

const at = (date, h = 9, m = 0) => new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+01:00`).getTime();

// [id, by, to, title, dueOffset, dueTime, priority, branch, status, opts]
const SAMPLE = [
  ['steam', 'st_funmi', 'st_sade', 'Deep-clean the steam room and log the temperature', 0, '18:00', 'high', 'br_spa', 'doing',
    { repeat: 'weekly', made: -6, desc: 'Weekly deep clean. Wipe benches with the approved disinfectant, descale the generator outlet and log the temperature after it reheats.', steps: [['Drain and descale the generator outlet', true], ['Scrub benches and walls', false], ['Replace the aroma cartridge', false], ['Log temperature after 30 minutes', false]] }],
  ['report', 'st_adaeze', 'st_funmi', 'December sales report for all five branches', 2, null, 'high', null, 'todo',
    { made: -3, desc: 'One page per branch: revenue against November, top services and products, and anything that needs my decision.', steps: [['Derma Aesthetics', false], ['Skincare Kitchen', false], ['Rejuvenating Spa', false], ['Skin Institute fees', false], ['Dental Clinic set-up costs', false]] }],
  ['ivstock', 'st_funmi', 'st_emeka', 'Count Derma stock and reorder IV drip supplies', -1, null, 'urgent', 'br_derma', 'doing',
    { made: -5, desc: 'We have three IV glow bookings on Friday. Make sure we are not short.', steps: [['Count IV kits and cannulas', true], ['Check expiry dates', true], ['Send the order to MedLine Pharma', false]], log: [[-1, 'st_emeka', 'comment', 'Counted. Waiting for the price list from MedLine before I order.']] }],
  ['callback', 'st_funmi', 'st_blessing', 'Call back clients who haven’t visited in 60 days', 1, null, 'normal', 'br_spa', 'todo',
    { made: -2, desc: 'Use the call list in Marketing. Offer the December glow package and note who wants a booking.' }],
  ['train', 'st_funmi', 'st_tolu', 'Train Daniel on the hot-stone massage routine', 5, null, 'normal', 'br_spa', 'todo',
    { made: -1, steps: [['Demonstrate the full routine', false], ['Daniel practises on a colleague', false], ['Sign off his first client session', false]] }],
  ['leaflet', 'st_adaeze', 'st_nkechi', 'Write the IV glow aftercare leaflet', -2, null, 'high', 'br_derma', 'review',
    { made: -8, submitted: -1, desc: 'What clients should and shouldn’t do in the 48 hours after an IV session. One page, simple words.', log: [[-1, 'st_nkechi', 'status', 'Sent for sign-off: Draft attached in the Derma folder. Used the wording from our consent form.']] }],
  ['photos', 'st_funmi', 'st_chiamaka', 'New photos of the facial menu for Instagram', 3, null, 'low', 'br_spa', 'doing',
    { made: -4, extension: { days: 7, reason: 'The ring light is broken. A new one arrives on Monday.' } }],
  ['fees', 'st_adaeze', 'st_bisi', 'Reconcile Skin Institute fee payments', 0, '17:00', 'high', 'br_institute', 'doing',
    { made: -4, desc: 'Match every transfer in the bank statement to a student payment. List anything that doesn’t match.' }],
  ['robes', 'st_funmi', 'st_musa', 'Restock robes, towels and slippers in every room', 0, '10:00', 'normal', 'br_spa', 'todo',
    { repeat: 'daily', made: -1, review: false }],
  ['dentist', 'st_adaeze', 'st_funmi', 'Interview dentist candidates for the Dental Clinic', 6, null, 'high', 'br_dental', 'todo',
    { made: -2, steps: [['Shortlist three CVs', true], ['Book interviews', false], ['Check licences with the dental council', false], ['Send me your top choice', false]] }],
  ['prenatal', 'st_funmi', 'st_ifeoma', 'Finish the prenatal massage refresher course', -3, null, 'normal', 'br_spa', 'todo',
    { made: -14 }],
  ['label', 'st_adaeze', 'st_emeka', 'Label the new acne cream batch', -2, null, 'normal', 'br_kitchen', 'done',
    { made: -5, done: -3, reviewed: 'st_adaeze' }],
  ['confirm', 'st_funmi', 'st_joy', 'Confirm tomorrow’s bookings on WhatsApp', -1, '16:00', 'normal', 'br_spa', 'done',
    { made: -1, done: -1, review: false }],
  ['polish', 'st_funmi', 'st_kemi', 'Order the new gel polish colours', -6, null, 'low', 'br_spa', 'done',
    { made: -10, done: -4, reviewed: 'st_funmi' }],
  ['pricelist', 'st_blessing', 'st_blessing', 'Print the new price list for reception', 1, null, 'normal', 'br_spa', 'todo',
    { made: -1, review: false }],
];

/** Add the sample tasks once (demo mode only) and make sure the collection exists. */
export function migrateTasks(s, { today, demo = true } = {}) {
  let changed = false;
  if (!Array.isArray(s.tasks)) { s.tasks = []; changed = true; }
  if (!demo || s.tasksSeeded) return changed;
  changed = true;
  const staff = new Set((s.staff || []).map((x) => x.id));
  for (const [key, by, to, title, dueOff, dueTime, priority, branchId, status, o] of SAMPLE) {
    if (!staff.has(by) || !staff.has(to) || s.tasks.some((t) => t.id === `tk_demo_${key}`)) continue;
    const made = addDays(today, o.made ?? -2);
    const due = addDays(today, dueOff);
    const doneOn = o.done != null ? addDays(today, o.done) : null;
    const activity = [{ id: `ta_${key}_0`, ts: at(made), by, kind: 'create', text: by === to ? 'Added a to-do' : 'Gave this task' }];
    if (['doing', 'review', 'done'].includes(status)) activity.push({ id: `ta_${key}_1`, ts: at(addDays(made, 1), 10, 15), by: to, kind: 'status', text: 'Started' });
    for (const [i, [off, who, kind, text]] of (o.log || []).entries()) activity.push({ id: `ta_${key}_l${i}`, ts: at(addDays(today, off), 15, 20), by: who, kind, text });
    if (status === 'done') activity.push({ id: `ta_${key}_d`, ts: at(doneOn, 16, 40), by: o.reviewed ?? to, kind: 'status', text: o.reviewed ? 'Signed off' : 'Marked done' });
    let extension = null;
    if (o.extension) {
      const date = addDays(due, o.extension.days);
      extension = { date, reason: o.extension.reason, status: 'pending', at: at(addDays(today, -1), 11), by: to };
      activity.push({ id: `ta_${key}_x`, ts: extension.at, by: to, kind: 'extension', text: `Asked to move the deadline to ${dayLabel(date)}: ${o.extension.reason}` });
    }
    s.tasks.push({
      id: `tk_demo_${key}`, title, desc: o.desc ?? '', assignee: to, createdBy: by, createdAt: at(made), due, dueTime, priority,
      repeat: o.repeat ?? 'none', branchId, status, review: by !== to && o.review !== false,
      checklist: (o.steps || []).map(([label, done], i) => ({ id: `ck_${key}_${i}`, label, done: status === 'done' || done, doneBy: status === 'done' || done ? to : null })),
      activity, startedAt: status === 'todo' ? null : at(addDays(made, 1), 10, 15),
      submittedAt: status === 'review' ? at(addDays(today, o.submitted ?? -1), 15, 20) : null,
      completedAt: doneOn ? at(doneOn, 16, 40) : null, completedOn: doneOn, reviewedBy: o.reviewed ?? null, extension,
    });
  }
  s.tasksSeeded = true;
  return changed;
}
