'use client';
import { useMemo, useState } from 'react';
import { CalendarClock, HeartPulse, Plus, TrendingUp, Trophy } from 'lucide-react';
import { Link, useSearchParams } from '../lib/router';
import { useStore, useLookups } from '../store/store';
import CrmHero from '../components/CrmHero';
import { Avatar, Locked } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Pills, SearchBox } from '../components/commerce';
import { canKeepRecords } from '../components/clinical';
import { PlanModal, SessionDots } from '../components/progress';
import { fmtDate } from '../lib/format';
import { access, can } from '../lib/permissions';
import { changeText, planLabel, planProgress } from '../lib/progress';

const ORDER = { late: 0, review: 1, watch: 2, ok: 3, completed: 4, stopped: 5 };

/** Every client on a course of treatment: how far along, how much better, and who needs a call. */
export default function Progress() {
  const { state, role, user, now } = useStore();
  const L = useLookups();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const show = params.get('show') || 'active';
  const rows = useMemo(() => (state.treatmentPlans || []).map((plan) => ({ plan, p: planProgress(state, plan, now.today) })), [state, now.today]);
  if (!can(role, 'progress')) return <Locked what="client progress" />;
  const FILTERS = {
    active: ['In progress', (r) => r.plan.status === 'active'], late: ['Overdue', (r) => r.p.state === 'late'], attention: ['Needs a review', (r) => ['review', 'watch'].includes(r.p.state)],
    closed: ['Finished & stopped', (r) => r.plan.status !== 'active'],
  };
  const pick = FILTERS[show] ? show : 'active';
  const needle = q.trim().toLowerCase();
  const list = rows.filter((r) => FILTERS[pick][1](r) && (!needle || `${L.client[r.plan.clientId]?.name} ${L.service[r.plan.serviceId]?.name} ${r.plan.goal}`.toLowerCase().includes(needle)))
    .sort((a, b) => ORDER[a.p.state] - ORDER[b.p.state] || b.p.late - a.p.late || ((a.p.nextDue ?? '9') < (b.p.nextDue ?? '9') ? -1 : 1));
  const scored = rows.filter((r) => !r.p.kg && r.p.change != null);
  const better = scored.filter((r) => r.p.change > 0).length;
  const count = (k) => rows.filter(FILTERS[k][1]).length;
  const go = (k) => setParams({ show: k });
  return (
    <div className="cx">
      <CrmHero current="/progress" title="Client progress" text={access(role, 'progress') === 'own' ? 'The clients you treat: which session they are on and whether their skin is improving.' : 'Every client on a course of treatment: which session they are on, whether they are improving, and who has missed a session.'}
        actions={canKeepRecords(state, user, role) && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Start a plan</button>} />
      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Plans in progress" value={String(count('active'))} sub="clients on a course now" icon={HeartPulse} onClick={() => go('active')} />
        <KpiCard label="Overdue a session" value={String(count('late'))} sub="late, with nothing booked" icon={CalendarClock} onClick={() => go('late')} />
        <KpiCard label="Improving" value={scored.length ? `${better} of ${scored.length}` : '—'} sub="scored plans that got better" icon={TrendingUp} />
        <KpiCard label="Finished" value={String(rows.filter((r) => r.plan.status === 'completed').length)} sub="courses completed" icon={Trophy} onClick={() => go('closed')} />
      </section>
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search client, treatment or goal" />
        <Pills label="Show" value={pick} onChange={go} options={Object.entries(FILTERS).map(([value, [label]]) => ({ value, label, count: count(value) }))} />
      </div>
      <div className="dx-card cx-prods">
        <div className="pg-row head" aria-hidden><span>Client</span><span className="hide-s">Goal</span><span>Sessions</span><span className="hide-m">Improvement</span><span className="hide-m">Next session</span><span>Status</span></div>
        {list.map(({ plan, p }) => {
          const c = L.client[plan.clientId];
          const [label, tone] = planLabel(p);
          return (
            <Link key={plan.id} className="pg-row" to={`/clients?id=${plan.clientId}&tab=clinical`}>
              <span className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={c?.name} /><span style={{ minWidth: 0 }}><b className="truncate">{c?.name ?? 'Client'}</b><small>{L.service[plan.serviceId]?.name}</small></span></span>
              <span className="hide-s small ink-2">{plan.goal}</span>
              <span><SessionDots p={p} /><small>{p.done} of {p.total}</small></span>
              <span className="hide-m"><b>{changeText(p) ?? '—'}</b><small>{p.first != null && p.latest != null && p.points.length > 1 ? `${p.first} → ${p.latest}${p.kg ? ' kg' : ' out of 10'}` : 'not enough readings yet'}</small></span>
              <span className="hide-m small">{p.booked ? <>Booked {fmtDate(p.booked.date, { day: 'numeric', month: 'short' })}</> : p.nextDue ? <>Due {fmtDate(p.nextDue, { day: 'numeric', month: 'short' })}</> : '—'}</span>
              <span><span className={`cx-tag ${tone === 'critical' ? 'bad' : tone}`}>{label}</span></span>
            </Link>
          );
        })}
        {!list.length && <div className="cx-empty"><HeartPulse size={30} strokeWidth={1.5} /><b>{rows.length ? 'No plans here' : 'No treatment plans yet'}</b>{!rows.length && <span className="small">Start a plan to follow a client’s sessions and results.</span>}</div>}
      </div>
      {adding && <PlanModal onClose={() => setAdding(false)} />}
    </div>
  );
}
