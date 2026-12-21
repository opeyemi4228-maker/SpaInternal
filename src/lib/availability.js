import { OPEN, CLOSE } from './clock.js';
import { certificationGap } from './sales.js';
import { consentFormFor, validConsent, CONSENT_FORMS, equipmentClashes } from './crm.js';

/** Statuses that occupy a therapist/room on the calendar. */
export const ACTIVE = ['pending', 'booked', 'confirmed', 'checked_in', 'in_treatment', 'completed'];

export const STATUS = {
  pending: { label: 'Pending payment', tone: 'warn', color: '#b9852a' },
  booked: { label: 'Booked', tone: 'info', color: '#3f6fb0' },
  confirmed: { label: 'Confirmed', tone: 'brand', color: '#2b6458' },
  checked_in: { label: 'Checked in', tone: 'sand', color: '#a87a35' },
  in_treatment: { label: 'In treatment', tone: 'good', color: '#7a4b8e' },
  completed: { label: 'Completed', tone: 'good', color: '#6f7d78' },
  no_show: { label: 'No-show', tone: 'critical', color: '#b42d33' },
  cancelled: { label: 'Cancelled', tone: 'neutral', color: '#9aa29f' },
};

/** Allowed transitions (Section 5.1 state diagram). */
export const NEXT = {
  pending: ['booked', 'cancelled'],
  booked: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_treatment', 'cancelled'],
  in_treatment: ['completed'],
  completed: [],
  no_show: [],
  cancelled: [],
};

const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
export const endWithBuffer = (b) => b.start + b.duration + (b.buffer ?? 15);

/**
 * The roster entry for a staff member on a date: an explicit shift if one was saved,
 * otherwise their default weekly pattern (so rosters never "run out").
 */
export function shiftRecord(state, staffId, date) {
  const s = state.shifts.find((x) => x.staffId === staffId && x.date === date);
  if (s) return s;
  const st = state.staff.find((x) => x.id === staffId);
  if (!st || !st.active || !st.pattern) return { staffId, date, type: 'off', virtual: true };
  const dow = new Date(`${date}T00:00:00`).getDay();
  if (st.pattern.off.includes(dow)) return { staffId, date, type: 'off', virtual: true };
  return { staffId, date, type: 'work', start: st.pattern.start, end: st.pattern.end, tmpl: st.pattern.tmpl, virtual: true };
}

/** Working shift for staff on a date, or null when off / on leave. */
export function shiftFor(state, staffId, date) {
  const s = shiftRecord(state, staffId, date);
  return s.type === 'work' ? s : null;
}

export function clashes(state, { staffId, roomId, date, start, duration, buffer = 15, ignoreId, groupId }) {
  const end = start + duration + buffer;
  const out = [];
  for (const b of state.bookings) {
    if (b.id === ignoreId || b.date !== date || !ACTIVE.includes(b.status)) continue;
    if (!overlaps(start, end, b.start, endWithBuffer(b))) continue;
    if (staffId && b.staffId === staffId) out.push({ kind: 'therapist', booking: b });
    // Same-group guests (couples/groups) share a multi-guest room
    else if (roomId && b.roomId === roomId && !(groupId && b.groupId === groupId)) out.push({ kind: 'room', booking: b });
  }
  for (const bl of state.blocks) {
    if (bl.date !== date || !overlaps(start, end, bl.start, bl.end)) continue;
    if ((staffId && bl.staffId === staffId) || (roomId && bl.roomId === roomId)) out.push({ kind: 'block', block: bl });
  }
  return out;
}

export function therapistMinutes(state, staffId, date, ignoreId) {
  return state.bookings
    .filter((b) => b.staffId === staffId && b.date === date && b.id !== ignoreId && ACTIVE.includes(b.status))
    .reduce((a, b) => a + b.duration, 0);
}

/** Why this person may not perform this service on this date (missing or lapsed certificate), or null. */
export function certBlock(state, staff, serviceId, date) {
  const proc = (state.procedures || []).find((x) => x.serviceId === serviceId && x.status === 'active');
  return certificationGap(staff, proc, date);
}

/** Full validation of a proposed booking. Returns { ok, errors[], warnings[] } */
export function validate(state, p) {
  const errors = [];
  const warnings = [];
  const svc = state.services.find((s) => s.id === p.serviceId);
  const staff = state.staff.find((s) => s.id === p.staffId);
  const room = state.rooms.find((r) => r.id === p.roomId);
  if (!svc) errors.push('Choose a service.');
  if (!staff) errors.push('Choose a therapist.');
  if (!room) errors.push('Choose a room.');
  if (errors.length) return { ok: false, errors, warnings };

  const end = p.start + svc.duration;
  if (p.start < OPEN || end > CLOSE) errors.push('Outside business hours (9:00 am – 9:00 pm).');
  if (!staff.skills.includes(svc.skill)) errors.push(`${staff.name.split(' ')[0]} is not qualified for ${svc.category}.`);
  const cert = certBlock(state, staff, svc.id, p.date);
  if (cert) errors.push(`${staff.name.split(' ')[0]}: ${cert}. Choose someone certified.`);
  if (!svc.roomTypes.includes(room.type)) errors.push(`${room.name} is not suitable for this service.`);
  if (room.status === 'out_of_order') errors.push(`${room.name} is out of order.`);
  const shift = shiftFor(state, staff.id, p.date);
  if (!shift) errors.push(`${staff.name.split(' ')[0]} is not rostered on this day.`);
  else if (p.start < shift.start || end > shift.end) errors.push(`Outside ${staff.name.split(' ')[0]}'s shift.`);

  for (const c of clashes(state, { ...p, duration: svc.duration, buffer: svc.buffer })) {
    if (c.kind === 'block') errors.push(`Blocked: ${c.block.label}.`);
    else {
      const who = c.kind === 'therapist' ? staff.name.split(' ')[0] : room.name;
      errors.push(`${who} is busy (${c.booking.ref}) including the ${c.booking.buffer}-min clean-up buffer.`);
    }
  }
  for (const e of equipmentClashes(state, { serviceId: svc.id, date: p.date, start: p.start, duration: svc.duration, buffer: svc.buffer, ignoreId: p.ignoreId })) {
    errors.push(e.outOfOrder ? `${e.equipment.name} is out of order.` : `${e.equipment.name} is in use then (${e.bookings.map((b) => b.ref).join(', ')}).`);
  }
  if (svc.skill === 'massage' || svc.skill === 'body') {
    const used = therapistMinutes(state, staff.id, p.date, p.ignoreId) + svc.duration;
    if (used > state.settings.maxTreatmentMins) warnings.push(`This takes ${staff.name.split(' ')[0]} to ${(used / 60).toFixed(1)} treatment hours (limit ${state.settings.maxTreatmentMins / 60}h).`);
  }
  const client = state.clients.find((c) => c.id === p.clientId);
  if (client && svc.contraindications?.length) {
    const hit = svc.contraindications.filter((x) => client.conditions?.includes(x));
    if (hit.length) warnings.push(`Contraindication: client reported ${hit.join(', ')}. Therapist must review before treatment.`);
  }
  const form = consentFormFor(svc);
  if (client && form && !validConsent(state, client.id, form, p.date)) warnings.push(`No signed ${CONSENT_FORMS[form].toLowerCase()} on file. It must be signed before treatment starts.`);
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}

/**
 * Smart availability: every start time where a qualified therapist on shift, a suitable room
 * and the full duration + buffer are free.
 */
export function findSlots(state, { serviceId, date, staffId = null, ignoreId, minStart = OPEN, step = 15 }) {
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc) return [];
  const therapists = state.staff.filter(
    (s) => s.role === 'therapist' && s.active && s.skills.includes(svc.skill) && (!staffId || s.id === staffId) && !certBlock(state, s, serviceId, date),
  );
  const rooms = state.rooms.filter((r) => svc.roomTypes.includes(r.type) && r.status !== 'out_of_order');
  const out = [];
  for (let t = Math.max(OPEN, Math.ceil(minStart / step) * step); t + svc.duration <= CLOSE; t += step) {
    for (const th of therapists) {
      const sh = shiftFor(state, th.id, date);
      if (!sh || t < sh.start || t + svc.duration > sh.end) continue;
      if (clashes(state, { staffId: th.id, date, start: t, duration: svc.duration, buffer: svc.buffer, ignoreId }).length) continue;
      if (equipmentClashes(state, { serviceId, date, start: t, duration: svc.duration, buffer: svc.buffer, ignoreId }).length) break;
      const room = rooms.find((r) => !clashes(state, { roomId: r.id, date, start: t, duration: svc.duration, buffer: svc.buffer, ignoreId }).length);
      if (room) {
        out.push({ start: t, staffId: th.id, roomId: room.id });
        break;
      }
    }
  }
  return out;
}

export function freeRoomsAt(state, { serviceId, date, start, ignoreId }) {
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc) return [];
  return state.rooms.filter(
    (r) => svc.roomTypes.includes(r.type) && r.status !== 'out_of_order' &&
      !clashes(state, { roomId: r.id, date, start, duration: svc.duration, buffer: svc.buffer, ignoreId }).length,
  );
}
