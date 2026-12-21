import { planProgress } from './progress';
import { useMemo } from 'react';
import { useStore } from '../store/store';
import { addDays, diffDays, fmtTime, isoDate, naira, sum } from './format.js';
import { ACTIVE, shiftRecord } from './availability.js';
import { access, can } from './permissions.js';
import { callList, consentFormFor, validConsent, CONSENT_FORMS } from './crm.js';
import { dueState, managesTasks } from './tasks.js';
import { hrAlerts, unreadProtocols, GRACE_MINS } from './sales.js';

export const saleNet = (s) => s.subtotal - s.discount - (s.refunded || 0);
export const saleService = (s) => sum(s.items.filter((i) => i.kind === 'service'), (i) => i.price * i.qty);
export const saleRetail = (s) => sum(s.items.filter((i) => i.kind !== 'service'), (i) => i.price * i.qty);
export const ORDER_COUNTED = ['paid', 'packed', 'dispatched', 'delivered'];
export const orderNet = (o) => sum(o.items, (i) => i.price * i.qty);

/** Section 11 KPIs for a date range (inclusive). */
export function computeKpis(state, from, to) {
  const inR = (d) => d >= from && d <= to;
  const sales = state.sales.filter((s) => inR(s.date));
  const orders = state.orders.filter((o) => ORDER_COUNTED.includes(o.status) && inR(isoDate(o.createdAt)));
  const bookings = state.bookings.filter((b) => inR(b.date));
  const completed = bookings.filter((b) => b.status === 'completed');
  const serviceRev = sum(sales, saleService) - sum(sales, (s) => s.discount * (saleService(s) / (s.subtotal || 1))) - sum(sales, (s) => s.refunded || 0);
  const retailRev = sum(sales, saleRetail) - sum(sales, (s) => s.discount * (saleRetail(s) / (s.subtotal || 1))) + sum(orders, orderNet);
  const revenue = serviceRev + retailRev;
  const tips = sum(sales, (s) => s.tip);
  const visits = new Set(completed.map((b) => `${b.date}|${b.clientId}`)).size;

  const therapists = state.staff.filter((s) => s.role === 'therapist');
  const availMins = sum(state.shifts.filter((sh) => sh.type === 'work' && inR(sh.date) && therapists.some((t) => t.id === sh.staffId)), (sh) => sh.end - sh.start);
  const bookedMins = sum(bookings.filter((b) => ACTIVE.includes(b.status)), (b) => b.duration);
  const decided = bookings.filter((b) => b.status !== 'pending');
  const noShows = bookings.filter((b) => b.status === 'no_show').length;
  const cancels = bookings.filter((b) => b.status === 'cancelled').length;
  const online = bookings.filter((b) => b.source === 'website' || b.source === 'whatsapp').length;

  // Rebooking: service visits where the next appointment was booked at checkout
  const serviceSales = sales.filter((x) => x.items.some((i) => i.kind === 'service'));
  const rebooked = serviceSales.filter((x) => x.rebooked).length;

  const clientsInRange = [...new Set(completed.map((b) => b.clientId))];
  const newClients = clientsInRange.filter((id) => (state.clients.find((c) => c.id === id)?.createdAt ?? '') >= from).length;

  const reviews = state.reviews.filter((r) => inR(r.date));
  const promoters = reviews.filter((r) => r.score >= 9).length;
  const detractors = reviews.filter((r) => r.score <= 6).length;
  const backbarCost = sum(completed, (b) => sum(state.services.find((s) => s.id === b.serviceId)?.recipe ?? [], (r) => r.qty * (state.products.find((p) => p.id === r.productId)?.cost ?? 0)));

  return {
    revenue, serviceRev, retailRev, tips, visits,
    avgTicket: visits ? revenue / visits : 0,
    utilization: availMins ? (bookedMins / availMins) * 100 : 0,
    revpath: availMins ? serviceRev / (availMins / 60) : 0,
    retailRatio: serviceRev ? (retailRev / serviceRev) * 100 : 0,
    rebooking: serviceSales.length ? (rebooked / serviceSales.length) * 100 : 0,
    noShowRate: decided.length ? (noShows / decided.length) * 100 : 0,
    cancelRate: decided.length ? (cancels / decided.length) * 100 : 0,
    onlineShare: bookings.length ? (online / bookings.length) * 100 : 0,
    bookings: bookings.length, noShows, cancels,
    newClients, returningClients: clientsInRange.length - newClients,
    nps: reviews.length ? Math.round(((promoters - detractors) / reviews.length) * 100) : 0,
    backbarPct: serviceRev ? (backbarCost / serviceRev) * 100 : 0,
    giftLiability: sum(state.giftCards.filter((g) => g.status === 'active'), (g) => g.balance),
    orders: orders.length,
  };
}

export function revenueByDay(state, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = computeDay(state, d);
    out.push({ date: d, ...k });
  }
  return out;
}
function computeDay(state, d) {
  const sales = state.sales.filter((s) => s.date === d);
  const orders = state.orders.filter((o) => ORDER_COUNTED.includes(o.status) && isoDate(o.createdAt) === d);
  return { revenue: sum(sales, saleNet) + sum(orders, orderNet), service: sum(sales, saleService), retail: sum(sales, saleRetail) + sum(orders, orderNet) };
}

/** Live operational alerts and nav badge counts. */
export function useAlerts() {
  const { state, now, role, user } = useStore();
  return useMemo(() => {
    const list = [];
    const add = (a) => list.push(a);
    const { today, mins } = now;
    const C = Object.fromEntries(state.clients.map((c) => [c.id, c]));
    const S = Object.fromEntries(state.services.map((s) => [s.id, s]));

    const todays = state.bookings.filter((b) => b.date === today);
    todays.filter((b) => ['booked', 'confirmed'].includes(b.status) && mins > b.start).forEach((b) => {
      const late = mins - b.start;
      add({ id: `late_${b.id}`, tone: late >= state.settings.noShowAfterMins ? 'critical' : 'warn', title: late >= state.settings.noShowAfterMins ? `${C[b.clientId]?.name} not arrived — mark no-show?` : `${C[b.clientId]?.name} running ${late} min late`, detail: `${S[b.serviceId]?.name} · ${fmtTime(b.start)}`, to: `/calendar?booking=${b.id}`, cap: 'bookings' });
    });
    const pend = todays.filter((b) => b.status === 'pending');
    if (pend.length) add({ id: 'pending', tone: 'warn', title: `${pend.length} booking${pend.length > 1 ? 's' : ''} awaiting deposit`, detail: 'Slot held for 10 minutes while the client pays', to: '/front-desk', cap: 'bookings' });
    const upcoming = todays.filter((b) => ['booked', 'confirmed', 'checked_in'].includes(b.status) && b.start >= mins - 15);
    const noIntake = upcoming.filter((b) => { const c = C[b.clientId]; return !c?.intake || c.intake.expiresAt < today; });
    if (noIntake.length) add({ id: 'intake', tone: 'warn', title: `${noIntake.length} arriving client${noIntake.length > 1 ? 's' : ''} need an intake form`, detail: noIntake.slice(0, 3).map((b) => C[b.clientId]?.name).join(', '), to: '/front-desk', cap: 'clients' });
    const contra = upcoming.filter((b) => S[b.serviceId]?.contraindications?.some((x) => C[b.clientId]?.conditions?.includes(x)));
    contra.forEach((b) => add({ id: `ci_${b.id}`, tone: 'critical', title: `Contraindication: ${C[b.clientId]?.name}`, detail: `${S[b.serviceId]?.name} — client reported ${C[b.clientId]?.conditions.join(', ')}`, to: `/calendar?booking=${b.id}`, cap: 'health', staffId: b.staffId }));

    const low = state.products.filter((p) => p.stock <= p.reorder);
    low.forEach((p) => add({ id: `low_${p.id}`, tone: p.stock === 0 ? 'critical' : 'warn', title: p.stock === 0 ? `Out of stock: ${p.name}` : `Low stock: ${p.name}`, detail: `${p.stock} ${p.unit} left · reorder level ${p.reorder}`, to: '/inventory', cap: 'inventory' }));
    state.products.filter((p) => p.expiresAt && diffDays(p.expiresAt, today) <= 60 && p.stock > 0).forEach((p) =>
      add({ id: `exp_${p.id}`, tone: 'warn', title: `Expiring soon: ${p.name}`, detail: `Batch expires in ${diffDays(p.expiresAt, today)} days`, to: '/inventory', cap: 'inventory' }));

    const lastJ = [...state.wetLogs].filter((l) => l.area === 'Jacuzzi').sort((a, b) => b.ts - a.ts)[0];
    if (lastJ && (lastJ.chlorine < 1 || lastJ.chlorine > 3 || lastJ.ph < 7.2 || lastJ.ph > 7.8)) add({ id: 'wet_j', tone: 'critical', title: 'Jacuzzi chlorine out of range', detail: `Last reading ${lastJ.chlorine} ppm (target 1–3)`, to: '/rooms', cap: 'rooms' });
    const lastS = [...state.wetLogs].filter((l) => l.area === 'Steam room').sort((a, b) => b.ts - a.ts)[0];
    if (lastS && lastS.temp < 40) add({ id: 'wet_s', tone: 'warn', title: 'Steam room below temperature', detail: `${lastS.temp}°C (target 40–46°C)`, to: '/rooms', cap: 'rooms' });
    state.tickets.filter((t) => t.status !== 'fixed' && t.priority === 'high').forEach((t) => add({ id: `tk_${t.id}`, tone: 'warn', title: t.title, detail: 'High-priority maintenance ticket', to: '/rooms', cap: 'rooms' }));

    const unassigned = state.conversations.filter((c) => c.status === 'open' && !c.assignee);
    if (unassigned.length) add({ id: 'inbox', tone: 'warn', title: `${unassigned.length} WhatsApp chat${unassigned.length > 1 ? 's' : ''} unassigned`, detail: 'Assign to a team member', to: '/inbox', cap: 'inbox' });
    const toPack = state.orders.filter((o) => o.status === 'paid');
    if (toPack.length) add({ id: 'orders', tone: 'warn', title: `${toPack.length} online order${toPack.length > 1 ? 's' : ''} to pack`, detail: 'Paid and waiting in the fulfilment queue', to: '/orders', cap: 'orders' });
    const leave = state.leaveRequests.filter((l) => l.status === 'pending').length + state.swaps.filter((s) => s.status === 'pending').length;
    if (leave) add({ id: 'leave', tone: 'info', title: `${leave} leave / shift-swap request${leave > 1 ? 's' : ''}`, detail: 'Waiting for approval', to: '/staff', cap: 'approve' });
    const requests = (state.accessRequests || []).filter((r) => r.status === 'pending');
    const signups = requests.filter((r) => r.kind === 'signup');
    const resets = requests.filter((r) => r.kind === 'reset');
    if (signups.length) add({ id: 'access', tone: 'warn', title: `${signups.length} access request${signups.length > 1 ? 's' : ''} to review`, detail: signups.slice(0, 3).map((r) => r.name).join(', '), to: '/settings?tab=roles', cap: 'settings' });
    if (resets.length) add({ id: 'resets', tone: 'warn', title: `${resets.length} password reset${resets.length > 1 ? 's' : ''} requested`, detail: resets.slice(0, 3).map((r) => r.name).join(', '), to: '/settings?tab=roles', cap: 'settings' });
    const lowNps = state.reviews.filter((r) => r.score <= 6 && !r.followedUp);
    if (lowNps.length) add({ id: 'nps', tone: 'critical', title: `${lowNps.length} unhappy client${lowNps.length > 1 ? 's' : ''} to follow up`, detail: lowNps.slice(0, 2).map((r) => `${C[r.clientId]?.name} (${r.score}/10)`).join(', '), to: '/marketing', cap: 'marketing' });
    const failed = state.credits.filter((c) => c.status === 'payment_failed');
    if (failed.length) add({ id: 'mfail', tone: 'warn', title: `${failed.length} membership payment failed`, detail: failed.map((f) => C[f.clientId]?.name).join(', '), to: '/memberships', cap: 'memberships' });
    // Clinical: follow-ups due and consent missing for today's treatments
    const follow = (state.treatmentRecords || []).filter((r) => r.followUpOn && !r.followUpDone && r.followUpOn <= today);
    if (follow.length) add({ id: 'clin_follow', tone: follow.some((r) => r.followUpOn < today) ? 'warn' : 'info', title: `${follow.length} treatment follow-up${follow.length > 1 ? 's' : ''} due`, detail: follow.slice(0, 3).map((r) => C[r.clientId]?.name).join(', '), to: '/derma', cap: 'health' });
    // Treatment plans whose next session is late and not booked
    const latePlans = (state.treatmentPlans || []).filter((p) => p.status === 'active' && planProgress(state, p, today).late);
    if (latePlans.length) add({ id: 'plans_late', tone: 'warn', title: `${latePlans.length} treatment plan${latePlans.length > 1 ? 's' : ''} overdue a session`, detail: latePlans.slice(0, 3).map((p) => C[p.clientId]?.name).join(', '), to: '/progress?show=late', cap: 'progress' });
    upcoming.forEach((b) => {
      const form = consentFormFor(S[b.serviceId]);
      if (form && can(role, 'health') && !validConsent(state, b.clientId, form, today)) add({ id: `consent_${b.id}`, tone: 'critical', title: `No ${CONSENT_FORMS[form].toLowerCase()}: ${C[b.clientId]?.name}`, detail: `${S[b.serviceId]?.name} · ${fmtTime(b.start)} · record it before treatment starts`, to: `/clients?id=${b.clientId}`, cap: 'health', staffId: b.staffId });
    });
    const failedMsgs = (state.outbox || []).filter((m) => m.status === 'failed').length;
    if (failedMsgs) add({ id: 'outbox_failed', tone: 'warn', title: `${failedMsgs} follow-up message${failedMsgs > 1 ? 's' : ''} failed to send`, detail: 'Check the number or email, then retry', to: '/marketing?tab=outbox', cap: 'marketing' });
    if (can(role, 'clients') && role !== 'therapist') {
      const calls = callList(state, today).length;
      if (calls) add({ id: 'calls', tone: 'info', title: `${calls} client${calls > 1 ? 's' : ''} to call today`, detail: 'Due or going quiet, with nothing booked', to: '/marketing?tab=calls', cap: 'clients' });
    }
    if (mins >= 20 * 60 + 30 && !state.cashups.some((c) => c.date === today)) add({ id: 'cashup', tone: 'warn', title: 'Cash-up not done', detail: 'Run end-of-day cash-up before closing', to: '/front-desk?tab=cashup', cap: 'payments' });

    // Tasks & deadlines
    let taskCount = 0;
    if (can(role, 'tasks')) {
      const tasks = state.tasks || [];
      const mineOpen = tasks.filter((t) => t.assignee === user.id && ['todo', 'doing'].includes(t.status));
      const late = mineOpen.filter((t) => dueState(t, now) === 'overdue');
      const dueToday = mineOpen.filter((t) => dueState(t, now) === 'today');
      const names = (l) => l.slice(0, 2).map((t) => t.title).join(' · ');
      if (late.length) add({ id: 'task_late', tone: 'critical', title: `You have ${late.length} overdue task${late.length > 1 ? 's' : ''}`, detail: names(late), to: '/tasks', cap: 'tasks' });
      if (dueToday.length) add({ id: 'task_today', tone: 'info', title: `${dueToday.length} task${dueToday.length > 1 ? 's' : ''} due today`, detail: names(dueToday), to: '/tasks', cap: 'tasks' });
      taskCount = late.length + dueToday.length;
      if (managesTasks(role)) {
        const teamLate = tasks.filter((t) => t.assignee !== user.id && ['todo', 'doing'].includes(t.status) && dueState(t, now) === 'overdue');
        const review = tasks.filter((t) => t.status === 'review');
        const ext = tasks.filter((t) => t.extension?.status === 'pending' && ['todo', 'doing'].includes(t.status));
        if (teamLate.length) add({ id: 'task_team_late', tone: 'warn', title: `${teamLate.length} team task${teamLate.length > 1 ? 's' : ''} overdue`, detail: names(teamLate), to: '/tasks?tab=board&show=overdue', cap: 'tasks' });
        if (review.length) add({ id: 'task_review', tone: 'warn', title: `${review.length} task${review.length > 1 ? 's' : ''} waiting for your sign-off`, detail: names(review), to: '/tasks?tab=board&show=review', cap: 'tasks' });
        if (ext.length) add({ id: 'task_ext', tone: 'info', title: `${ext.length} request${ext.length > 1 ? 's' : ''} for more time`, detail: names(ext), to: '/tasks?tab=board&show=extension', cap: 'tasks' });
        taskCount += review.length + ext.length;
      }
    }

    // ERM: HR records, protocols to read, lateness, commission queries
    let hrCount = 0;
    if (access(role, 'hr') === 'full' || role === 'manager') {
      const due = hrAlerts(state, today).filter((a) => a.date <= addDays(today, 30));
      const gone = due.filter((a) => a.date < today);
      if (gone.length) add({ id: 'hr_expired', tone: 'critical', title: `${gone.length} expired certificate${gone.length > 1 ? 's' : ''} or document${gone.length > 1 ? 's' : ''}`, detail: gone.slice(0, 3).map((a) => `${a.s.name.split(' ')[0]} · ${a.label}`).join(', '), to: '/people?tab=overview', cap: 'hr' });
      if (due.length > gone.length) add({ id: 'hr_due', tone: 'warn', title: `${due.length - gone.length} HR item${due.length - gone.length > 1 ? 's' : ''} due within 30 days`, detail: due.filter((a) => a.date >= today).slice(0, 3).map((a) => `${a.s.name.split(' ')[0]} · ${a.label}`).join(', '), to: '/people?tab=overview', cap: 'hr' });
      hrCount += due.length;
    }
    if (['owner', 'manager', 'hr'].includes(role)) {
      const lateRev = (state.attendance || []).filter((a) => ['late', 'unscheduled'].includes(a.status) && diffDays(today, a.date) <= 14);
      if (lateRev.length) add({ id: 'att_review', tone: 'info', title: `${lateRev.length} late arrival${lateRev.length > 1 ? 's' : ''} to review`, detail: 'Excuse or mark not excused', to: '/people?tab=attendance', cap: 'attendance' });
      hrCount += lateRev.length;
    }
    const mineAtt = (state.attendance || []).find((a) => a.staffId === user.id && a.date === today);
    const myShift = shiftRecord(state, user.id, today);
    if (!mineAtt && myShift?.type === 'work' && mins > myShift.start + GRACE_MINS && role !== 'owner') {
      add({ id: 'att_me', tone: 'warn', title: 'You haven’t clocked in today', detail: `Your shift started at ${fmtTime(myShift.start)}`, to: '/people', cap: 'attendance' });
      hrCount += 1;
    }
    const toRead = (state.procedures ? unreadProtocols(state, user) : []).length;
    if (toRead) add({ id: 'proc_read', tone: 'info', title: `${toRead} protocol${toRead > 1 ? 's' : ''} to read and confirm`, detail: 'New or updated treatment procedures', to: '/procedures', cap: 'procedures' });
    const openQ = (state.commissionPeriods || []).flatMap((p) => (p.queries || []).filter((q) => q.status === 'open'));
    if (openQ.length && can(role, 'commissionRun')) add({ id: 'comm_q', tone: 'warn', title: `${openQ.length} commission quer${openQ.length > 1 ? 'ies' : 'y'} to answer`, detail: 'Answer before the month can be approved', to: '/commissions', cap: 'commissionRun' });

    // Filter by what the current role may see
    const visibleTo = (a) => !a.cap || (can(role, a.cap) && (!a.staffId || role !== 'therapist' || a.staffId === user.id));
    const visible = list.filter(visibleTo);
    const order = { critical: 0, warn: 1, info: 2 };
    visible.sort((a, b) => order[a.tone] - order[b.tone]);

    return {
      list: visible,
      counts: {
        inbox: state.conversations.filter((c) => c.status === 'open' && c.unread > 0).length,
        orders: toPack.length,
        staff: leave,
        rooms: state.rooms.filter((r) => r.status === 'needs_cleaning').length + state.tickets.filter((t) => t.status !== 'fixed' && t.priority === 'high').length,
        stock: low.length,
        tasks: taskCount,
        hr: hrCount,
        protocols: toRead,
      },
    };
  }, [state, now, role, user]);
}

export const money = naira;
