'use client';
/* Clinical records: consent forms and treatment progress notes (Derma, Dental). */
import { useState } from 'react';
import { Check, ClipboardSignature, FileText, Pencil, Plus, Scale } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Modal } from './ui';
import { ClientPicker } from './booking';
import { addDays, fmtDate } from '../lib/format';
import { access, can } from '../lib/permissions';
import { ClientProgress, ScoreSelect } from './progress';
import { CONSENT_FORMS, PROGRAMMES, missingNotes, programmeFor } from '../lib/crm';

/** Mirrors the server rule: managers, or clinical staff for clients booked with them. */
export function canKeepRecords(state, user, role, clientId) {
  if (role === 'owner' || role === 'manager') return true;
  if (role !== 'therapist' || !(user.skills || []).some((k) => ['iv', 'derma', 'dental', 'facial'].includes(k))) return false;
  return !clientId || state.bookings.some((b) => b.clientId === clientId && b.staffId === user.id);
}
export const canRecordConsent = (state, user, role, clientId) => role === 'frontdesk' || canKeepRecords(state, user, role, clientId);

export function consentState(c, today) {
  if (c.revokedAt) return { label: 'Withdrawn', tone: '' };
  if (c.expiresAt && c.expiresAt < today) return { label: 'Expired', tone: 'critical' };
  if (c.expiresAt && c.expiresAt <= addDays(today, 30)) return { label: `Expires ${fmtDate(c.expiresAt, { day: 'numeric', month: 'short' })}`, tone: 'warn' };
  return { label: `Valid to ${fmtDate(c.expiresAt, { day: 'numeric', month: 'short', year: 'numeric' })}`, tone: 'good' };
}

export function ConsentModal({ clientId: fixed, form: initialForm = 'iv', onClose }) {
  const { run, toast, now } = useStore();
  const [clientId, setClientId] = useState(fixed ?? '');
  const [f, setF] = useState({ form: initialForm, signedAt: now.today, method: 'paper', notes: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run('consent.record', { clientId, ...f });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(`${CONSENT_FORMS[f.form]} recorded`);
    onClose();
  };
  return (
    <Modal size="sm" title="Record a signed consent form" sub="Keep the signed paper copy in the client's file. Consent is valid for one year." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !clientId} onClick={save}><ClipboardSignature size={15} />Record consent</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        {!fixed && <ClientPicker label="Client" value={clientId} onChange={setClientId} />}
        <div className="field"><label htmlFor="cs-f">Form</label><select id="cs-f" className="select" value={f.form} onChange={(e) => setF({ ...f, form: e.target.value })}>{Object.entries(CONSENT_FORMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="form-grid">
          <div className="field"><label htmlFor="cs-d">Signed on</label><input id="cs-d" className="input" type="date" max={now.today} min={addDays(now.today, -365)} value={f.signedAt} onChange={(e) => setF({ ...f, signedAt: e.target.value })} /></div>
          <div className="field"><label htmlFor="cs-m">How</label><select id="cs-m" className="select" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="paper">Paper form</option><option value="tablet">Tablet</option></select></div>
        </div>
        <div className="field"><label htmlFor="cs-n">Notes (optional)</label><input id="cs-n" className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Risks explained by the nurse" /></div>
      </div>
    </Modal>
  );
}

export function TreatmentModal({ record, clientId: fixed, programme = 'skin', booking, plan, onClose }) {
  const { state, run, toast, now } = useStore();
  const [clientId, setClientId] = useState(record?.clientId ?? fixed ?? '');
  // A treatment that belongs to a running plan counts as its next session.
  const planOf = (client, serviceId) => (state.treatmentPlans || []).find((x) => x.status === 'active' && x.clientId === client && x.serviceId === serviceId)?.id ?? '';
  const [f, setF] = useState({
    planId: record ? record.planId ?? '' : plan?.id ?? planOf(fixed, booking?.serviceId), score: record?.score ?? '',
    programme: record?.programme ?? plan?.programme ?? (booking ? programmeFor(state.services.find((s) => s.id === booking.serviceId)) : programme),
    date: record?.date ?? booking?.date ?? now.today, serviceId: record?.serviceId ?? booking?.serviceId ?? plan?.serviceId ?? '', bookingId: record?.bookingId ?? booking?.id ?? null,
    area: record?.area ?? '', used: record?.used ?? '', reaction: record?.reaction ?? '', aftercare: record?.aftercare ?? false,
    checks: (record?.checklist || []).filter((x) => x.done).map((x) => x.text), exception: record?.exception ?? '', note: record?.note ?? '',
    weightKg: record?.weightKg ?? '', waistCm: record?.waistCm ?? '', followUpOn: record?.followUpOn ?? '',
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const services = state.services.filter((s) => (f.programme === 'dental' ? s.category === 'Dental' : s.id === f.serviceId || s.skill === 'facial' || ['br_derma', 'br_kitchen'].includes(s.branchId)));
  const plans = (state.treatmentPlans || []).filter((x) => x.clientId === clientId && (x.status === 'active' || x.id === record?.planId));
  const older = record && !record.procedureId && record.serviceId === f.serviceId;
  const proc = f.serviceId && !older ? (state.procedures || []).find((p) => p.serviceId === f.serviceId && p.status === 'active') : null;
  const kept = record?.procedureId && record.procedureId === proc?.id;
  const checklist = proc ? (kept ? record.checklist.map((x) => x.text) : proc.checklist || []) : [];
  const missed = checklist.filter((x) => !f.checks.includes(x)).length;
  const client = state.clients.find((c) => c.id === clientId);
  const health = [...(client?.conditions || []), ...(client?.allergies || []).map((x) => `allergic to ${x}`), client?.skinProfile?.medications && `takes ${client.skinProfile.medications}`].filter(Boolean);
  const save = async () => {
    const r = await run('treatment.save', { id: record?.id, fields: { ...f, clientId } });
    if (r.abort) return setErr(r.error);
    toast(record ? 'Note updated' : 'Progress note saved');
    onClose();
  };
  return (
    <Modal title={record ? 'Edit progress note' : 'Add a progress note'} sub="Visible only to the clinical team and managers." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!clientId || !f.note.trim() || (missed > 0 && !f.exception.trim())} onClick={save}><Check size={15} />Save note</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        {!record && !fixed && <ClientPicker label="Client" value={clientId} onChange={(id) => { setClientId(id); setF({ ...f, planId: planOf(id, f.serviceId) }); }} />}
        <div className="form-grid">
          <div className="field"><label htmlFor="tr-p">Programme</label><select id="tr-p" className="select" value={f.programme} onChange={set('programme')}>{Object.entries(PROGRAMMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field"><label htmlFor="tr-d">Date</label><input id="tr-d" className="input" type="date" max={now.today} value={f.date} onChange={set('date')} /></div>
          <div className="field full"><label htmlFor="tr-s">Treatment</label><select id="tr-s" className="select" value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value, planId: planOf(clientId, e.target.value) })}><option value="">—</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          {plans.length > 0 && <div className="field full"><label htmlFor="tr-pl">Part of a treatment plan</label><select id="tr-pl" className="select" value={f.planId} onChange={set('planId')}><option value="">No, a one-off treatment</option>{plans.map((x) => <option key={x.id} value={x.id}>{state.services.find((s) => s.id === x.serviceId)?.name}: {x.goal}</option>)}</select></div>}
          {health.length > 0 && <div className="callout warn small full">Health: {health.join(' · ')}</div>}
          {proc && <div className="full stack" style={{ gap: 8 }}>
            <div className="section-title" style={{ margin: 0 }}>Protocol checks · {proc.name} v{kept ? record.procedureVersion : proc.version}</div>
            {proc.contraindications?.length > 0 && <div className="callout critical small">Do not treat if: {proc.contraindications.join(' · ')}</div>}
            {checklist.map((x) => <label key={x} className="check small"><input type="checkbox" checked={f.checks.includes(x)} onChange={() => setF({ ...f, checks: f.checks.includes(x) ? f.checks.filter((y) => y !== x) : [...f.checks, x] })} />{x}</label>)}
            {missed > 0 && <div className="field"><label htmlFor="tr-x">Why {missed === 1 ? 'is a check' : `are ${missed} checks`} not ticked?</label><input id="tr-x" className="input" value={f.exception} onChange={set('exception')} placeholder="Tick every check, or give the reason here" /></div>}
          </div>}
          <div className="field"><label htmlFor="tr-a">Area treated</label><input id="tr-a" className="input" value={f.area} onChange={set('area')} placeholder="e.g. Full face, both cheeks" /></div>
          <div className="field"><label htmlFor="tr-u">Products and settings used</label><input id="tr-u" className="input" value={f.used} onChange={set('used')} placeholder="e.g. Salicylic 20%, 3 min" /></div>
          <div className="field full"><label htmlFor="tr-r">Skin reaction</label><input id="tr-r" className="input" value={f.reaction} onChange={set('reaction')} placeholder="e.g. Mild redness, settled in 10 minutes" /></div>
          {f.programme !== 'weight' && <div className="field full"><label htmlFor="tr-sc">How bad is it today? (0 clear, 10 severe)</label><ScoreSelect id="tr-sc" value={f.score} onChange={(v) => setF({ ...f, score: v })} /></div>}
          {f.programme === 'weight' && <>
            <div className="field"><label htmlFor="tr-w">Weight (kg)</label><input id="tr-w" className="input num" type="number" step="0.1" min="20" max="400" value={f.weightKg} onChange={set('weightKg')} /></div>
            <div className="field"><label htmlFor="tr-c">Waist (cm, optional)</label><input id="tr-c" className="input num" type="number" step="0.5" min="30" max="300" value={f.waistCm} onChange={set('waistCm')} /></div>
          </>}
          <div className="field full"><label htmlFor="tr-n">Progress note</label><textarea id="tr-n" className="textarea" rows={4} value={f.note} onChange={set('note')} placeholder="What was done, how the client responded, side effects, advice given…" /></div>
          <label className="check small full"><input type="checkbox" checked={f.aftercare} onChange={(e) => setF({ ...f, aftercare: e.target.checked })} />Aftercare explained to the client</label>
          <div className="field"><label htmlFor="tr-f">Follow-up date (optional)</label><input id="tr-f" className="input" type="date" min={f.date} value={f.followUpOn} onChange={set('followUpOn')} /></div>
          <div className="field"><label>&nbsp;</label><div className="row" style={{ gap: 6 }}>{[7, 14, 28].map((d) => <button key={d} type="button" className={`cx-mini ${f.followUpOn === addDays(f.date, d) ? 'on' : ''}`} onClick={() => setF({ ...f, followUpOn: addDays(f.date, d) })}>{d === 7 ? '1 week' : d === 14 ? '2 weeks' : '4 weeks'}</button>)}</div></div>
        </div>
        {err && <div className="callout critical" role="alert">{err}</div>}
      </div>
    </Modal>
  );
}

/** Consent forms and progress notes for one client. */
export function ClinicalHistory({ clientId }) {
  const { state, role, user, run, toast, now } = useStore();
  const L = useLookups();
  const [consent, setConsent] = useState(false);
  const [note, setNote] = useState(null);
  const [form, setForm] = useState(false);
  const consents = (state.consents || []).filter((c) => c.clientId === clientId);
  const records = (state.treatmentRecords || []).filter((r) => r.clientId === clientId).sort((a, b) => (b.date + b.ts).localeCompare(a.date + a.ts));
  const keep = canKeepRecords(state, user, role, clientId);
  const client = L.client[clientId];
  const missing = keep ? missingNotes(state, { clientId, staffId: role === 'therapist' ? user.id : null, today: now.today }) : [];
  const intakeOk = client?.intake && client.intake.expiresAt >= now.today;
  const seeNotes = ['full', 'own'].includes(access(role, 'health'));
  const weights = records.filter((r) => r.weightKg).sort((a, b) => a.date.localeCompare(b.date));
  const lost = weights.length > 1 ? weights[0].weightKg - weights[weights.length - 1].weightKg : null;
  const revoke = async (c) => { if (!window.confirm(`Mark the ${CONSENT_FORMS[c.form].toLowerCase()} as withdrawn?`)) return; const r = await run('consent.revoke', { id: c.id }); if (r.abort) toast(r.error, 'error'); };
  const done = async (r, d) => { const x = await run('treatment.followUp', { id: r.id, done: d }); if (x.abort) toast(x.error, 'error'); };
  return (
    <div className="stack" style={{ gap: 14 }}>
      {can(role, 'progress') && <ClientProgress clientId={clientId} keep={keep} onSession={(plan) => setNote({ plan })} />}
      <div>
        <div className="row between"><div className="section-title">Medical & skin form</div>{keep && <button className="btn xs" onClick={() => setForm(true)}>{intakeOk ? 'Update form' : 'Fill in form'}</button>}</div>
        <p className="small muted" style={{ margin: 0 }}>{intakeOk ? `Signed ${fmtDate(client.intake.signedAt)} · valid until ${fmtDate(client.intake.expiresAt)}${seeNotes && !client.skinProfile ? ' · skin details not recorded yet' : ''}` : client?.intake ? 'Expired. Go through it with the client again before treating.' : 'Not completed yet.'}</p>
      </div>
      <div>
        <div className="row between"><div className="section-title">Consent forms</div>{canRecordConsent(state, user, role, clientId) && <button className="btn xs" onClick={() => setConsent(true)}><Plus size={12} />Record consent</button>}</div>
        {consents.length ? consents.map((c) => {
          const st = consentState(c, now.today);
          return (
            <div key={c.id} className="row between small" style={{ padding: '6px 0', gap: 8 }}>
              <span><ClipboardSignature size={13} style={{ verticalAlign: -2 }} /> <b>{CONSENT_FORMS[c.form]}</b> · signed {fmtDate(c.signedAt, { day: 'numeric', month: 'short', year: 'numeric' })} ({c.method})</span>
              <span className="row" style={{ gap: 6 }}><Badge tone={st.tone}>{st.label}</Badge>{keep && !c.revokedAt && <button className="btn xs ghost" onClick={() => revoke(c)} title="Client withdrew consent">Withdraw</button>}</span>
            </div>
          );
        }) : <p className="small muted">No consent forms recorded.</p>}
      </div>
      {seeNotes && <div>
        <div className="row between"><div className="section-title">Progress notes {lost != null && <Badge tone={lost > 0 ? 'good' : 'warn'}><Scale size={11} />{lost > 0 ? `${lost.toFixed(1)} kg lost` : `${Math.abs(lost).toFixed(1)} kg gained`}</Badge>}</div>{keep && <button className="btn xs" onClick={() => setNote({})}><Plus size={12} />Add note</button>}</div>
        {missing.map((b) => <div key={b.id} className="callout warn small row between" style={{ marginBottom: 6 }}><span>{L.service[b.serviceId]?.name}, {fmtDate(b.date, { day: 'numeric', month: 'short' })}: no note yet</span><button className="btn xs" onClick={() => setNote({ booking: b })}>Write note</button></div>)}
        {records.length ? <div className="list">{records.map((r) => (
          <div key={r.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0, alignItems: 'flex-start' }}>
            <div style={{ width: 80 }} className="small"><div className="strong">{fmtDate(r.date, { day: 'numeric', month: 'short' })}</div><div className="xs muted">{PROGRAMMES[r.programme]}</div></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="small strong">{L.service[r.serviceId]?.name ?? 'Note'}{r.weightKg ? ` · ${r.weightKg} kg` : ''}{r.waistCm ? ` · waist ${r.waistCm} cm` : ''}{r.score != null ? ` · severity ${r.score}/10` : ''}</div>
              {(r.area || r.used || r.reaction) && <div className="xs muted">{[r.area && `Area: ${r.area}`, r.used && `Used: ${r.used}`, r.reaction && `Reaction: ${r.reaction}`].filter(Boolean).join(' · ')}</div>}
              <div className="small ink-2" style={{ whiteSpace: 'pre-wrap' }}>{r.note}</div>
              {r.checklist?.length > 0 && <div className="xs" style={{ color: r.exception ? 'var(--warn)' : undefined }}>Protocol v{r.procedureVersion}: {r.checklist.filter((x) => x.done).length} of {r.checklist.length} checks done{r.exception ? ` · ${r.exception}` : ''}{r.aftercare ? ' · aftercare explained' : ''}</div>}
              <div className="xs muted mt-8" style={{ marginTop: 4 }}>{L.staff[r.by]?.name ?? '—'}{r.followUpOn ? ` · follow-up ${fmtDate(r.followUpOn, { day: 'numeric', month: 'short' })}` : ''}</div>
            </div>
            <div className="row" style={{ gap: 4 }}>
              {r.followUpOn && (r.followUpDone ? <Badge tone="good"><Check size={11} />Followed up</Badge> : <Badge tone={r.followUpOn < now.today ? 'critical' : r.followUpOn === now.today ? 'warn' : 'info'}>{r.followUpOn < now.today ? 'Follow-up overdue' : r.followUpOn === now.today ? 'Follow up today' : 'Follow-up booked'}</Badge>)}
              {keep && r.followUpOn && !r.followUpDone && <button className="btn xs" title="Mark followed up" onClick={() => done(r, true)}><Check size={12} /></button>}
              {keep && (r.by === user.id || role === 'owner' || role === 'manager') && <button className="btn xs ghost icon" aria-label="Edit note" onClick={() => setNote(r)}><Pencil size={12} /></button>}
            </div>
          </div>
        ))}</div> : <Empty icon={FileText} title="No progress notes yet" />}
      </div>}
      {consent && <ConsentModal clientId={clientId} onClose={() => setConsent(false)} />}
      {note && <TreatmentModal record={note.id ? note : null} booking={note.booking} plan={note.plan} clientId={clientId} programme={(user.skills || []).includes('iv') ? 'iv' : (user.skills || []).includes('dental') ? 'dental' : 'skin'} onClose={() => setNote(null)} />}
      {form && <IntakeModal client={client} onClose={() => setForm(false)} />}
    </div>
  );
}


const FITZ = { I: 'I · always burns', II: 'II · usually burns', III: 'III · sometimes burns', IV: 'IV · rarely burns', V: 'V · brown, very rarely burns', VI: 'VI · deep brown, never burns' };

/** Medical and skin form, gone through with the client and signed. */
export function IntakeModal({ client, onClose }) {
  const { run, toast } = useStore();
  const p = client.skinProfile || {};
  const [f, setF] = useState({ type: p.type ?? '', concerns: p.concerns ?? '', conditions: (client.conditions || []).join(', '), allergies: (client.allergies || []).join(', '), medications: p.medications ?? '', products: p.products ?? '', history: p.history ?? '', signed: false });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const r = await run('client.intake', { clientId: client.id, fields: f });
    if (r.abort) return setErr(r.error);
    toast('Medical & skin form saved');
    onClose();
  };
  const text = (k, label, placeholder) => <div className="field"><label htmlFor={`in-${k}`}>{label}</label><input id={`in-${k}`} className="input" value={f[k]} onChange={set(k)} placeholder={placeholder} /></div>;
  return (
    <Modal title={`Medical & skin form · ${client.name}`} sub="Seen only by the people who treat this client and managers. Valid for one year." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.signed} onClick={save}><Check size={15} />Save form</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="in-type">Skin type (Fitzpatrick)</label><select id="in-type" className="select" value={f.type} onChange={set('type')}><option value="">Not assessed</option>{Object.entries(FITZ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        {text('concerns', 'Skin concerns', 'e.g. Acne, dark marks')}
        {text('conditions', 'Medical conditions (comma-separated)', 'e.g. pregnancy, high blood pressure')}
        {text('allergies', 'Allergies (comma-separated)', 'e.g. aspirin, nuts')}
        {text('medications', 'Current medication', 'e.g. Isotretinoin until October')}
        {text('products', 'Skincare used at home', 'e.g. Retinol at night')}
        <div className="field full"><label htmlFor="in-history">Past treatments, surgery or reactions</label><textarea id="in-history" className="textarea" rows={3} value={f.history} onChange={set('history')} /></div>
        <label className="check full"><input type="checkbox" checked={f.signed} onChange={(e) => setF({ ...f, signed: e.target.checked })} />The client confirmed these answers and signed the form</label>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
