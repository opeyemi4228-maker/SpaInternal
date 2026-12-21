'use client';
import { useState } from 'react';
import { CalendarPlus, Check, CheckCircle2, ClipboardList, FolderOpen, Mail, PartyPopper, Phone, Plus, Save, Smile, Stethoscope, Trash2, UserPlus, Wrench, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Locked, Modal } from '../components/ui';
import { ClientPicker, NewBookingModal } from '../components/booking';
import { Ring } from '../components/dash';
import { fmtDate, naira } from '../lib/format';
import { access, can } from '../lib/permissions';

const STAGES = [['applied', 'Applied'], ['interview', 'Interview'], ['offer', 'Offer made'], ['hired', 'Hired']];
const NEXT = { applied: 'interview', interview: 'offer', offer: 'hired' };

export default function Dental() {
  const { state, role, user, run, toast } = useStore();
  const [task, setTask] = useState('');
  const [cand, setCand] = useState(null);
  const [opening, setOpening] = useState(false);
  const manage = can(role, 'dental');
  const records = can(role, 'dentalRecords') && (role !== 'therapist' || (user.skills || []).includes('dental'));
  if (!manage && !records) return <Locked what="the Dental Clinic" />;
  const b = state.branches?.find((x) => x.id === 'br_dental');
  if (!b) return <Locked what="the Dental Clinic" />;
  if (!manage) return <div className="cx"><header className="cx-head"><div><h1 className="cx-title">Dental Clinic</h1><p className="cx-lede">{b.status === 'open' ? `Open since ${fmtDate(b.openedAt)}.` : 'Opening soon. Take patient details and appointment requests now so the clinic starts on the system from day one.'}</p></div></header><Patients b={b} /></div>;
  const editable = access(role, 'dental') === 'full';
  const owner = can(role, 'settings');
  const tasks = b.launch || [];
  const done = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? (done / tasks.length) * 100 : 0;
  const recruits = state.recruits || [];
  const dentist = recruits.find((r) => r.stage === 'hired' && /dentist/i.test(r.role || ''));
  const open = b.status === 'open';

  const toggle = async (t) => { const r = await run('dental.task', { id: t.id, done: !t.done }); if (r.abort) toast(r.error, 'error'); };
  const addTask = async () => { if (!task.trim()) return; const r = await run('dental.task', { label: task }); if (r.abort) return toast(r.error, 'error'); setTask(''); };
  const removeTask = async (t) => { const r = await run('dental.task', { id: t.id, remove: true }); if (r.abort) toast(r.error, 'error'); };
  const move = async (c, stage) => { const r = await run('recruit.stage', { id: c.id, stage }); toast(r.abort ? r.error : stage === 'hired' ? `${c.name} hired 🎉` : `${c.name} moved to ${STAGES.find(([k]) => k === stage)?.[1] ?? stage}`, r.abort ? 'error' : 'ok'); };

  return (
    <div className="cx">
      <header className="cx-head">
        <div>
          <h1 className="cx-title">Dental Clinic</h1>
          <p className="cx-lede">{open ? `Open since ${fmtDate(b.openedAt)}. Dental treatments are live in Services & pricing.` : 'The room is ready and the machines are in place. Next: hire a dentist, then open the doors.'}</p>
        </div>
        {!open && owner && <button className="btn primary" disabled={!dentist} title={dentist ? '' : 'Hire a dentist first'} onClick={() => setOpening(true)}><PartyPopper size={16} />Open the clinic</button>}
      </header>

      {records && <Patients b={b} />}

      <div className="esb-hero">
        <section className="dx-card">
          <div className="dx-card-head">
            <div><div className="dx-title">Launch checklist</div><div className="dx-sub">{done} of {tasks.length} done{dentist ? ` · ${dentist.name} hired as dentist` : ''}</div></div>
            <Ring value={pct} size={56} />
          </div>
          <div>
            {tasks.map((t) => (
              <div key={t.id} className="esb-check">
                <button className={`tick ${t.done ? 'on' : ''}`} disabled={!editable} onClick={() => toggle(t)} aria-label={`${t.done ? 'Mark not done' : 'Mark done'}: ${t.label}`}><Check size={14} strokeWidth={3} /></button>
                <span className={t.done ? 'done-label' : ''}>{t.label}</span>
                <small>{t.done && t.doneAt ? `Done ${fmtDate(t.doneAt, { day: 'numeric', month: 'short' })}` : ''}</small>
                {editable && !t.done && <button className="cx-x" aria-label={`Remove ${t.label}`} onClick={() => removeTask(t)}><Trash2 size={13} /></button>}
              </div>
            ))}
          </div>
          {editable && (
            <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); addTask(); }}>
              <input className="input sm" style={{ flex: 1 }} value={task} onChange={(e) => setTask(e.target.value)} placeholder="Add a task, e.g. Buy a second dental chair" aria-label="New task" />
              <button className="btn sm" disabled={!task.trim()}><Plus size={14} />Add</button>
            </form>
          )}
        </section>

        <section className="dx-card">
          <div className="dx-card-head"><div><div className="dx-title"><Wrench size={16} />Equipment</div><div className="dx-sub">Installed in the dental room</div></div><span className="cx-tag good">{(b.equipment || []).length} items</span></div>
          <div className="cx-rows">
            {(b.equipment || []).map((e) => (
              <div key={e.id} className="cx-row"><span className="cx-glyph sm" style={{ '--c': 'var(--cat-5)' }}><Smile size={15} /></span><div className="grow"><b>{e.name}</b></div><span className="cx-tag good"><CheckCircle2 size={12} />Installed</span></div>
            ))}
          </div>
        </section>
      </div>

      <section className="dx-card">
        <div className="dx-card-head">
          <div><div className="dx-title"><Stethoscope size={16} />Hiring</div><div className="dx-sub">A licensed dentist first, then a dental assistant</div></div>
          {editable && <button className="btn sm primary" onClick={() => setCand({})}><UserPlus size={14} />Add candidate</button>}
        </div>
        <div className="esb-pipeline">
          {STAGES.map(([k, label]) => {
            const list = recruits.filter((r) => r.stage === k);
            return (
              <div key={k} className="cx-col">
                <div className="cx-col-head" style={{ '--c': k === 'hired' ? 'var(--cat-1)' : 'var(--cat-5)' }}><span className="dot" />{label}<span className="n">{list.length}</span></div>
                {list.map((c) => (
                  <div key={c.id} className="esb-cand">
                    <b>{c.name}</b>
                    <small>{c.role}{c.licence ? ` · licence ${c.licence}` : ''}{c.interviewAt ? ` · interview ${fmtDate(c.interviewAt, { day: 'numeric', month: 'short' })}` : ''}</small>
                    {c.note && <small>{c.note}</small>}
                    <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                      {c.phone && <a className="cx-iconbtn" style={{ width: 28, height: 28 }} href={`tel:${c.phone.replace(/\s/g, '')}`} aria-label={`Call ${c.name}`}><Phone size={12} /></a>}
                      {c.email && <a className="cx-iconbtn" style={{ width: 28, height: 28 }} href={`mailto:${c.email}`} aria-label={`Email ${c.name}`}><Mail size={12} /></a>}
                      {editable && <button className="cx-mini" onClick={() => setCand(c)}>Edit</button>}
                      {editable && NEXT[k] && <button className="cx-mini on" onClick={() => move(c, NEXT[k])}>{NEXT[k] === 'hired' ? 'Hire' : 'Move on'}</button>}
                      {editable && k !== 'hired' && <button className="cx-mini" onClick={() => move(c, 'declined')}>Decline</button>}
                    </div>
                  </div>
                ))}
                {!list.length && <div className="cx-col-empty">{k === 'applied' ? 'No candidates yet' : 'Nobody here'}</div>}
              </div>
            );
          })}
        </div>
        {recruits.some((r) => r.stage === 'declined') && <div className="small muted">{recruits.filter((r) => r.stage === 'declined').length} declined: {recruits.filter((r) => r.stage === 'declined').map((r) => r.name).join(', ')}</div>}
      </section>

      <Planned b={b} editable={editable && !open} />

      {cand && <CandidateModal c={cand.id ? cand : null} onClose={() => setCand(null)} />}
      {opening && (
        <Modal size="sm" title="Open the Dental Clinic?" sub="The planned treatments become real services that the front desk can book and charge." onClose={() => setOpening(false)}
          footer={<><button className="btn" onClick={() => setOpening(false)}>Not yet</button><button className="btn primary" onClick={async () => { const r = await run('branch.open', { id: b.id }); if (r.abort) return toast(r.error, 'error'); toast('The Dental Clinic is open 🎉'); setOpening(false); }}><PartyPopper size={15} />Open now</button></>}>
          <div className="stack" style={{ gap: 10 }}>
            <div className="callout info small">{tasks.length - done ? `${tasks.length - done} checklist task${tasks.length - done > 1 ? 's are' : ' is'} still open. You can keep working on them after opening.` : 'Every launch task is done.'}</div>
            <div className="small">Dentist: <b>{dentist?.name}</b> gets a staff account (set their password in Settings → Users & roles) · {(b.planned || []).length} treatments · a "Dental Surgery" room is added. {(state.dentalRequests || []).filter((r) => r.status === 'waiting').length} waiting patients can then be booked.</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Planned({ b, editable }) {
  const { run, toast } = useStore();
  const [rows, setRows] = useState(b.planned || []);
  const [dirty, setDirty] = useState(false);
  const set = (i, k, v) => { setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r))); setDirty(true); };
  const save = async () => {
    const r = await run('dental.plan', { planned: rows });
    if (r.abort) return toast(r.error, 'error');
    toast('Dental treatments and prices saved');
    setDirty(false);
  };
  return (
    <section className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Planned treatments & prices</div><div className="dx-sub">{b.status === 'open' ? 'Now live. Change prices in Services & pricing.' : 'Not bookable yet. They go live when the clinic opens.'}</div></div>
        {editable && <div className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => { setRows([...rows, { id: '', name: '', duration: 30, price: 0 }]); setDirty(true); }}><Plus size={14} />Add</button><button className="btn sm primary" disabled={!dirty} onClick={save}><Save size={14} />Save</button></div>}
      </div>
      <div className="cx-rows">
        {rows.map((r, i) => (
          <div key={r.id || `new${i}`} className="cx-row" style={{ flexWrap: 'wrap' }}>
            <span className="cx-glyph sm" style={{ '--c': 'var(--cat-5)' }}><Smile size={15} /></span>
            {editable ? <>
              <input className="input sm" style={{ flex: '2 1 200px' }} value={r.name} onChange={(e) => set(i, 'name', e.target.value)} placeholder="Treatment name" aria-label="Treatment name" />
              <label className="row xs muted" style={{ gap: 4 }}><input className="cx-mini-input" style={{ width: 60 }} type="number" min="15" step="15" value={r.duration} onChange={(e) => set(i, 'duration', Number(e.target.value))} aria-label="Minutes" />min</label>
              <label className="row xs muted" style={{ gap: 4 }}>₦<input className="cx-mini-input" style={{ width: 100 }} type="number" min="0" step="1000" value={r.price} onChange={(e) => set(i, 'price', Number(e.target.value))} aria-label="Price" /></label>
              <button className="cx-x" aria-label={`Remove ${r.name || 'treatment'}`} onClick={() => { setRows(rows.filter((_, n) => n !== i)); setDirty(true); }}><Trash2 size={13} /></button>
            </> : <>
              <div className="grow"><b>{r.name}</b><small>{r.duration} min</small></div>
              <b className="cx-num">{naira(r.price)}</b>
            </>}
          </div>
        ))}
      </div>
    </section>
  );
}

function CandidateModal({ c, onClose }) {
  const { run, toast } = useStore();
  const [f, setF] = useState({ name: c?.name ?? '', role: c?.role ?? 'Dentist', phone: c?.phone ?? '', email: c?.email ?? '', licence: c?.licence ?? '', interviewAt: c?.interviewAt ?? '', note: c?.note ?? '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const r = await run('recruit.save', { id: c?.id, fields: f });
    if (r.abort) return toast(r.error, 'error');
    toast(c ? `${f.name} updated` : `${f.name} added to hiring`);
    onClose();
  };
  return (
    <Modal title={c ? `Edit ${c.name}` : 'Add a candidate'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim()} onClick={save}>{c ? 'Save' : 'Add candidate'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="rc-n">Full name</label><input id="rc-n" className="input" value={f.name} onChange={set('name')} autoFocus /></div>
        <div className="field"><label htmlFor="rc-r">Role</label><select id="rc-r" className="select" value={f.role} onChange={set('role')}><option>Dentist</option><option>Dental assistant</option><option>Dental nurse</option><option>Receptionist</option></select></div>
        <div className="field"><label htmlFor="rc-p">Phone</label><input id="rc-p" className="input" value={f.phone} onChange={set('phone')} /></div>
        <div className="field"><label htmlFor="rc-e">Email</label><input id="rc-e" className="input" type="email" value={f.email} onChange={set('email')} /></div>
        <div className="field"><label htmlFor="rc-l">Licence number (optional)</label><input id="rc-l" className="input" value={f.licence} onChange={set('licence')} /></div>
        <div className="field"><label htmlFor="rc-i">Interview date (optional)</label><input id="rc-i" className="input" type="date" value={f.interviewAt} onChange={set('interviewAt')} /></div>
        <div className="field full"><label htmlFor="rc-o">Notes</label><textarea id="rc-o" className="textarea" value={f.note} onChange={set('note')} placeholder="Experience, expected salary, availability…" /></div>
      </div>
    </Modal>
  );
}

const TIME = { morning: 'Mornings', afternoon: 'Afternoons', evening: 'Evenings', any: 'Any time' };

/** Patient files and appointment requests, ready before the clinic opens. */
function Patients({ b }) {
  const { state, role, run, toast } = useStore();
  const L = useLookups();
  const [file, setFile] = useState(null);
  const [req, setReq] = useState(false);
  const [book, setBook] = useState(null);
  const open = b.status === 'open';
  const editable = ['full'].includes(access(role, 'dentalRecords'));
  const editFiles = editable || (role === 'therapist');
  const files = state.dentalFiles || [];
  const requests = (state.dentalRequests || []).filter((r) => r.status === 'waiting');
  const planned = (id) => (b.planned || []).find((p) => p.id === id);
  const svcFor = (r) => state.services.find((x) => x.id === `sv_dental_${r.plannedId}`);
  const setStatus = async (r, status, bookingId) => { const x = await run('dentalRequest.status', { id: r.id, status, bookingId }); if (x.abort) toast(x.error, 'error'); else toast(status === 'booked' ? 'Booked · request closed' : 'Request removed'); };
  return (
    <div className="esb-hero">
      <section className="dx-card">
        <div className="dx-card-head">
          <div><div className="dx-title"><ClipboardList size={16} />Appointment requests</div><div className="dx-sub">{open ? 'Book each patient into the calendar.' : 'Patients waiting for opening day. Book them as soon as the clinic opens.'}</div></div>
          {editable && <button className="btn sm primary" onClick={() => setReq(true)}><Plus size={14} />Add request</button>}
        </div>
        <div className="cx-rows">
          {requests.map((r) => (
            <div key={r.id} className="cx-row">
              <div className="grow"><b>{L.client[r.clientId]?.name ?? 'Patient'}</b><small>{planned(r.plannedId)?.name ?? 'Treatment'} · {TIME[r.timeOfDay] ?? 'Any time'}{r.preferredDate ? ` · from ${fmtDate(r.preferredDate, { day: 'numeric', month: 'short' })}` : ''}{r.note ? ` · ${r.note}` : ''}</small></div>
              {L.client[r.clientId]?.phone && <a className="cx-iconbtn" style={{ width: 28, height: 28 }} href={`tel:${L.client[r.clientId].phone.replace(/\s/g, '')}`} aria-label="Call"><Phone size={12} /></a>}
              {editable && open && svcFor(r) && <button className="btn xs primary" onClick={() => setBook(r)}><CalendarPlus size={12} />Book</button>}
              {editable && <button className="cx-x" aria-label="Remove request" onClick={() => setStatus(r, 'cancelled')}><X size={13} /></button>}
            </div>
          ))}
          {!requests.length && <p className="small muted">No patients waiting.</p>}
        </div>
      </section>
      <section className="dx-card">
        <div className="dx-card-head">
          <div><div className="dx-title"><FolderOpen size={16} />Patient files</div><div className="dx-sub">Medical and dental history, kept with the client’s profile.</div></div>
          {editFiles && <button className="btn sm" onClick={() => setFile({})}><Plus size={14} />New file</button>}
        </div>
        <div className="cx-rows">
          {files.map((f) => (
            <div key={f.id} className="cx-row" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setFile(f)} onKeyDown={(e) => e.key === 'Enter' && setFile(f)}>
              <span className="cx-glyph sm" style={{ '--c': 'var(--cat-5)' }}><Smile size={15} /></span>
              <div className="grow"><b>{L.client[f.clientId]?.name ?? 'Patient'}</b><small>{f.concerns || 'No concerns noted'}</small></div>
              <small className="muted">{fmtDate(f.createdAt, { day: 'numeric', month: 'short' })}</small>
            </div>
          ))}
          {!files.length && <p className="small muted">No patient files yet.</p>}
        </div>
      </section>
      {file && <DentalFileModal file={file.id ? file : null} readOnly={!editFiles || !!file.limited} onClose={() => setFile(null)} />}
      {req && <RequestModal b={b} onClose={() => setReq(false)} />}
      {book && <NewBookingModal initial={{ clientId: book.clientId, serviceId: svcFor(book)?.id, date: book.preferredDate ?? undefined }} onClose={() => setBook(null)} onCreated={(bk) => bk && setStatus(book, 'booked', bk.id)} />}
    </div>
  );
}

function DentalFileModal({ file, readOnly, onClose }) {
  const { run, toast } = useStore();
  const L = useLookups();
  const [clientId, setClientId] = useState(file?.clientId ?? '');
  const [f, setF] = useState({ concerns: file?.concerns ?? '', dentalHistory: file?.dentalHistory ?? '', lastDentalVisit: file?.lastDentalVisit ?? '', medicalHistory: file?.medicalHistory ?? '', medications: file?.medications ?? '', notes: file?.notes ?? '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => { const r = await run('dentalFile.save', { clientId, fields: f }); if (r.abort) return toast(r.error, 'error'); toast('Patient file saved'); onClose(); };
  const field = (k, label, rows = 2, ph = '') => <div className="field full"><label htmlFor={`dfm-${k}`}>{label}</label>{readOnly ? <p className="small" style={{ margin: 0 }}>{f[k] || '—'}</p> : <textarea id={`dfm-${k}`} className="textarea" rows={rows} value={f[k]} onChange={set(k)} placeholder={ph} />}</div>;
  return (
    <Modal title={file ? `Dental file · ${L.client[file.clientId]?.name ?? ''}` : 'New patient file'} sub="Medical details are visible only to the dental team and managers." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</button>{!readOnly && <button className="btn primary" disabled={!clientId} onClick={save}><Save size={15} />Save file</button>}</>}>
      <div className="form-grid">
        {!file && <div className="full"><ClientPicker label="Patient" value={clientId} onChange={setClientId} /></div>}
        {field('concerns', 'What they want help with', 2, 'e.g. Sensitive teeth, wants a check-up')}
        {field('dentalHistory', 'Dental history', 2, 'Past treatments, braces, extractions…')}
        <div className="field"><label htmlFor="dfm-l">Last dentist visit</label>{readOnly ? <p className="small" style={{ margin: 0 }}>{f.lastDentalVisit || '—'}</p> : <input id="dfm-l" className="input" value={f.lastDentalVisit} onChange={set('lastDentalVisit')} placeholder="e.g. 2024" />}</div>
        {!file?.limited && <>
          {field('medicalHistory', 'Medical history', 2, 'Heart conditions, diabetes, pregnancy, bleeding problems…')}
          {field('medications', 'Medications and allergies', 2)}
          {field('notes', 'Notes', 2)}
        </>}
      </div>
    </Modal>
  );
}

function RequestModal({ b, onClose }) {
  const { run, toast, now } = useStore();
  const [clientId, setClientId] = useState('');
  const [f, setF] = useState({ plannedId: b.planned?.[0]?.id ?? '', timeOfDay: 'any', preferredDate: '', note: '' });
  const save = async () => { const r = await run('dentalRequest.save', { clientId, ...f }); if (r.abort) return toast(r.error, 'error'); toast('Request added'); onClose(); };
  return (
    <Modal title="Appointment request" sub={b.status === 'open' ? '' : 'The patient is booked as soon as the clinic opens.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!clientId || !f.plannedId} onClick={save}>Add request</button></>}>
      <div className="form-grid">
        <div className="full"><ClientPicker label="Patient" value={clientId} onChange={setClientId} /></div>
        <div className="field"><label htmlFor="rq-t">Treatment</label><select id="rq-t" className="select" value={f.plannedId} onChange={(e) => setF({ ...f, plannedId: e.target.value })}>{(b.planned || []).map((p) => <option key={p.id} value={p.id}>{p.name} · {naira(p.price)}</option>)}</select></div>
        <div className="field"><label htmlFor="rq-w">Best time</label><select id="rq-w" className="select" value={f.timeOfDay} onChange={(e) => setF({ ...f, timeOfDay: e.target.value })}>{Object.entries(TIME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="field"><label htmlFor="rq-d">Earliest date (optional)</label><input id="rq-d" className="input" type="date" min={now.today} value={f.preferredDate} onChange={(e) => setF({ ...f, preferredDate: e.target.value })} /></div>
        <div className="field full"><label htmlFor="rq-n">Note</label><input id="rq-n" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      </div>
    </Modal>
  );
}
