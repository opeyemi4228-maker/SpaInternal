'use client';
import { useMemo, useState } from 'react';
import {
  AlarmClock, CalendarClock, Check, CheckCircle2, Circle, CircleDashed, CornerUpLeft, Hourglass, ListChecks, ListTodo,
  MessageSquare, Pencil, Play, Plus, Repeat, Send, Trash2, UserCheck, Users, X,
} from 'lucide-react';
import { useNewParam, useSearchParams } from '../lib/router';
import StaffHero from '../components/StaffHero';
import { useStore, useLookups } from '../store/store';
import { Avatar, Drawer, Locked, Modal, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Bar, Pills, SearchBox, Switch } from '../components/commerce';
import { addDays, ago, diffDays, fmtDate, num } from '../lib/format';
import { ROLES, can } from '../lib/permissions';
import {
  DUE_TONE, PRIORITY, REPEAT, TASK_STATUS, byUrgency, dueLabel, dueState, isOpen, managesTasks, onTime,
} from '../lib/tasks';

const first = (name = '') => name.split(' ')[0];
const branchShort = (state, id) => (state.branches || []).find((b) => b.id === id)?.short ?? null;
const stepsLeft = (t) => (t.checklist || []).filter((c) => !c.done).length;

/** Can this user move the task along (start it, tick steps, finish it)? */
const canWorkOn = (t, user, role) => t.assignee === user.id || managesTasks(role);

export default function Tasks() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(null);
  useNewParam(() => setForm({}));
  if (!can(role, 'tasks')) return <Locked what="tasks" />;
  const full = managesTasks(role);
  const tab = (full && params.get('tab')) || 'mine';
  const open = params.get('task');
  const setOpen = (id) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('task', id); else n.delete('task'); return n; });
  const setTab = (t) => setParams({ tab: t });

  const tasks = state.tasks || [];
  const scope = full ? tasks : tasks.filter((t) => t.assignee === user.id);
  const live = scope.filter((t) => ['todo', 'doing'].includes(t.status));
  const late = live.filter((t) => dueState(t, now) === 'overdue');
  const today = live.filter((t) => dueState(t, now) === 'today');
  const month = scope.filter((t) => t.status === 'done' && t.completedOn && diffDays(now.today, t.completedOn) < 30);
  const rate = month.length ? Math.round((month.filter(onTime).length / month.length) * 100) : null;
  const waiting = tasks.filter((t) => t.status === 'review').length;
  const mineCount = tasks.filter((t) => t.assignee === user.id && isOpen(t)).length;

  return (
    <div className="cx">
      <StaffHero current="/tasks" title="Tasks & deadlines" text={full ? 'Give work to the team, set a deadline, and see it through to done.' : 'Your work, your deadlines, and your own to-dos.'}
        actions={<button className="btn primary" onClick={() => setForm({})}><Plus size={16} />{full ? 'New task' : 'Add a to-do'}</button>} />

      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label={full ? 'Open across the team' : 'Your open tasks'} value={num(live.length + (full ? waiting : scope.filter((t) => t.status === 'review').length))} sub={`${live.filter((t) => t.status === 'doing').length} in progress${full && waiting ? ` · ${waiting} to sign off` : ''}`} icon={ListTodo} />
        <KpiCard label="Due today" value={num(today.length)} sub={today.length ? today.slice(0, 2).map((t) => t.title).join(' · ') : 'nothing else due today'} icon={CalendarClock} />
        <KpiCard label="Overdue" value={num(late.length)} sub={late.length ? 'past the deadline' : 'nothing late'} icon={AlarmClock} onClick={full ? () => setParams({ tab: 'board', show: 'overdue' }) : undefined} />
        <KpiCard label="Done on time" value={rate == null ? '—' : `${rate}%`} sub={`${month.length} finished in 30 days`} icon={CheckCircle2} />
      </section>

      {full && <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'mine', label: 'My tasks', count: mineCount },
        { id: 'board', label: 'Team board', count: tasks.filter(isOpen).length },
        { id: 'people', label: 'People' },
      ]} />}

      {tab === 'mine' && <MyTasks onOpen={setOpen} onNew={() => setForm({})} />}
      {tab === 'board' && <Board onOpen={setOpen} />}
      {tab === 'people' && <People onGive={(id) => setForm({ assignees: [id] })} onFilter={(id) => setParams({ tab: 'board', who: id })} />}

      {open && <TaskDrawer id={open} onClose={() => setOpen(null)} onEdit={(t) => setForm(t)} />}
      {form && <TaskForm task={form.id ? form : null} preset={form} onClose={() => setForm(null)} />}
    </div>
  );
}

/* ---------------- My tasks ---------------- */
function MyTasks({ onOpen, onNew }) {
  const { state, user, now } = useStore();
  const [q, setQ] = useState('');
  const [show, setShow] = useState('open');
  const needle = q.trim().toLowerCase();
  const mine = (state.tasks || []).filter((t) => t.assignee === user.id && (!needle || `${t.title} ${t.desc}`.toLowerCase().includes(needle)));
  const open = mine.filter((t) => ['todo', 'doing'].includes(t.status)).sort(byUrgency);
  const review = mine.filter((t) => t.status === 'review').sort(byUrgency);
  const done = mine.filter((t) => t.status === 'done').sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  const groups = [
    ['Overdue', open.filter((t) => dueState(t, now) === 'overdue'), 'bad'],
    ['Today', open.filter((t) => dueState(t, now) === 'today'), 'warn'],
    ['Next 3 days', open.filter((t) => dueState(t, now) === 'soon'), ''],
    ['Later', open.filter((t) => dueState(t, now) === 'later'), ''],
    ['Waiting sign-off', review, ''],
  ];
  return (
    <>
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search your tasks" />
        <Pills label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: 'To do', count: open.length + review.length }, { value: 'done', label: 'Done', count: done.length }]} />
      </div>
      {show === 'open' && (open.length + review.length ? groups.filter(([, l]) => l.length).map(([label, list, tone]) => (
        <section key={label} className="dx-card tk-group">
          <div className="tk-group-head"><span className={`tk-dot ${tone}`} /><b>{label}</b><span className="muted small">{list.length}</span></div>
          {list.map((t) => <TaskRow key={t.id} t={t} onOpen={onOpen} />)}
        </section>
      )) : (
        <div className="dx-card cx-empty"><CheckCircle2 size={30} strokeWidth={1.5} /><b>{needle ? 'No tasks match' : 'You’re all caught up'}</b><span className="small">{needle ? 'Try another word.' : 'Nothing is waiting for you.'}</span>{!needle && <button className="btn sm primary" onClick={onNew}><Plus size={14} />Add a to-do</button>}</div>
      ))}
      {show === 'done' && (
        <section className="dx-card tk-group">
          {done.slice(0, 60).map((t) => <TaskRow key={t.id} t={t} onOpen={onOpen} />)}
          {!done.length && <div className="cx-empty"><ListTodo size={30} strokeWidth={1.5} /><b>Nothing finished yet</b></div>}
        </section>
      )}
    </>
  );
}

/** The round button on the left of a task: finish it in one click. */
function StatusButton({ t }) {
  const { run, toast, role, user } = useStore();
  const allowed = canWorkOn(t, user, role);
  const Icon = t.status === 'done' ? CheckCircle2 : t.status === 'review' ? Hourglass : t.status === 'doing' ? CircleDashed : Circle;
  const label = t.status === 'done' ? 'Done' : t.status === 'review' ? 'Waiting sign-off' : t.review && !managesTasks(role) ? 'Send for sign-off' : 'Mark done';
  const finish = async (e) => {
    e.stopPropagation();
    if (!allowed || !['todo', 'doing'].includes(t.status)) return;
    if (stepsLeft(t)) return toast(`Tick the ${stepsLeft(t)} remaining step${stepsLeft(t) > 1 ? 's' : ''} first, or open the task to finish anyway`, 'error');
    const r = await run('task.status', { id: t.id, to: 'done' });
    if (r.abort) return toast(r.error, 'error');
    toast(r.review ? 'Sent for sign-off' : r.next ? `Done · next one due ${fmtDate(r.next, { day: 'numeric', month: 'short' })}` : 'Done');
  };
  return (
    <button type="button" className={`tk-check ${t.status}`} onClick={finish} disabled={!allowed || !['todo', 'doing'].includes(t.status)} aria-label={`${label}: ${t.title}`} title={label}>
      <Icon size={20} strokeWidth={t.status === 'done' ? 2.2 : 1.8} />
    </button>
  );
}

function DueChip({ t }) {
  const { now } = useStore();
  if (t.status === 'done') return <span className={`cx-tag ${onTime(t) ? 'good' : 'warn'}`}>{onTime(t) ? 'On time' : 'Late'} · {fmtDate(t.completedOn, { day: 'numeric', month: 'short' })}</span>;
  if (t.status === 'cancelled') return <span className="cx-tag">Cancelled</span>;
  const st = dueState(t, now);
  return <span className={`cx-tag ${DUE_TONE[st] ?? ''}`} title={fmtDate(t.due, { weekday: 'long', day: 'numeric', month: 'long' })}>{dueLabel(t, now)}</span>;
}

function TaskMeta({ t, showFrom = true }) {
  const { state, user } = useStore();
  const L = useLookups();
  const steps = t.checklist || [];
  const comments = (t.activity || []).filter((a) => a.kind === 'comment' || a.kind === 'sendBack').length;
  const branch = branchShort(state, t.branchId);
  return (
    <span className="tk-meta">
      {t.priority !== 'normal' && <span className={`tk-pri ${PRIORITY[t.priority]?.tone}`}>{PRIORITY[t.priority]?.label}</span>}
      {branch && <span>{branch}</span>}
      {steps.length > 0 && <span><ListChecks size={12} />{steps.filter((c) => c.done).length}/{steps.length}</span>}
      {comments > 0 && <span><MessageSquare size={12} />{comments}</span>}
      {t.repeat && t.repeat !== 'none' && <span title={REPEAT[t.repeat]}><Repeat size={12} />{t.repeat}</span>}
      {t.extension?.status === 'pending' && <span className="tk-pri warn">More time asked</span>}
      {showFrom && t.createdBy !== t.assignee && t.createdBy !== user.id && <span>from {first(L.staff[t.createdBy]?.name)}</span>}
    </span>
  );
}

function TaskRow({ t, onOpen, showPerson }) {
  const L = useLookups();
  const person = L.staff[t.assignee];
  return (
    <div className={`tk-row ${t.status}`} role="button" tabIndex={0} onClick={() => onOpen(t.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(t.id)}>
      <StatusButton t={t} />
      <div className="tk-main">
        <b>{t.title}</b>
        <TaskMeta t={t} />
      </div>
      {showPerson && person && <span className="tk-who" title={person.name}><Avatar name={person.name} size="sm" /><span className="hide-s">{first(person.name)}</span></span>}
      <DueChip t={t} />
    </div>
  );
}

/* ---------------- Team board (managers) ---------------- */
function Board({ onOpen }) {
  const { state, now } = useStore();
  const [params, setParams] = useSearchParams();
  const L = useLookups();
  const [q, setQ] = useState('');
  const show = params.get('show') || 'all';
  const who = params.get('who') || '';
  const [branch, setBranch] = useState('');
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v && v !== 'all') n.set(k, v); else n.delete(k); return n; });
  const needle = q.trim().toLowerCase();
  const tasks = (state.tasks || []).filter((t) => (!who || t.assignee === who) && (!branch || t.branchId === branch)
    && (!needle || `${t.title} ${t.desc} ${L.staff[t.assignee]?.name ?? ''}`.toLowerCase().includes(needle)));
  const match = (t) => show === 'all' || (show === 'overdue' && dueState(t, now) === 'overdue' && t.status !== 'review') || (show === 'review' && t.status === 'review') || (show === 'extension' && t.extension?.status === 'pending' && isOpen(t));
  const cols = [
    ['todo', 'To do', tasks.filter((t) => t.status === 'todo' && match(t)).sort(byUrgency)],
    ['doing', 'In progress', tasks.filter((t) => t.status === 'doing' && match(t)).sort(byUrgency)],
    ['review', 'Waiting sign-off', tasks.filter((t) => t.status === 'review' && match(t)).sort(byUrgency)],
    ['done', 'Done · last 7 days', show === 'all' ? tasks.filter((t) => t.status === 'done' && t.completedOn && diffDays(now.today, t.completedOn) < 7).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0)) : []],
  ];
  const people = state.staff.filter((s) => s.active !== false);
  const openAll = tasks.filter(isOpen);
  return (
    <>
      <div className="cx-toolbar tk-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search tasks or people" />
        <select className="select sm" value={who} onChange={(e) => set('who', e.target.value)} aria-label="Person"><option value="">Everyone</option>{people.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className="select sm" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch"><option value="">All branches</option>{(state.branches || []).map((b) => <option key={b.id} value={b.id}>{b.short}</option>)}</select>
        <Pills label="Show" value={show} onChange={(v) => set('show', v)} options={[
          { value: 'all', label: 'All' },
          { value: 'overdue', label: 'Overdue', count: openAll.filter((t) => t.status !== 'review' && dueState(t, now) === 'overdue').length },
          { value: 'review', label: 'To sign off', count: openAll.filter((t) => t.status === 'review').length },
          { value: 'extension', label: 'More time asked', count: openAll.filter((t) => t.extension?.status === 'pending').length },
        ]} />
      </div>
      <div className="tk-board">
        {cols.map(([key, label, list]) => (
          <section key={key} className={`tk-col ${key}`} aria-label={label}>
            <header><span className={`tk-dot ${TASK_STATUS[key].tone}`} /><b>{label}</b><span className="muted small">{list.length}</span></header>
            {list.map((t) => <BoardCard key={t.id} t={t} onOpen={onOpen} />)}
            {!list.length && <p className="tk-col-empty">Nothing here</p>}
          </section>
        ))}
      </div>
    </>
  );
}

function BoardCard({ t, onOpen }) {
  const L = useLookups();
  const person = L.staff[t.assignee];
  const steps = t.checklist || [];
  return (
    <article className={`tk-card ${t.priority}`} role="button" tabIndex={0} onClick={() => onOpen(t.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(t.id)}>
      <b>{t.title}</b>
      <TaskMeta t={t} showFrom={false} />
      {steps.length > 0 && <Bar value={steps.filter((c) => c.done).length / steps.length} />}
      <div className="tk-card-foot">
        <span className="tk-who">{person && <><Avatar name={person.name} size="sm" />{first(person.name)}</>}</span>
        <DueChip t={t} />
      </div>
    </article>
  );
}

/* ---------------- People (managers) ---------------- */
function People({ onGive, onFilter }) {
  const { state, now, role } = useStore();
  const tasks = state.tasks || [];
  const rows = state.staff.filter((s) => s.active !== false && (role === 'owner' || s.role !== 'owner')).map((s) => {
    const mine = tasks.filter((t) => t.assignee === s.id);
    const open = mine.filter((t) => ['todo', 'doing'].includes(t.status));
    const done30 = mine.filter((t) => t.status === 'done' && t.completedOn && diffDays(now.today, t.completedOn) < 30);
    return {
      s, open: open.length, late: open.filter((t) => dueState(t, now) === 'overdue').length,
      week: open.filter((t) => t.due <= addDays(now.today, 7)).length, review: mine.filter((t) => t.status === 'review').length,
      done: done30.length, rate: done30.length ? done30.filter(onTime).length / done30.length : null,
    };
  }).sort((a, b) => b.late - a.late || b.open - a.open || a.s.name.localeCompare(b.s.name));
  return (
    <div className="dx-card cx-prods">
      <div className="tk-person head" aria-hidden><span>Person</span><span>Open</span><span>Overdue</span><span className="hide-s">Due in 7 days</span><span className="hide-m">On time · 30 days</span><span /></div>
      {rows.map((r) => (
        <div key={r.s.id} className="tk-person" role="button" tabIndex={0} onClick={() => onFilter(r.s.id)} onKeyDown={(e) => e.key === 'Enter' && onFilter(r.s.id)}>
          <div className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={r.s.name} /><div style={{ minWidth: 0 }}><b className="truncate" style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{r.s.name}</b><small className="muted">{ROLES[r.s.role]?.label}</small></div></div>
          <div className="cx-cell"><b className="cx-num">{r.open}</b>{r.review > 0 && <small>{r.review} to sign off</small>}</div>
          <div className="cx-cell"><b className="cx-num" style={{ color: r.late ? 'var(--critical)' : undefined }}>{r.late}</b></div>
          <div className="cx-cell hide-s"><b className="cx-num">{r.week}</b></div>
          <div className="cx-cell hide-m">{r.rate == null ? <small>No finished tasks</small> : <><b>{Math.round(r.rate * 100)}%</b><Bar value={r.rate} color={r.rate >= 0.8 ? 'var(--sage-700)' : 'var(--cat-2)'} /><small>{r.done} done</small></>}</div>
          <button className="btn xs" onClick={(e) => { e.stopPropagation(); onGive(r.s.id); }}><Plus size={12} />Give task</button>
        </div>
      ))}
    </div>
  );
}

/* ---------------- One task ---------------- */
function TaskDrawer({ id, onClose, onEdit }) {
  const { state, run, toast, role, user, now } = useStore();
  const L = useLookups();
  const [note, setNote] = useState('');
  const [mode, setMode] = useState(null); // 'sendBack' | 'extend' | 'finish' | 'cancel'
  const [extDate, setExtDate] = useState('');
  const [comment, setComment] = useState('');
  const t = (state.tasks || []).find((x) => x.id === id);
  if (!t) return (
    <Drawer title="Task" onClose={onClose}><div className="cx-empty"><ListTodo size={30} strokeWidth={1.5} /><b>This task is no longer here</b><span className="small">It may have been deleted.</span></div></Drawer>
  );
  const full = managesTasks(role);
  const work = canWorkOn(t, user, role);
  const ownTodo = t.createdBy === user.id && t.assignee === user.id;
  const canEdit = isOpen(t) && (full || t.createdBy === user.id);
  const canDelete = full || ownTodo;
  const assignee = L.staff[t.assignee];
  const from = L.staff[t.createdBy];
  const steps = t.checklist || [];
  const left = stepsLeft(t);
  const needsSignOff = t.review && !full;
  const ext = t.extension?.status === 'pending' ? t.extension : null;

  const act = async (name, args, ok) => {
    const r = await run(name, { id: t.id, ...args });
    if (r.abort) { toast(r.error, 'error'); return false; }
    if (ok) toast(typeof ok === 'function' ? ok(r) : ok);
    setMode(null); setNote('');
    return true;
  };
  const finish = (force) => act('task.status', { to: 'done', note, force }, (r) => (r.review ? `Sent to ${first(from?.name)} for sign-off` : r.next ? `Done · next one due ${fmtDate(r.next, { day: 'numeric', month: 'short' })}` : 'Done'));
  const send = async () => { if (!comment.trim()) return; if (await act('task.comment', { text: comment })) setComment(''); };
  const remove = async () => { if (await act('task.delete', {}, 'Task deleted')) onClose(); };

  return (
    <Drawer title={t.title} onClose={onClose}
      head={<div style={{ minWidth: 0 }}>
        <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
          <span className={`cx-tag ${TASK_STATUS[t.status].tone}`}>{TASK_STATUS[t.status].label}</span>
          {t.priority !== 'normal' && <span className={`cx-tag ${PRIORITY[t.priority].tone}`}>{PRIORITY[t.priority].label}</span>}
          {t.repeat !== 'none' && <span className="cx-tag"><Repeat size={12} />{REPEAT[t.repeat]}</span>}
        </div>
        <div className="modal-title" style={{ lineHeight: 1.3 }}>{t.title}</div>
      </div>}
      footer={<>
        {canDelete && mode !== 'delete' && <button className="btn ghost icon sm" onClick={() => setMode('delete')} aria-label="Delete task" title="Delete"><Trash2 size={16} /></button>}
        {mode === 'delete' && <><span className="small">Delete for good?</span><button className="btn sm danger" onClick={remove}>Delete</button><button className="btn sm ghost" onClick={() => setMode(null)}>Keep</button></>}
        {canEdit && mode !== 'delete' && <button className="btn" onClick={() => onEdit(t)}><Pencil size={14} />Edit</button>}
        <span style={{ marginLeft: 'auto' }} />
        {work && t.status === 'todo' && <button className="btn" onClick={() => act('task.status', { to: 'doing' }, 'Started')}><Play size={14} />Start</button>}
        {work && ['todo', 'doing'].includes(t.status) && mode !== 'finish' && (
          <button className="btn primary" onClick={() => (left || needsSignOff ? setMode('finish') : finish(false))}><Check size={15} />{needsSignOff ? 'Send for sign-off' : 'Mark done'}</button>
        )}
        {t.status === 'done' && (full || (work && !t.review)) && <button className="btn" onClick={() => act('task.status', { to: 'doing' }, 'Reopened')}><CornerUpLeft size={14} />Reopen</button>}
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        {t.status === 'review' && full && (
          <div className="callout warn tk-callout">
            <div><b>{first(assignee?.name)} finished this.</b> Check the work, then sign it off or send it back.</div>
            {mode === 'sendBack'
              ? <div className="stack" style={{ gap: 8 }}><textarea className="textarea" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What needs to change?" /><div className="row" style={{ gap: 6 }}><button className="btn sm primary" disabled={!note.trim()} onClick={() => act('task.status', { to: 'sendBack', note }, `Sent back to ${first(assignee?.name)}`)}><CornerUpLeft size={14} />Send back</button><button className="btn sm ghost" onClick={() => setMode(null)}>Cancel</button></div></div>
              : <div className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => act('task.status', { to: 'approve' }, (r) => (r.next ? `Signed off · next one due ${fmtDate(r.next, { day: 'numeric', month: 'short' })}` : 'Signed off'))}><UserCheck size={14} />Sign off</button><button className="btn sm" onClick={() => setMode('sendBack')}><CornerUpLeft size={14} />Send back</button></div>}
          </div>
        )}
        {t.status === 'review' && !full && <div className="callout info small"><Hourglass size={16} />Waiting for {first(from?.name) || 'a manager'} to sign this off.</div>}
        {ext && full && (
          <div className="callout info tk-callout">
            <div><b>{first(L.staff[ext.by]?.name)} asks for more time</b> until {fmtDate(ext.date, { weekday: 'short', day: 'numeric', month: 'short' })}: “{ext.reason}”</div>
            <div className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => act('task.extendDecide', { approve: true }, 'Deadline moved')}><Check size={14} />Give more time</button><button className="btn sm" onClick={() => act('task.extendDecide', { approve: false }, 'Request refused')}><X size={14} />Keep the deadline</button></div>
          </div>
        )}
        {ext && !full && <div className="callout info small"><CalendarClock size={16} />You asked for more time until {fmtDate(ext.date, { day: 'numeric', month: 'short' })}. Waiting for an answer.</div>}
        {t.extension?.status === 'refused' && !full && isOpen(t) && <div className="callout warn small"><AlarmClock size={16} />Your request for more time was refused. The deadline stays.</div>}

        <div className="cx-stats tk-stats">
          <div className="cx-stat"><span>Deadline</span><b>{fmtDate(t.due, { weekday: 'short', day: 'numeric', month: 'short' })}{t.dueTime ? ` · ${t.dueTime}` : ''}</b><small style={{ color: dueState(t, now) === 'overdue' ? 'var(--critical)' : undefined }}>{isOpen(t) ? dueLabel(t, now) : t.status === 'done' ? (onTime(t) ? 'finished on time' : `finished ${diffDays(t.completedOn, t.due)} day${diffDays(t.completedOn, t.due) === 1 ? '' : 's'} late`) : 'cancelled'}</small></div>
          <div className="cx-stat"><span>Assigned to</span><b>{assignee?.name ?? '—'}</b><small>{ROLES[assignee?.role]?.label}</small></div>
          <div className="cx-stat"><span>{t.createdBy === t.assignee ? 'Added by' : 'Given by'}</span><b>{from?.name ?? '—'}</b><small>{branchShort(state, t.branchId) ?? 'All branches'}</small></div>
        </div>

        {t.desc && <p className="small" style={{ margin: 0, color: 'var(--ink-2)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{t.desc}</p>}

        {steps.length > 0 && (
          <div>
            <div className="row between"><p className="cx-section-label">Steps · {steps.length - left} of {steps.length}</p></div>
            <Bar value={(steps.length - left) / steps.length} />
            <div className="tk-steps mt-8">
              {steps.map((c) => (
                <button key={c.id} type="button" className={`tk-step ${c.done ? 'on' : ''}`} disabled={!work || !['todo', 'doing'].includes(t.status)} onClick={() => act('task.check', { itemId: c.id })} aria-pressed={c.done}>
                  <span className="box">{c.done && <Check size={12} strokeWidth={3} />}</span><span>{c.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'finish' && work && (
          <div className="callout tk-callout">
            {left > 0 && <div><b>{left} step{left > 1 ? 's are' : ' is'} not ticked.</b> Finish anyway?</div>}
            {needsSignOff && <textarea className="textarea" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Note for ${first(from?.name) || 'your manager'} (optional): what you did, where to find it…`} />}
            <div className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => finish(true)}><Check size={14} />{needsSignOff ? 'Send for sign-off' : 'Mark done'}</button><button className="btn sm ghost" onClick={() => setMode(null)}>Cancel</button></div>
          </div>
        )}

        {isOpen(t) && t.status !== 'review' && (work || canEdit) && !ext && (
          mode === 'extend'
            ? <div className="callout tk-callout">
                <b>{full || t.createdBy === user.id ? 'Move the deadline' : 'Ask for more time'}</b>
                <div className="form-grid">
                  <div className="field"><label htmlFor="tk-ext">New deadline</label><input id="tk-ext" className="input" type="date" min={addDays(t.due > now.today ? t.due : now.today, 1)} value={extDate} onChange={(e) => setExtDate(e.target.value)} /></div>
                  <div className="field full"><label htmlFor="tk-why">Why?</label><input id="tk-why" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={full ? 'Optional' : 'e.g. waiting for a delivery'} /></div>
                </div>
                <div className="row" style={{ gap: 6 }}><button className="btn sm primary" disabled={!extDate || (!full && t.createdBy !== user.id && !note.trim())} onClick={() => act('task.extend', { date: extDate, reason: note }, (r) => (r.applied ? 'Deadline moved' : `Asked ${first(from?.name)} for more time`))}><Send size={14} />{full || t.createdBy === user.id ? 'Move deadline' : 'Send request'}</button><button className="btn sm ghost" onClick={() => setMode(null)}>Cancel</button></div>
              </div>
            : <div className="row wrap" style={{ gap: 6 }}>
                {(work || canEdit) && <button className="cx-mini" onClick={() => { setMode('extend'); setExtDate(addDays(t.due > now.today ? t.due : now.today, 2)); setNote(''); }}><CalendarClock size={12} /> {full || t.createdBy === user.id ? 'Move deadline' : 'Ask for more time'}</button>}
                {t.status === 'doing' && work && <button className="cx-mini" onClick={() => act('task.status', { to: 'todo' })}>Not started yet</button>}
                {(full || t.createdBy === user.id) && <button className="cx-mini" onClick={() => act('task.status', { to: 'cancel' }, 'Task cancelled')}>Cancel task</button>}
              </div>
        )}

        <div>
          <p className="cx-section-label">Activity</p>
          <div className="tk-feed mt-8">
            {[...(t.activity || [])].reverse().map((a) => {
              const who = L.staff[a.by];
              const talk = a.kind === 'comment' || a.kind === 'sendBack';
              return (
                <div key={a.id} className={`tk-event ${a.kind}`}>
                  <Avatar name={who?.name ?? '?'} size="sm" />
                  <div style={{ minWidth: 0 }}>
                    <div className="small"><b>{who?.name ?? 'Someone'}</b> <span className="muted">· {ago(a.ts, now.ts)}</span></div>
                    {talk ? <div className={`tk-bubble ${a.kind}`}>{a.kind === 'sendBack' && <b>Sent back: </b>}{a.text}</div> : <div className="small muted">{a.text}</div>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="tk-reply mt-12">
            <input className="input" value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Write a comment or update…" aria-label="Comment" />
            <button className="btn primary icon" onClick={send} disabled={!comment.trim()} aria-label="Send comment"><Send size={15} /></button>
          </div>
        </div>
      </div>
    </Drawer>
  );
}

/* ---------------- New / edit ---------------- */
function TaskForm({ task, preset, onClose }) {
  const { state, run, toast, role, user, now } = useStore();
  const full = managesTasks(role);
  const people = useMemo(() => state.staff.filter((s) => s.active !== false && (role === 'owner' || s.role !== 'owner')), [state.staff, role]);
  const [f, setF] = useState(() => ({
    title: task?.title ?? '', desc: task?.desc ?? '', due: task?.due ?? addDays(now.today, 1), dueTime: task?.dueTime ?? '',
    priority: task?.priority ?? 'normal', branchId: task?.branchId ?? '', repeat: task?.repeat ?? 'none',
    review: task ? task.review : true, assignee: task?.assignee ?? user.id,
    assignees: preset?.assignees ?? (full ? [] : [user.id]),
    checklist: (task?.checklist ?? []).map((c) => ({ id: c.id, label: c.label })),
  }));
  const [step, setStep] = useState('');
  const [who, setWho] = useState('');
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const chosen = task ? [f.assignee] : f.assignees;
  const forOthers = full && chosen.some((id) => id !== user.id);
  const toggle = (id) => setF((p) => ({ ...p, assignees: p.assignees.includes(id) ? p.assignees.filter((x) => x !== id) : [...p.assignees, id] }));
  const addStep = () => { const v = step.trim(); if (!v) return; setF({ ...f, checklist: [...f.checklist, { label: v }] }); setStep(''); };
  const needle = who.trim().toLowerCase();
  const pick = people.filter((s) => !needle || `${s.name} ${ROLES[s.role]?.label}`.toLowerCase().includes(needle));
  const quick = [['Today', now.today], ['Tomorrow', addDays(now.today, 1)], ['In 3 days', addDays(now.today, 3)], ['In a week', addDays(now.today, 7)]];

  const save = async () => {
    setErr('');
    if (full && !task && !f.assignees.length) return setErr('Choose who will do this.');
    const r = await run('task.save', { id: task?.id, fields: { ...f, checklist: f.checklist.map((c) => (c.id ? c : c.label)) } });
    if (r.abort) return setErr(r.error);
    toast(task ? 'Task updated' : r.count > 1 ? `${r.count} tasks given out` : forOthers ? `Task given to ${first(people.find((p) => p.id === f.assignees[0])?.name)}` : 'To-do added');
    onClose();
  };

  return (
    <Modal title={task ? 'Edit task' : full ? 'New task' : 'Add a to-do'} sub={task ? '' : full ? 'Give work to one person or several. Each person gets their own copy to finish.' : 'A to-do only you and your managers can see.'} onClose={onClose}
      footer={<>{(!f.title.trim() || (full && !task && !f.assignees.length)) && <span className="small muted" style={{ marginRight: 'auto' }}>{!f.title.trim() ? 'Say what needs doing' : 'Choose who will do it'}</span>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.title.trim() || (full && !task && !f.assignees.length)} onClick={save}>{task ? 'Save' : forOthers || (full && !f.assignees.length) ? <><Send size={15} />Give task{f.assignees.length > 1 ? ` to ${f.assignees.length} people` : ''}</> : 'Add to-do'}</button></>}>
      <div className="form-grid">
        <div className="field full"><label htmlFor="tf-t">What needs doing?</label><input id="tf-t" className="input" value={f.title} onChange={set('title')} autoFocus placeholder="e.g. Deep-clean the steam room" maxLength={120} /></div>
        <div className="field full"><label htmlFor="tf-d">Details (optional)</label><textarea id="tf-d" className="textarea" value={f.desc} onChange={set('desc')} placeholder="What good looks like, where things are, who to ask…" /></div>

        {full && (task
          ? <div className="field full"><label htmlFor="tf-a">Assigned to</label><select id="tf-a" className="select" value={f.assignee} onChange={set('assignee')}>{people.map((s) => <option key={s.id} value={s.id}>{s.name} · {ROLES[s.role]?.label}</option>)}</select></div>
          : <div className="field full">
              <label>Who will do it? {f.assignees.length > 0 && <span className="muted">· {f.assignees.length} chosen</span>}</label>
              <div className="tk-people">
                <input className="input sm" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Find someone" aria-label="Find someone" />
                <div className="tk-chips">
                  {pick.map((s) => (
                    <button key={s.id} type="button" className={`tk-chip ${f.assignees.includes(s.id) ? 'on' : ''}`} aria-pressed={f.assignees.includes(s.id)} onClick={() => toggle(s.id)}>
                      <Avatar name={s.name} size="sm" /><span><b>{s.id === user.id ? 'Me' : s.name}</b><small>{ROLES[s.role]?.label}</small></span>{f.assignees.includes(s.id) && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </div>
            </div>)}

        <div className="field"><label htmlFor="tf-due">Deadline</label><input id="tf-due" className="input" type="date" min={task ? undefined : now.today} value={f.due} onChange={set('due')} /></div>
        <div className="field"><label htmlFor="tf-time">By (time, optional)</label><input id="tf-time" className="input" type="time" value={f.dueTime} onChange={set('dueTime')} /></div>
        <div className="field full"><div className="row wrap" style={{ gap: 6 }}>{quick.map(([l, d]) => <button key={l} type="button" className={`cx-mini ${f.due === d ? 'on' : ''}`} onClick={() => setF({ ...f, due: d })}>{l}</button>)}</div></div>

        <div className="field full"><label>Priority</label><Pills label="Priority" value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={['low', 'normal', 'high', 'urgent'].map((k) => ({ value: k, label: PRIORITY[k].label }))} /></div>
        <div className="field"><label htmlFor="tf-b">Branch</label><select id="tf-b" className="select" value={f.branchId} onChange={set('branchId')}><option value="">All branches</option>{(state.branches || []).map((b) => <option key={b.id} value={b.id}>{b.short}</option>)}</select></div>
        <div className="field"><label htmlFor="tf-r">Repeat</label><select id="tf-r" className="select" value={f.repeat} onChange={set('repeat')}>{Object.entries(REPEAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>

        <div className="field full">
          <label htmlFor="tf-step">Steps (optional)</label>
          {f.checklist.length > 0 && <div className="tk-steps">{f.checklist.map((c, i) => (
            <div key={c.id ?? i} className="tk-step edit"><span className="box" /><span>{c.label}</span><button type="button" className="btn ghost icon xs" aria-label={`Remove ${c.label}`} onClick={() => setF({ ...f, checklist: f.checklist.filter((_, j) => j !== i) })}><X size={13} /></button></div>
          ))}</div>}
          <div className="tk-reply"><input id="tf-step" className="input" value={step} onChange={(e) => setStep(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } }} placeholder="Add a step and press Enter" /><button type="button" className="btn icon" onClick={addStep} disabled={!step.trim()} aria-label="Add step"><Plus size={15} /></button></div>
        </div>

        {forOthers && (
          <div className="field full tk-switch">
            <Switch on={f.review} onChange={(v) => setF({ ...f, review: v })} label="Needs my sign-off" />
            <div><b>Needs sign-off</b><small>When it’s finished, it comes back to you to check before it counts as done.</small></div>
          </div>
        )}
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
      {!full && <p className="hint mt-12"><Users size={13} /> Only managers can give tasks to other people.</p>}
    </Modal>
  );
}
