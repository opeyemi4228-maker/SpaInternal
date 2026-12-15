'use client';
import { useState } from 'react';
import { Gift, Pause, Play, RefreshCw, Search } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Person, Stat, Tabs } from '../components/ui';
import { diffDays, fmtDate, naira, sum } from '../lib/format';
import { can } from '../lib/permissions';

export default function Memberships() {
  const { state, role, now, run, toast } = useStore();
  const act = async (name, args, msg) => { const r = await run(name, args); toast(r.abort ? r.error : msg, r.abort ? 'error' : 'ok'); };
  const L = useLookups();
  const [tab, setTab] = useState('plans');
  const [code, setCode] = useState('');
  if (!can(role, 'memberships')) return <Locked what="memberships and gift cards" />;
  const editable = can(role, 'payments');
  const memberships = state.plans.filter((p) => p.kind === 'membership');
  const packages = state.plans.filter((p) => p.kind === 'package');
  const mrr = sum(memberships, (p) => p.price * p.active);
  const liability = sum(state.giftCards.filter((g) => g.status === 'active'), (g) => g.balance);
  const found = code.trim() && state.giftCards.find((g) => g.code === code.trim().toUpperCase());

  return (
    <>
      <div className="page-head"><div><h1 className="page-title">Memberships & gifts</h1><p className="page-sub">Redeemable at the desk and online · unredeemed value is a liability until used</p></div></div>
      <div className="grid g-4" style={{ marginBottom: 16 }}>
        <Stat label="Monthly recurring revenue" value={naira(mrr)} foot={`${sum(memberships, (p) => p.active)} active members`} />
        <Stat label="Packages sold" value={sum(packages, (p) => p.sold)} foot="All time" />
        <Stat label="Gift card liability" value={naira(liability)} foot={`${state.giftCards.filter((g) => g.status === 'active').length} active cards`} />
        <Stat label="Payment issues" value={state.credits.filter((c) => c.status === 'payment_failed').length} foot="Retry after 3 days · pause after 7-day grace" />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'plans', label: 'Plans & packages' }, { id: 'members', label: 'Client credits', count: state.credits.length }, { id: 'gift', label: 'Gift cards', count: state.giftCards.length }]} />
      {tab === 'plans' && (
        <div className="grid g-3">
          {[...memberships, ...packages].map((p) => (
            <div key={p.id} className="card" style={{ padding: 20 }}>
              <div className="row between"><Badge tone={p.kind === 'membership' ? 'brand' : 'sand'}>{p.kind}</Badge>{p.kind === 'membership' ? <span className="small muted">{p.active} active</span> : <span className="small muted">{p.sold} sold</span>}</div>
              <div className="serif mt-12" style={{ fontSize: 20 }}>{p.name}</div>
              <div className="strong num mt-8" style={{ fontSize: 22 }}>{naira(p.price)}<span className="small muted">{p.period ? ` / ${p.period}` : ''}</span></div>
              <div className="small ink-2 mt-8">{p.includes}</div>
              <div className="xs muted mt-12">{p.kind === 'membership' ? `${p.discount}% member discount · minimum ${p.minTerm} months · unused credits roll over 1 month` : `Valid ${p.validity} months from purchase`}</div>
            </div>
          ))}
        </div>
      )}
      {tab === 'members' && (
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Client</th><th>Plan</th><th className="r">Credits left</th><th>Renews / expires</th><th>Status</th>{editable && <th />}</tr></thead>
              <tbody>
                {state.credits.map((c) => {
                  const when = c.renewsAt || c.expiresAt;
                  const d = diffDays(when, now.today);
                  return (
                    <tr key={c.id}>
                      <td><Person name={L.client[c.clientId].name} sub={L.client[c.clientId].phone} size="sm" /></td>
                      <td className="small strong">{L.plan[c.planId].name}</td>
                      <td className="r num">{c.creditsLeft}</td>
                      <td className="small">{fmtDate(when)} <span className="muted">· {d >= 0 ? `in ${d} days` : `${-d} days ago`}</span></td>
                      <td><Badge tone={c.status === 'active' ? 'good' : c.status === 'paused' ? 'info' : 'critical'} dot>{c.status.replace('_', ' ')}</Badge></td>
                      {editable && <td className="r">
                        {c.status === 'payment_failed' && <button className="btn xs" onClick={() => act('credit.retry', { id: c.id }, 'Card charged successfully · credit added')}><RefreshCw size={12} />Retry charge</button>}
                        {c.kind === 'membership' && c.status === 'active' && <button className="btn xs" onClick={() => act('credit.pause', { id: c.id }, 'Membership paused (max 1 month per year)')}><Pause size={12} />Pause</button>}
                        {c.status === 'paused' && <button className="btn xs" onClick={() => act('credit.resume', { id: c.id }, 'Membership resumed')}><Play size={12} />Resume</button>}
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === 'gift' && (
        <>
          <div className="card" style={{ marginBottom: 16, padding: 16 }}>
            <div className="row wrap">
              <div className="input-icon" style={{ width: 280 }}><Search size={15} /><input className="input" placeholder="Look up code, e.g. RJV-7Q4K-2M9P" value={code} onChange={(e) => setCode(e.target.value)} /></div>
              {code.trim() && (found ? <span className="small"><b>{found.code}</b> · balance <b>{naira(found.balance)}</b> of {naira(found.value)} · expires {fmtDate(found.expiresAt)} · <Badge tone={found.status === 'active' ? 'good' : ''}>{found.status}</Badge></span> : <span className="small" style={{ color: 'var(--critical)' }}>No gift card with that code</span>)}
              <span className="hint" style={{ marginLeft: 'auto' }}>Sell new gift cards from Front desk → Checkout → Gift card</span>
            </div>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Code</th><th>Buyer → Recipient</th><th>Issued</th><th>Channel</th><th className="r">Value</th><th className="r">Balance</th><th>Expires</th><th>Status</th></tr></thead>
                <tbody>
                  {state.giftCards.map((g) => (
                    <tr key={g.id}>
                      <td className="strong small"><Gift size={13} style={{ verticalAlign: -2 }} /> {g.code}</td>
                      <td className="small">{g.buyer} → {g.recipient}</td>
                      <td className="small muted">{fmtDate(g.issuedAt)}</td>
                      <td><Badge>{g.channel}</Badge></td>
                      <td className="r num">{naira(g.value)}</td>
                      <td className="r num strong">{naira(g.balance)}</td>
                      <td className="small">{fmtDate(g.expiresAt, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <td><Badge tone={g.status === 'active' ? 'good' : g.status === 'expired' ? 'critical' : ''} dot>{g.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
