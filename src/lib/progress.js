/**
 * Client progress: a treatment plan is a course of sessions with a goal. Every progress note
 * written on the plan is one session; the severity score (0 clear, 10 severe) or the weight
 * recorded with it shows whether the client is getting better.
 */
import { addDays, diffDays } from './format.js';

export const PLAN_STATUS = { active: 'In progress', completed: 'Finished', stopped: 'Stopped' };
export const PHOTO_VIEWS = { front: 'Front', left: 'Left side', right: 'Right side', area: 'Treated area' };
export const CLINICAL_SKILLS = ['iv', 'derma', 'dental', 'facial'];
const COMING = ['pending', 'booked', 'confirmed', 'checked_in', 'in_treatment'];

export const sessionsOf = (state, planId) => (state.treatmentRecords || []).filter((r) => r.planId === planId).sort((a, b) => (a.date === b.date ? a.ts - b.ts : a.date < b.date ? -1 : 1));

/** Everything the screens show about one plan. */
export function planProgress(state, plan, today) {
  const sessions = sessionsOf(state, plan.id);
  const done = sessions.length;
  const last = sessions[done - 1]?.date ?? null;
  const active = plan.status === 'active';
  const nextDue = !active || done >= plan.sessions ? null : last ? addDays(last, plan.intervalDays) : plan.startedOn;
  const booked = active ? (state.bookings || []).filter((b) => b.clientId === plan.clientId && b.serviceId === plan.serviceId && b.date >= today && COMING.includes(b.status)).sort((a, b) => (a.date < b.date ? -1 : 1))[0] ?? null : null;
  const late = nextDue && !booked && nextDue < today ? diffDays(today, nextDue) : 0;
  // What improvement is measured on: weight for the weight-loss programme, the severity score for the rest.
  const kg = plan.programme === 'weight';
  const points = kg ? sessions.filter((r) => r.weightKg).map((r) => ({ date: r.date, v: r.weightKg }))
    : [...(plan.startScore != null ? [{ date: plan.startedOn, v: plan.startScore }] : []), ...sessions.filter((r) => r.score != null).map((r) => ({ date: r.date, v: r.score }))];
  const a = points[0]?.v;
  const b = points[points.length - 1]?.v;
  const change = points.length < 2 ? null : kg ? Math.round((a - b) * 10) / 10 : a ? Math.round(((a - b) / a) * 100) : null; // above 0 is better
  const state_ = !active ? plan.status : done >= plan.sessions ? 'review' : late ? 'late' : change != null && done >= 2 && change <= 0 ? 'watch' : 'ok';
  return { sessions, done, total: plan.sessions, pct: Math.min(100, Math.round((done / plan.sessions) * 100)), last, nextDue, booked, late, kg, points, first: a ?? null, latest: b ?? null, change, state: state_ };
}

/** Short words and a colour for where a plan stands. */
export function planLabel(p) {
  if (p.state === 'completed') return ['Finished', 'good'];
  if (p.state === 'stopped') return ['Stopped', ''];
  if (p.state === 'review') return ['Sessions done · review', 'info'];
  if (p.state === 'late') return [`${p.late} day${p.late === 1 ? '' : 's'} overdue`, 'critical'];
  if (p.state === 'watch') return ['No improvement yet', 'warn'];
  return [p.booked ? 'Next session booked' : 'On track', 'good'];
}
export const changeText = (p) => (p.change == null ? null : p.kg ? (p.change >= 0 ? `${p.change} kg lost` : `${-p.change} kg gained`) : p.change > 0 ? `${p.change}% better` : p.change < 0 ? `${-p.change}% worse` : 'No change');
