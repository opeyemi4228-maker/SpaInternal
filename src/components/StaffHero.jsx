'use client';
import { CalendarDays, Coins, IdCard, ListTodo } from 'lucide-react';
import { useStore } from '../store/store';
import { can } from '../lib/permissions';
import { useAlerts } from '../lib/selectors';
import SystemHero from './SystemHero';

/** Staff Management header, shared by Tasks, Staff & Rosters and Commissions. */
export default function StaffHero({ current, title, text, actions }) {
  const { role } = useStore();
  const { counts } = useAlerts();
  const mods = [
    can(role, 'tasks') && { to: '/tasks', icon: ListTodo, label: 'Tasks & deadlines', sub: 'Assign work, set deadlines, sign off', count: counts.tasks },
    can(role, 'rosters') && { to: '/staff', icon: CalendarDays, label: 'Rosters & leave', sub: 'Shifts, leave requests, swaps', count: can(role, 'approve') ? counts.staff : 0 },
    (can(role, 'commissions') || can(role, 'commissionRun')) && { to: '/commissions', icon: Coins, label: 'Commissions', sub: 'Earnings, targets, monthly run' },
    can(role, 'attendance') && { to: '/people', icon: IdCard, label: 'ERM · People & HR', sub: 'Records, attendance, certificates', count: counts.hr },
  ].filter(Boolean).map((m) => ({ ...m, on: m.to === current }));
  return <SystemHero tone="staff" kicker="Staff Management" title={title} text={text} actions={actions} mods={mods} />;
}
