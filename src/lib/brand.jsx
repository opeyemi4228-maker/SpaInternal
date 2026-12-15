'use client';
/* ESB Brand helpers for the browser: branch list, icons, colours and figures per branch. */
import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Flower2, GraduationCap, Smile, Store, Syringe } from 'lucide-react';
import { useStore } from '../store/store';
import { addDays } from './format';

export const BRAND_NAME = 'ESB Brand';
const ICONS = { Syringe, FlaskConical, Flower2, Smile, GraduationCap };
export const branchIcon = (b) => ICONS[b?.icon] ?? Store;
export const branchColor = (b) => `var(--cat-${b?.tone ?? 6})`;

/** Branches in display order. */
export function useBranches() {
  const { state } = useStore();
  return useMemo(() => [...(state.branches || [])].sort((a, b) => a.order - b.order), [state.branches]);
}

/** Which branch a sale line belongs to. Gift cards are sold by the spa. */
export function lineBranchId(line, svcIdx, prodIdx) {
  if (line.kind === 'service') return svcIdx[line.refId]?.branchId ?? 'br_spa';
  if (line.kind === 'product') return prodIdx[line.refId]?.branchId ?? 'br_spa';
  return 'br_spa';
}

/**
 * Net sales per branch between two dates (inclusive), with daily values for sparklines.
 * Discounts and refunds are shared across a receipt's lines in proportion; tips are left out.
 */
export function branchSales(state, from, to) {
  const svc = Object.fromEntries(state.services.map((s) => [s.id, s]));
  const prod = Object.fromEntries(state.products.map((p) => [p.id, p]));
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const out = {};
  const get = (id) => (out[id] ||= { rev: 0, receipts: 0, units: 0, daily: Object.fromEntries(days.map((d) => [d, 0])), byItem: {} });
  for (const s of state.sales) {
    if (s.date < from || s.date > to) continue;
    const gross = s.items.reduce((t, l) => t + l.price * l.qty, 0) || 1;
    const factor = Math.max(0, gross - (s.discount || 0) - (s.refunded || 0)) / gross;
    const seen = new Set();
    for (const l of s.items) {
      const id = lineBranchId(l, svc, prod);
      const b = get(id);
      const v = l.price * l.qty * factor;
      b.rev += v; b.units += l.qty; b.daily[s.date] += v;
      b.byItem[l.refId] = (b.byItem[l.refId] || 0) + l.qty;
      if (!seen.has(id)) { b.receipts += 1; seen.add(id); }
    }
  }
  return { byBranch: out, days };
}

/** Branch filter shared by Services, Inventory and the till; remembered on this device. */
export function useBranchFilter() {
  const [value, setValue] = useState('all');
  useEffect(() => { try { const v = localStorage.getItem('esb-branch'); if (v) setValue(v); } catch { /* private mode */ } }, []);
  const set = (v) => { setValue(v); try { localStorage.setItem('esb-branch', v); } catch { /* private mode */ } };
  return [value, set];
}
