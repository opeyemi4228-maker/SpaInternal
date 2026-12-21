'use client';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, Trash2, Wifi } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { naira } from '../lib/format';
import { Drawer } from './ui';

const LABELS = {
  'booking.create': 'New booking', 'booking.createGroup': 'Group booking', 'booking.reschedule': 'Booking moved', 'booking.status': 'Booking updated', 'booking.checkIn': 'Client checked in',
  'sale.checkout': 'Sale', 'sale.refund': 'Refund', 'client.save': 'Client details', 'lead.save': 'Lead', 'lead.stage': 'Lead moved', 'lead.convert': 'Lead became a client',
  'task.save': 'Task', 'task.status': 'Task updated', 'attendance.clock': 'Clock in / out', 'leave.request': 'Leave request', 'stock.adjust': 'Stock adjusted', 'stock.count': 'Stock count',
  'consent.record': 'Consent form', 'treatment.save': 'Treatment note', 'plan.save': 'Treatment plan', 'plan.status': 'Treatment plan updated', 'room.status': 'Room updated', 'po.receive': 'Delivery received', 'cashup.submit': 'Cash-up', 'order.advance': 'Online order updated',
};
const nice = (n) => LABELS[n] ?? n.replace('.', ': ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** The connection button in the top bar, and the list of work waiting to reach the server. */
export default function SyncStatus() {
  const { conn, queue } = useStore();
  const [open, setOpen] = useState(false);
  const refused = queue.filter((q) => q.error).length;
  const waiting = queue.length - refused;
  const [tone, Icon, text] = refused ? ['bad', AlertTriangle, `${refused} to fix`]
    : conn === 'syncing' ? ['info', RefreshCw, 'Saving…']
      : conn === 'offline' ? ['warn', CloudOff, waiting ? `Offline · ${waiting} waiting` : 'Offline']
        : ['good', Wifi, 'Online'];
  return (
    <>
      <button type="button" className={`sync-pill ${tone}`} onClick={() => setOpen(true)} aria-label={`Connection: ${text}`}>
        <Icon size={15} className={conn === 'syncing' ? 'spin' : ''} /><span>{text}</span>
      </button>
      {open && <SyncDrawer onClose={() => setOpen(false)} />}
    </>
  );
}

function SyncDrawer({ onClose }) {
  const { conn, queue, syncNow, retryQueued, discardQueued } = useStore();
  const L = useLookups();
  const [sure, setSure] = useState(null);
  const [busy, setBusy] = useState(false);
  const refused = queue.filter((q) => q.error);
  const waiting = queue.filter((q) => !q.error);
  const describe = (q) => {
    const a = q.args || {};
    const who = L.client[a.clientId]?.name ?? a.fields?.name ?? a.fields?.title;
    const paid = (a.payments || []).reduce((t, p) => t + (Number(p.amount) || 0), 0) || Number(a.amount) || 0;
    return [who, paid ? naira(paid) : null, new Date(q.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ');
  };
  const go = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  return (
    <Drawer title="Connection" onClose={onClose}
      footer={<button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy || conn === 'syncing'} onClick={() => go(syncNow)}><RefreshCw size={15} />{conn === 'offline' ? 'Try to connect now' : 'Refresh now'}</button>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className={`sync-state ${conn === 'live' ? 'good' : 'warn'}`}>
          {conn === 'live' ? <CheckCircle2 size={22} /> : <CloudOff size={22} />}
          <div><b>{conn === 'live' ? 'You’re online' : conn === 'syncing' ? 'Sending your saved work' : 'You’re working offline'}</b>
            <p>{conn === 'live' ? 'Everything you do is saved to the server and shows on every screen.' : 'Keep working: book, sell, check in, add clients. It’s saved on this device and sent when the connection is back. Don’t clear this device’s data until then.'}</p></div>
        </div>
        {refused.length > 0 && (
          <section><p className="cx-section-label">Needs your attention</p>
            <p className="small muted">These were done offline but the server couldn’t accept them, for example because someone else booked the same time.</p>
            <div className="stack mt-8" style={{ gap: 10 }}>{refused.map((q) => (
              <div key={q.n} className="sync-item bad"><b>{nice(q.name)}</b><small>{describe(q)}</small><p>{q.error}</p>
                {sure === q.n
                  ? <div className="row wrap" style={{ gap: 6 }}><span className="small strong">Delete it for good?</span><button className="btn sm danger" onClick={() => go(() => discardQueued(q))}>Yes, delete</button><button className="btn sm" onClick={() => setSure(null)}>Keep</button></div>
                  : <div className="row" style={{ gap: 6 }}><button className="btn sm primary" disabled={busy || conn !== 'live'} onClick={() => go(() => retryQueued(q))}>Try again</button><button className="btn sm ghost" onClick={() => setSure(q.n)}><Trash2 size={13} />Delete</button></div>}
              </div>))}</div>
          </section>
        )}
        {waiting.length > 0 && (
          <section><p className="cx-section-label">Waiting to be sent ({waiting.length})</p>
            <div className="stack mt-8" style={{ gap: 8 }}>{waiting.map((q) => <div key={q.n} className="sync-item"><b>{nice(q.name)}</b><small>{describe(q)}</small></div>)}</div>
          </section>
        )}
        <section><p className="cx-section-label">Needs a connection</p>
          <p className="small muted">Manager PIN approvals, staff accounts, settings, sending campaigns, and closing or approving commissions.</p></section>
      </div>
    </Drawer>
  );
}
