import { useState } from 'react';
import { Check, Globe, Pencil, Plus, X } from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Badge, Locked, Modal } from '../components/ui';
import { naira, sum, addDays } from '../lib/format';
import { access, can } from '../lib/permissions';

const SKILL = { massage: 'Massage', prenatal: 'Prenatal', facial: 'Facial', body: 'Body', nails: 'Nails', waxing: 'Waxing', mens: "Men's" };

export default function Catalog() {
  const { state, role, now, run, toast } = useStore();
  const L = useLookups();
  const [edit, setEdit] = useState(null);
  const acc = access(role, 'prices');
  if (!can(role, 'catalog')) return <Locked what="the service catalog" />;
  const cats = [...new Set(state.services.map((s) => s.category))];
  const from = addDays(now.today, -29);
  const sold = (id) => state.bookings.filter((b) => b.serviceId === id && b.status === 'completed' && b.date >= from).length;
  const proposals = state.proposals || [];
  return (
    <>
      <div className="page-head">
        <div><h1 className="page-title">Services & pricing</h1><p className="page-sub">One catalog feeds the front desk and the website — prices and durations never differ</p></div>
        {acc === 'full' && <button className="btn primary" onClick={() => setEdit('new')}><Plus size={16} />New service</button>}
      </div>
      {proposals.filter((p) => p.status === 'pending').length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head"><div className="card-title">Price change proposals</div><Badge tone="warn">{proposals.filter((p) => p.status === 'pending').length}</Badge></div>
          <div className="list mt-8">
            {proposals.filter((p) => p.status === 'pending').map((p) => (
              <div key={p.id} className="list-item">
                <div style={{ flex: 1 }}><div className="small strong">{L.service[p.serviceId].name} {L.service[p.serviceId].duration}</div><div className="xs muted">{naira(p.from)} → {naira(p.to)} · proposed by {L.staff[p.by]?.name}</div></div>
                {acc === 'full' && <>
                  <button className="btn xs primary" onClick={async () => { const r = await run('price.decide', { id: p.id, status: 'approved' }); toast(r.abort ? r.error : 'Price updated on desk and website', r.abort ? 'error' : 'ok'); }}><Check size={12} />Approve</button>
                  <button className="btn xs" aria-label="Reject proposal" onClick={async () => { const r = await run('price.decide', { id: p.id, status: 'rejected' }); toast(r.abort ? r.error : 'Proposal rejected', r.abort ? 'error' : 'ok'); }}><X size={12} /></button>
                </>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="stack">
        {cats.map((cat) => (
          <div key={cat} className="card">
            <div className="card-head"><div className="card-title">{cat}</div><span className="card-sub">{state.services.filter((s) => s.category === cat).length} services</span></div>
            <div className="table-wrap mt-12">
              <table className="table">
                <thead><tr><th>Service</th><th className="r">Duration</th><th className="r">Buffer</th><th className="r">Price</th><th>Skill / room</th><th>Deposit</th><th>Online</th><th className="r">Sold 30d</th><th className="r">Back-bar cost</th>{acc !== 'none' && <th />}</tr></thead>
                <tbody>
                  {state.services.filter((s) => s.category === cat).map((s) => {
                    const cost = sum(s.recipe, (r) => r.qty * (L.product[r.productId]?.cost ?? 0));
                    return (
                      <tr key={s.id}>
                        <td><div className="small strong">{s.name}</div>{s.contraindications.length > 0 && <div className="xs" style={{ color: 'var(--critical)' }}>Avoid: {s.contraindications.join(', ')}</div>}</td>
                        <td className="r num">{s.duration}m</td>
                        <td className="r num muted">{s.buffer}m</td>
                        <td className="r num strong">{naira(s.price)}</td>
                        <td className="small">{SKILL[s.skill]} · {s.roomTypes.join(' / ')}</td>
                        <td>{s.deposit === 'online' ? <Badge tone="info">50% online</Badge> : <span className="xs muted">None</span>}</td>
                        <td>{s.online ? <Badge tone="good"><Globe size={11} />Live</Badge> : <Badge>Hidden</Badge>}</td>
                        <td className="r num">{sold(s.id)}</td>
                        <td className="r num small">{naira(cost)} <span className="xs muted">({((cost / s.price) * 100).toFixed(1)}%)</span></td>
                        {acc !== 'none' && <td className="r"><button className="btn xs" onClick={() => setEdit(s)}><Pencil size={12} />{acc === 'own' ? 'Propose' : 'Edit'}</button></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        <div className="card">
          <div className="card-head"><div className="card-title">Add-ons</div></div>
          <div className="list mt-8">{state.addOns.map((a) => <div key={a.id} className="list-item"><span className="small strong" style={{ flex: 1 }}>{a.name}</span><span className="xs muted">{a.duration ? `+${a.duration} min` : 'No extra time'}</span><span className="num strong small" style={{ width: 90, textAlign: 'right' }}>{naira(a.price)}</span></div>)}</div>
        </div>
      </div>
      {edit === 'new' && <NewService cats={cats} onClose={() => setEdit(null)} />}
      {edit && edit !== 'new' && <EditService s={edit} onClose={() => setEdit(null)} propose={acc === 'own'} />}
    </>
  );
}

function EditService({ s, onClose, propose }) {
  const { run, toast } = useStore();
  const [f, setF] = useState({ price: s.price, duration: s.duration, buffer: s.buffer, online: s.online, deposit: s.deposit, description: s.description ?? '', contraindications: s.contraindications.join(', ') });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = propose
      ? await run('price.propose', { serviceId: s.id, to: Number(f.price) })
      : await run('service.save', { id: s.id, fields: f });
    setBusy(false);
    if (r.abort) return toast(r.error, 'error');
    toast(propose ? 'Price change sent to the owner for approval' : 'Saved · website updated');
    onClose();
  };
  return (
    <Modal title={`${propose ? 'Propose price' : 'Edit'} · ${s.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{propose ? 'Send proposal' : 'Save'}</button></>}>
      <div className="form-grid">
        <div className="field"><label>Price (₦)</label><input className="input num" type="number" step="500" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        {!propose && <>
          <div className="field"><label>Duration (min)</label><input className="input num" type="number" step="15" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} /></div>
          <div className="field"><label>Clean-up buffer (min)</label><input className="input num" type="number" step="5" value={f.buffer} onChange={(e) => setF({ ...f, buffer: e.target.value })} /></div>
          <div className="field"><label>Deposit rule</label><select className="select" value={f.deposit} onChange={(e) => setF({ ...f, deposit: e.target.value })}><option value="online">50% for online bookings</option><option value="none">No deposit</option></select></div>
          <div className="field full"><label>Website description</label><textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What to expect, benefits, who it suits…" /></div>
          <div className="field full"><label>Avoid when the client has (comma-separated)</label><input className="input" value={f.contraindications} onChange={(e) => setF({ ...f, contraindications: e.target.value })} placeholder="e.g. pregnancy, high blood pressure" /></div>
          <label className="check full"><input type="checkbox" checked={f.online} onChange={(e) => setF({ ...f, online: e.target.checked })} />Bookable online</label>
        </>}
      </div>
      <p className="hint mt-12">{propose ? 'Managers can propose prices; the owner approves.' : 'Price changes are recorded in the audit log with before and after values.'}</p>
    </Modal>
  );
}

const ROOM_TYPES = [['massage', 'Massage room'], ['facial', 'Facial suite'], ['couples', 'Couples suite'], ['treatment', 'Wax & body room'], ['nails', 'Nail station']];

function NewService({ cats, onClose }) {
  const { run, toast } = useStore();
  const [f, setF] = useState({ name: '', category: cats[0] ?? '', newCat: '', skill: 'massage', roomTypes: ['massage'], price: '', duration: 60, buffer: 15, deposit: 'online', online: true, description: '', contraindications: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleRoom = (t) => setF({ ...f, roomTypes: f.roomTypes.includes(t) ? f.roomTypes.filter((x) => x !== t) : [...f.roomTypes, t] });
  const save = async () => {
    setBusy(true);
    const r = await run('service.save', { fields: { ...f, category: f.category === '__new' ? f.newCat : f.category } });
    setBusy(false);
    if (r.abort) return setErr(r.error);
    toast(`${f.name} added · ${f.online ? 'live on the website' : 'desk only'}`);
    onClose();
  };
  return (
    <Modal title="New service" sub="It appears on the front desk straight away, and on the website if bookable online." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim() || !f.price || !f.roomTypes.length} onClick={save}>Add service</button></>}>
      <div className="form-grid">
        <div className="field full"><label htmlFor="ns-n">Name</label><input id="ns-n" className="input" value={f.name} onChange={set('name')} autoFocus placeholder="e.g. Bamboo Massage" /></div>
        <div className="field"><label htmlFor="ns-c">Category</label><select id="ns-c" className="select" value={f.category} onChange={set('category')}>{cats.map((c) => <option key={c}>{c}</option>)}<option value="__new">New category…</option></select></div>
        {f.category === '__new' ? <div className="field"><label htmlFor="ns-nc">New category name</label><input id="ns-nc" className="input" value={f.newCat} onChange={set('newCat')} /></div> : <div />}
        <div className="field"><label htmlFor="ns-s">Therapist skill needed</label><select id="ns-s" className="select" value={f.skill} onChange={set('skill')}>{Object.entries(SKILL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="field"><label htmlFor="ns-p">Price (₦)</label><input id="ns-p" className="input num" type="number" step="500" value={f.price} onChange={set('price')} /></div>
        <div className="field"><label htmlFor="ns-d">Duration (min)</label><input id="ns-d" className="input num" type="number" step="15" value={f.duration} onChange={set('duration')} /></div>
        <div className="field"><label htmlFor="ns-b">Clean-up buffer (min)</label><input id="ns-b" className="input num" type="number" step="5" value={f.buffer} onChange={set('buffer')} /></div>
        <div className="field full"><label>Rooms it can use</label>
          <div className="quick">{ROOM_TYPES.map(([k, v]) => <button key={k} type="button" className={`chip ${f.roomTypes.includes(k) ? 'on' : ''}`} aria-pressed={f.roomTypes.includes(k)} onClick={() => toggleRoom(k)}>{v}</button>)}</div></div>
        <div className="field"><label htmlFor="ns-dep">Deposit rule</label><select id="ns-dep" className="select" value={f.deposit} onChange={set('deposit')}><option value="online">50% for online bookings</option><option value="none">No deposit</option></select></div>
        <div className="field"><label htmlFor="ns-ci">Avoid when the client has</label><input id="ns-ci" className="input" value={f.contraindications} onChange={set('contraindications')} placeholder="pregnancy, …" /></div>
        <div className="field full"><label htmlFor="ns-desc">Website description</label><textarea id="ns-desc" className="textarea" value={f.description} onChange={set('description')} /></div>
        <label className="check full"><input type="checkbox" checked={f.online} onChange={set('online')} />Bookable online</label>
      </div>
      {err && <div className="callout critical mt-12" role="alert">{err}</div>}
    </Modal>
  );
}
