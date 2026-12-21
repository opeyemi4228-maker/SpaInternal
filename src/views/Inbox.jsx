'use client';
import { nowTs } from '../lib/clock';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '../lib/router';
import { CalendarPlus, CheckCheck, MessageCircle, RotateCcw, Send, UserRound } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Avatar, Badge, Empty, Locked, Seg } from '../components/ui';
import { ClientFlags, NewBookingModal } from '../components/booking';
import { ago, naira, relDay, fmtTime } from '../lib/format';
import { can } from '../lib/permissions';
import { openWhatsApp } from '../lib/whatsapp';
import { clientStats } from './Clients';

const QUICK = [
  ['Book', 'We’d love to see you 🌿 Which treatment would you like, and what day and time suit you? We’ll book it for you here.'],
  ['Location', 'We are at 14 Admiralty Way, Lekki Phase 1. Free parking in front.'],
  ['Hours', 'We are open daily 9:00 am – 9:00 pm, including public holidays except Christmas Day.'],
  ['Prices', 'Massages from ₦35,000, facials from ₦40,000.'],
  ['Prenatal', 'Yes, our prenatal massage is safe from the second trimester (after 12 weeks), done by trained therapists in a side-lying position. Please complete our health form before your visit.'],
  ['Corporate', 'Thank you! Our corporate wellness packages start at 15% off list for groups of 10+. I’ll email our rate card today — may I have your email?'],
];

export default function Inbox() {
  const { state, run, toast, role, user, now } = useStore();
  const L = useLookups();
  const nav = useNavigate();
  const [filter, setFilter] = useState('open');
  const [activeId, setActiveId] = useState(null);
  const [text, setText] = useState('');
  const [book, setBook] = useState(null);
  const endRef = useRef();
  const list = state.conversations.filter((c) => (filter === 'mine' ? c.assignee === user.id && c.status === 'open' : filter === 'unassigned' ? !c.assignee && c.status === 'open' : c.status === filter))
    .sort((a, b) => b.messages[b.messages.length - 1].ts - a.messages[a.messages.length - 1].ts);
  const active = state.conversations.find((c) => c.id === (activeId ?? list[0]?.id));
  useEffect(() => { const box = endRef.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; /* the chat only, never the page */ }, [active?.id, active?.messages.length]);
  useEffect(() => {
    if (active?.unread) run('convo.read', { id: active.id });
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!can(role, 'inbox')) return <Locked what="the WhatsApp inbox" />;

  const send = async (msg = text) => {
    if (!msg.trim() || !active) return;
    // The app has no WhatsApp Business connection, so the chat opens with the message typed, ready to send.
    if (!openWhatsApp(client?.phone, msg.trim())) return toast('This client has no WhatsApp number. Add it on their profile first.', 'error');
    setText('');
    const r = await run('convo.reply', { id: active.id, text: msg.trim() });
    if (r.abort) { setText(msg); toast(r.error, 'error'); }
  };
  const act = async (name, args, msg) => {
    const r = await run(name, args);
    if (r.abort) return toast(r.error, 'error');
    if (msg) toast(msg);
  };
  const client = active && L.client[active.clientId];
  const stats = client && clientStats(state, client.id);
  const staffOpts = state.staff.filter((s) => ['frontdesk', 'manager', 'owner'].includes(s.role));

  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">WhatsApp inbox</h1><p className="page-sub">One official business number · chats belong to the business, not to a phone</p></div>
        <Seg value={filter} onChange={(v) => { setFilter(v); setActiveId(null); }} options={[
          { value: 'open', label: `Open (${state.conversations.filter((c) => c.status === 'open').length})` }, { value: 'mine', label: 'Mine' }, { value: 'unassigned', label: 'Unassigned' }, { value: 'resolved', label: 'Resolved' }]} />
      </div>
      <div className="card inbox">
        <div className="inbox-list">
          {list.map((c) => {
            const cl = L.client[c.clientId];
            const last = c.messages[c.messages.length - 1];
            return (
              <div key={c.id} className={`convo ${active?.id === c.id ? 'on' : ''}`} onClick={() => setActiveId(c.id)}>
                <Avatar name={cl.name} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row between"><span className="small strong truncate">{cl.name}</span><span className="xs muted nowrap">{ago(last.ts, nowTs())}</span></div>
                  <div className="xs muted truncate">{last.dir === 'out' ? 'You: ' : ''}{last.text}</div>
                  <div className="row mt-8" style={{ marginTop: 4, gap: 4 }}><Badge>{c.label}</Badge>{c.assignee ? <span className="xs muted">→ {L.staff[c.assignee]?.name.split(' ')[0]}</span> : <Badge tone="warn">Unassigned</Badge>}</div>
                </div>
                {c.unread > 0 && <span className="unread" title={`${c.unread} unread`} />}
              </div>
            );
          })}
          {!list.length && <Empty icon={MessageCircle} title="No conversations" />}
        </div>

        {active ? (
          <div className="thread">
            <div className="row between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <div className="row"><Avatar name={client.name} size="sm" /><div><div className="small strong">{client.name}</div><div className="xs muted">{client.phone}</div></div></div>
              <div className="row">
                <select className="select sm" style={{ width: 150 }} value={active.assignee ?? ''} aria-label="Assign to" onChange={(e) => act('convo.assign', { id: active.id, staffId: e.target.value || null }, e.target.value ? 'Conversation assigned' : 'Unassigned')}>
                  <option value="">Unassigned</option>{staffOpts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {active.status === 'open'
                  ? <button className="btn sm" onClick={() => { act('convo.status', { id: active.id, status: 'resolved' }, 'Marked resolved'); setActiveId(null); }}><CheckCheck size={15} />Resolve</button>
                  : <button className="btn sm" onClick={() => act('convo.status', { id: active.id, status: 'open' }, 'Reopened')}><RotateCcw size={15} />Reopen</button>}
              </div>
            </div>
            <div className="thread-msgs">
              {active.messages.map((m, i) => (
                <div key={i} className={`bubble ${m.dir}`}>
                  {m.text}
                  {m.dir !== 'system' && <div className="meta">{new Date(m.ts).toLocaleTimeString('en-GB', { timeStyle: 'short' })}{m.dir === 'out' && m.by && m.by !== 'system' ? ` · ${L.staff[m.by]?.name.split(' ')[0]}` : m.by === 'system' ? ' · automated' : ''}</div>}
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <div className="composer">
              <div className="quick">{QUICK.map(([k, v]) => <button key={k} className="chip" onClick={() => setText(v)}>{k}</button>)}</div>
              <div className="row">
                <textarea className="textarea" style={{ minHeight: 44, height: 44 }} placeholder="Type a reply… (Enter to send, Shift+Enter for a new line)" value={text}
                  onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
                <button className="btn primary" onClick={() => send()} disabled={!text.trim()}><Send size={16} />Send in WhatsApp</button>
              </div>
              <div className="xs muted">WhatsApp opens with your message typed. Press send there. It’s kept here in the client’s history.</div>
            </div>
          </div>
        ) : <div className="thread"><Empty icon={MessageCircle} title="Select a conversation" /></div>}

        {active && (
          <aside className="inbox-side">
            <div className="section-title" style={{ marginTop: 0 }}>Client</div>
            <ClientFlags client={client} role={role} />
            <dl className="kv mt-12" style={{ gridTemplateColumns: '90px 1fr', fontSize: 13 }}>
              <dt>Visits</dt><dd>{stats.visits}</dd>
              <dt>Spent</dt><dd>{naira(stats.spent)}</dd>
              <dt>Last visit</dt><dd>{stats.last ? relDay(stats.last, now.today) : '—'}</dd>
              <dt>Points</dt><dd>{client.loyaltyPoints}</dd>
            </dl>
            {stats.upcoming.length > 0 && <>
              <div className="section-title">Upcoming</div>
              {stats.upcoming.slice(0, 3).map((b) => <div key={b.id} className="small" style={{ marginBottom: 6 }}><b>{L.service[b.serviceId].name}</b><div className="xs muted">{relDay(b.date, now.today)} · {fmtTime(b.start)} · {L.staff[b.staffId].name.split(' ')[0]}</div></div>)}
            </>}
            <div className="section-title">Actions</div>
            <div className="stack" style={{ gap: 8 }}>
              <button className="btn sm block" onClick={() => setBook({ clientId: client.id, source: 'whatsapp' })}><CalendarPlus size={15} />Book for client</button>
              <button className="btn sm block" onClick={() => nav(`/clients?id=${client.id}`)}><UserRound size={15} />Open profile</button>
            </div>
          </aside>
        )}
      </div>
      {book && <NewBookingModal initial={book} onClose={() => setBook(null)} />}
    </>
  );
}
