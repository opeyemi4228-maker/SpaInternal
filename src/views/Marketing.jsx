'use client';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import CrmHero from '../components/CrmHero';
import { CalendarPlus, Check, Megaphone, Phone, PhoneOff, Play, Plus, RotateCcw, Send, Smile, Frown, Meh, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Modal, Person, Stat, Tabs } from '../components/ui';
import { addDays, fmtDate, fmtDateTime, naira } from '../lib/format';
import { FOLLOWUPS, CALL_OUTCOMES, callList, crmSettings } from '../lib/crm';
import { useClientIndex } from '../lib/useCrm';
import { NewBookingModal } from '../components/booking';
import { RhythmBadge, TierBadge } from './Clients';
import { Link, useSearchParams } from '../lib/router';
import { SEGMENTS, campaignAudience } from '../store/actions';
import { can, canEdit } from '../lib/permissions';
import { useWhatsApp } from '../lib/whatsapp';

const AUTOMATIONS = ['review', 'r24', 'due', 'bday', 'winback'];
const KIND_LABEL = { review: 'Thank-you', r24: 'Reminder', due: 'Due reminder', bday: 'Birthday', winback: 'Win-back', campaign: 'Campaign' };
const STATUS_TONE = { queued: ['Queued', 'info'], sending: ['Sending', 'info'], sent: ['Sent', 'good'], logged: ['Recorded, not sent', 'warn'], failed: ['Failed', 'critical'], cancelled: ['Cancelled', ''] };

export default function Marketing() {
  const { state, role, run, toast, now } = useStore();
  const act = async (name, args, msg) => { const r = await run(name, args); if (r.abort) return toast(r.error, 'error'); if (msg) toast(msg); };
  const L = useLookups();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'automations';
  const setTab = (t) => setParams({ tab: t });
  const [running, setRunning] = useState(false);
  const [campaign, setCampaign] = useState(false);
  const [promo, setPromo] = useState(false);
  if (!can(role, 'marketing')) return <Locked what="marketing" />;
  const editable = canEdit(role, 'marketing');
  const auto = Object.fromEntries(AUTOMATIONS.map((k) => [k, (state.automations || {})[k] !== false]));
  const outbox = state.outbox || [];
  const since = addDays(now.today, -30);
  const stats = (k) => { const m = outbox.filter((x) => x.kind === k && x.date >= since); return { sent: m.filter((x) => x.status === 'sent').length, logged: m.filter((x) => x.status === 'logged').length, failed: m.filter((x) => x.status === 'failed').length, queued: m.filter((x) => ['queued', 'sending'].includes(x.status)).length }; };
  const cfg = crmSettings(state);
  const ms = state.messagingStatus || {};
  const failed = outbox.filter((x) => x.status === 'failed');
  const runNow = async () => { setRunning(true); const r = await run('followups.run'); setRunning(false); if (r.abort) return toast(r.error, 'error'); toast(r.queued ? `${r.queued} message${r.queued === 1 ? '' : 's'} queued${r.skipped ? ` · ${r.skipped} without consent (on the call list)` : ''}` : 'Nothing new to send today'); };
  const reviews = [...state.reviews].sort((a, b) => b.date.localeCompare(a.date));
  const prom = reviews.filter((r) => r.score >= 9).length;
  const det = reviews.filter((r) => r.score <= 6).length;
  const nps = reviews.length ? Math.round(((prom - det) / reviews.length) * 100) : 0;

  return (
    <>
      <CrmHero current="/marketing" title="Follow-ups & marketing" text="Thank-yous, reminders, birthday treats and win-backs are prepared every morning. Staff phone the call list; campaigns reach the right segment."
        actions={editable && <><button className="btn" onClick={() => setPromo(true)}><Plus size={16} />Promo code</button><button className="btn primary" onClick={() => setCampaign(true)}><Megaphone size={16} />New campaign</button></>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'automations', label: 'Follow-ups' }, { id: 'calls', label: 'Call list' }, { id: 'outbox', label: 'Outbox', count: failed.length || undefined }, { id: 'campaigns', label: 'Campaigns', count: (state.campaigns || []).length }, { id: 'promos', label: 'Promo codes' }, { id: 'nps', label: 'Reviews & NPS', count: det }]} />
      {tab === 'automations' && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <div><div className="card-title">Automatic follow-ups</div><div className="card-sub">Checked every morning at 8 am. Each client gets each message once per visit cycle, by SMS and email if they agreed to them.</div></div>
              {editable && <button className="btn sm" disabled={running} onClick={runNow}><Play size={14} />Run today’s now</button>}
            </div>
            <div className="list">
              {AUTOMATIONS.map((k) => {
                const st = stats(k);
                const when = typeof FOLLOWUPS[k].when === 'function' ? FOLLOWUPS[k].when(cfg) : FOLLOWUPS[k].when;
                return (
                  <div key={k} className="list-item">
                    <div style={{ flex: 1 }}><div className="small strong">{FOLLOWUPS[k].label}</div><div className="xs muted">{when} · SMS · email</div></div>
                    <span className="xs muted nowrap" title="Last 30 days">{st.sent} sent{st.logged ? ` · ${st.logged} recorded` : ''}{st.queued ? ` · ${st.queued} queued` : ''}{st.failed ? ` · ${st.failed} failed` : ''}</span>
                    <label className="check small"><input type="checkbox" disabled={!editable} checked={auto[k]} onChange={(e) => act('automation.toggle', { key: k, on: e.target.checked }, `${FOLLOWUPS[k].label} ${e.target.checked ? 'on' : 'off'}`)} />{auto[k] ? 'On' : 'Off'}</label>
                  </div>
                );
              })}
            </div>
            <div className="card-body">
              <div className="row wrap" style={{ gap: 8 }}>
                <Badge tone={ms.sms ? 'good' : 'warn'} dot>SMS: {ms.sms ? 'Termii connected' : 'not connected'}</Badge>
                <Badge tone={ms.email ? 'good' : 'warn'} dot>Email: {ms.email ? 'connected' : 'not connected'}</Badge>
                {state.followupsRunFor && <span className="xs muted">Last run {fmtDate(state.followupsRunFor)}</span>}
              </div>
              {(!ms.sms || !ms.email) && <p className="hint mt-8">Until a provider is connected, those messages are recorded on the client’s history as “recorded, not sent” so nothing is lost. Add TERMII_API_KEY for SMS and RESEND_API_KEY + EMAIL_FROM for email on the server.</p>}
              <p className="hint mt-8">Birthday messages use code BDAY15 and win-back messages use WELCOMEBACK (see Promo codes). Clients without SMS or email consent appear on the call list instead.</p>
            </div>
          </div>
        </div>
      )}
      {tab === 'calls' && <CallList />}
      {tab === 'outbox' && <Outbox editable={editable} />}
      {tab === 'campaigns' && (
        <div className="card">
          <div className="list">
            {(state.campaigns || []).map((c) => (
              <div key={c.id} className="list-item">
                <Send size={16} className="muted" />
                <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{c.name}</div><div className="xs muted truncate">{SEGMENTS[c.segment][0]} · {c.channel} · “{c.message}”</div></div>
                <CampaignStatus c={c} />
              </div>
            ))}
            {!(state.campaigns || []).length && <div className="empty small">No campaigns yet. Send one to a segment — opt-outs are excluded automatically.</div>}
          </div>
        </div>
      )}
      {tab === 'promos' && (
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Code</th><th>Offer</th><th className="r">Uses</th><th>Ends</th><th>Status</th>{editable && <th />}</tr></thead>
              <tbody>{state.promotions.map((p) => (
                <tr key={p.id}>
                  <td className="strong">{p.code}</td><td className="small">{p.desc}</td>
                  <td className="r num">{p.uses}{p.limit ? ` / ${p.limit}` : ''}</td><td className="small">{fmtDate(p.ends)}</td>
                  <td><Badge tone={p.active ? 'good' : ''} dot>{p.active ? 'Active' : 'Inactive'}</Badge></td>
                  {editable && <td className="r"><button className="btn xs" onClick={() => act('promo.toggle', { id: p.id }, `${p.code} ${p.active ? 'deactivated' : 'activated'}`)}>{p.active ? 'Deactivate' : 'Activate'}</button></td>}
                </tr>))}
              </tbody>
            </table>
          </div>
          <div className="card-body"><span className="hint">Codes work on the website and at the desk. Not stackable with other discounts.</span></div>
        </div>
      )}
      {tab === 'nps' && (
        <>
          <div className="grid g-4" style={{ marginBottom: 16 }}>
            <Stat label="NPS (last 28 days)" value={nps} foot="Target ≥ 60" />
            <Stat label="Promoters (9–10)" icon={Smile} value={prom} />
            <Stat label="Passives (7–8)" icon={Meh} value={reviews.length - prom - det} />
            <Stat label="Detractors (0–6)" icon={Frown} value={det} foot={`${reviews.filter((r) => r.score <= 6 && !r.followedUp).length} awaiting follow-up`} />
          </div>
          <div className="card">
            <div className="list">
              {reviews.map((r) => (
                <div key={r.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                  <span className={`badge ${r.score >= 9 ? 'good' : r.score >= 7 ? 'warn' : 'critical'}`} style={{ minWidth: 40, justifyContent: 'center' }}>{r.score}/10</span>
                  <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{L.client[r.clientId]?.name} <span className="xs muted">· {L.staff[r.staffId]?.name.split(' ')[0]} · {fmtDate(r.date)}</span></div><div className="small ink-2">“{r.comment}”</div></div>
                  {r.score <= 6 && (r.followedUp ? <Badge tone="good"><Check size={11} />Followed up</Badge> : editable && <button className="btn xs primary" onClick={() => act('review.followUp', { id: r.id }, 'Marked as followed up · service recovery logged')}>Follow up</button>)}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {campaign && <CampaignModal onClose={() => setCampaign(false)} />}
      {promo && <PromoModal onClose={() => setPromo(false)} />}
    </>
  );
}

function CampaignModal({ onClose }) {
  const { state, run, toast, now } = useStore();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: 'December gifting', segment: 'all', channel: 'WhatsApp', message: 'Give the gift of calm this December 🎁 Spa gift cards from ₦25,000 — use DECEMBERJOY for 10% off: rjv.ng/gifts' });
  const audience = campaignAudience(state, f.segment, f.channel, now.today);
  return (
    <Modal title="New campaign" onClose={onClose} footer={<><span className="small muted" style={{ marginRight: 'auto' }}>{audience.length} opted-in recipients</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !audience.length || !f.message.trim()} onClick={async () => {
      setBusy(true);
      const r = await run('campaign.send', f);
      setBusy(false);
      if (r.abort) return toast(r.error, 'error');
      toast(f.channel === 'WhatsApp' ? `List of ${r.people} ready. Open it to message each person.` : `${r.people} messages queued. Follow them under Outbox.`); onClose();
    }}><Send size={16} />{f.channel === 'WhatsApp' ? 'Make the list' : 'Send now'}</button></>}>
      <div className="form-grid">
        <div className="field"><label>Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label>Channel</label><select className="select" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option>WhatsApp</option><option>SMS</option><option>Email</option></select></div>
        <div className="field full"><label>Segment</label><select className="select" value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })}>{Object.entries(SEGMENTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field full"><label>Message</label><textarea className="textarea" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /><span className="hint">{f.message.length} characters{f.channel === 'SMS' && f.message.length > 160 ? ` · ${Math.ceil(f.message.length / 153)} SMS parts` : ''}</span></div>
      </div>
      <div className="tag-row mt-12">{audience.slice(0, 8).map((c) => <Badge key={c.id}>{c.name}</Badge>)}{audience.length > 8 && <Badge>+{audience.length - 8}</Badge>}</div>
    </Modal>
  );
}

function PromoModal({ onClose }) {
  const { run, toast, now } = useStore();
  const [f, setF] = useState({ code: '', type: 'percent', value: 10, desc: '', limit: 0, ends: '' });
  return (
    <Modal size="sm" title="New promo code" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.code.trim() || !f.ends} onClick={async () => {
      const r = await run('promo.create', f);
      if (r.abort) return toast(r.error, 'error');
      toast('Promo code live on website and desk'); onClose();
    }}>Create</button></>}>
      <div className="form-grid">
        <div className="field"><label>Code</label><input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="NEWYEAR" /></div>
        <div className="field"><label>Type</label><select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="percent">% off</option><option value="fixed">₦ off</option></select></div>
        <div className="field"><label>Value</label><input className="input" type="number" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
        <div className="field"><label>Usage limit (0 = none)</label><input className="input" type="number" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></div>
        <div className="field"><label>Ends</label><input className="input" type="date" min={now.today} value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} /></div>
        <div className="field full"><label>Description</label><input className="input" value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></div>
      </div>
    </Modal>
  );
}

function CallList() {
  const { state, role, run, toast, now } = useStore();
  const L = useLookups();
  const idx = useClientIndex();
  const [book, setBook] = useState(null);
  const [open, setOpen] = useState(null); // clientId with the outcome form open
  const [note, setNote] = useState('');
  const [callBackOn, setCallBackOn] = useState('');
  const rows = callList(state, now.today, idx);
  const done = (state.calls || []).filter((c) => c.date === now.today);
  const canLog = canEdit(role, 'clients');
  const log = async (clientId, outcome) => {
    const r = await run('call.log', { clientId, outcome, note, callBackOn });
    if (r.abort) return toast(r.error, 'error');
    toast(outcome === 'call_back' ? `We’ll remind you on ${fmtDate(r.callBackOn)}` : CALL_OUTCOMES[outcome].label);
    setOpen(null); setNote(''); setCallBackOn('');
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card">
        <div className="card-head"><div><div className="card-title">Today’s calls · {rows.length}</div><div className="card-sub">Clients who are due or going quiet and have nothing booked, most valuable first. Anyone called in the last {crmSettings(state).callCooldownDays} days is left off.</div></div></div>
        <div className="list">
          {rows.map(({ client: c, r, reason, callBack }) => (
            <div key={c.id} className="list-item" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <Link to={`/clients?id=${c.id}`} className="small strong">{c.name}</Link> {callBack ? <Badge tone="info">Call back</Badge> : <RhythmBadge r={r} />} {r.tier !== 'silver' && <TierBadge tier={r.tier} />}
                <div className="xs muted">{reason} · {naira(r.spend12, { compact: true })} in 12 months</div>
              </div>
              <a className="btn sm" href={`tel:${c.phone.replace(/\s/g, '')}`}><Phone size={14} />{c.phone}</a>
              {canLog && <div className="row" style={{ gap: 4 }}>
                <button className="btn sm primary" onClick={() => setBook(c.id)}><CalendarPlus size={14} />Book</button>
                <button className="btn sm" onClick={() => { setOpen(open === c.id ? null : c.id); setNote(''); setCallBackOn(addDays(now.today, 3)); }}>Outcome…</button>
              </div>}
              {open === c.id && (
                <div className="row wrap" style={{ gap: 6, flexBasis: '100%', paddingTop: 8 }}>
                  <input className="input sm" style={{ flex: '1 1 200px' }} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Call note" />
                  <button className="btn sm" onClick={() => log(c.id, 'no_answer')}><PhoneOff size={13} />No answer</button>
                  <span className="row" style={{ gap: 4 }}><input className="input sm" type="date" min={addDays(now.today, 1)} value={callBackOn} onChange={(e) => setCallBackOn(e.target.value)} aria-label="Call back on" /><button className="btn sm" onClick={() => log(c.id, 'call_back')}>Call back</button></span>
                  <button className="btn sm" onClick={() => log(c.id, 'not_interested')}>Not interested</button>
                  <button className="btn sm danger" onClick={() => log(c.id, 'wrong_number')}>Wrong number</button>
                  <button className="btn sm ghost icon" aria-label="Close" onClick={() => setOpen(null)}><X size={14} /></button>
                </div>
              )}
            </div>
          ))}
          {!rows.length && <div className="empty small">Nobody to call today. Everyone due has a booking or was called recently.</div>}
        </div>
      </div>
      {done.length > 0 && (
        <div className="card">
          <div className="card-head"><div className="card-title">Called today · {done.length}</div></div>
          <div className="list">{done.map((k) => (
            <div key={k.id} className="list-item"><div style={{ flex: 1 }} className="small"><b>{L.client[k.clientId]?.name}</b> <span className="xs muted">· {L.staff[k.by]?.name?.split(' ')[0]}{k.note ? ` · ${k.note}` : ''}</span></div><Badge tone={CALL_OUTCOMES[k.outcome].tone}>{CALL_OUTCOMES[k.outcome].label}{k.callBackOn ? ` · ${fmtDate(k.callBackOn, { day: 'numeric', month: 'short' })}` : ''}</Badge></div>
          ))}</div>
        </div>
      )}
      {book && <NewBookingModal initial={{ clientId: book, source: 'phone' }} onClose={() => setBook(null)} onCreated={() => { run('call.log', { clientId: book, outcome: 'booked' }); setBook(null); }} />}
    </div>
  );
}

/** What really happened to a campaign: counted from the messages, never assumed. */
function CampaignStatus({ c }) {
  const { state } = useStore();
  const L = useLookups();
  const { write } = useWhatsApp();
  const [open, setOpen] = useState(false);
  if (!c.to) return <Badge>{c.sent} people · sample</Badge>;
  if (c.channel !== 'WhatsApp') {
    const mine = (state.outbox || []).filter((m) => m.campaignId === c.id);
    return <span className="row" style={{ gap: 6 }}>{Object.entries(STATUS_TONE).map(([k, [label, tone]]) => { const n = mine.filter((m) => m.status === k).length; return n ? <Badge key={k} tone={tone}>{n} {label.toLowerCase()}</Badge> : null; })}</span>;
  }
  const done = new Set((state.messageLog || []).filter((m) => m.campaignId === c.id).map((m) => m.clientId));
  return (
    <>
      <Badge tone={done.size >= c.to.length ? 'good' : 'info'}>{done.size} of {c.to.length} messaged</Badge>
      <button className="btn xs primary" onClick={() => setOpen(true)}>Open list</button>
      {open && createPortal(<Modal title={c.name} sub="Each button opens WhatsApp with the message typed. Press send there." onClose={() => setOpen(false)}>
        <div className="list">{c.to.map((id) => L.client[id]).filter(Boolean).map((p) => (
          <div key={p.id} className="list-item" style={{ paddingInline: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{p.name}</div><div className="xs muted">{p.phone}</div></div>
            {done.has(p.id) && <Badge tone="good"><Check size={11} />Messaged</Badge>}
            <button className={`btn xs ${done.has(p.id) ? '' : 'primary'}`} onClick={() => write(p, c.message, { campaignId: c.id })}>{done.has(p.id) ? 'Again' : 'Message'}</button>
          </div>))}</div>
      </Modal>, document.body)}
    </>
  );
}

function Outbox({ editable }) {
  const { state, run, toast } = useStore();
  const L = useLookups();
  const [show, setShow] = useState('all');
  const list = (state.outbox || []).filter((m) => show === 'all' || m.status === show || (show === 'queued' && m.status === 'sending'));
  const failed = (state.outbox || []).filter((m) => m.status === 'failed');
  const act = async (name, args, msg) => { const r = await run(name, args); if (r.abort) return toast(r.error, 'error'); toast(msg); };
  return (
    <div className="card">
      <div className="card-head">
        <div className="quick">{['all', 'queued', 'sent', 'logged', 'failed', 'cancelled'].map((k) => <button key={k} className={`chip ${show === k ? 'on' : ''}`} onClick={() => setShow(k)}>{k === 'all' ? 'All' : STATUS_TONE[k][0]}</button>)}</div>
        {editable && failed.length > 0 && <button className="btn sm" onClick={() => act('outbox.retry', { ids: failed.map((m) => m.id) }, `${failed.length} message${failed.length === 1 ? '' : 's'} queued again`)}><RotateCcw size={14} />Retry {failed.length} failed</button>}
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Queued</th><th>Client</th><th>Message</th><th>Channel</th><th>Status</th>{editable && <th />}</tr></thead>
          <tbody>{list.slice(0, 300).map((m) => (
            <tr key={m.id}>
              <td className="small nowrap">{fmtDateTime(m.createdAt)}</td>
              <td className="small"><b>{L.client[m.clientId]?.name ?? '—'}</b><div className="xs muted">{m.to}</div></td>
              <td className="small" style={{ maxWidth: 380 }}><Badge>{KIND_LABEL[m.kind] ?? m.kind}</Badge> <span className="ink-2">{m.text}</span>{m.error && <div className="xs" style={{ color: 'var(--critical)' }}>{m.error}</div>}</td>
              <td className="small">{m.channel === 'sms' ? 'SMS' : 'Email'}</td>
              <td><Badge tone={STATUS_TONE[m.status]?.[1]}>{STATUS_TONE[m.status]?.[0] ?? m.status}</Badge></td>
              {editable && <td className="r nowrap">
                {m.status === 'failed' && <button className="btn xs" onClick={() => act('outbox.retry', { id: m.id }, 'Queued again')}>Retry</button>}
                {m.status === 'queued' && <button className="btn xs ghost" onClick={() => act('outbox.cancel', { id: m.id }, 'Cancelled')}>Cancel</button>}
              </td>}
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty small">No messages here yet.</div>}
      </div>
    </div>
  );
}
