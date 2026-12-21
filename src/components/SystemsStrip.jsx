'use client';
import { ArrowRight, Handshake, IdCard, ListTodo } from 'lucide-react';
import { Link } from '../lib/router';
import { useStore } from '../store/store';
import { can } from '../lib/permissions';
import { useAlerts } from '../lib/selectors';
import { OPEN_STAGES } from '../lib/sales';
import { isOpen } from '../lib/tasks';

/** The three internal systems, as the first thing on the dashboard. Each shows only if the role may open it. */
export default function SystemsStrip() {
  const { state, role, now } = useStore();
  const { counts } = useAlerts();
  const openLeads = (state.leads || []).filter((l) => OPEN_STAGES.includes(l.stage)).length;
  const owned = state.clients.filter((c) => c.ownerId).length;
  const openTasks = (state.tasks || []).filter(isOpen).length;
  const inToday = (state.attendance || []).filter((a) => a.date === now.today).length;
  const staff = state.staff.filter((s) => s.active !== false).length;
  const cards = [
    (can(role, 'leads') || can(role, 'clients')) && { tone: 'crm', icon: Handshake, kicker: 'CRM System', title: 'Client Relationship Management', to: can(role, 'leads') ? '/sales' : '/clients', facts: [`${state.clients.length} clients`, `${owned} with an advisor`, `${openLeads} open leads`] },
    can(role, 'tasks') && { tone: 'staff', icon: ListTodo, kicker: 'Staff Management', title: 'Tasks, rosters & commissions', to: '/tasks', facts: [`${openTasks} open tasks`, `${counts.tasks || 0} need you`, `${counts.staff || 0} leave requests`] },
    can(role, 'attendance') && { tone: '', icon: IdCard, kicker: 'ERM System', title: 'Employee Relationship Management', to: '/people', facts: [`${staff} employees`, `${inToday} clocked in today`, `${counts.hr || 0} HR items`] },
  ].filter(Boolean);
  if (!cards.length) return null;
  return (
    <section className="sys-strip" aria-label="Systems">
      {cards.map((c) => {
        const I = c.icon;
        return (
          <Link key={c.kicker} to={c.to} className={`erm-hero sys-card ${c.tone}`}>
            <div className="row between" style={{ position: 'relative' }}><span className="erm-kicker">{c.kicker}</span><span className="erm-ico"><I size={18} /></span></div>
            <h2>{c.title}</h2>
            <div className="sys-facts">{c.facts.map((f) => <span key={f}>{f}</span>)}</div>
            <span className="sys-open">Open <ArrowRight size={15} /></span>
          </Link>
        );
      })}
    </section>
  );
}
