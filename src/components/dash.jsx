/* Dashboard building blocks: KPI tiles, smooth area chart, segmented gauge,
   progress ring and sparkline. */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';

export function useWidth(initial = 600) {
  const ref = useRef(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    setW(ref.current.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Small (i) icon with a hover/focus tooltip. */
export function Help({ text }) {
  return (
    <span className="dx-help" tabIndex={0} role="img" aria-label={text} data-tip={text}>
      <Info size={13} strokeWidth={2} />
    </span>
  );
}

/** Green/red pill showing change vs the comparison period. */
export function DeltaPill({ value, invert, unit = '%', title }) {
  if (value == null || !isFinite(value)) return <span className="dx-delta flat" title={title}>—</span>;
  const up = value >= 0;
  const good = Math.abs(value) < 0.05 ? null : invert ? !up : up;
  const n = Math.abs(value);
  const txt = n >= 10 ? n.toFixed(0) : n.toFixed(1);
  return (
    <span className={`dx-delta ${good == null ? 'flat' : good ? 'up' : 'down'}`} title={title}>
      {up ? <ArrowUpRight size={13} strokeWidth={2.4} /> : <ArrowDownRight size={13} strokeWidth={2.4} />}
      {txt}{unit}
    </span>
  );
}

/** Tiny trend line; stretches to its container. */
export function Sparkline({ values, height = 34 }) {
  const id = useId().replace(/:/g, '');
  if (!values.length) return null;
  const w = 100;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [values.length === 1 ? w / 2 : (i / (values.length - 1)) * w, 3 + (height - 6) * (1 - (v - min) / span)]);
  const line = smoothPath(pts);
  return (
    <svg className="dx-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={`sg${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${height} L0,${height} Z`} fill={`url(#sg${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>
  );
}

export function KpiCard({ label, sub, help, value, delta, invert, unit, deltaTitle, spark, icon: Icon, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`dx-card dx-kpi ${onClick ? 'clickable' : ''}`} onClick={onClick && ((e) => {
      const strip = e.currentTarget.parentElement;
      onClick(e);
      setTimeout(() => { const list = strip?.isConnected && strip.nextElementSibling; if (!list) return; list.classList.add('kpi-hit'); if (list.getBoundingClientRect().top > window.innerHeight - 120) list.scrollIntoView({ block: 'nearest' }); setTimeout(() => list.classList.remove('kpi-hit'), 700); }, 60);
    })}>
      <div className="dx-kpi-top">
        <div className="dx-kpi-label">{label}{help && <Help text={help} />}</div>
        {Icon && <span className="dx-kpi-icon"><Icon size={16} strokeWidth={2} /></span>}
      </div>
      <div className="dx-kpi-value num">{value}</div>
      <div className="dx-kpi-foot">
        {delta !== undefined && <DeltaPill value={delta} invert={invert} unit={unit} title={deltaTitle} />}
        {sub && <span className="dx-kpi-sub">{sub}</span>}
      </div>
      {spark && <Sparkline values={spark} height={32} />}
    </Tag>
  );
}

/**
 * Smooth area chart with a hover/keyboard crosshair.
 * data: [{ label, sub?, value (null = not yet), prev? }]
 */
export function AreaChart({ data, format, height = 260, ariaLabel, showPrev, prevLabel = 'Previous', compact, highlightLast }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const gid = useId().replace(/:/g, '');
  const n = data.length;
  const pad = compact ? { l: 6, r: 6, t: 14, b: 6 } : { l: 54, r: 14, t: 18, b: 30 };
  const vals = data.flatMap((d) => [d.value ?? 0, showPrev ? d.prev ?? 0 : 0]);
  const step = niceStep(Math.max(1, ...vals) / 4);
  const nice = step * 4;
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - (v / nice) * ih;
  const known = data.map((d, i) => (d.value == null ? null : [x(i), y(d.value)])).filter(Boolean);
  const line = smoothPath(known);
  const area = known.length ? `${line} L${known[known.length - 1][0]},${pad.t + ih} L${known[0][0]},${pad.t + ih} Z` : '';
  const prevLine = showPrev ? smoothPath(data.map((d, i) => [x(i), y(d.prev ?? 0)])) : '';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * nice);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 62))));

  const pick = (clientX) => {
    const r = ref.current.getBoundingClientRect();
    const i = Math.round(((clientX - r.left - pad.l) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? (step > 0 ? -1 : n)) + step)));
    }
    if (e.key === 'Escape') setHover(null);
  };
  const h = hover != null ? data[hover] : null;
  const lastIdx = known.length - 1;

  return (
    <div ref={ref} className={`dx-chart ${compact ? 'compact' : ''}`} style={{ height }}>
      <svg width={w} height={height} role="img" aria-label={ariaLabel} tabIndex={0}
        onMouseMove={(e) => pick(e.clientX)} onMouseLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)} onTouchMove={(e) => pick(e.touches[0].clientX)}>
        <defs>
          <linearGradient id={`ag${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--dx-line)" stopOpacity=".26" />
            <stop offset="1" stopColor="var(--dx-line)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {!compact && ticks.map((t) => (
          <g key={t}>
            <line className="dx-gridline" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
            <text className="dx-axis" x={pad.l - 10} y={y(t) + 4} textAnchor="end">{format(t, { compact: true })}</text>
          </g>
        ))}
        {!compact && data.map((d, i) => ((i % every === 0 && n - 1 - i >= every) || i === n - 1) && (
          <text key={i} className="dx-axis" x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{d.label}</text>
        ))}
        {showPrev && <path d={prevLine} className="dx-prev" />}
        {area && <path d={area} fill={`url(#ag${gid})`} />}
        {line && <path d={line} className="dx-line" />}
        {highlightLast && lastIdx >= 0 && hover == null && (
          <g>
            <circle cx={known[lastIdx][0]} cy={known[lastIdx][1]} r="9" className="dx-pulse" />
            <circle cx={known[lastIdx][0]} cy={known[lastIdx][1]} r="4.5" className="dx-dot" />
          </g>
        )}
        {h && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t - 6} y2={pad.t + ih} className="dx-cross" />
            {showPrev && <circle cx={x(hover)} cy={y(h.prev ?? 0)} r="3.5" className="dx-dot prev" />}
            {h.value != null && <circle cx={x(hover)} cy={y(h.value)} r="5" className="dx-dot" />}
          </g>
        )}
      </svg>
      {h && (
        <div className={`dx-tip ${x(hover) > w * 0.7 ? 'left' : x(hover) < w * 0.3 ? 'right' : ''}`}
          style={{ left: x(hover), top: Math.max(4, y(Math.max(h.value ?? 0, showPrev ? h.prev ?? 0 : 0))) }}>
          <div className="dx-tip-label">{h.sub ?? h.label}</div>
          <div className="dx-tip-value">{h.value == null ? 'Not yet' : format(h.value)}</div>
          {showPrev && h.prev != null && (
            <div className="dx-tip-prev">{prevLabel}: {format(h.prev)}
              {h.value != null && h.prev > 0 && <> · <b className={h.value >= h.prev ? 'up' : 'down'}>{h.value >= h.prev ? '+' : '−'}{Math.abs(((h.value - h.prev) / h.prev) * 100).toFixed(0)}%</b></>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 270° segmented gauge. segments: [{ key, label, value, color }] */
export function Gauge({ segments, total, center, sub, size = 232 }) {
  const stroke = Math.max(10, Math.round(size * 0.068));
  const r = size / 2 - stroke;
  const c = size / 2;
  const start = 135;
  const sweep = 270;
  const cap = ((stroke / 2) / r) * (180 / Math.PI);
  const gap = 3;
  let a = start;
  const arcs = [];
  segments.forEach((s) => {
    if (s.value <= 0 || total <= 0) return;
    const len = (Math.min(s.value, total) / total) * sweep;
    const a1 = a + cap + gap / 2;
    const a2 = Math.max(a1 + 0.01, a + len - cap - gap / 2);
    arcs.push({ ...s, d: arcPath(c, c, r, a1, a2) });
    a += len;
  });
  return (
    <div className="dx-gauge" style={{ width: size, height: size * 0.86 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <path d={arcPath(c, c, r, start + cap, start + sweep - cap)} className="dx-gauge-track" strokeWidth={stroke} />
        {arcs.map((s) => <path key={s.key} d={s.d} stroke={s.color} strokeWidth={stroke} className="dx-gauge-arc"><title>{s.label}</title></path>)}
      </svg>
      <div className="dx-gauge-center">
        <div className="dx-gauge-value num">{center}</div>
        <div className="dx-gauge-sub">{sub}</div>
      </div>
    </div>
  );
}

/** Circular progress with the value in the middle. */
export function Ring({ value, size = 44, stroke = 4.5, tone }) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <span className={`dx-ring ${tone ?? ''}`} style={{ width: size, height: size }} role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <svg width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="dx-ring-track" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} className="dx-ring-bar" strokeWidth={stroke}
          strokeDasharray={len} strokeDashoffset={len * (1 - v / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span className="num">{Math.round(value)}</span>
    </span>
  );
}

/** Paged cards for live alerts, two at a time on wide cards. */
/* ---------- geometry ---------- */

function polar(cx, cy, r, deg) {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
function arcPath(cx, cy, r, a1, a2) {
  const [x1, y1] = polar(cx, cy, r, a1);
  const [x2, y2] = polar(cx, cy, r, a2);
  return `M${x1},${y1} A${r},${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${x2},${y2}`;
}

/** Round tick step (1, 2, 2.5, 5 × 10ⁿ), never fractional below 10 so counts stay whole. */
export function niceStep(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  const opts = p >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  return Math.max(1, opts.find((o) => o >= m) * p);
}

export function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** Monotone cubic (Fritsch–Carlson): smooth without overshooting the data. */
export function smoothPath(p) {
  const n = p.length;
  if (!n) return '';
  if (n === 1) return `M${p[0][0]},${p[0][1]}`;
  const dx = [];
  const m = [];
  const t = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = p[i + 1][0] - p[i][0];
    m[i] = dx[i] ? (p[i + 1][1] - p[i][1]) / dx[i] : 0;
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${p[i][0] + h},${p[i][1] + t[i] * h} ${p[i + 1][0] - h},${p[i + 1][1] - t[i + 1] * h} ${p[i + 1][0]},${p[i + 1][1]}`;
  }
  return d;
}

/** Daily bars with a tick for the same day in the previous period. Partial bars (today) are hatched. */
export function BarChart({ data, format, height = 280, ariaLabel, prevLabel = 'Previous period' }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pid = useId().replace(/:/g, '');
  const n = data.length;
  const pad = { l: 58, r: 6, t: 18, b: 30 };
  const step = niceStep(Math.max(1, ...data.flatMap((d) => [d.value ?? 0, d.prev ?? 0])) / 4);
  const top = step * 4;
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const slot = iw / Math.max(1, n);
  const bw = Math.max(4, Math.min(30, slot * 0.6));
  const cx = (i) => pad.l + slot * i + slot / 2;
  const y = (v) => pad.t + ih - (Math.max(0, v) / top) * ih;
  const ticks = [0, 1, 2, 3, 4].map((k) => k * step);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
  const onKey = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const s = e.key === 'ArrowRight' ? 1 : -1;
      setHover((h) => Math.max(0, Math.min(n - 1, (h ?? (s > 0 ? -1 : n)) + s)));
    }
    if (e.key === 'Escape') setHover(null);
  };
  const h = hover != null ? data[hover] : null;
  const d = h && h.prev > 0 && h.value != null ? ((h.value - h.prev) / h.prev) * 100 : null;
  return (
    <div ref={ref} className="dx-chart dx-bars" style={{ height }}>
      <svg width={w} height={height} role="img" aria-label={ariaLabel} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)} onMouseLeave={() => setHover(null)}>
        <defs>
          <pattern id={`hatch${pid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="dx-bar-hatch-bg" />
            <line x1="0" y1="0" x2="0" y2="6" className="dx-bar-hatch" strokeWidth="3" />
          </pattern>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line className="dx-gridline" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
            <text className="dx-axis" x={pad.l - 12} y={y(t) + 4} textAnchor="end">{format(t, { compact: true })}</text>
          </g>
        ))}
        {data.map((p, i) => {
          const on = hover === i;
          const v = p.value ?? 0;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
              <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" />
              <rect x={cx(i) - bw / 2} y={pad.t} width={bw} height={ih} rx={Math.min(8, bw / 2)} className={`dx-bar-track ${on ? 'on' : ''}`} />
              {v > 0 && <rect x={cx(i) - bw / 2} y={y(v)} width={bw} height={pad.t + ih - y(v)} rx={Math.min(8, bw / 2)}
                className={`dx-bar-fill ${on ? 'on' : ''} ${p.partial ? 'partial' : ''}`} fill={p.partial ? `url(#hatch${pid})` : undefined} />}
              {p.prev != null && <line x1={cx(i) - bw / 2 - 4} x2={cx(i) + bw / 2 + 4} y1={y(p.prev)} y2={y(p.prev)} className="dx-bar-prev" />}
              {((i % every === 0 && n - 1 - i >= every) || i === n - 1) && (
                <text className={`dx-axis ${on ? 'on' : ''}`} x={cx(i)} y={height - 8} textAnchor="middle">{p.label}</text>
              )}
            </g>
          );
        })}
      </svg>
      {h && (
        <div className={`dx-tip ${cx(hover) > w * 0.7 ? 'left' : cx(hover) < w * 0.3 ? 'right' : ''}`} style={{ left: cx(hover), top: Math.max(4, y(Math.max(h.value ?? 0, h.prev ?? 0))) }}>
          <div className="dx-tip-label">{h.sub ?? h.label}{h.partial ? ' · so far' : ''}</div>
          <div className="dx-tip-value">{h.value == null ? 'Not yet' : format(h.value)}</div>
          {h.prev != null && (
            <div className="dx-tip-prev">{prevLabel}: {format(h.prev)}
              {d != null && <> · <b className={d >= 0 ? 'up' : 'down'}>{d >= 0 ? '+' : '−'}{Math.abs(d).toFixed(0)}%</b></>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
