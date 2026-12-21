'use client';
import { nowTs } from '../lib/clock';
import { useState } from 'react';
import { useSearchParams } from '../lib/router';
import { AlertTriangle, Check, ClipboardCheck, DoorOpen, Droplets, Plus, Sparkles, Thermometer, Wrench } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Empty, Locked, Modal, Tabs } from '../components/ui';
import { ago, fmtDateTime, fmtTime } from '../lib/format';
import { can, canEdit } from '../lib/permissions';
import { ROOM_LABEL, ROOM_TONE } from './Dashboard';

const ROOM_COLOR = { available: 'var(--good)', in_use: 'var(--info)', needs_cleaning: 'var(--warn)', out_of_order: 'var(--critical)' };
const RANGES = {
  Jacuzzi: { chlorine: [1, 3, 'ppm'], ph: [7.2, 7.8, ''], temp: [36, 39, '°C'] },
  Sauna: { temp: [70, 90, '°C'] },
  'Steam room': { temp: [40, 46, '°C'] },
};
const TURNOVER = ['Linen changed', 'Surfaces disinfected', 'Oils & products restocked', 'Floor cleaned', 'Temperature & lighting reset', 'Robe & slippers set out'];
const DAILY = {
  Opening: ['Lights, music and diffusers on', 'Jacuzzi chlorine & pH tested', 'Sauna and steam pre-heated', 'Reception float counted (₦50,000)', 'Refreshment station stocked', 'Treatment rooms inspected'],
  Closing: ['All rooms turned over', 'Laundry bagged and logged', 'Wet area shut down and covered', 'Bins emptied', 'Cash-up completed', 'Alarm set and doors locked'],
};

export default function Rooms() {
  const { role } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'board';
  if (!can(role, 'rooms')) return <Locked what="rooms & facilities" />;
  return (
    <>
      <div className="page-head"><div><h1 className="page-title">Rooms & facilities</h1><p className="page-sub">Room status, wet-area safety logs, maintenance and inspection-ready checklists</p></div></div>
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ id: 'board', label: 'Status board' }, { id: 'wet', label: 'Wet-area logs' }, { id: 'tickets', label: 'Maintenance' }, { id: 'checklists', label: 'Checklists' }, { id: 'equipment', label: 'Equipment' }]} />
      {tab === 'board' && <Board />}
      {tab === 'wet' && <WetLogs />}
      {tab === 'tickets' && <Tickets />}
      {tab === 'checklists' && <Checklists />}
      {tab === 'equipment' && <Equipment />}
    </>
  );
}

function Board() {
  const { state, now, run, toast, role } = useStore();
  const L = useLookups();
  const [turn, setTurn] = useState(null);
  const editable = canEdit(role, 'rooms') && role !== 'therapist';
  const setStatus = async (id, status) => {
    const r = await run('room.status', { id, status });
    if (r.abort) return toast(r.error, 'error');
    toast(`${L.room[id].name}: ${ROOM_LABEL[status]}`);
  };
  const total = state.rooms.length;
  return (
    <>
      <div className="room-summary">
        {Object.keys(ROOM_LABEL).map((k) => {
          const n = state.rooms.filter((r) => r.status === k).length;
          return (
            <div key={k} className="card stat" style={{ '--rc': ROOM_COLOR[k] }}>
              <div className="stat-label"><span className="stat-dot" />{ROOM_LABEL[k]}</div>
              <div className="stat-value num">{n}<span className="muted" style={{ fontSize: '0.5em', letterSpacing: 0, marginLeft: 4 }}>/ {total}</span></div>
              <div className="meter"><span style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></div>
            </div>
          );
        })}
      </div>
      <div className="room-grid">
        {state.rooms.map((r) => {
          const todays = state.bookings.filter((b) => b.roomId === r.id && b.date === now.today && !['cancelled', 'no_show'].includes(b.status)).sort((a, b) => a.start - b.start);
          const current = todays.find((b) => b.status === 'in_treatment');
          const next = todays.find((b) => b.start > now.mins && ['booked', 'confirmed', 'checked_in', 'pending'].includes(b.status));
          const ticket = state.tickets.find((t) => t.target === r.id && t.status !== 'fixed');
          const soon = next && next.start - now.mins <= 30;
          return (
            <div key={r.id} className="card room-card" style={{ '--rc': ROOM_COLOR[r.status] }}>
              <div className="room-head">
                <span className="room-icon"><DoorOpen size={18} /></span>
                <div style={{ minWidth: 0 }}><div className="room-name">{r.name}</div><div className="xs muted">{r.label}</div></div>
                <Badge tone={ROOM_TONE[r.status]} dot>{ROOM_LABEL[r.status]}</Badge>
              </div>
              <div className="room-slots">
                <div className={`room-slot ${current ? 'live' : ''}`}>
                  <span>Now</span>
                  {current ? <><b>{L.client[current.clientId].name}</b><small>{L.service[current.serviceId].name} · ends {fmtTime(current.start + current.duration)}</small></> : <><b>Free</b><small>Nothing running</small></>}
                </div>
                <div className="room-slot">
                  <span>Next{soon ? ` · in ${next.start - now.mins} min` : ''}</span>
                  {next ? <><b>{fmtTime(next.start)}</b><small>{L.client[next.clientId].name}</small></> : <><b>—</b><small>No more today</small></>}
                </div>
              </div>
              <div className="room-day" title={`${todays.length} treatments today`}>
                {todays.length ? todays.map((b) => <i key={b.id} className={b.status === 'completed' ? 'done' : b.status === 'in_treatment' ? 'live' : 'up'} />) : <i />}
                <em>{todays.length} today</em>
              </div>
              {ticket && <div className="callout warn" style={{ padding: '9px 12px' }}><Wrench size={14} />{ticket.title}</div>}
              {editable && (
                <div className="room-actions">
                  {r.status === 'needs_cleaning' && <button className="btn sm primary" onClick={() => setTurn(r)}><Sparkles size={14} />Turnover done</button>}
                  {r.status === 'available' && <button className="btn sm" onClick={() => setStatus(r.id, 'needs_cleaning')}>Needs cleaning</button>}
                  {r.status !== 'out_of_order' ? <button className="btn sm danger" onClick={() => setStatus(r.id, 'out_of_order')}>Out of order</button>
                    : <button className="btn sm primary" onClick={() => setStatus(r.id, 'available')}>Back in service</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {turn && <TurnoverModal room={turn} onClose={() => setTurn(null)} />}
    </>
  );
}

function TurnoverModal({ room, onClose }) {
  const { run, toast } = useStore();
  const [done, setDone] = useState([]);
  return (
    <Modal size="sm" title={`Turnover · ${room.name}`} sub="Complete every step before the room goes back to Available." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={done.length < TURNOVER.length} onClick={async () => {
        const r = await run('room.turnover', { id: room.id, items: TURNOVER });
        if (r.abort) return toast(r.error, 'error');
        toast(`${room.name} is ready`); onClose();
      }}><Check size={16} />Room ready</button></>}>
      <div className="stack" style={{ gap: 10 }}>
        {TURNOVER.map((t) => <label key={t} className="check"><input type="checkbox" checked={done.includes(t)} onChange={(e) => setDone((d) => (e.target.checked ? [...d, t] : d.filter((x) => x !== t)))} />{t}</label>)}
      </div>
    </Modal>
  );
}

const inRange = (area, k, v) => { const r = RANGES[area]?.[k]; return !r || (v >= r[0] && v <= r[1]); };

function WetLogs() {
  const { state, run, toast, role } = useStore();
  const L = useLookups();
  const [area, setArea] = useState('Jacuzzi');
  const [f, setF] = useState({ chlorine: '', ph: '', temp: '' });
  const editable = role === 'attendant' || role === 'manager' || role === 'owner';
  const fields = Object.keys(RANGES[area]);
  const bad = fields.filter((k) => f[k] !== '' && !inRange(area, k, Number(f[k])));
  const save = async () => {
    const r = await run('wet.log', { area, ...Object.fromEntries(fields.map((k) => [k, f[k]])) });
    if (r.abort) return toast(r.error, 'error');
    toast(bad.length ? `Logged · out of range: ${bad.join(', ')} — manager alerted` : `${area} reading logged`, bad.length ? 'error' : 'ok');
    setF({ chlorine: '', ph: '', temp: '' });
  };
  const logs = [...state.wetLogs].sort((a, b) => b.ts - a.ts).slice(0, 30);
  return (
    <div className="grid g-main">
      <div className="card">
        <div className="card-head"><div><div className="card-title">Readings</div><div className="card-sub">Out-of-range values alert the manager immediately</div></div></div>
        <div className="table-wrap mt-12">
          <table className="table">
            <thead><tr><th>Time</th><th>Area</th><th className="r">Chlorine</th><th className="r">pH</th><th className="r">Temp</th><th>By</th></tr></thead>
            <tbody>
              {logs.map((l) => {
                const cell = (k, unit) => (l[k] == null ? <span className="muted">—</span> : <span style={{ color: inRange(l.area, k, l[k]) ? undefined : 'var(--critical)', fontWeight: inRange(l.area, k, l[k]) ? 400 : 700 }}>{l[k]}{unit}{!inRange(l.area, k, l[k]) && ' ⚠︎'}</span>);
                return (
                  <tr key={l.id}>
                    <td className="nowrap small">{fmtDateTime(l.ts)}</td><td className="strong">{l.area}</td>
                    <td className="r num">{cell('chlorine', ' ppm')}</td><td className="r num">{cell('ph', '')}</td><td className="r num">{cell('temp', '°C')}</td>
                    <td className="small muted">{L.staff[l.by]?.name.split(' ')[0]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="stack">
        {editable && (
          <div className="card">
            <div className="card-head"><div className="card-title">Log a reading</div></div>
            <div className="card-body">
              <div className="seg" style={{ marginBottom: 14 }}>{Object.keys(RANGES).map((a) => <button key={a} className={area === a ? 'on' : ''} onClick={() => setArea(a)}>{a}</button>)}</div>
              <div className="form-grid">
                {fields.map((k) => (
                  <div key={k} className="field">
                    <label>{k === 'ph' ? 'pH' : k[0].toUpperCase() + k.slice(1)} <span className="muted">({RANGES[area][k][0]}–{RANGES[area][k][1]}{RANGES[area][k][2]})</span></label>
                    <input className="input" type="number" step="0.1" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} style={{ borderColor: bad.includes(k) ? 'var(--critical)' : undefined }} />
                  </div>
                ))}
              </div>
              {bad.length > 0 && <div className="callout critical mt-12"><AlertTriangle size={16} />Out of range. Close the area to guests and adjust before re-testing.</div>}
              <button className="btn primary mt-12" disabled={fields.some((k) => f[k] === '')} onClick={save}><Droplets size={16} />Save reading</button>
            </div>
          </div>
        )}
        <div className="card">
          <div className="card-head"><div className="card-title">Latest</div></div>
          <div className="card-body">
            {Object.keys(RANGES).map((a) => {
              const l = [...state.wetLogs].filter((x) => x.area === a).sort((x, y) => y.ts - x.ts)[0];
              const ok = l && Object.keys(RANGES[a]).every((k) => inRange(a, k, l[k]));
              return (
                <div key={a} className="row between" style={{ padding: '8px 0' }}>
                  <div className="row"><Thermometer size={16} className="muted" /><div><div className="small strong">{a}</div><div className="xs muted">{l ? `${ago(l.ts, nowTs())} · ${Object.keys(RANGES[a]).map((k) => `${l[k]}${RANGES[a][k][2]}`).join(' · ')}` : 'No reading'}</div></div></div>
                  <Badge tone={ok ? 'good' : 'critical'}>{ok ? 'In range' : 'Check'}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Tickets() {
  const { state, run, toast, user } = useStore();
  const L = useLookups();
  const act = async (name, args, msg) => { const r = await run(name, args); if (r.abort) return toast(r.error, 'error'); if (msg) toast(msg); };
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ target: state.rooms[0].id, title: '', priority: 'medium' });
  const FLOW = { open: 'in_progress', in_progress: 'fixed' };
  const LBL = { open: 'Open', in_progress: 'In progress', fixed: 'Fixed' };
  return (
    <div className="card">
      <div className="card-head"><div className="card-title">Maintenance tickets</div><button className="btn sm primary" onClick={() => setAdding(true)}><Plus size={14} />Report issue</button></div>
      <div className="list mt-8">
        {[...state.tickets].sort((a, b) => (a.status === 'fixed') - (b.status === 'fixed') || b.createdAt - a.createdAt).map((t) => (
          <div key={t.id} className="list-item" style={{ alignItems: 'flex-start' }}>
            <Wrench size={18} className="muted" style={{ marginTop: 2 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row wrap"><span className="small strong">{t.title}</span><Badge tone={t.priority === 'high' ? 'critical' : t.priority === 'medium' ? 'warn' : ''}>{t.priority}</Badge></div>
              <div className="xs muted">{L.room[t.target]?.name} · reported {ago(t.createdAt, nowTs())} · {t.assignee ? `assigned to ${L.staff[t.assignee]?.name}` : 'unassigned'}</div>
              {t.notes && <div className="xs ink-2 mt-8" style={{ marginTop: 4 }}>{t.notes}</div>}
            </div>
            <Badge tone={t.status === 'fixed' ? 'good' : t.status === 'in_progress' ? 'info' : 'warn'}>{LBL[t.status]}</Badge>
            {!t.assignee && t.status !== 'fixed' && <button className="btn xs" onClick={() => act('ticket.take', { id: t.id }, 'Ticket assigned to you')}>Take it</button>}
            {FLOW[t.status] && <button className="btn xs" onClick={() => act('ticket.advance', { id: t.id }, `Ticket ${LBL[FLOW[t.status]].toLowerCase()}`)}>Mark {LBL[FLOW[t.status]].toLowerCase()}</button>}
          </div>
        ))}
      </div>
      {adding && (
        <Modal size="sm" title="Report an issue" onClose={() => setAdding(false)} footer={<><button className="btn" onClick={() => setAdding(false)}>Cancel</button><button className="btn primary" disabled={!f.title.trim()} onClick={async () => {
          const r = await run('ticket.create', f);
          if (r.abort) return toast(r.error, 'error');
          toast('Ticket created. High-priority ones show in managers’ alerts'); setAdding(false); setF({ ...f, title: '' });
        }}>Create ticket</button></>}>
          <div className="stack" style={{ gap: 12 }}>
            <div className="field"><label>Room / area</label><select className="select" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>{state.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.label}</option>)}</select></div>
            <div className="field"><label>What’s wrong?</label><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></div>
            <div className="field"><label>Priority</label><select className="select" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High — affects guests</option></select></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Checklists() {
  const { state, now, run, toast } = useStore();
  const L = useLookups();
  const [ticks, setTicks] = useState({});
  const signed = (type) => state.checklists.find((c) => c.type === type && new Date(c.ts).toDateString() === new Date().toDateString());
  return (
    <div className="grid g-2">
      {Object.entries(DAILY).map(([type, items]) => {
        const s = signed(type);
        const t = ticks[type] || [];
        return (
          <div key={type} className="card">
            <div className="card-head"><div className="card-title"><ClipboardCheck size={16} style={{ verticalAlign: -3 }} /> {type} checklist</div>{s ? <Badge tone="good">Signed by {L.staff[s.by]?.name.split(' ')[0]}</Badge> : <Badge tone="warn">Due</Badge>}</div>
            <div className="card-body stack" style={{ gap: 10 }}>
              {items.map((i) => <label key={i} className="check"><input type="checkbox" disabled={!!s} checked={!!s || t.includes(i)} onChange={(e) => setTicks((x) => ({ ...x, [type]: e.target.checked ? [...t, i] : t.filter((y) => y !== i) }))} />{i}</label>)}
              {!s && <button className="btn primary" disabled={t.length < items.length} onClick={async () => { const r = await run('checklist.sign', { type, items }); toast(r.abort ? r.error : `${type} checklist signed off`, r.abort ? 'error' : 'ok'); }}><Check size={16} />Sign off</button>}
            </div>
          </div>
        );
      })}
      <div className="card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-head"><div className="card-title">Recent turnovers</div></div>
        <div className="list mt-8">
          {state.checklists.filter((c) => c.type === 'Turnover').slice(0, 8).map((c) => <div key={c.id} className="list-item small"><Sparkles size={14} className="muted" />{L.room[c.roomId]?.name} · {L.staff[c.by]?.name} · {fmtDateTime(c.ts)}</div>)}
          {!state.checklists.some((c) => c.type === 'Turnover') && <div className="empty small">No turnovers logged yet today.</div>}
        </div>
      </div>
    </div>
  );
}

/** Machines a treatment needs. A slot is only offered when one is free. */
function Equipment() {
  const { state, role, run, toast } = useStore();
  const [edit, setEdit] = useState(null);
  const manager = role === 'owner' || role === 'manager';
  const list = state.equipment || [];
  const branch = (id) => state.branches?.find((b) => b.id === id)?.short ?? '—';
  const usedBy = (id) => state.services.filter((s) => (s.equipment || []).includes(id));
  const toggle = async (e) => { const r = await run('equipment.save', { id: e.id, fields: { ...e, status: e.status === 'ok' ? 'out_of_order' : 'ok' } }); if (r.abort) return toast(r.error, 'error'); toast(e.status === 'ok' ? `${e.name} marked out of order: its treatments can’t be booked` : `${e.name} back in service`); };
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Equipment</div><div className="card-sub">Before a slot is offered, the booking checks the therapist, the room and the equipment the treatment needs.</div></div>
        {manager && <button className="btn sm primary" onClick={() => setEdit({})}><Plus size={14} />Add equipment</button>}
      </div>
      <div className="list mt-8">
        {list.map((e) => {
          const svcs = usedBy(e.id);
          return (
            <div key={e.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <Wrench size={18} className="muted" style={{ marginTop: 2 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="small strong">{e.name} <span className="xs muted">× {e.qty} · {branch(e.branchId)}</span></div>
                <div className="xs muted">{svcs.length ? `Needed for ${[...new Set(svcs.map((s) => s.name))].join(', ')}` : 'Not linked to any treatment yet. Link it in Services & pricing.'}</div>
                {e.note && <div className="xs ink-2">{e.note}</div>}
              </div>
              <Badge tone={e.status === 'ok' ? 'good' : 'critical'} dot>{e.status === 'ok' ? 'Working' : 'Out of order'}</Badge>
              {manager && <button className="btn xs" onClick={() => toggle(e)}>{e.status === 'ok' ? 'Out of order' : 'Fixed'}</button>}
              {manager && <button className="btn xs ghost" onClick={() => setEdit(e)}>Edit</button>}
            </div>
          );
        })}
        {!list.length && <Empty title="No equipment yet" />}
      </div>
      {edit && <EquipmentModal e={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EquipmentModal({ e, onClose }) {
  const { state, run, toast } = useStore();
  const [f, setF] = useState({ name: e?.name ?? '', qty: e?.qty ?? 1, branchId: e?.branchId ?? 'br_spa', status: e?.status ?? 'ok', note: e?.note ?? '' });
  const save = async () => { const r = await run('equipment.save', { id: e?.id, fields: f }); if (r.abort) return toast(r.error, 'error'); toast(e ? 'Equipment updated' : 'Equipment added'); onClose(); };
  const remove = async () => { if (!window.confirm(`Remove ${e.name}? Treatments that needed it will no longer check it.`)) return; const r = await run('equipment.save', { id: e.id, remove: true }); if (r.abort) return toast(r.error, 'error'); toast('Removed'); onClose(); };
  return (
    <Modal size="sm" title={e ? `Edit ${e.name}` : 'Add equipment'} onClose={onClose}
      footer={<>{e && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={remove}>Remove</button>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim()} onClick={save}>Save</button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="eq-n">Name</label><input id="eq-n" className="input" value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} autoFocus /></div>
        <div className="form-grid">
          <div className="field"><label htmlFor="eq-q">How many</label><input id="eq-q" className="input num" type="number" min="1" max="50" value={f.qty} onChange={(x) => setF({ ...f, qty: x.target.value })} /></div>
          <div className="field"><label htmlFor="eq-b">Branch</label><select id="eq-b" className="select" value={f.branchId} onChange={(x) => setF({ ...f, branchId: x.target.value })}>{(state.branches || []).map((b) => <option key={b.id} value={b.id}>{b.short}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="eq-o">Note (optional)</label><input id="eq-o" className="input" value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} placeholder="e.g. Service due in March" /></div>
      </div>
    </Modal>
  );
}
