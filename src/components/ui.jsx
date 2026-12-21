import { useEffect, useRef, useState } from 'react';
import { X, Lock, Inbox, CheckCircle2, AlertTriangle } from 'lucide-react';
import { avatarColor, initials, naira } from '../lib/format';
import { STATUS } from '../lib/availability';
import { useStore } from '../store/store';

export function Badge({ tone = '', dot, children, title }) {
  return <span className={`badge ${tone}`} title={title}>{dot && <span className="dot" />}{children}</span>;
}

export function StatusBadge({ status }) {
  const s = STATUS[status] ?? { label: status, tone: '' };
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

export function Avatar({ name, size = '' }) {
  return <span className={`avatar ${size}`} style={{ background: avatarColor(name) }} aria-hidden>{initials(name)}</span>;
}

export function Person({ name, sub, size, right }) {
  return (
    <div className="person">
      <Avatar name={name} size={size} />
      <div style={{ minWidth: 0 }}>
        <div className="person-name truncate">{name}{right}</div>
        {sub && <div className="person-sub truncate">{sub}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, foot, icon: Icon, children }) {
  return (
    <div className="card stat">
      <div className="stat-label">{Icon && <Icon size={14} />}{label}</div>
      <div className="stat-value">{value}</div>
      {children}
      {foot && <div className="stat-foot">{foot}</div>}
    </div>
  );
}

export function Delta({ value, suffix = '%', invert }) {
  if (value == null || !isFinite(value)) return null;
  const up = value >= 0;
  const good = invert ? !up : up;
  return <span className={`delta ${good ? 'up' : 'down'}`}>{up ? '▲' : '▼'} {Math.abs(value).toFixed(0)}{suffix}</span>;
}

export function Empty({ icon: Icon = Inbox, title, children }) {
  return (
    <div className="empty">
      <Icon size={36} strokeWidth={1.5} />
      <div className="strong ink-2">{title}</div>
      {children && <div className="small mt-8">{children}</div>}
    </div>
  );
}

function useEsc(onClose) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Modal({ title, sub, onClose, children, footer, size = '' }) {
  useEsc(onClose);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {sub && <div className="muted small mt-8" style={{ marginTop: 2 }}>{sub}</div>}
          </div>
          <button className="btn ghost icon sm" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </>
  );
}

export function Drawer({ title, sub, onClose, children, footer, head }) {
  useEsc(onClose);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 16 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            {head ?? <><div className="modal-title">{title}</div>{sub && <div className="muted small">{sub}</div>}</>}
          </div>
          <button className="btn ghost icon sm" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body" style={{ paddingTop: 16 }}>{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </aside>
    </>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist" ref={(el) => { const on = el?.querySelector('.tab.on'); if (on && el.dataset.on !== value) { el.dataset.on = value; el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; } }}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}{t.count != null && <Badge tone={value === t.id ? 'brand' : ''}>{t.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

export function Seg({ options, value, onChange }) {
  return (
    <div className="seg" role="group">
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} aria-pressed={value === o.value}>{o.label}</button>
      ))}
    </div>
  );
}

/** Manager PIN approval. The PIN is checked by the server; every approval is audited. */
export function PinModal({ reason, error, onSubmit, onClose }) {
  const [pin, setPin] = useState(['', '', '', '']);
  const [busy, setBusy] = useState(false);
  const refs = [useRef(), useRef(), useRef(), useRef()];
  useEffect(() => { refs[0].current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i, v) => {
    const d = v.replace(/\D/g, '').slice(-1);
    const next = [...pin]; next[i] = d; setPin(next);
    if (d && i < 3) refs[i + 1].current?.focus();
    if (d && i === 3 && !busy) { setBusy(true); onSubmit(next.join('')); }
  };
  return (
    <Modal size="sm" title="Manager approval" sub={reason} onClose={onClose}>
      <div className="row" style={{ justifyContent: 'center', color: 'var(--ink-3)' }}><Lock size={16} /> A manager or the owner enters their PIN</div>
      <div className="pin-pad">
        {pin.map((d, i) => (
          <input key={i} ref={refs[i]} className="input" inputMode="numeric" type="password" value={d} aria-label={`PIN digit ${i + 1}`} disabled={busy}
            onChange={(e) => set(i, e.target.value)} onKeyDown={(e) => e.key === 'Backspace' && !d && i > 0 && refs[i - 1].current?.focus()} />
        ))}
      </div>
      {error && <div className="callout critical" style={{ justifyContent: 'center' }} role="alert">{error}</div>}
      <p className="hint" style={{ textAlign: 'center' }}>The approver’s name is written to the audit log.</p>
    </Modal>
  );
}

/** The one PIN prompt the store opens when the server asks for approval. */
export function PinPrompt() {
  const { pinAsk } = useStore();
  if (!pinAsk) return null;
  return <PinModal key={pinAsk.id} reason={pinAsk.reason} error={pinAsk.error} onSubmit={(pin) => pinAsk.resolve(pin)} onClose={() => pinAsk.resolve(null)} />;
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          {t.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}<span>{t.text}</span>
          {t.action && <button type="button" className="toast-act" onClick={() => { t.close(); t.action.onClick(); }}>{t.action.label}</button>}
          <button type="button" className="toast-x" aria-label="Dismiss" onClick={t.close}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

export function Locked({ what = 'this area' }) {
  const { role } = useStore();
  return (
    <div className="card locked">
      <Lock size={32} strokeWidth={1.5} />
      <div className="strong ink-2" style={{ fontSize: 16 }}>No access to {what}</div>
      <div className="small">Your role ({role}) cannot open this page. Switch role from the menu at the top right to explore.</div>
    </div>
  );
}

/**
 * Single-series vertical bar chart with per-bar hover tooltip and a recessive grid.
 * data: [{ label, value, sub?, highlight? }]
 */
export function BarChart({ data, height = 220, format = naira, ariaLabel }) {
  const ref = useRef();
  const [w, setW] = useState(600);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const pad = { l: 46, r: 6, t: 10, b: 26 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = niceMax(max);
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const bw = iw / data.length;
  const barW = Math.max(3, Math.min(28, bw - 4));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * nice);
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 56)));
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" width={w} height={height} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => {
          const y = pad.t + ih - (t / nice) * ih;
          return (
            <g key={t}>
              <line className="grid-line" x1={pad.l} x2={w - pad.r} y1={y} y2={y} />
              <text x={pad.l - 8} y={y + 4} textAnchor="end">{format(t, { compact: true })}</text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.value / nice) * ih;
          const x = pad.l + i * bw + (bw - barW) / 2;
          const y = pad.t + ih - h;
          const r = Math.min(4, barW / 2, h);
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={ih} fill="transparent" />
              {h > 0 && <path className={`bar ${d.highlight ? 'today' : ''} ${hover != null && hover !== i ? 'dim' : ''}`}
                d={roundedTop(x, y, barW, h, r)} />}
              {i % every === 0 && <text x={x + barW / 2} y={height - 8} textAnchor="middle">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: pad.l + hover * bw + bw / 2, top: pad.t + ih - (data[hover].value / nice) * ih }}>
          <b>{format(data[hover].value)}</b>{data[hover].sub ?? data[hover].label}
        </div>
      )}
    </div>
  );
}

function roundedTop(x, y, w, h, r) {
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** Horizontal bars (ranked magnitude), labelled directly. */
export function HBars({ rows, format = naira, labelWidth = 120 }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      {rows.map((r) => (
        <div key={r.label} className="hbar" style={{ gridTemplateColumns: `${labelWidth}px 1fr 76px` }} title={`${r.label}: ${format(r.value)}`}>
          <span className="truncate ink-2">{r.label}</span>
          <div className="hbar-track"><span style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <span className="num r strong" style={{ textAlign: 'right' }}>{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

export function Meter({ value, tone }) {
  const color = tone === 'warn' ? 'var(--warn)' : tone === 'critical' ? 'var(--critical)' : undefined;
  return <div className="meter" role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.min(100, value)}%`, background: color }} /></div>;
}
