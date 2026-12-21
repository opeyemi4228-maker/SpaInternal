'use client';
/* Client progress: treatment plans, the improvement chart and before/after photos. */
import { useState } from 'react';
import { Camera, Check, Flag, ImageOff, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Modal } from './ui';
import { ClientPicker } from './booking';
import { fmtDate } from '../lib/format';
import { programmeFor } from '../lib/crm';
import { PHOTO_VIEWS, changeText, planLabel, planProgress } from '../lib/progress';

const day = (d) => fmtDate(d, { day: 'numeric', month: 'short' });
const SCORE_HINT = '0 is clear, 10 is severe';

/** Severity or weight over the course. One line, so no legend; the sessions listed below it are its table. */
export function ProgressChart({ p }) {
  const [at, setAt] = useState(null);
  if (p.points.length < 2) return null;
  const W = 420; const H = 132; const L = 30; const R = 44; const T = 16; const B = 24;
  const vs = p.points.map((x) => x.v);
  const lo = p.kg ? Math.floor(Math.min(...vs) - 1) : 0;
  const hi = p.kg ? Math.ceil(Math.max(...vs) + 1) : 10;
  const t = p.points.map((x) => new Date(`${x.date}T00:00:00Z`).getTime());
  const span = t[t.length - 1] - t[0];
  const x = (i) => L + (span ? (t[i] - t[0]) / span : i / (t.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const unit = p.kg ? ' kg' : '';
  const last = p.points.length - 1;
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    setAt(p.points.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
  };
  return (
    <div className="pg-chart" style={{ position: 'relative' }}>
      <div className="xs muted">{p.kg ? 'Weight (kg)' : `Severity score · ${SCORE_HINT}`}</div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${p.kg ? 'Weight' : 'Severity'} went from ${p.first}${unit} to ${p.latest}${unit} over ${p.points.length} readings`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border)" /><text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--ink-3)">{v}</text></g>)}
        <text x={L} y={H - 6} fontSize="10" fill="var(--ink-3)">{day(p.points[0].date)}</text>
        <text x={W - R} y={H - 6} textAnchor="end" fontSize="10" fill="var(--ink-3)">{day(p.points[last].date)}</text>
        {at != null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="var(--border-strong)" />}
        <polyline points={p.points.map((q, i) => `${x(i)},${y(q.v)}`).join(' ')} fill="none" stroke="var(--sage-700)" strokeWidth="2" strokeLinejoin="round" />
        {p.points.map((q, i) => <circle key={i} cx={x(i)} cy={y(q.v)} r={at === i ? 5.5 : 4} fill="var(--sage-700)" stroke="var(--surface)" strokeWidth="2" />)}
        <text x={x(last) + 9} y={y(p.latest) + 4} fontSize="12" fontWeight="600" fill="var(--ink)">{p.latest}{unit}</text>
      </svg>
      {at != null && <div className="pg-tip" style={{ left: `${Math.min(80, Math.max(12, (x(at) / W) * 100))}%` }}><b>{p.points[at].v}{p.kg ? ' kg' : ' / 10'}</b> · {day(p.points[at].date)}</div>}
    </div>
  );
}

/** Which session they are on, one mark per session. */
export function SessionDots({ p }) {
  if (p.total > 12) return <div className="pg-bar" role="img" aria-label={`${p.done} of ${p.total} sessions`}><i style={{ width: `${p.pct}%` }} /></div>;
  return <div className="pg-dots" role="img" aria-label={`${p.done} of ${p.total} sessions done`}>{Array.from({ length: Math.max(p.total, p.done) }, (_, i) => <span key={i} className={i < p.done ? 'on' : ''}>{i < p.done ? <Check size={11} strokeWidth={3} /> : i + 1}</span>)}</div>;
}

export function PlanModal({ plan, clientId: fixed, onClose }) {
  const { state, run, toast, now } = useStore();
  const [clientId, setClientId] = useState(plan?.clientId ?? fixed ?? '');
  const [f, setF] = useState({ serviceId: plan?.serviceId ?? '', programme: plan?.programme ?? 'skin', goal: plan?.goal ?? '', sessions: plan?.sessions ?? 6, intervalDays: plan?.intervalDays ?? 14, startScore: plan?.startScore ?? '', startedOn: plan?.startedOn ?? now.today });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const services = state.services.filter((s) => s.skill === 'facial' || s.category === 'Dental' || ['br_derma', 'br_kitchen'].includes(s.branchId));
  // The procedure library says how many sessions a course takes and how far apart.
  const pick = (e) => {
    const svc = state.services.find((s) => s.id === e.target.value);
    const proc = (state.procedures || []).find((x) => x.serviceId === svc?.id);
    setF({ ...f, serviceId: e.target.value, ...(svc ? { programme: programmeFor(svc) } : {}), ...(proc?.sessions > 1 ? { sessions: proc.sessions, intervalDays: proc.intervalDays || f.intervalDays } : {}) });
  };
  const save = async () => {
    const r = await run('plan.save', { id: plan?.id, fields: { ...f, clientId } });
    if (r.abort) return setErr(r.error);
    toast(plan ? 'Plan updated' : 'Treatment plan started');
    onClose();
  };
  return (
    <Modal title={plan ? 'Edit treatment plan' : 'Start a treatment plan'} sub="A course of sessions with a goal. Each note written on the plan counts as one session." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!clientId || !f.serviceId || !f.goal.trim()} onClick={save}><Check size={15} />{plan ? 'Save plan' : 'Start plan'}</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        {!plan && !fixed && <ClientPicker label="Client" value={clientId} onChange={setClientId} />}
        <div className="form-grid">
          <div className="field full"><label htmlFor="pl-s">Treatment</label><select id="pl-s" className="select" value={f.serviceId} onChange={pick}><option value="">Choose…</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field full"><label htmlFor="pl-g">Goal</label><input id="pl-g" className="input" value={f.goal} onChange={set('goal')} placeholder="e.g. Clear active breakouts on both cheeks" /></div>
          <div className="field"><label htmlFor="pl-n">Number of sessions</label><input id="pl-n" className="input num" type="number" min="1" max="60" value={f.sessions} onChange={set('sessions')} /></div>
          <div className="field"><label htmlFor="pl-i">Days between sessions</label><input id="pl-i" className="input num" type="number" min="1" max="365" value={f.intervalDays} onChange={set('intervalDays')} /></div>
          <div className="field"><label htmlFor="pl-d">Starts on</label><input id="pl-d" className="input" type="date" value={f.startedOn} onChange={set('startedOn')} /></div>
          {f.programme !== 'weight' && <div className="field"><label htmlFor="pl-c">How bad is it now?</label><ScoreSelect id="pl-c" value={f.startScore} onChange={(v) => setF({ ...f, startScore: v })} /></div>}
        </div>
        {err && <div className="callout critical" role="alert">{err}</div>}
      </div>
    </Modal>
  );
}

export function ScoreSelect({ id, value, onChange }) {
  const words = { 0: 'clear', 3: 'mild', 5: 'moderate', 8: 'bad', 10: 'severe' };
  return <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">Not scored</option>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}{words[i] ? ` · ${words[i]}` : ''}</option>)}</select>;
}

function CloseModal({ plan, onClose }) {
  const { run, toast } = useStore();
  const [status, setStatus] = useState('completed');
  const [summary, setSummary] = useState('');
  const save = async () => {
    const r = await run('plan.status', { id: plan.id, status, summary });
    if (r.abort) return toast(r.error, 'error');
    toast(status === 'completed' ? 'Plan finished' : 'Plan stopped');
    onClose();
  };
  return (
    <Modal size="sm" title="Close this plan" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!summary.trim()} onClick={save}>Close plan</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="cp-s">How did it end?</label><select id="cp-s" className="select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="completed">Finished</option><option value="stopped">Stopped early</option></select></div>
        <div className="field"><label htmlFor="cp-r">{status === 'completed' ? 'Result' : 'Why it stopped'}</label><textarea id="cp-r" className="textarea" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={status === 'completed' ? 'e.g. Skin clear. Moved to monthly maintenance.' : 'e.g. Client is pregnant, resume after delivery'} /></div>
      </div>
    </Modal>
  );
}

/* ---------------- Photos ---------------- */
/** Shrink on the device before sending. Redrawing also strips the location stored in phone photos. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const [side, quality] of [[1280, 0.82], [1024, 0.75], [800, 0.65]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', quality).split(',')[1];
      if (data.length < 850000) return data;
    }
    return null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const send = async (path, body) => {
  try {
    const r = await fetch(`/api/${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
    const d = await r.json();
    return r.ok ? d : { error: d.error || 'That didn’t work.' };
  } catch { return { error: 'Photos need a connection. Keep the photo on the phone and add it when you’re back online.' }; }
};

function PhotoModal({ clientId, planId, onClose }) {
  const { now, toast, syncNow } = useStore();
  const [f, setF] = useState({ view: 'front', date: now.today, agreed: false });
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const choose = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(''); setBusy(true);
    const data = await shrink(file);
    setBusy(false);
    if (data) setImage(data); else { setImage(''); setErr('That file can’t be opened here. Use a JPEG or PNG photo.'); }
  };
  const save = async () => {
    setBusy(true);
    const r = await send('photos', { ...f, clientId, planId, image });
    setBusy(false);
    if (r.error) return setErr(r.error);
    toast('Photo added');
    syncNow();
    onClose();
  };
  return (
    <Modal size="sm" title="Add a progress photo" sub="Seen only by the people who treat this client and managers." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!image || !f.agreed || busy} onClick={save}>{busy ? 'Please wait…' : 'Save photo'}</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="ph-f">Photo</label><input id="ph-f" className="input" type="file" accept="image/*" onChange={choose} /></div>
        {image && <img className="pg-preview" src={`data:image/jpeg;base64,${image}`} alt="Preview" />}
        <div className="form-grid">
          <div className="field"><label htmlFor="ph-v">View</label><select id="ph-v" className="select" value={f.view} onChange={(e) => setF({ ...f, view: e.target.value })}>{Object.entries(PHOTO_VIEWS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field"><label htmlFor="ph-d">Taken on</label><input id="ph-d" className="input" type="date" max={now.today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        </div>
        <label className="check small"><input type="checkbox" checked={f.agreed} onChange={(e) => setF({ ...f, agreed: e.target.checked })} />The client agreed to this photo being kept in their file</label>
        {err && <div className="callout critical" role="alert">{err}</div>}
      </div>
    </Modal>
  );
}

function Photo({ photo, label, onOpen }) {
  const [bad, setBad] = useState(false);
  return (
    <button type="button" className="pg-photo" onClick={() => onOpen(photo)}>
      {bad ? <span className="pg-nophoto"><ImageOff size={20} />Needs a connection</span> : <img src={`/api/photos/${photo.id}`} alt={`${PHOTO_VIEWS[photo.view]}, ${day(photo.date)}`} loading="lazy" onError={() => setBad(true)} />}
      <small><b>{label ?? PHOTO_VIEWS[photo.view]}</b> · {day(photo.date)}</small>
    </button>
  );
}

function PhotoViewer({ photo, onClose }) {
  const { user, role, toast, syncNow } = useStore();
  const [sure, setSure] = useState(false);
  const mine = photo.by === user.id || ['owner', 'manager'].includes(role);
  const remove = async () => {
    const r = await send(`photos/${photo.id}/remove`, {});
    if (r.error) return toast(r.error, 'error');
    toast('Photo deleted'); syncNow(); onClose();
  };
  return (
    <Modal title={`${PHOTO_VIEWS[photo.view]} · ${fmtDate(photo.date, { day: 'numeric', month: 'long', year: 'numeric' })}`} onClose={onClose}
      footer={mine && (sure ? <><span className="small strong" style={{ marginRight: 'auto' }}>Delete it for good?</span><button className="btn" onClick={() => setSure(false)}>Keep</button><button className="btn danger" onClick={remove}>Yes, delete</button></> : <button className="btn ghost" onClick={() => setSure(true)}><Trash2 size={14} />Delete photo</button>)}>
      <img className="pg-full" src={`/api/photos/${photo.id}`} alt={PHOTO_VIEWS[photo.view]} />
    </Modal>
  );
}

/** First and latest photo of the same view, side by side, then all of them. */
function Photos({ photos }) {
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  if (!photos.length) return null;
  const sorted = [...photos].sort((a, b) => (a.date === b.date ? a.ts - b.ts : a.date < b.date ? -1 : 1));
  const pair = Object.keys(PHOTO_VIEWS).map((v) => sorted.filter((x) => x.view === v)).filter((x) => x.length > 1).sort((a, b) => b.length - a.length)[0];
  const rest = pair ? sorted.filter((x) => x !== pair[0] && x !== pair[pair.length - 1]) : sorted;
  return (
    <>
      {pair && <div className="pg-pair"><Photo photo={pair[0]} label="Before" onOpen={setOpen} /><Photo photo={pair[pair.length - 1]} label="Latest" onOpen={setOpen} /></div>}
      {rest.length > 0 && (pair && !all ? <button className="btn xs" onClick={() => setAll(true)}>Show {rest.length} more photo{rest.length > 1 ? 's' : ''}</button>
        : <div className="pg-photos">{rest.map((x) => <Photo key={x.id} photo={x} onOpen={setOpen} />)}</div>)}
      {open && <PhotoViewer photo={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PlanCard({ plan, keep, onSession }) {
  const { state, run, toast, now } = useStore();
  const L = useLookups();
  const [edit, setEdit] = useState(false);
  const [close, setClose] = useState(false);
  const [shoot, setShoot] = useState(false);
  const p = planProgress(state, plan, now.today);
  const [label, tone] = planLabel(p);
  const active = plan.status === 'active';
  const change = changeText(p);
  const photos = (state.photos || []).filter((x) => x.planId === plan.id);
  const reopen = async () => { const r = await run('plan.status', { id: plan.id, status: 'active' }); if (r.abort) toast(r.error, 'error'); };
  return (
    <article className="pg-plan">
      <div className="row between" style={{ gap: 8, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}><b>{L.service[plan.serviceId]?.name ?? 'Treatment'}</b><div className="small ink-2">{plan.goal}</div></div>
        <span className={`cx-tag ${tone === 'critical' ? 'bad' : tone}`}>{label}</span>
      </div>
      <div className="row between small" style={{ gap: 10 }}><SessionDots p={p} /><span className="muted nowrap">{p.done} of {p.total} sessions</span></div>
      <div className="small">
        {change && <b style={{ color: p.change > 0 ? 'var(--good)' : p.change < 0 ? 'var(--critical)' : undefined }}>{change}</b>}
        {change && ' · '}{active ? (p.booked ? `Next session booked for ${day(p.booked.date)}` : p.nextDue ? `Next session due ${day(p.nextDue)}` : 'All sessions done. Review it with the client and close the plan.') : `${plan.status === 'completed' ? 'Finished' : 'Stopped'} ${day(plan.closedOn)} · ${plan.summary}`}
      </div>
      <ProgressChart p={p} />
      <Photos photos={photos} />
      {keep && <div className="row wrap" style={{ gap: 6 }}>
        {active ? <>
          <button className="btn xs primary" onClick={() => onSession(plan)}><Plus size={12} />Record session {p.done + 1}</button>
          <button className="btn xs" onClick={() => setShoot(true)}><Camera size={12} />Add photo</button>
          <button className="btn xs" onClick={() => setEdit(true)}><Pencil size={12} />Edit</button>
          <button className="btn xs" onClick={() => setClose(true)}><Flag size={12} />Close plan</button>
        </> : <button className="btn xs" onClick={reopen}><RotateCcw size={12} />Reopen</button>}
      </div>}
      {edit && <PlanModal plan={plan} onClose={() => setEdit(false)} />}
      {close && <CloseModal plan={plan} onClose={() => setClose(false)} />}
      {shoot && <PhotoModal clientId={plan.clientId} planId={plan.id} onClose={() => setShoot(false)} />}
    </article>
  );
}

/** Plans for one client, running ones first. */
export function ClientProgress({ clientId, keep, onSession }) {
  const { state } = useStore();
  const [add, setAdd] = useState(false);
  const plans = (state.treatmentPlans || []).filter((x) => x.clientId === clientId).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || b.ts - a.ts);
  return (
    <div>
      <div className="row between"><div className="section-title">Treatment plans & progress</div>{keep && <button className="btn xs" onClick={() => setAdd(true)}><Plus size={12} />Start a plan</button>}</div>
      {plans.length ? <div className="stack" style={{ gap: 10 }}>{plans.map((x) => <PlanCard key={x.id} plan={x} keep={keep} onSession={onSession} />)}</div>
        : <p className="small muted" style={{ margin: 0 }}>No treatment plan yet. Start one to follow the sessions, the improvement and the photos.</p>}
      {add && <PlanModal clientId={clientId} onClose={() => setAdd(false)} />}
    </div>
  );
}
