/**
 * Tasks & deadlines: shared rules used by the server (the authority) and the browser.
 *
 * A task belongs to one person (the assignee). Owner and manager ('full' on the tasks capability)
 * give work to anyone and see every task. Everyone else ('own') sees the tasks given to them and
 * the to-dos they wrote for themselves.
 *
 * Status: todo → doing → (review →) done, or cancelled. Work given by someone else usually needs
 * sign-off: when the assignee finishes it goes to 'review' until a manager approves it.
 */
import { access } from './permissions.js';
import { addDays, diffDays, fmtDate } from './format.js';

/** "Fri 18 Dec" (with " 17:00" when there is a time), for the activity log. */
export const dayLabel = (iso, time) => `${fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' })}${time ? ` ${time}` : ''}`;

export const PRIORITY = {
  urgent: { label: 'Urgent', tone: 'bad', rank: 0 },
  high: { label: 'High', tone: 'warn', rank: 1 },
  normal: { label: 'Normal', tone: '', rank: 2 },
  low: { label: 'Low', tone: 'info', rank: 3 },
};

export const TASK_STATUS = {
  todo: { label: 'To do', tone: '' },
  doing: { label: 'In progress', tone: 'info' },
  review: { label: 'Waiting sign-off', tone: 'warn' },
  done: { label: 'Done', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: '' },
};

export const REPEAT = { none: 'Does not repeat', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

export const OPEN = ['todo', 'doing', 'review'];
export const isOpen = (t) => OPEN.includes(t.status);

/** Managers (full access) run the team's work; everyone else manages their own. */
export const managesTasks = (role) => access(role, 'tasks') === 'full';

/** Whether a user may see a task at all. The server uses this to decide what to send. */
export function canSeeTask(t, user) {
  if (!user) return false;
  if (managesTasks(user.role)) return true;
  return t.assignee === user.id || t.createdBy === user.id;
}

/** Minutes since midnight from "HH:MM", or null. */
export const timeToMins = (v) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(v || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * Where a task stands against its deadline.
 * overdue | today | soon (next 3 days) | later | null (finished)
 */
export function dueState(t, now) {
  if (!isOpen(t)) return null;
  if (t.due < now.today) return 'overdue';
  if (t.due === now.today) {
    const m = timeToMins(t.dueTime);
    return m != null && now.mins > m ? 'overdue' : 'today';
  }
  return diffDays(t.due, now.today) <= 3 ? 'soon' : 'later';
}

export const DUE_TONE = { overdue: 'bad', today: 'warn', soon: 'info', later: '' };

/** Plain-language deadline: "2 days late", "Due today 17:00", "Due tomorrow", "Due in 5 days". */
export function dueLabel(t, now) {
  const d = diffDays(t.due, now.today);
  const at = t.dueTime ? ` ${t.dueTime}` : '';
  if (!isOpen(t)) return null;
  if (d < 0) return `${-d} day${d === -1 ? '' : 's'} late`;
  if (d === 0) return dueState(t, now) === 'overdue' ? `Was due${at} today` : `Due today${at}`;
  if (d === 1) return `Due tomorrow${at}`;
  return `Due in ${d} days`;
}

/** The next deadline for a repeating task, never in the past. */
export function nextDue(due, repeat, today) {
  const step = (d) => {
    if (repeat === 'daily') return addDays(d, 1);
    if (repeat === 'weekly') return addDays(d, 7);
    const [y, m, day] = d.split('-').map(Number);
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // days in the next month
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
  };
  let d = step(due);
  for (let i = 0; i < 400 && d < today; i++) d = step(d);
  return d;
}

/** Done on or before the deadline? */
export const onTime = (t) => t.status === 'done' && !!t.completedOn && t.completedOn <= t.due;

/** Sort: overdue first, then by deadline, then priority. */
export function byUrgency(a, b) {
  return (a.due < b.due ? -1 : a.due > b.due ? 1 : 0)
    || (timeToMins(a.dueTime) ?? 1440) - (timeToMins(b.dueTime) ?? 1440)
    || (PRIORITY[a.priority]?.rank ?? 2) - (PRIORITY[b.priority]?.rank ?? 2);
}
