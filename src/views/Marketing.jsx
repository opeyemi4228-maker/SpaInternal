'use client';
import { useState } from 'react';
import { Check, Megaphone, Plus, Send, Smile, Frown, Meh } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Modal, Person, Stat, Tabs } from '../components/ui';
import { fmtDate } from '../lib/format';
import { SEGMENTS, campaignAudience } from '../store/actions';
import { can, canEdit } from '../lib/permissions';

const AUTOMATIONS = [
  ['confirm', 'Booking confirmation', 'Immediately after booking', 'WhatsApp · SMS · email', 98],
  ['r24', 'Reminder', '24 h before · “Reply 1 to confirm, 2 to reschedule”', 'WhatsApp · SMS', 96],
  ['r2', 'Reminder with directions', '2 h before', 'WhatsApp · SMS', 97],
  ['after', 'Aftercare + products used', '2 h after visit', 'WhatsApp', 91],
  ['review', 'Thank-you + review request', 'Next day', 'WhatsApp · email', 64],
  ['bday', 'Birthday offer (15% off)', '7 days before birthday', 'WhatsApp · email', 88],
  ['winback', 'Win-back ₦5,000 off', '60 and 90 days since last visit', 'WhatsApp · email', 72],
  ['pkg', 'Package expiry warning', '30 and 7 days before', 'WhatsApp · email', 90],
  ['renew', 'Membership payment failed', 'On failure + 3 days', 'WhatsApp · email', 85],
];
export default function Marketing() {
  const { state, role, run, toast, now } = useStore();
  const act = async (name, args, msg) => { const r = await run(name, args); if (r.abort) return toast(r.error, 'error'); if (msg) toast(msg); };
  const L = useLookups();
  const [tab, setTab] = useState('automations');
  const [campaign, setCampaign] = useState(false);
  const [promo, setPromo] = useState(false);
  if (!can(role, 'marketing')) return <Locked what="marketing" />;
  const editable = canEdit(role, 'marketing');
  const auto = state.automations || Object.fromEntries(AUTOMATIONS.map(([k]) => [k, true]));
  const reviews = [...state.reviews].sort((a, b) => b.date.localeCompare(a.date));
  const prom = reviews.filter((r) => r.score >= 9).length;
  const det = reviews.filter((r) => r.score <= 6).length;
  const nps = reviews.length ? Math.round(((prom - det) / reviews.length) * 100) : 0;

  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Marketing</h1><p className="page-sub">Automations, campaigns, promo codes and client feedback</p></div>
        {editable && <div className="page-actions"><button className="btn" onClick={() => setPromo(true)}><Plus size={16} />Promo code</button><button className="btn primary" onClick={() => setCampaign(true)}><Megaphone size={16} />New campaign</button></div>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'automations', label: 'Automations' }, { id: 'campaigns', label: 'Campaigns', count: (state.campaigns || []).length }, { id: 'promos', label: 'Promo codes' }, { id: 'nps', label: 'Reviews & NPS', count: det }]} />
      {tab === 'automations' && (
        <div className="card">
          <div className="list">
            {AUTOMATIONS.map(([k, name, when, ch, rate]) => (
              <div key={k} className="list-item">
                <div style={{ flex: 1 }}><div className="small strong">{name}</div><div className="xs muted">{when} · {ch}</div></div>
                <span className="xs muted">{rate}% delivered/read</span>
                <label className="check small"><input type="checkbox" disabled={!editable} checked={auto[k]} onChange={(e) => act('automation.toggle', { key: k, on: e.target.checked }, `${name} ${e.target.checked ? 'on' : 'off'}`)} />{auto[k] ? 'On' : 'Off'}</label>
              </div>
            ))}
          </div>
          <div className="card-body"><span className="hint">All business-initiated WhatsApp messages use Meta-approved templates. Clients who opt out are never messaged.</span></div>
        </div>
      )}
      {tab === 'campaigns' && (
        <div className="card">
          <div className="list">
            {(state.campaigns || []).map((c) => (
              <div key={c.id} className="list-item">
                <Send size={16} className="muted" />
                <div style={{ flex: 1, minWidth: 0 }}><div className="small strong">{c.name}</div><div className="xs muted truncate">{SEGMENTS[c.segment][0]} · {c.channel} · “{c.message}”</div></div>
                <Badge tone="good">{c.sent} sent</Badge>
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
      toast(`Campaign sent to ${r.sent} clients`); onClose();
    }}><Send size={16} />Send now</button></>}>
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
