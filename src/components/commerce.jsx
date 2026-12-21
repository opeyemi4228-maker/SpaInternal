'use client';
/* Shared pieces for Services & pricing, Inventory and Point of Sale. */
import { useEffect, useRef } from 'react';
import { Minus, Plus, Search } from 'lucide-react';
import { addDays } from '../lib/format';
import { branchColor, useBranches } from '../lib/brand';

/** Pill search box. "/" focuses it from anywhere on the page (unless you're typing elsewhere). */
export function SearchBox({ value, onChange, placeholder = 'Search', autoFocus, onEnter, inputRef }) {
  const own = useRef(null);
  const ref = inputRef ?? own;
  useEffect(() => {
    const h = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ref]);
  return (
    <label className="cx-search">
      <Search size={15} />
      <input ref={ref} value={value} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { onChange(''); e.currentTarget.blur(); } if (e.key === 'Enter') onEnter?.(); }} />
      {!value && <kbd>/</kbd>}
    </label>
  );
}

/** Row of filter pills. options: [{ value, label, count?, tone?, color? }] */
export function Pills({ options, value, onChange, label }) {
  return (
    <div className="cx-pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={`cx-pill ${o.tone ?? ''} ${value === o.value ? 'on' : ''}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          style={o.color ? { '--c': o.color } : undefined}>
          {o.color && <span className="sw" />}{o.icon && <o.icon size={14} />}{o.label}{o.count != null && <span className="n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }) {
  return <button type="button" role="switch" aria-checked={!!on} aria-label={label} title={label} className="cx-switch" disabled={disabled} onClick={() => onChange(!on)} />;
}

/** − n + stepper. With `edit`, the number can be typed. */
export function Stepper({ value, onChange, min = 0, max = Infinity, label = 'Quantity', edit }) {
  const set = (v) => onChange(Math.max(min, Math.min(max, Math.round(Number(v) || 0))));
  return (
    <span className="cx-step">
      <button type="button" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => set(value - 1)}><Minus size={13} /></button>
      {edit ? <input type="number" value={value} aria-label={label} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} /> : <span aria-live="polite">{value}</span>}
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><Plus size={13} /></button>
    </span>
  );
}

export function Bar({ value, color }) {
  return <span className="cx-bar" style={color ? { '--c': color } : undefined}><i style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} /></span>;
}

export const catColor = (i) => `var(--cat-${(i % 6) + 1})`;

/** Download rows as a CSV file. */
export function downloadCsv(name, rows) {
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([`﻿${rows.map((r) => r.map(esc).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  window.dispatchEvent(new CustomEvent('esb:file', { detail: name }));
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Units of each product used in the last `days` days: retail sold at the desk
 * plus back-bar used by completed treatments (from each service's recipe).
 */
export function productUsage(state, today, days = 30) {
  const from = addDays(today, -(days - 1));
  const used = {};
  const add = (id, q) => { used[id] = (used[id] || 0) + q; };
  const svc = Object.fromEntries(state.services.map((s) => [s.id, s]));
  for (const b of state.bookings) {
    if (b.status !== 'completed' || b.date < from || b.date > today) continue;
    for (const r of svc[b.serviceId]?.recipe ?? []) add(r.productId, r.qty);
  }
  for (const s of state.sales) {
    if (s.date < from || s.date > today) continue;
    for (const i of s.items) if (i.kind === 'product') add(i.refId, i.qty);
  }
  for (const o of state.orders ?? []) {
    const d = o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 10) : null;
    if (!d || d < from || ['cancelled', 'refunded'].includes(o.status)) continue;
    for (const i of o.items ?? []) if (i.productId) add(i.productId, i.qty || 1);
  }
  return used;
}

/** Days until a product runs out at its recent rate (null when it isn't moving). */
export const daysCover = (stock, used30) => (used30 > 0 ? Math.floor(stock / (used30 / 30)) : null);

/** "All branches" plus one pill per ESB Brand branch that has something to show. */
export function BranchPills({ value, onChange, counts }) {
  const branches = useBranches();
  const list = counts ? branches.filter((b) => counts[b.id] > 0) : branches;
  if (list.length < 2) return null;
  return (
    <Pills label="Branch" value={value} onChange={onChange}
      options={[{ value: 'all', label: 'All branches' }, ...list.map((b) => ({ value: b.id, label: b.short, color: branchColor(b), count: counts?.[b.id] }))]} />
  );
}
