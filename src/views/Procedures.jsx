'use client';
import { useState } from 'react';
import { AlertTriangle, BookOpenCheck, Check, ClipboardList, Clock, FileText, Pencil, Plus, ShieldCheck, X } from 'lucide-react';
import { useSearchParams } from '../lib/router';
import { useStore, useLookups } from '../store/store';
import { Avatar, Drawer, Locked, Modal } from '../components/ui';
import { KpiCard } from '../components/dash';
import { Pills, SearchBox } from '../components/commerce';
import { fmtDate, naira } from '../lib/format';
import { access, can } from '../lib/permissions';
import { PROC_CATEGORIES, unreadProtocols, validCert } from '../lib/sales';

export default function Procedures() {
  const { state, role, user, now } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [edit, setEdit] = useState(null);
  if (!can(role, 'procedures')) return <Locked what="the procedure library" />;
  const full = access(role, 'procedures') === 'full';
  const procs = state.procedures || [];
  const unread = unreadProtocols(state, user);
  const open = params.get('p');
  const setOpen = (id) => setParams(id ? { p: id } : {});
  const needle = q.trim().toLowerCase();
  const list = procs.filter((p) => (show === 'all' || (show === 'unread' ? unread.includes(p) : p.status === show))
    && (!needle || `${p.name} ${p.code} ${p.category} ${(p.indications || []).join(' ')}`.toLowerCase().includes(needle)));
  const cats = PROC_CATEGORIES.filter((c) => list.some((p) => p.category === c));
  const certExpiring = state.staff.flatMap((s) => (s.certifications || []).filter((c) => c.expires && c.expires >= now.today && c.expires <= fmtIso(now.today, 60)).map((c) => ({ s, c })));

  return (
    <div className="cx">
      <header className="cx-head">
        <div><h1 className="cx-title">Procedure library</h1><p className="cx-lede">One approved protocol for every treatment, used by every branch. Who may perform it, how, and what the client must be told.</p></div>
      </header>
      <section className="dx-kpis tk-kpis" style={{ '--n': 4 }}>
        <KpiCard label="Approved protocols" value={procs.filter((p) => p.status === 'active').length} sub={`of ${procs.length} treatments`} icon={ShieldCheck} onClick={() => setShow('active')} />
        <KpiCard label="Drafts to finish" value={procs.filter((p) => p.status === 'draft').length} sub="need the clinical team’s sign-off" icon={Pencil} onClick={() => setShow('draft')} />
        <KpiCard label={full ? 'Certifications expiring' : 'For you to read'} value={full ? certExpiring.length : unread.length} sub={full ? 'in the next 60 days' : unread.length ? 'new or updated protocols' : 'you’re up to date'} icon={BookOpenCheck} onClick={full ? undefined : () => setShow('unread')} />
        <KpiCard label="Need a patch test" value={procs.filter((p) => p.patchTest?.required).length} sub="before the first session" icon={AlertTriangle} />
      </section>
      {unread.length > 0 && <div className="callout info"><BookOpenCheck size={16} /><div><b>{unread.length} protocol{unread.length > 1 ? 's' : ''} for you to read and confirm.</b> {unread.slice(0, 3).map((p) => p.name).join(', ')}{unread.length > 3 ? '…' : ''} {show !== 'unread' && <button className="btn xs" style={{ marginLeft: 8 }} onClick={() => setShow('unread')}>Show</button>}</div></div>}
      <div className="cx-toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search treatments, codes, concerns" />
        <Pills label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'active', label: 'Approved' }, { value: 'draft', label: 'Drafts' }, ...(unread.length ? [{ value: 'unread', label: 'To read', count: unread.length }] : [])]} />
      </div>
      {cats.map((c) => (
        <section key={c}>
          <p className="cx-section-label" style={{ margin: '4px 4px 10px' }}>{c}</p>
          <div className="pr-grid">
            {list.filter((p) => p.category === c).map((p) => {
              const sv = state.services.find((x) => x.id === p.serviceId);
              const certified = p.certification ? state.staff.filter((s) => (s.certifications || []).some((x) => x.name === p.certification && validCert(x, now.today))).length : null;
              return (
                <article key={p.id} className="dx-card pr-card" role="button" tabIndex={0} onClick={() => setOpen(p.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(p.id)}>
                  <div className="row between" style={{ gap: 8 }}><span className="cx-tag">{p.code || 'No code'} · v{p.version}</span><span className={`cx-tag ${p.status === 'active' ? 'good' : 'warn'}`}>{p.status === 'active' ? 'Approved' : 'Draft'}</span></div>
                  <h3>{p.name}</h3>
                  <p className="small muted" style={{ margin: 0, lineHeight: 1.5 }}>{p.desc ? `${p.desc.slice(0, 110)}${p.desc.length > 110 ? '…' : ''}` : 'Protocol not written yet.'}</p>
                  <div className="tk-meta" style={{ marginTop: 'auto' }}>
                    <span><Clock size={12} />{(p.steps || []).reduce((t, x) => t + x.mins, 0) || sv?.duration} min</span>
                    {p.sessions > 1 && <span>{p.sessions} sessions · every {p.intervalDays} days</span>}
                    {p.certification && <span className={certified ? '' : 'tk-pri bad'}><ShieldCheck size={12} />{certified} certified</span>}
                    {p.patchTest?.required && <span className="tk-pri warn">Patch test</span>}
                    {unread.includes(p) && <span className="tk-pri info">To read</span>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {!list.length && <div className="dx-card cx-empty"><FileText size={30} strokeWidth={1.5} /><b>No procedures match</b></div>}
      {open && <ProcDrawer id={open} onClose={() => setOpen(null)} onEdit={full ? (p) => setEdit(p) : null} />}
      {edit && <ProcForm p={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

const fmtIso = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

function ProcDrawer({ id, onClose, onEdit }) {
  const { state, run, toast, user, now } = useStore();
  const L = useLookups();
  const p = (state.procedures || []).find((x) => x.id === id);
  if (!p) return null;
  const sv = state.services.find((x) => x.id === p.serviceId);
  const acked = (p.acks || []).some((a) => a.staffId === user.id && a.version === p.version);
  const needsAck = unreadProtocols(state, user).includes(p);
  const certified = p.certification ? state.staff.filter((s) => (s.certifications || []).some((x) => x.name === p.certification)) : [];
  const ack = async () => { const r = await run('procedure.ack', { id: p.id }); if (r.abort) return toast(r.error, 'error'); toast(`You confirmed ${p.name} v${p.version}`); };
  const List = ({ title, items, icon: I = Check }) => items?.length ? <div><p className="cx-section-label">{title}</p><ul className="pr-list mt-8">{items.map((x) => <li key={x}><I size={13} />{x}</li>)}</ul></div> : null;
  return (
    <Drawer title={p.name} onClose={onClose}
      head={<div><div className="row wrap" style={{ gap: 6, marginBottom: 8 }}><span className="cx-tag">{p.code || 'No code'}</span><span className={`cx-tag ${p.status === 'active' ? 'good' : 'warn'}`}>{p.status === 'active' ? `Approved · v${p.version}` : `Draft · v${p.version}`}</span><span className="cx-tag">{p.category}</span></div><div className="modal-title">{p.name}</div></div>}
      footer={<>{onEdit && <button className="btn" onClick={() => onEdit(p)}><Pencil size={14} />{p.status === 'draft' ? 'Write the protocol' : 'New version'}</button>}<span style={{ marginLeft: 'auto' }} />{p.status === 'active' && (acked ? <span className="cx-tag good"><Check size={12} />You confirmed v{p.version}</span> : <button className="btn primary" onClick={ack}><BookOpenCheck size={15} />I’ve read this version</button>)}</>}>
      <div className="stack" style={{ gap: 18 }}>
        {needsAck && <div className="callout info small"><BookOpenCheck size={16} />{p.version > 1 ? `Updated: ${p.changeNote}. ` : ''}Read it and confirm before you next perform it.</div>}
        <div className="cx-stats">
          <div className="cx-stat"><span>Price</span><b className="cx-num">{sv ? naira(sv.price) : '—'}</b><small>{sv?.duration} min booked</small></div>
          <div className="cx-stat"><span>Course</span><b>{p.sessions > 1 ? `${p.sessions} sessions` : 'Single'}</b><small>{p.intervalDays ? `every ${p.intervalDays} days` : '—'}</small></div>
          <div className="cx-stat"><span>Who may perform</span><b>{p.certification ? `${certified.length} certified` : 'Trained staff'}</b><small>{p.certification || 'no certificate needed'}</small></div>
        </div>
        {p.desc && <p className="small" style={{ margin: 0, lineHeight: 1.6 }}>{p.desc}</p>}
        <List title="Treats" items={p.indications} />
        {p.contraindications?.length > 0 && <div className="callout critical small"><AlertTriangle size={16} /><div><b>Do not treat (or check with the Clinical Lead) if:</b><ul className="pr-list">{p.contraindications.map((x) => <li key={x}>{x}</li>)}</ul></div></div>}
        {(p.fitzpatrick || p.patchTest?.required || p.equipment) && <div className="row wrap" style={{ gap: 6 }}>{p.fitzpatrick && <span className="cx-tag">Fitzpatrick {p.fitzpatrick}</span>}{p.patchTest?.required && <span className="cx-tag warn">Patch test {p.patchTest.waitHours}h before</span>}{p.equipment && <span className="cx-tag">{p.equipment}</span>}{p.photos && <span className="cx-tag">Before/after photos</span>}</div>}
        <List title="Client preparation" items={p.prep} />
        <List title="Pre-treatment checklist" items={p.checklist} icon={ClipboardList} />
        <div><p className="cx-section-label">Protocol</p><ol className="pr-steps mt-8">{(p.steps || []).map((s, i) => <li key={i}><span>{s.text}</span><small>{s.mins} min</small></li>)}</ol></div>
        {(p.products || []).length > 0 && <List title="Products used (deducted from stock)" items={p.products.map((x) => `${L.product[x.productId]?.name ?? x.productId} × ${x.qty}`)} />}
        {p.aftercare && <div><p className="cx-section-label">Aftercare (sent to the client)</p><p className="small mt-8" style={{ lineHeight: 1.6 }}>{p.aftercare}</p>{p.downtime && <p className="xs muted">Normal afterwards: {p.downtime}</p>}</div>}
        {p.warning && <div className="callout warn small"><AlertTriangle size={16} />Client must call us if: {p.warning}</div>}
        {p.certification && <div><p className="cx-section-label">Certified staff</p><div className="cx-rows mt-8">{certified.map((s) => { const c = s.certifications.find((x) => x.name === p.certification); const ok = validCert(c, now.today); return <div key={s.id} className="cx-row"><Avatar name={s.name} size="sm" /><div className="grow"><b>{s.name}</b><small>{c.expires ? `${ok ? 'valid until' : 'expired'} ${fmtDate(c.expires, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no expiry'}</small></div><span className={`cx-tag ${ok ? 'good' : 'bad'}`}>{ok ? 'Can perform' : 'Expired'}</span></div>; })}{!certified.length && <small className="muted">Nobody is certified yet, so nobody should be booked for it.</small>}</div></div>}
        <div><p className="cx-section-label">Versions</p><div className="cx-rows mt-8">
          <div className="cx-row"><div className="grow"><b>v{p.version} · {p.changeNote || (p.status === 'active' ? 'Approved' : 'Draft')}</b><small>{p.approvedBy ? `Approved by ${L.staff[p.approvedBy]?.name}` : 'Not approved'} · from {fmtDate(p.effectiveFrom, { day: 'numeric', month: 'short', year: 'numeric' })} · {(p.acks || []).filter((a) => a.version === p.version).length} staff confirmed</small></div></div>
          {[...(p.history || [])].reverse().map((h) => <div key={h.version} className="cx-row"><div className="grow"><b>v{h.version} · {h.note}</b><small>{h.approvedBy ? `Approved by ${L.staff[h.approvedBy]?.name}` : 'Draft'} · {h.effectiveFrom}</small></div></div>)}
        </div></div>
      </div>
    </Drawer>
  );
}

function ProcForm({ p, onClose }) {
  const { run, toast } = useStore();
  const j = (a) => (a || []).join('\n');
  const [f, setF] = useState({ code: p.code, category: p.category, desc: p.desc, indications: j(p.indications), contraindications: j(p.contraindications), fitzpatrick: p.fitzpatrick, certification: p.certification || '', equipment: p.equipment || '', prep: j(p.prep), checklist: j(p.checklist), steps: (p.steps || []).map((s) => ({ ...s })), aftercare: p.aftercare, warning: p.warning, downtime: p.downtime, patchRequired: !!p.patchTest?.required, patchWait: p.patchTest?.waitHours || 48, photos: !!p.photos, sessions: p.sessions, intervalDays: p.intervalDays, status: 'active', note: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const step = (i, k) => (e) => setF({ ...f, steps: f.steps.map((s, j2) => (j2 === i ? { ...s, [k]: e.target.value } : s)) });
  const save = async () => { const r = await run('procedure.save', { id: p.id, fields: f }); if (r.abort) return setErr(r.error); toast(f.status === 'active' ? `${p.name} v${r.version} approved. Certified staff will be asked to read it.` : 'Draft saved'); onClose(); };
  const T = ({ k, label, hint }) => <div className="field full"><label htmlFor={`pf-${k}`}>{label}</label><textarea id={`pf-${k}`} className="textarea" value={f[k]} onChange={set(k)} placeholder={hint} /></div>;
  return (
    <Modal size="lg" title={`${p.name} · version ${p.version + 1}`} sub="Protocol content must come from ESB Brand’s qualified clinical team. Each save is a new version; the old one is kept." onClose={onClose}
      footer={<><select className="select sm" style={{ width: 'auto', marginRight: 'auto' }} value={f.status} onChange={set('status')} aria-label="Status"><option value="active">Approve and publish</option><option value="draft">Save as draft</option></select><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{f.status === 'active' ? 'Approve version' : 'Save draft'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="pf-code">Code</label><input id="pf-code" className="input" value={f.code} onChange={set('code')} placeholder="e.g. CP-01" /></div>
        <div className="field"><label htmlFor="pf-cat">Category</label><select id="pf-cat" className="select" value={f.category} onChange={set('category')}>{PROC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        {T({ k: 'desc', label: 'Description', hint: 'What it is, in plain words' })}
        {T({ k: 'indications', label: 'Treats (one per line)' })}
        {T({ k: 'contraindications', label: 'Contraindications (one per line)', hint: 'Linked to the medical questionnaire for alerts' })}
        <div className="field"><label htmlFor="pf-fz">Suitable Fitzpatrick types</label><input id="pf-fz" className="input" value={f.fitzpatrick} onChange={set('fitzpatrick')} placeholder="e.g. I–IV" /></div>
        <div className="field"><label htmlFor="pf-cert">Certificate required</label><input id="pf-cert" className="input" value={f.certification} onChange={set('certification')} placeholder="Leave blank if none" /></div>
        <div className="field"><label htmlFor="pf-eq">Equipment</label><input id="pf-eq" className="input" value={f.equipment} onChange={set('equipment')} /></div>
        <div className="field"><label className="row" style={{ gap: 8 }}><input type="checkbox" checked={f.patchRequired} onChange={set('patchRequired')} />Patch test needed</label>{f.patchRequired && <input className="input sm num mt-8" type="number" value={f.patchWait} onChange={set('patchWait')} aria-label="Hours to wait" />}</div>
        {T({ k: 'prep', label: 'Client preparation (one per line)' })}
        {T({ k: 'checklist', label: 'Pre-treatment checklist (one per line)' })}
        <div className="field full"><label>Steps</label>
          <div className="stack" style={{ gap: 6 }}>{f.steps.map((s, i) => <div key={i} className="row" style={{ gap: 6 }}><span className="muted small" style={{ width: 18 }}>{i + 1}</span><input className="input sm" style={{ flex: 1 }} value={s.text} onChange={step(i, 'text')} aria-label={`Step ${i + 1}`} /><input className="input sm num" style={{ width: 70 }} type="number" min="0" value={s.mins} onChange={step(i, 'mins')} aria-label="Minutes" /><span className="small muted">min</span><button type="button" className="btn ghost icon xs" onClick={() => setF({ ...f, steps: f.steps.filter((_, j2) => j2 !== i) })} aria-label="Remove step"><X size={13} /></button></div>)}
            <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setF({ ...f, steps: [...f.steps, { text: '', mins: 5 }] })}><Plus size={13} />Add step</button></div>
        </div>
        {T({ k: 'aftercare', label: 'Aftercare (sent to the client)' })}
        <div className="field"><label htmlFor="pf-w">Warning signs</label><input id="pf-w" className="input" value={f.warning} onChange={set('warning')} /></div>
        <div className="field"><label htmlFor="pf-d">Normal downtime</label><input id="pf-d" className="input" value={f.downtime} onChange={set('downtime')} /></div>
        <div className="field"><label htmlFor="pf-s">Sessions in a course</label><input id="pf-s" className="input num" type="number" min="1" value={f.sessions} onChange={set('sessions')} /></div>
        <div className="field"><label htmlFor="pf-i">Days between sessions</label><input id="pf-i" className="input num" type="number" min="0" value={f.intervalDays} onChange={set('intervalDays')} /></div>
        <div className="field"><label className="row" style={{ gap: 8 }}><input type="checkbox" checked={f.photos} onChange={set('photos')} />Before/after photos required</label></div>
        <div className="field full"><label htmlFor="pf-n">What changed in this version</label><input id="pf-n" className="input" value={f.note} onChange={set('note')} placeholder="Staff see this when they confirm the new version" /></div>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
