'use client';
import { useState } from 'react';
import { Award, BookOpen, Check, GraduationCap, Mail, Pencil, Phone, Plus, UserPlus, Users, Wallet, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Avatar, Drawer, Locked, Modal, Tabs } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Bar, Pills, SearchBox } from '../components/commerce';
import { addDays, diffDays, fmtDate, naira, num, sum } from '../lib/format';
import { access, can } from '../lib/permissions';

const STATUS = { enquiry: ['Enquiry', 'info'], active: ['Studying', 'good'], paused: ['Paused', 'warn'], graduated: ['Graduated', 'dark'], withdrawn: ['Withdrawn', ''] };
const paidOf = (s) => sum(s.payments || [], (p) => p.amount);
const SEAT = ['active', 'paused', 'graduated'];
export const seatsTaken = (students, intakeId, exceptId) => students.filter((x) => x.intakeId === intakeId && x.id !== exceptId && SEAT.includes(x.status)).length;
const attendance = (s) => { const a = s.attendance || []; return a.length ? a.filter((x) => x.present).length / a.length : null; };

export default function Institute() {
  const { state, role, now } = useStore();
  const [tab, setTab] = useState('students');
  const [q, setQ] = useState('');
  const [show, setShow] = useState('current');
  const [open, setOpen] = useState(null);
  const [enrol, setEnrol] = useState(null);
  const [course, setCourse] = useState(null);
  const [intake, setIntake] = useState(null);
  if (!can(role, 'institute')) return <Locked what="the Skin Institute" />;
  const canWork = ['full', 'own'].includes(access(role, 'institute'));
  const full = access(role, 'institute') === 'full';

  const courses = state.courses || [];
  const students = state.students || [];
  const courseOf = (id) => courses.find((c) => c.id === id);
  const active = students.filter((s) => s.status === 'active');
  const enquiries = students.filter((s) => s.status === 'enquiry');
  const collected = sum(students, paidOf);
  const owed = sum(students.filter((s) => ['active', 'paused', 'graduated'].includes(s.status)), (s) => Math.max(0, s.fee - paidOf(s)));
  const needle = q.trim().toLowerCase();
  const list = students
    .filter((s) => (show === 'all' || (show === 'current' ? ['active', 'paused', 'enquiry'].includes(s.status) : s.status === show)) && (!needle || `${s.name} ${s.phone} ${s.email} ${courseOf(s.courseId)?.name ?? ''}`.toLowerCase().includes(needle)))
    .sort((a, b) => ['active', 'enquiry', 'paused', 'graduated', 'withdrawn'].indexOf(a.status) - ['active', 'enquiry', 'paused', 'graduated', 'withdrawn'].indexOf(b.status) || a.name.localeCompare(b.name));

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Skin Institute</h1>
          <p className="cx-lede">Also called the Skin Clinic Institute. Where we train students who want to learn about skin.</p>
        </div>
        {canWork && <div className="cx-actions">{full && <button className="btn" onClick={() => setCourse({})}><BookOpen size={15} />New course</button>}<button className="btn primary" onClick={() => setEnrol({})}><UserPlus size={16} />Add student</button></div>}
      </header>
      <section className="dx-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Studying now" value={num(active.length)} sub={active.length ? active.map((s) => s.name.split(' ')[0]).join(', ') : 'no active students'} icon={GraduationCap} onClick={() => { setTab('students'); setShow('active'); }} />
        <KpiCard label="Enquiries" value={num(enquiries.length)} sub="people waiting to hear back" icon={Users} onClick={() => { setTab('students'); setShow('enquiry'); }} />
        <KpiCard label="Fees collected" value={naira(collected, { compact: true })} sub="all time" icon={Wallet} />
        <KpiCard label="Fees owed" value={naira(owed, { compact: true })} sub="by enrolled students" icon={Wallet} />
      </section>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'students', label: 'Students', count: students.length }, { id: 'courses', label: 'Courses', count: courses.length }]} />

      {tab === 'students' && <>
        <div className="cx-toolbar">
          <SearchBox value={q} onChange={setQ} placeholder="Search students" />
          <Pills label="Show" value={show} onChange={setShow} options={[{ value: 'current', label: 'Current' }, { value: 'active', label: 'Studying', count: active.length }, { value: 'enquiry', label: 'Enquiries', count: enquiries.length }, { value: 'graduated', label: 'Graduated', count: students.filter((s) => s.status === 'graduated').length }, { value: 'all', label: 'Everyone' }]} />
        </div>
        <div className="dx-card cx-prods">
          <div className="esb-student head" aria-hidden><span>Student</span><span className="hide-s">Course</span><span className="hide-m">Progress</span><span className="hide-m">Attendance</span><span>Fees</span></div>
          {list.map((s) => {
            const c = courseOf(s.courseId);
            const weeks = s.startedAt ? Math.min(c?.weeks ?? 1, Math.max(0, Math.floor(diffDays(now.today, s.startedAt) / 7) + 1)) : 0;
            const att = attendance(s);
            const paid = paidOf(s);
            const [label, tone] = STATUS[s.status] ?? [s.status, ''];
            return (
              <div key={s.id} className="esb-student" role="button" tabIndex={0} onClick={() => setOpen(s.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(s.id)}>
                <div className="row" style={{ gap: 10, minWidth: 0 }}><Avatar name={s.name} /><div style={{ minWidth: 0 }}><b style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>{s.name}</b><span className={`cx-tag ${tone}`} style={{ height: 20, marginTop: 3 }}>{label}</span></div></div>
                <div className="cx-cell hide-s"><b>{c?.name ?? '—'}</b><small>{c ? `${c.weeks} weeks · ${c.level}` : ''}</small></div>
                <div className="cx-cell hide-m">{s.status === 'active' ? <><b>Week {weeks} of {c?.weeks}</b><Bar value={weeks / (c?.weeks || 1)} /></> : s.status === 'graduated' ? <><b>Completed</b><small>{s.certificate}</small></> : <small>{s.status === 'enquiry' ? `Asked ${fmtDate(s.createdAt, { day: 'numeric', month: 'short' })}` : '—'}</small>}</div>
                <div className="cx-cell hide-m">{att == null ? <small>No classes yet</small> : <><b>{Math.round(att * 100)}%</b><small>{(s.attendance || []).filter((x) => x.present).length} of {(s.attendance || []).length} classes</small></>}</div>
                <div className="cx-cell"><b className="cx-num">{naira(paid, { compact: true })} / {naira(s.fee, { compact: true })}</b><Bar value={paid / (s.fee || 1)} color={paid >= s.fee ? 'var(--sage-700)' : 'var(--cat-2)'} /></div>
              </div>
            );
          })}
          {!list.length && <div className="cx-empty"><GraduationCap size={30} strokeWidth={1.5} /><b>No students here</b>{canWork && <button className="btn sm primary" onClick={() => setEnrol({})}><UserPlus size={14} />Add a student</button>}</div>}
        </div>
      </>}

      {tab === 'courses' && (
        <div className="cx-svc-grid">
          {courses.map((c, i) => {
            const enrolled = students.filter((s) => s.courseId === c.id && ['active', 'paused'].includes(s.status)).length;
            const grads = students.filter((s) => s.courseId === c.id && s.status === 'graduated').length;
            return (
              <article key={c.id} className="dx-card esb-course" style={{ '--c': `var(--cat-${(i % 6) + 1})` }}>
                <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                  <span className="cx-glyph"><BookOpen size={20} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}><h3>{c.name}</h3><div className="small muted">{c.weeks} weeks · {c.sessionsPerWeek} class{c.sessionsPerWeek > 1 ? 'es' : ''} a week · {c.level}</div></div>
                  <b className="cx-num" style={{ fontSize: 20, fontWeight: 400 }}>{naira(c.fee)}</b>
                </div>
                <p className="small" style={{ margin: 0, color: 'var(--ink-2)', lineHeight: 1.55 }}>{c.desc}</p>
                <div className="row wrap" style={{ gap: 6 }}>{c.topics.map((t) => <span key={t} className="cx-tag">{t}</span>)}</div>
                <div>
                  <div className="row between"><p className="cx-section-label">Intakes</p>{full && <button className="btn xs ghost" onClick={() => setIntake({ courseId: c.id })}><Plus size={12} />Add intake</button>}</div>
                  <div className="cx-rows">
                    {(c.intakes || []).filter((it) => addDays(it.start, c.weeks * 7) >= now.today).map((it) => {
                      const taken = seatsTaken(students, it.id);
                      const started = it.start <= now.today;
                      return (
                        <div key={it.id} className="cx-row">
                          <div className="grow"><b>{started ? 'Running · started' : 'Starts'} {fmtDate(it.start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</b><small>ends {fmtDate(addDays(it.start, c.weeks * 7), { day: 'numeric', month: 'short' })}</small></div>
                          <span className={`cx-tag ${taken >= it.capacity ? 'bad' : taken >= it.capacity * 0.8 ? 'warn' : 'good'}`}>{taken >= it.capacity ? 'Full' : `${it.capacity - taken} of ${it.capacity} seats free`}</span>
                          {full && <button className="btn xs ghost" onClick={() => setIntake({ courseId: c.id, ...it })}>Edit</button>}
                        </div>
                      );
                    })}
                    {!(c.intakes || []).some((it) => addDays(it.start, c.weeks * 7) >= now.today) && <small className="muted">No intakes planned.</small>}
                  </div>
                </div>
                <div className="row between small" style={{ marginTop: 'auto' }}>
                  <span className="muted">{enrolled} studying · {grads} graduated</span>
                  <span className="row" style={{ gap: 6 }}>
                    {full && <button className="btn xs" onClick={() => setCourse(c)}><Pencil size={12} />Edit</button>}
                    {canWork && <button className="btn xs primary" onClick={() => setEnrol({ courseId: c.id })}><Plus size={12} />Enrol</button>}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {open && <StudentDrawer id={open} canWork={canWork} onEdit={(s) => setEnrol(s)} onClose={() => setOpen(null)} />}
      {enrol && <StudentForm s={enrol.id ? enrol : null} initialCourse={enrol.courseId} onClose={() => setEnrol(null)} />}
      {course && <CourseForm c={course.id ? course : null} onClose={() => setCourse(null)} />}
      {intake && <IntakeForm it={intake} onClose={() => setIntake(null)} />}
    </div>
  );
}

function StudentDrawer({ id, canWork, onEdit, onClose }) {
  const { state, run, toast, now } = useStore();
  const [pay, setPay] = useState(false);
  const s = (state.students || []).find((x) => x.id === id);
  if (!s) return null;
  const c = (state.courses || []).find((x) => x.id === s.courseId);
  const paid = paidOf(s);
  const owed = Math.max(0, s.fee - paid);
  const todayMark = (s.attendance || []).find((a) => a.date === now.today);
  const status = async (to) => { const r = await run('student.status', { id: s.id, status: to }); if (r.abort) return toast(r.error, 'error'); toast(to === 'graduated' ? `${s.name} graduated · certificate ${r.certificate}` : `${s.name}: ${STATUS[to][0]}`); };
  const mark = async (present) => { const r = await run('student.attend', { id: s.id, date: now.today, present }); if (r.abort) toast(r.error, 'error'); };
  const ends = s.startedAt && c ? addDays(s.startedAt, c.weeks * 7) : null;
  const intakeOf = c?.intakes?.find((x) => x.id === s.intakeId);
  return (
    <Drawer title={s.name} onClose={onClose}
      head={<div className="row" style={{ gap: 12 }}><Avatar name={s.name} size="lg" /><div style={{ minWidth: 0 }}><div className="modal-title">{s.name}</div><div className="muted small">{c?.name} · {STATUS[s.status]?.[0]}</div></div></div>}
      footer={canWork && <>
        <button className="btn" onClick={() => onEdit(s)}><Pencil size={14} />Edit</button>
        {s.status === 'enquiry' && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => status('active')}><Check size={15} />Start the course</button>}
        {s.status === 'active' && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => status('graduated')}><Award size={15} />Graduate</button>}
        {s.status === 'paused' && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => status('active')}>Resume</button>}
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        {s.certificate && <div className="callout good small"><Award size={16} />Graduated {fmtDate(s.graduatedAt)} · certificate <b>{s.certificate}</b></div>}
        <div className="cx-stats">
          <div className="cx-stat"><span>Fee</span><b className="cx-num">{naira(s.fee)}</b><small>{c?.weeks} weeks</small></div>
          <div className="cx-stat"><span>Paid</span><b className="cx-num">{naira(paid)}</b><small>{s.payments?.length || 0} payment{s.payments?.length === 1 ? '' : 's'}</small></div>
          <div className="cx-stat"><span>Owed</span><b className="cx-num" style={{ color: owed ? 'var(--warn)' : undefined }}>{naira(owed)}</b><small>{owed ? 'balance due' : 'fully paid'}</small></div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {s.phone && <a className="btn sm" href={`tel:${s.phone.replace(/\s/g, '')}`}><Phone size={14} />{s.phone}</a>}
          {s.email && <a className="btn sm" href={`mailto:${s.email}`}><Mail size={14} />Email</a>}
          {canWork && owed > 0 && s.status !== 'withdrawn' && <button className="btn sm primary" onClick={() => setPay(true)}><Wallet size={14} />Record payment</button>}
        </div>
        {s.status === 'active' && (
          <div>
            <p className="cx-section-label">Today's class</p>
            <div className="row mt-8" style={{ gap: 6 }}>
              <button className={`cx-mini ${todayMark?.present ? 'on' : ''}`} disabled={!canWork} onClick={() => mark(true)}><Check size={12} /> Present</button>
              <button className={`cx-mini ${todayMark && !todayMark.present ? 'on' : ''}`} disabled={!canWork} onClick={() => mark(false)}><X size={12} /> Absent</button>
              {todayMark && canWork && <button className="cx-mini" onClick={() => mark(null)}>Clear</button>}
            </div>
          </div>
        )}
        {(s.attendance || []).length > 0 && (
          <div>
            <p className="cx-section-label">Attendance · {Math.round(attendance(s) * 100)}%</p>
            <div className="esb-att mt-8">{s.attendance.map((a) => <i key={a.date} className={a.present ? 'p' : 'a'} title={`${fmtDate(a.date)} · ${a.present ? 'present' : 'absent'}`} />)}</div>
          </div>
        )}
        <div className="cx-rows">
          <div className="cx-row"><div className="grow"><small>{s.startedAt ? 'Started' : 'Intake'}</small><b>{s.startedAt ? fmtDate(s.startedAt) : intakeOf ? `Starts ${fmtDate(intakeOf.start)}` : 'Not chosen yet'}</b></div><div className="grow"><small>Course ends</small><b>{ends ? fmtDate(ends) : intakeOf && c ? fmtDate(addDays(intakeOf.start, c.weeks * 7)) : '—'}</b></div></div>
        </div>
        {s.payments?.length > 0 && (
          <div>
            <p className="cx-section-label">Payments</p>
            <div className="cx-rows mt-8">{s.payments.map((p) => <div key={p.id} className="cx-row"><div className="grow"><b className="cx-num">{naira(p.amount)}</b><small>{fmtDate(p.date)} · {p.method}{p.ref ? ` · ${p.ref}` : ''}</small></div></div>)}</div>
          </div>
        )}
        {s.notes && <div><p className="cx-section-label">Notes</p><p className="small mt-8" style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>{s.notes}</p></div>}
        {canWork && ['active', 'enquiry'].includes(s.status) && <div className="row" style={{ gap: 6 }}>{s.status === 'active' && <button className="cx-mini" onClick={() => status('paused')}>Pause</button>}<button className="cx-mini" onClick={() => status('withdrawn')}>{s.status === 'enquiry' ? 'Not joining' : 'Withdraw'}</button></div>}
      </div>
      {pay && <PayModal s={s} owed={owed} onClose={() => setPay(false)} />}
    </Drawer>
  );
}

function PayModal({ s, owed, onClose }) {
  const { run, toast } = useStore();
  const [amount, setAmount] = useState(owed);
  const [method, setMethod] = useState('transfer');
  const [ref, setRef] = useState('');
  const save = async () => {
    const r = await run('student.pay', { id: s.id, amount, method, ref });
    if (r.abort) return toast(r.error, 'error');
    toast(r.owed ? `${naira(amount)} received · ${naira(r.owed)} still owed` : `${s.name.split(' ')[0]} has paid in full`);
    onClose();
  };
  return (
    <Modal size="sm" title={`Fee payment · ${s.name}`} sub={`${naira(owed)} still owed`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!(amount > 0) || amount > owed} onClick={save}><Wallet size={15} />Record {naira(amount || 0)}</button></>}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="row wrap" style={{ gap: 6 }}>{[...new Set([owed, Math.round(owed / 2), 50000, 100000])].filter((v) => v > 0 && v <= owed).map((v) => <button key={v} className={`cx-mini ${amount === v ? 'on' : ''}`} onClick={() => setAmount(v)}>{v === owed ? `All · ${naira(v)}` : naira(v)}</button>)}</div>
        <div className="field"><label htmlFor="sp-a">Amount (₦)</label><input id="sp-a" className="input num" type="number" min="1" max={owed} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
        <Pills label="Method" value={method} onChange={setMethod} options={[{ value: 'transfer', label: 'Transfer' }, { value: 'cash', label: 'Cash' }, { value: 'card', label: 'Card' }]} />
        <div className="field"><label htmlFor="sp-r">Reference (optional)</label><input id="sp-r" className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Bank reference or receipt number" /></div>
      </div>
    </Modal>
  );
}

function StudentForm({ s, initialCourse, onClose }) {
  const { state, run, toast, now } = useStore();
  const courses = state.courses || [];
  const students = state.students || [];
  const openIntakes = (courseId) => (courses.find((x) => x.id === courseId)?.intakes || []).filter((it) => it.start >= now.today || it.id === s?.intakeId);
  const firstFree = (courseId) => openIntakes(courseId).find((it) => seatsTaken(students, it.id, s?.id) < it.capacity)?.id ?? '';
  const initialC = s?.courseId ?? initialCourse ?? courses[0]?.id ?? '';
  const [f, setF] = useState({ name: s?.name ?? '', phone: s?.phone ?? '', email: s?.email ?? '', courseId: initialC, intakeId: s ? s.intakeId ?? '' : firstFree(initialC), status: s?.status ?? 'enquiry', startedAt: s?.startedAt ?? now.today, notes: s?.notes ?? '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const c = courses.find((x) => x.id === f.courseId);
  const save = async () => {
    const r = await run('student.save', { id: s?.id, fields: f });
    if (r.abort) return setErr(r.error);
    toast(s ? `${f.name} updated` : f.status === 'active' ? `${f.name} enrolled on ${c?.name}` : `${f.name} added as an enquiry`);
    onClose();
  };
  return (
    <Modal title={s ? `Edit ${s.name}` : 'Add a student'} sub={s ? '' : 'Save someone as an enquiry, or enrol them straight away.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim()} onClick={save}>{s ? 'Save' : f.status === 'active' ? 'Enrol student' : 'Save enquiry'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="sf-n">Full name</label><input id="sf-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="sf-c">Course</label><select id="sf-c" className="select" value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value, intakeId: firstFree(e.target.value) })}>{courses.map((x) => <option key={x.id} value={x.id}>{x.name} · {naira(x.fee)}</option>)}</select></div>
        <div className="field"><label htmlFor="sf-i">Intake</label><select id="sf-i" className="select" value={f.intakeId} onChange={set('intakeId')}>
          <option value="">{f.status === 'active' ? 'No intake (start any day)' : 'Not decided yet'}</option>
          {openIntakes(f.courseId).map((it) => { const left = it.capacity - seatsTaken(students, it.id, s?.id); return <option key={it.id} value={it.id} disabled={left <= 0 && it.id !== s?.intakeId}>{fmtDate(it.start, { day: 'numeric', month: 'short', year: 'numeric' })} · {left <= 0 ? 'full' : `${left} seat${left === 1 ? '' : 's'} left`}</option>; })}
        </select></div>
        <div className="field"><label htmlFor="sf-p">Phone</label><input id="sf-p" className="input" value={f.phone} onChange={set('phone')} placeholder="+234…" /></div>
        <div className="field"><label htmlFor="sf-e">Email</label><input id="sf-e" className="input" type="email" value={f.email} onChange={set('email')} /></div>
        {!s && <div className="field full"><label>Status</label><Pills label="Status" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: 'enquiry', label: 'Enquiry' }, { value: 'active', label: 'Enrol now' }]} /></div>}
        {f.status === 'active' && !s?.startedAt && !f.intakeId && <div className="field"><label htmlFor="sf-s">Start date</label><input id="sf-s" className="input" type="date" value={f.startedAt} onChange={set('startedAt')} /></div>}
        <div className="field full"><label htmlFor="sf-o">Notes</label><textarea id="sf-o" className="textarea" value={f.notes} onChange={set('notes')} placeholder="Goals, experience, how they heard about us…" /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}

function CourseForm({ c, onClose }) {
  const { run, toast } = useStore();
  const [f, setF] = useState({ name: c?.name ?? '', weeks: c?.weeks ?? 4, fee: c?.fee ?? '', level: c?.level ?? 'Beginner', sessionsPerWeek: c?.sessionsPerWeek ?? 2, desc: c?.desc ?? '', topics: (c?.topics ?? []).join(', ') });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const r = await run('course.save', { id: c?.id, fields: f });
    if (r.abort) return toast(r.error, 'error');
    toast(c ? `${f.name} updated` : `${f.name} added`);
    onClose();
  };
  return (
    <Modal title={c ? `Edit ${c.name}` : 'New course'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim()} onClick={save}>Save course</button></>}>
      <div className="form-grid">
        <div className="field full"><label htmlFor="cf-n">Course name</label><input id="cf-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="cf-w">Length (weeks)</label><input id="cf-w" className="input num" type="number" min="1" value={f.weeks} onChange={set('weeks')} /></div>
        <div className="field"><label htmlFor="cf-f">Fee (₦)</label><input id="cf-f" className="input num" type="number" min="0" step="5000" value={f.fee} onChange={set('fee')} /></div>
        <div className="field"><label htmlFor="cf-l">Level</label><select id="cf-l" className="select" value={f.level} onChange={set('level')}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></div>
        <div className="field"><label htmlFor="cf-s">Classes per week</label><input id="cf-s" className="input num" type="number" min="1" max="7" value={f.sessionsPerWeek} onChange={set('sessionsPerWeek')} /></div>
        <div className="field full"><label htmlFor="cf-d">What students learn</label><textarea id="cf-d" className="textarea" value={f.desc} onChange={set('desc')} /></div>
        <div className="field full"><label htmlFor="cf-t">Topics (comma-separated)</label><input id="cf-t" className="input" value={f.topics} onChange={set('topics')} /></div>
      </div>
    </Modal>
  );
}

function IntakeForm({ it, onClose }) {
  const { state, run, toast, now } = useStore();
  const c = (state.courses || []).find((x) => x.id === it.courseId);
  const [start, setStart] = useState(it.start ?? addDays(now.today, 14));
  const [capacity, setCapacity] = useState(it.capacity ?? 10);
  const taken = it.id ? seatsTaken(state.students || [], it.id) : 0;
  const save = async () => { const r = await run('intake.save', { courseId: it.courseId, id: it.id, start, capacity }); if (r.abort) return toast(r.error, 'error'); toast('Intake saved'); onClose(); };
  const remove = async () => { const r = await run('intake.save', { courseId: it.courseId, id: it.id, remove: true }); if (r.abort) return toast(r.error, 'error'); toast('Intake removed'); onClose(); };
  return (
    <Modal size="sm" title={it.id ? 'Edit intake' : 'New intake'} sub={c?.name} onClose={onClose}
      footer={<>{it.id && !taken && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={remove}>Remove</button>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="in-s">Start date</label><input id="in-s" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label htmlFor="in-c">Seats</label><input id="in-c" className="input num" type="number" min={Math.max(1, taken)} max="200" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></div>
      </div>
      {taken > 0 && <p className="hint mt-12">{taken} student{taken === 1 ? ' has' : 's have'} a seat on this intake.</p>}
    </Modal>
  );
}
