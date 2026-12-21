'use client';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from '../lib/router';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BedDouble, CalendarCheck, CalendarPlus, ChevronLeft, ChevronRight, Clock, Download,
  Info, PackageX, Search, ShieldCheck, ShoppingBag, Sparkles, UserPlus, X,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Avatar, Badge, Empty, StatusBadge } from '../components/ui';
import { BarChart, DeltaPill, Help, Ring } from '../components/dash';
import { BookingDrawer, NewBookingModal, SOURCES } from '../components/booking';
import { addDays, fmtDate, fmtDuration, fmtTime, naira, pct, sum } from '../lib/format';
import { ORDER_COUNTED, computeKpis, orderNet, revenueByDay, saleNet, useAlerts } from '../lib/selectors';
import { ACTIVE, shiftFor } from '../lib/availability';
import { OPEN, CLOSE } from '../lib/clock';
import { can } from '../lib/permissions';
import MyDay from './MyDay';
import SystemsStrip from '../components/SystemsStrip';

const greet = (mins) => (mins < 12 * 60 ? 'Good morning' : mins < 17 * 60 ? 'Good afternoon' : 'Good evening');

const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 7, label: '7 days' },
  { value: 14, label: '14 days' },
  { value: 30, label: '30 days' },
];
const RANGE_KEY = 'rjv-dash-range';

const TABS = [
  { id: 'next', label: 'Up next', statuses: ['pending', 'booked', 'confirmed', 'checked_in'] },
  { id: 'floor', label: 'In treatment', statuses: ['in_treatment'] },
  { id: 'done', label: 'Completed', statuses: ['completed'] },
  { id: 'missed', label: 'Missed', statuses: ['no_show', 'cancelled'] },
];

const CHANNEL_COLORS = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)', 'var(--cat-4)', 'var(--cat-5)', 'var(--cat-6)'];
const count = (v) => Math.round(v ?? 0).toLocaleString('en-NG');

export default function Dashboard() {
  const { role } = useStore();
  if (role === 'therapist') return <MyDay />;
  if (role === 'attendant') return <Navigate to="/rooms" replace />;
  if (role === 'inventory') return <Navigate to="/inventory" replace />;
  if (role === 'sales') return <Navigate to="/sales" replace />;
  if (role === 'hr') return <Navigate to="/people" replace />;
  return <OpsDashboard />;
}

function useRange() {
  const [range, setRange] = useState(() => {
    const v = localStorage.getItem(RANGE_KEY);
    return RANGES.some((r) => String(r.value) === v) ? (v === 'today' ? 'today' : Number(v)) : 'today';
  });
  useEffect(() => { localStorage.setItem(RANGE_KEY, String(range)); }, [range]);
  return [range, setRange];
}

function OpsDashboard() {
  const { state, now, user, role } = useStore();
  const L = useLookups();
  const alerts = useAlerts();
  const [range, setRange] = useRange();
  const finance = can(role, 'finance');
  const canBook = can(role, 'bookings');
  const [metric, setMetric] = useState(finance ? 'revenue' : 'bookings');
  const [newBooking, setNewBooking] = useState(null);
  const [open, setOpen] = useState(null);
  const { today, mins } = now;

  // Selected period and the equal-length period before it (for "Today": the same weekday last week)
  const span = range === 'today' ? 1 : range;
  const from = addDays(today, -(span - 1));
  const pFrom = range === 'today' ? addDays(today, -7) : addDays(from, -span);
  const pTo = range === 'today' ? addDays(today, -7) : addDays(from, -1);
  const periodLabel = range === 'today' ? `last ${fmtDate(today, { weekday: 'long' })}` : `the previous ${span} days`;
  const change = (a, b) => (b ? ((a - b) / b) * 100 : null);

  const kNow = useMemo(() => computeKpis(state, from, today), [state, from, today]);
  const kPrev = useMemo(() => computeKpis(state, pFrom, pTo), [state, pFrom, pTo]);
  const yest = addDays(today, -1);
  const kY = useMemo(() => computeKpis(state, yest, yest), [state, yest]);
  const k7 = useMemo(() => computeKpis(state, addDays(today, -6), today), [state, today]);
  const k30 = useMemo(() => computeKpis(state, addDays(today, -29), today), [state, today]);
  const countB = (a, b) => state.bookings.filter((x) => x.date >= a && x.date <= b && ACTIVE.includes(x.status)).length;

  // Chart: one bar per day over the period (Today shows the last 14 days for context)
  const cSpan = range === 'today' ? 14 : span;
  const cFrom = addDays(today, -(cSpan - 1));
  const series = useMemo(() => daily(state, cFrom, today), [state, cFrom, today]);
  const prevSeries = useMemo(() => daily(state, addDays(cFrom, -cSpan), addDays(cFrom, -1)), [state, cFrom, cSpan]);

  const bookingsNow = countB(from, today);
  const bookingsPrev = countB(pFrom, pTo);
  // Today's revenue is compared with last week *up to the same time*, so a half-day isn't measured against a full one
  const lastWeek = useMemo(() => hourly(state, addDays(today, -7), true), [state, today]);
  const revenuePrev = range === 'today' ? lastWeek.at(mins) : kPrev.revenue;
  const vsTitle = `vs ${periodLabel}${range === 'today' ? ' by this time' : ''}`;
  const tag = range === 'today' ? 'Today' : `${span} days`;

  const cards = [
    finance && {
      id: 'revenue', label: 'Revenue', format: naira, kind: 'sum', partial: true,
      value: naira(kNow.revenue), delta: change(kNow.revenue, revenuePrev),
      help: 'Services, retail and online orders, net of discounts and refunds.',
      rows: [['Yesterday', naira(kY.revenue)], ['Last 7 days', naira(k7.revenue)], ['Last 30 days', naira(k30.revenue)]],
    },
    {
      id: 'bookings', label: 'Bookings', format: count, kind: 'sum',
      value: count(bookingsNow), delta: change(bookingsNow, bookingsPrev),
      help: 'Bookings that hold a therapist and room: pending, booked, confirmed, checked in, in treatment or completed.',
      rows: [['Yesterday', count(countB(yest, yest))], ['Last 7 days', count(countB(addDays(today, -6), today))], ['Last 30 days', count(countB(addDays(today, -29), today))]],
    },
    {
      id: 'utilization', label: 'Utilization', format: (v) => pct(v), kind: 'avg',
      value: pct(kNow.utilization), delta: kNow.utilization - kPrev.utilization, unit: ' pts',
      help: 'Booked treatment minutes divided by rostered therapist minutes. Target 65–75%.',
      rows: [['Yesterday', pct(kY.utilization)], ['Last 7 days', pct(k7.utilization)], ['Target', '65–75%']],
    },
    finance
      ? {
        id: 'avgTicket', label: 'Average ticket', format: naira, kind: 'avg', partial: true,
        value: kNow.visits ? naira(kNow.avgTicket) : '—', delta: kNow.visits && kPrev.visits ? change(kNow.avgTicket, kPrev.avgTicket) : null,
        help: 'Revenue divided by the number of client visits completed in the period.',
        rows: [['Yesterday', kY.visits ? naira(kY.avgTicket) : '—'], ['Last 7 days', k7.visits ? naira(k7.avgTicket) : '—'], ['Last 30 days', k30.visits ? naira(k30.avgTicket) : '—']],
      }
      : {
        id: 'online', label: 'Online share', format: (v) => pct(v), kind: 'avg',
        value: pct(kNow.onlineShare), delta: kNow.onlineShare - kPrev.onlineShare, unit: ' pts',
        help: 'Share of bookings made on the website or WhatsApp. Target 40% or more.',
        rows: [['Yesterday', pct(kY.onlineShare)], ['Last 7 days', pct(k7.onlineShare)], ['Target', '≥ 40%']],
      },
  ].filter(Boolean);
  const m = cards.find((c) => c.id === metric) ?? cards[0];

  const chartData = series.map((d, i) => ({
    label: fmtDate(d.date, { day: 'numeric', month: 'short' }),
    sub: fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' }),
    value: d[m.id],
    prev: prevSeries[i]?.[m.id] ?? 0,
    partial: m.partial && d.date === today,
  }));
  // Totals leave out today's unfinished day for money metrics, so the comparison is like for like
  const full = m.partial ? series.slice(0, -1) : series;
  const fullPrev = m.partial ? prevSeries.slice(0, -1) : prevSeries;
  const agg = (list) => (m.kind === 'sum' ? sum(list, (d) => d[m.id]) : sum(list, (d) => d[m.id]) / Math.max(1, list.length));
  const chartTotal = agg(full);
  const chartPrev = agg(fullPrev);
  const chartDelta = m.unit ? chartTotal - chartPrev : change(chartTotal, chartPrev);

  // Today on the floor
  const todays = state.bookings.filter((b) => b.date === today);
  const capacity = useMemo(() => capacityToday(state, today), [state, today]);
  const onSite = todays.filter((b) => ['checked_in', 'in_treatment'].includes(b.status)).length;
  const firstName = user.name.replace(/^(Mrs?\.?|Ms\.?|Dr\.?)\s+/i, '').split(' ')[0];

  const exportCsv = () => {
    const period = range === 'today' ? series.slice(-1) : series;
    const rows = period.map((d) => [d.date, d.bookings, d.completed, d.utilization.toFixed(1), ...(finance ? [Math.round(d.revenue), Math.round(d.serviceNet), Math.round(d.retailNet)] : [])]);
    const head = ['Date', 'Bookings', 'Completed', 'Utilization %', ...(finance ? ['Revenue (NGN)', 'Services (NGN)', 'Retail (NGN)'] : [])];
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `spa-dashboard-${from}${from !== today ? `-to-${today}` : ''}.csv`;
    a.click(); window.dispatchEvent(new CustomEvent('esb:file', { detail: a.download }));
    URL.revokeObjectURL(url);
  };

  const insights = useInsights({ state, today, mins, todays, capacity, role, finance, L, chartDelta, m, days: full.length, from });
  const lower = [
    // A single day is too few sales to rank, so Today ranks the last 7 days
    finance && <TopServices key="ts" state={state} from={range === 'today' ? addDays(today, -6) : from} to={today} L={L} label={range === 'today' ? 'Last 7 days' : `Last ${span} days`} />,
    <Channels key="ch" state={state} from={from} to={today} k={kNow} label={range === 'today' ? 'Today' : `Last ${span} days`} />,
    can(role, 'orders') && <Orders key="or" state={state} L={L} />,
  ].filter(Boolean);

  return (
    <div className="dx">
      <header className="dx-head">
        <div>
          <h1 className="dx-hello">{greet(mins)}, {firstName}</h1>
          <p className="dx-lede">Here’s your spa at a glance for {fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}.</p>
        </div>
        {canBook && (
          <div className="dx-actions">
            <button className="dx-btn" onClick={() => setNewBooking({ source: 'walkin' })}><UserPlus size={16} />Walk-in</button>
            <button className="dx-btn dark" onClick={() => setNewBooking({})}><CalendarPlus size={16} />New booking</button>
          </div>
        )}
      </header>

      <SystemsStrip />

      <section className="dx-overview">
        <Vitals todays={todays} state={state} today={today} mins={mins} cap={capacity} onSite={onSite} />
        <Insights list={insights} />
        <ReadyCard state={state} role={role} todays={todays} mins={mins} L={L} />
      </section>

      <div className="dx-toolbar">
        <div>
          <h2 className="dx-section">Performance</h2>
          <p className="dx-section-sub">Compared with {periodLabel}. Pick a card to chart it.</p>
        </div>
        <div className="dx-toolbar-right">
          <div className="dx-seg" role="group" aria-label="Period">
            {RANGES.map((r) => (
              <button key={r.value} className={range === r.value ? 'on' : ''} aria-pressed={range === r.value} onClick={() => setRange(r.value)}>{r.label}</button>
            ))}
          </div>
          <button className="dx-btn" onClick={exportCsv}><Download size={15} />Export</button>
        </div>
      </div>

      <section className="dx-kpis" style={{ '--n': cards.length }} aria-label="Key figures">
        {cards.map((c) => (
          <button key={c.id} className={`dx-kpi ${m.id === c.id ? 'on' : ''}`} onClick={() => setMetric(c.id)} aria-pressed={m.id === c.id}>
            <div className="dx-kpi-top">
              <span className="dx-kpi-label">{c.label}<Help text={c.help} /></span>
              <span className="dx-kpi-tag">{m.id === c.id ? 'In chart' : tag}</span>
            </div>
            <div className="dx-kpi-main">
              <span className="dx-kpi-value num">{c.value}</span>
              <DeltaPill value={c.delta} unit={c.unit} title={vsTitle} />
            </div>
            <dl className="dx-kpi-rows">
              {c.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}
            </dl>
          </button>
        ))}
      </section>

      <div className="dx-grid dx-main">
        <div className="dx-card">
          <div className="dx-card-head">
            <div>
              <div className="dx-title">Dynamics <Help text={`One bar per day. The dark tick on each bar is the same day in the ${cSpan} days before.${m.partial ? ' Today is hatched because it is still in progress, and it is left out of the total.' : ''} Hover or use the arrow keys to read values.`} /></div>
              <div className="dx-sub">Daily {m.label.toLowerCase()} · last {cSpan} days vs the {cSpan} before</div>
            </div>
            <div className="dx-seg sm" role="group" aria-label="Chart metric">
              {cards.map((x) => <button key={x.id} className={m.id === x.id ? 'on' : ''} aria-pressed={m.id === x.id} onClick={() => setMetric(x.id)}>{x.label}</button>)}
            </div>
          </div>
          <div className="dx-chart-sum">
            <div>
              <span className="dx-big num">{m.format(chartTotal)}</span>
              <DeltaPill value={chartDelta} unit={m.unit} title={`vs the ${full.length} days before`} />
            </div>
            <div className="dx-legend-inline">
              <span><i className="bar" />{m.kind === 'sum' ? 'Total' : 'Average'}, {full.length} {m.partial ? 'full ' : ''}days</span>
              <span><i className="tick" />Previous {cSpan} days</span>
              {m.partial && <span><i className="hatch" />Today so far</span>}
            </div>
          </div>
          <BarChart data={chartData} format={m.format} height={270} ariaLabel={`${m.label} by day, last ${cSpan} days`} prevLabel={`${cSpan} days before`} />
        </div>
        <AttentionList alerts={alerts.list} />
      </div>

      {can(role, 'calendar') && (
        <Schedule state={state} today={today} mins={mins} L={L} todays={todays} showClients={can(role, 'clients')} onOpen={canBook ? setOpen : null} />
      )}

      <div className={`dx-grid ${can(role, 'calendar') && can(role, 'rooms') ? 'dx-main' : 'dx-auto'}`}>
        {can(role, 'calendar') && <Guests todays={todays} L={L} now={now} finance={finance} showClients={can(role, 'clients')} onOpen={canBook ? setOpen : null} />}
        {can(role, 'rooms') && <Rooms rooms={state.rooms} />}
      </div>

      {lower.length > 0 && <div className="dx-grid dx-trio">{lower}</div>}

      {newBooking && <NewBookingModal initial={newBooking} onClose={() => setNewBooking(null)} />}
      {open && <BookingDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ---------- Today at a glance ---------- */

function Vitals({ todays, state, today, mins, cap, onSite }) {
  const live = todays.filter((b) => ACTIVE.includes(b.status));
  const lastWeek = state.bookings.filter((b) => b.date === addDays(today, -7) && ACTIVE.includes(b.status)).length;
  const booked = cap.done + cap.live + cap.ahead;
  const used = cap.shift ? (booked / cap.shift) * 100 : 0;
  const free = Math.max(0, cap.shift - booked);
  const inTreatment = todays.filter((b) => b.status === 'in_treatment').length;
  const busy = !lastWeek ? null : live.length / lastWeek;
  const vitals = [
    { label: 'Bookings today', value: live.length, chip: busy == null ? 'New' : busy > 1.1 ? 'Busier' : busy < 0.9 ? 'Quieter' : 'Typical', tone: busy > 1.1 ? 'good' : busy < 0.9 ? 'warn' : '', title: `${lastWeek} last ${fmtDate(today, { weekday: 'long' })}` },
    { label: 'Therapist time booked', value: cap.shift ? Math.round(used) : '—', unit: cap.shift ? '%' : '', chip: !cap.shift ? 'No shifts' : used < 50 ? 'Low' : used < 65 ? 'Fair' : used <= 75 ? 'On target' : 'High', tone: !cap.shift ? '' : used < 50 ? 'warn' : used <= 75 ? 'good' : 'serious', title: 'Target 65–75%' },
    { label: 'Therapist time free to sell', value: cap.shift ? +(free / 60).toFixed(1) : '—', unit: cap.shift ? 'h' : '', chip: `${cap.onShift} on shift`, tone: '', title: fmtDuration(free) },
    { label: 'Guests on site', value: onSite, chip: inTreatment ? `${inTreatment} in treatment` : 'Live', tone: onSite ? 'good' : '' },
  ];

  // Day strip: one segment per opening hour, shaded by how many treatments run in it
  const hours = [];
  for (let h = OPEN; h < CLOSE; h += 60) {
    const n = live.filter((b) => b.start < h + 60 && b.start + b.duration > h).length;
    hours.push({ h, n });
  }
  const max = Math.max(1, ...hours.map((x) => x.n));
  const nowH = mins >= OPEN && mins < CLOSE ? Math.floor((mins - OPEN) / 60) * 60 + OPEN : null;

  return (
    <div className="dx-card dx-vitals">
      <div className="dx-vitals-grid">
        {vitals.map((v) => (
          <div key={v.label} className="dx-vital" title={v.title}>
            <span className={`dx-chip ${v.tone}`}>{v.chip}</span>
            <div className={`dx-vital-value num ${String(v.value).length > 4 ? 'long' : ''}`}>{v.value}{v.unit && <small>{v.unit}</small>}</div>
            <div className="dx-vital-label">{v.label}</div>
          </div>
        ))}
      </div>
      <div className="dx-strip" role="list" aria-label="Treatments running each hour today">
        {hours.map(({ h, n }) => {
          const isNow = h === nowH;
          return (
            <Link to={`/calendar?date=${today}`} role="listitem" key={h} className={`dx-strip-seg ${isNow ? 'now' : h + 60 <= mins ? 'past' : ''}`}
              style={{ '--lv': n / max }} title={`${fmtTime(h)}: ${n} treatment${n === 1 ? '' : 's'}`}>
              {isNow && <><b>{fmtTime(mins)}</b><span>{n} in session</span></>}
            </Link>
          );
        })}
      </div>
      <div className="dx-strip-axis"><span>{fmtTime(OPEN)}</span><span>Treatments per hour</span><span>{fmtTime(CLOSE)}</span></div>
    </div>
  );
}

function useInsights({ state, today, mins, todays, capacity, role, finance, L, chartDelta, m, days, from }) {
  return useMemo(() => {
    const out = [];
    const booked = capacity.done + capacity.live + capacity.ahead;
    const used = capacity.shift ? (booked / capacity.shift) * 100 : null;
    const free = Math.max(0, capacity.shift - booked);
    const late = todays.filter((b) => ['booked', 'confirmed'].includes(b.status) && mins - b.start >= 10);
    if (late.length) out.push({ text: `${late.length} guest${late.length === 1 ? ' is' : 's are'} more than 10 minutes late. Call ahead or mark a no-show to free the room.`, to: '/front-desk', cta: 'Open front desk', cap: 'payments' });
    if (used != null && used < 65 && free >= 60) out.push({ text: `About ${+(free / 60).toFixed(1)} hours of therapist time are still free today. A WhatsApp offer could fill the quiet hours.`, to: '/marketing', cta: 'Plan an offer', cap: 'marketing' });
    if (used != null && used > 85) out.push({ text: `Therapists are ${Math.round(used)}% booked today. Offer waitlist guests another day, or add a shift.`, to: '/staff', cta: 'Open roster', cap: 'rosters' });
    if (chartDelta != null && isFinite(chartDelta) && Math.abs(chartDelta) >= 3 && days > 1) {
      out.push({ text: `${m.label} over the last ${days} days is ${chartDelta >= 0 ? 'up' : 'down'} ${Math.abs(chartDelta).toFixed(m.unit ? 1 : 0)}${m.unit ? ' points' : '%'} on the ${days} days before.`, to: '/reports', cta: 'See reports', cap: 'finance' });
    }
    const src = {};
    state.bookings.filter((b) => b.date >= addDays(today, -6) && b.date <= today).forEach((b) => { src[b.source] = (src[b.source] ?? 0) + 1; });
    const total = sum(Object.values(src), (v) => v);
    const top = Object.entries(src).sort((a, b) => b[1] - a[1])[0];
    if (top && total) out.push({ text: `${SOURCES[top[0]] ?? top[0]} brought ${Math.round((top[1] / total) * 100)}% of bookings this week, more than any other channel.`, to: '/marketing', cta: 'See marketing', cap: 'marketing' });
    if (finance) {
      const svc = {};
      state.sales.filter((s) => s.date >= addDays(today, -6) && s.date <= today).forEach((s) => s.items.filter((i) => i.kind === 'service').forEach((i) => { svc[i.refId] = (svc[i.refId] ?? 0) + i.price * (i.qty ?? 1); }));
      const best = Object.entries(svc).sort((a, b) => b[1] - a[1])[0];
      if (best && L.service[best[0]]) out.push({ text: `${L.service[best[0]].name} is this week’s best seller at ${naira(best[1])}.`, to: '/catalog', cta: 'View services', cap: 'catalog' });
    }
    if (!out.length) out.push({ text: 'Everything is on track. No late guests, and the day is well booked.' });
    return out.map((x) => ({ ...x, cta: x.cap && !can(role, x.cap) ? null : x.cta }));
  }, [state, today, mins, todays, capacity, role, finance, L, chartDelta, m, days, from]);
}

function Insights({ list }) {
  const [i, setI] = useState(0);
  const cur = list[Math.min(i, list.length - 1)];
  return (
    <div className="dx-card dx-insights">
      <div className="dx-insights-head">
        <span className="dx-title">Spa insights <Help text="Short notes worked out from today’s bookings, rosters and sales. They update as the day changes." /></span>
        {list.length > 1 && (
          <span className="dx-pager">
            <button onClick={() => setI((x) => (x - 1 + list.length) % list.length)} aria-label="Previous insight"><ChevronLeft size={15} /></button>
            <button onClick={() => setI((x) => (x + 1) % list.length)} aria-label="Next insight"><ChevronRight size={15} /></button>
          </span>
        )}
      </div>
      <span className="dx-orb" aria-hidden />
      <p className="dx-insight" aria-live="polite">{cur.text}</p>
      <div className="dx-insights-foot">
        {cur.cta ? <Link to={cur.to} className="dx-insight-cta">{cur.cta}<ArrowUpRight size={14} /></Link> : <span />}
        {list.length > 1 && <span className="dx-dots">{list.map((_, k) => <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Insight ${k + 1} of ${list.length}`} />)}</span>}
      </div>
    </div>
  );
}

function ReadyCard({ state, role, todays, mins, L }) {
  if (can(role, 'rooms')) {
    const rooms = state.rooms;
    const ready = rooms.filter((r) => r.status === 'available' || r.status === 'in_use').length;
    const out = rooms.filter((r) => r.status === 'out_of_order').length;
    const clean = rooms.filter((r) => r.status === 'needs_cleaning').length;
    const p = rooms.length ? (ready / rooms.length) * 100 : 0;
    return (
      <Link to="/rooms" className="dx-card dx-score">
        <span className="dx-title">Rooms ready <ArrowUpRight size={15} className="dx-score-go" /></span>
        <div className="dx-score-value num">{ready}<small>/{rooms.length}</small></div>
        <div className="dx-score-bar"><i style={{ width: `${p}%` }} /></div>
        <span className={`dx-chip ${out ? 'critical' : clean ? 'warn' : 'good'}`}>{out ? `${out} out of order` : clean ? `${clean} to clean` : 'All ready'}</span>
      </Link>
    );
  }
  const next = todays.filter((b) => ['pending', 'booked', 'confirmed'].includes(b.status) && b.start >= mins).sort((a, b) => a.start - b.start)[0];
  return (
    <div className="dx-card dx-score">
      <span className="dx-title">Next arrival</span>
      <div className="dx-score-value num">{next ? fmtTime(next.start).replace(/ (am|pm)/, '') : '—'}<small>{next ? fmtTime(next.start).slice(-2) : ''}</small></div>
      <span className="dx-chip">{next ? L.service[next.serviceId]?.name : 'No more today'}</span>
    </div>
  );
}

/* ---------- Lists ---------- */

function AttentionList({ alerts }) {
  const critical = alerts.filter((a) => a.tone === 'critical').length;
  const sorted = [...alerts].sort((a, b) => (b.tone === 'critical') - (a.tone === 'critical'));
  const icon = (a) => (a.id.startsWith('low') || a.id.startsWith('exp') ? PackageX : a.id.startsWith('late') ? Clock : a.tone === 'info' ? Info : AlertTriangle);
  return (
    <div className="dx-card dx-attn">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Needs attention <Help text="Live issues for your role: late arrivals, health flags, low stock, unassigned chats and approvals." /></div>
          <div className="dx-sub">{alerts.length ? `${alerts.length} open${critical ? ` · ${critical} urgent` : ''}` : 'Everything is running smoothly'}</div>
        </div>
        {critical > 0 && <span className="dx-chip critical">{critical} urgent</span>}
      </div>
      {alerts.length ? (
        <div className="dx-attn-list">
          {sorted.map((a) => {
            const Icon = icon(a);
            return (
              <Link key={a.id} to={a.to} className={`dx-attn-item ${a.tone}`}>
                <span className="dx-icon-dot"><Icon size={15} /></span>
                <span className="dx-row-main">
                  <span className="dx-row-title">{a.title}</span>
                  <span className="dx-row-sub">{a.detail}</span>
                </span>
                <ChevronRight size={16} className="dx-go" />
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="dx-allclear"><ShieldCheck size={20} /> All clear. Nothing needs you right now.</div>
      )}
    </div>
  );
}

const TL_TONE = { completed: 'done', in_treatment: 'live', checked_in: 'live', pending: 'hold' };

function Schedule({ state, today, mins, L, todays, showClients, onOpen }) {
  const span = CLOSE - OPEN;
  const at = (x) => `${Math.min(100, Math.max(0, ((x - OPEN) / span) * 100))}%`;
  const live = todays.filter((b) => ACTIVE.includes(b.status));
  const rows = state.staff.filter((s) => s.role === 'therapist').map((t) => {
    const sh = shiftFor(state, t.id, today);
    const list = live.filter((b) => b.staffId === t.id).sort((a, b) => a.start - b.start);
    const p = sh ? (sum(list, (b) => b.duration) / (sh.end - sh.start)) * 100 : 0;
    return { t, sh, list, p };
  }).filter((r) => r.sh || r.list.length);
  const hours = [];
  for (let h = OPEN; h <= CLOSE; h += 60) hours.push(h);
  const nowIn = mins >= OPEN && mins <= CLOSE;
  if (!rows.length) return null;
  return (
    <section className="dx-card dx-schedule">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Today’s schedule <Help text="Each row is a therapist on shift. The shaded band is their shift; blocks are bookings. The ring shows how much of the shift is booked." /></div>
          <div className="dx-sub">{rows.filter((r) => r.sh).length} therapists on shift · {live.length} treatments{onOpen ? ' · click a booking to open it' : ''}</div>
        </div>
        <div className="dx-tl-legend">
          <span><i className="up" />Booked</span><span><i className="live" />In treatment</span><span><i className="done" />Completed</span><span><i className="hold" />Awaiting deposit</span>
        </div>
      </div>
      <div className="dx-tl-wrap">
        <div className="dx-tl">
          <div className="dx-tl-axis">
            <span />
            <div className="dx-tl-track">
              {hours.map((h) => <span key={h} style={{ left: at(h) }}>{fmtTime(h).replace(':00', '').replace(' ', '')}</span>)}
            </div>
          </div>
          {rows.map(({ t, sh, list, p }) => (
            <div key={t.id} className="dx-tl-row">
              <span className="dx-tl-name">
                <Ring value={p} size={30} stroke={3} tone={p > 90 ? 'warn' : p < 40 ? 'low' : ''} />
                <span className="truncate">{t.name.split(' ')[0]}</span>
              </span>
              <div className="dx-tl-track">
                {hours.slice(1, -1).map((h) => <i key={h} className="dx-tl-grid" style={{ left: at(h) }} />)}
                {sh && <span className="dx-tl-shift" style={{ left: at(sh.start), right: `calc(100% - ${at(sh.end)})` }} />}
                {list.map((b) => {
                  const Tag = onOpen ? 'button' : 'span';
                  const who = showClients ? L.client[b.clientId]?.name.split(' ')[0] : L.service[b.serviceId]?.name;
                  return (
                    <Tag key={b.id} className={`dx-tl-block ${TL_TONE[b.status] ?? 'up'}`} style={{ left: at(b.start), width: `calc(${(b.duration / span) * 100}% - 3px)` }}
                      onClick={onOpen ? () => onOpen(b.id) : undefined}
                      title={`${fmtTime(b.start)} · ${showClients ? `${L.client[b.clientId]?.name} · ` : ''}${L.service[b.serviceId]?.name ?? ''} · ${L.room[b.roomId]?.name ?? ''}`}>
                      {who}
                    </Tag>
                  );
                })}
              </div>
            </div>
          ))}
          {nowIn && (
            <div className="dx-tl-now-layer" aria-hidden>
              <span />
              <div className="dx-tl-track"><i className="dx-tl-now" style={{ left: at(mins) }}><b>{fmtTime(mins)}</b></i></div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Guests({ todays, L, now, finance, showClients, onOpen }) {
  const [tab, setTab] = useState('next');
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const match = (b) => {
    if (!term) return true;
    const hay = [showClients && L.client[b.clientId]?.name, showClients && L.client[b.clientId]?.phone, L.service[b.serviceId]?.name, L.staff[b.staffId]?.name, L.room[b.roomId]?.name, b.ref].join(' ').toLowerCase();
    return hay.includes(term);
  };
  const counts = Object.fromEntries(TABS.map((t) => [t.id, todays.filter((b) => t.statuses.includes(b.status) && match(b)).length]));
  const t = TABS.find((x) => x.id === tab);
  const list = todays.filter((b) => t.statuses.includes(b.status) && match(b)).sort((a, b) => (tab === 'done' ? b.start - a.start : a.start - b.start));
  return (
    <div className={`dx-card dx-guests ${finance ? 'money' : ''}`}>
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Today’s guests <Help text={`Every booking for today. Search by ${showClients ? 'client, phone, ' : ''}service, therapist, room or reference.`} /></div>
          <div className="dx-sub">{todays.length} bookings · {new Set(todays.map((b) => b.clientId)).size} clients</div>
        </div>
        <label className="dx-search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={showClients ? 'Search guests, services, staff…' : 'Search services, staff, rooms…'} aria-label="Search today's bookings" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button>}
        </label>
      </div>
      <div className="dx-tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
            {x.label}<span className="num">{counts[x.id]}</span>
          </button>
        ))}
      </div>
      <div className="dx-thead" aria-hidden><span>Time</span><span>Guest</span><span>Therapist · room</span>{finance && <span className="r">Price</span>}<span className="r">Status</span></div>
      <div className="dx-rows-wrap"><div className="dx-rows">
        {list.map((b) => {
          // Roles without client access see the booking, not who it is for
          const c = showClients ? L.client[b.clientId] : { name: 'Guest' };
          const s = L.service[b.serviceId];
          const late = now.mins - b.start;
          const Row = onOpen ? 'button' : 'div';
          return (
            <Row key={b.id} className={`dx-trow ${onOpen ? 'clickable' : ''}`} onClick={onOpen ? () => onOpen(b.id) : undefined}>
              <span className="dx-time num">{fmtTime(b.start)}</span>
              <span className="dx-guest">
                <Avatar name={c?.name ?? '?'} size="sm" />
                <span className="dx-row-main">
                  <span className="dx-row-title">{c?.name ?? 'Guest'}{late > 0 && ['booked', 'confirmed'].includes(b.status) && <Badge tone={late >= 15 ? 'critical' : 'warn'}>{late}m late</Badge>}</span>
                  <span className="dx-row-sub">{s?.name} · {fmtDuration(b.duration)}</span>
                </span>
              </span>
              <span className="dx-cell">{L.staff[b.staffId]?.name.split(' ')[0]} · {L.room[b.roomId]?.name}</span>
              {finance && <span className="dx-cell r num strong">{naira(b.price)}</span>}
              <span className="r"><StatusBadge status={b.status} /></span>
            </Row>
          );
        })}
        {!list.length && <Empty icon={CalendarCheck} title={term ? 'No matches' : tab === 'next' ? 'No more arrivals today' : 'Nothing here yet'}>{term ? `Nothing in “${t.label}” matches “${q}”.` : null}</Empty>}
      </div></div>
      <Link to="/calendar" className="dx-link">Open calendar <ArrowRight size={14} /></Link>
    </div>
  );
}

const ROOM_TONE = { available: 'good', in_use: 'info', needs_cleaning: 'warn', out_of_order: 'critical' };
const ROOM_LABEL = { available: 'Available', in_use: 'In use', needs_cleaning: 'Needs cleaning', out_of_order: 'Out of order' };

function Rooms({ rooms }) {
  const byStatus = Object.keys(ROOM_LABEL).map((k) => ({ k, n: rooms.filter((r) => r.status === k).length })).filter((x) => x.n);
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Rooms right now</div>
          <div className="dx-sub">{byStatus.map((x) => `${x.n} ${ROOM_LABEL[x.k].toLowerCase()}`).join(' · ')}</div>
        </div>
        <Link to="/rooms" className="dx-round" aria-label="Open the room board"><ArrowUpRight size={16} /></Link>
      </div>
      <div className="dx-rooms">
        {rooms.map((r) => (
          <Link to="/rooms" key={r.id} className={`dx-room ${ROOM_TONE[r.status]}`} title={`${r.name} · ${r.label} · ${ROOM_LABEL[r.status]}`}>
            <span className="dx-icon-dot"><BedDouble size={14} /></span>
            <span className="dx-row-main">
              <span className="dx-row-title">{r.name}</span>
              <span className="dx-room-status">{ROOM_LABEL[r.status]}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function TopServices({ state, from, to, L, label }) {
  const totals = {};
  state.sales.filter((s) => s.date >= from && s.date <= to).forEach((s) => s.items.filter((i) => i.kind === 'service').forEach((i) => {
    const sv = L.service[i.refId];
    const name = sv ? `${sv.name} · ${sv.duration}m` : i.name;
    totals[name] ??= { value: 0, count: 0 };
    totals[name].value += i.price * (i.qty ?? 1);
    totals[name].count += i.qty ?? 1;
  }));
  const rows = Object.entries(totals).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value).slice(0, 6);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Top services</div><div className="dx-sub">{label} · by revenue</div></div>
        <Link to="/catalog" className="dx-round" aria-label="Open services and pricing"><ArrowUpRight size={16} /></Link>
      </div>
      <div className="dx-list">
        {rows.map((r, i) => (
          <div key={r.name} className="dx-top">
            <span className="dx-rank num">{i + 1}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="row between"><span className="dx-row-title truncate">{r.name}</span><b className="num">{naira(r.value)}</b></div>
              <div className="dx-bar"><span style={{ width: `${(r.value / max) * 100}%` }} /></div>
              <div className="dx-row-sub">{r.count} sold</div>
            </div>
          </div>
        ))}
        {!rows.length && <Empty icon={Sparkles} title="No services sold yet" />}
      </div>
    </div>
  );
}

function Channels({ state, from, to, k, label }) {
  const inR = (d) => d >= from && d <= to;
  const hasVisits = state.sales.some((s) => inR(s.date) && s.items.some((i) => i.kind === 'service'));
  const hasDecided = state.bookings.some((b) => inR(b.date) && ['completed', 'no_show', 'cancelled'].includes(b.status));
  const hasReviews = state.reviews.some((r) => inR(r.date));
  const rows = Object.entries(SOURCES).map(([key, name]) => ({
    key, name, value: state.bookings.filter((b) => inR(b.date) && b.source === key).length,
  })).filter((c) => c.value).sort((a, b) => b.value - a.value);
  const total = sum(rows, (r) => r.value);
  const targets = [
    { label: 'No-shows', has: hasDecided, text: pct(k.noShowRate, 1), target: '< 5%', ok: k.noShowRate < 5 },
    { label: 'Rebooking', has: hasVisits, text: pct(k.rebooking), target: '≥ 40%', ok: k.rebooking >= 40 },
    { label: 'Cancelled', has: hasDecided, text: pct(k.cancelRate, 1), target: '< 10%', ok: k.cancelRate < 10 },
    { label: 'NPS', has: hasReviews, text: String(k.nps), target: '≥ 60', ok: k.nps >= 60 },
  ];
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Booking channels</div><div className="dx-sub">{label} · {total} bookings</div></div>
      </div>
      {total ? (
        <>
          <div className="dx-share">
            <span className="dx-big num">{pct(k.onlineShare)}</span>
            <span className="dx-sub">booked online (website and WhatsApp) · target 40%+</span>
          </div>
          <div className="dx-channel-cols">
            {rows.slice(0, 5).map((r, i) => (
              <div key={r.key}><b className="num" style={{ color: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }}>{pct((r.value / total) * 100)}</b><span>{r.name}</span></div>
            ))}
          </div>
          <div className="dx-stackbar" role="img" aria-label={rows.map((r) => `${r.name} ${r.value}`).join(', ')}>
            {rows.map((r, i) => <span key={r.key} style={{ flex: r.value, background: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }} title={`${r.name}: ${r.value}`} />)}
          </div>
        </>
      ) : <Empty icon={CalendarCheck} title="No bookings in this period" />}
      <div className="dx-targets">
        {targets.map((t) => (
          <div key={t.label} className={`dx-target ${!t.has ? 'none' : t.ok ? 'ok' : 'watch'}`} title={!t.has ? 'No data yet' : t.ok ? 'On target' : 'Below target'}>
            <span className="dx-target-label">{t.label}</span>
            <span className="dx-target-value num">{t.has ? t.text : '—'}</span>
            <span className="dx-target-foot">Target {t.target}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const ORDER_STEPS = ['paid', 'packed', 'dispatched', 'delivered'];
function Orders({ state, L }) {
  const nav = useNavigate();
  const open = state.orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Online orders</div><div className="dx-sub">{open.length} in progress · {state.orders.filter((o) => o.status === 'paid').length} to pack</div></div>
        <Link to="/orders" className="dx-round" aria-label="Open the order queue"><ArrowUpRight size={16} /></Link>
      </div>
      <div className="dx-list">
        {open.slice(0, 5).map((o) => {
          const step = ORDER_STEPS.indexOf(o.status);
          return (
            <button key={o.id} className="dx-order" onClick={() => nav('/orders')}>
              <span className="dx-icon-dot"><ShoppingBag size={14} /></span>
              <span className="dx-row-main">
                <span className="dx-row-title">#{o.number} · {L.client[o.clientId]?.name ?? 'Guest'}</span>
                <span className="dx-row-sub">{o.items.map((i) => i.name).join(', ')}</span>
                <span className="dx-steps" aria-label={`Status: ${o.status}`}>{ORDER_STEPS.map((s, i) => <i key={s} className={i <= step ? 'on' : ''} />)}</span>
              </span>
              <span className="dx-order-side">
                {ORDER_COUNTED.includes(o.status) && <b className="num">{naira(orderNet(o))}</b>}
                <Badge tone={o.status === 'paid' ? 'warn' : o.status === 'packed' ? 'info' : 'brand'}>{o.status}</Badge>
              </span>
            </button>
          );
        })}
        {!open.length && <Empty icon={ShoppingBag} title="No open orders" />}
      </div>
    </div>
  );
}

/* ---------- Data helpers ---------- */

/** One row per day: revenue (net), bookings, utilization, online share, average ticket. */
function daily(state, from, to) {
  const therapists = new Set(state.staff.filter((s) => s.role === 'therapist').map((s) => s.id));
  const acc = {};
  const get = (d) => (acc[d] ??= { shift: 0, booked: 0, bookings: 0, completed: 0, all: 0, online: 0, visits: new Set() });
  state.shifts.forEach((sh) => {
    if (sh.type === 'work' && therapists.has(sh.staffId) && sh.date >= from && sh.date <= to) get(sh.date).shift += sh.end - sh.start;
  });
  state.bookings.forEach((b) => {
    if (b.date < from || b.date > to) return;
    const a = get(b.date);
    a.all += 1;
    if (b.source === 'website' || b.source === 'whatsapp') a.online += 1;
    if (!ACTIVE.includes(b.status)) return;
    a.booked += b.duration;
    a.bookings += 1;
    if (b.status === 'completed') { a.completed += 1; a.visits.add(b.clientId); }
  });
  return revenueByDay(state, from, to).map((r) => {
    const a = get(r.date);
    const k = computeKpis(state, r.date, r.date);
    return {
      ...r,
      revenue: k.revenue,
      serviceNet: k.serviceRev,
      retailNet: k.retailRev,
      bookings: a.bookings,
      completed: a.completed,
      utilization: a.shift ? (a.booked / a.shift) * 100 : 0,
      online: a.all ? (a.online / a.all) * 100 : 0,
      avgTicket: a.visits.size ? k.revenue / a.visits.size : 0,
    };
  });
}

/** Cumulative revenue (or arrivals) at each hour mark through the opening day. */
function hourly(state, date, money) {
  const events = money
    ? [
      ...state.sales.filter((s) => s.date === date).map((s) => [minsOf(s.ts), saleNet(s)]),
      ...state.orders.filter((o) => ORDER_COUNTED.includes(o.status) && sameDay(o.createdAt, date)).map((o) => [minsOf(o.createdAt), orderNet(o)]),
    ]
    : state.bookings.filter((b) => b.date === date && ACTIVE.includes(b.status)).map((b) => [b.start, 1]);
  const at = (t) => sum(events.filter(([m]) => m <= t), ([, v]) => v);
  const points = [];
  for (let t = OPEN; t <= CLOSE; t += 60) points.push({ mins: t, label: fmtTime(t).replace(':00', ''), value: at(t) });
  return { points, at };
}
const minsOf = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
const sameDay = (ts, iso) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === iso;
};

function capacityToday(state, today) {
  const therapists = state.staff.filter((s) => s.role === 'therapist');
  let shift = 0;
  let onShift = 0;
  therapists.forEach((t) => { const sh = shiftFor(state, t.id, today); if (sh) { shift += sh.end - sh.start; onShift += 1; } });
  const mine = state.bookings.filter((b) => b.date === today && ACTIVE.includes(b.status) && therapists.some((t) => t.id === b.staffId));
  return {
    shift, onShift,
    done: sum(mine.filter((b) => b.status === 'completed'), (b) => b.duration),
    live: sum(mine.filter((b) => b.status === 'in_treatment' || b.status === 'checked_in'), (b) => b.duration),
    ahead: sum(mine.filter((b) => ['pending', 'booked', 'confirmed'].includes(b.status)), (b) => b.duration),
  };
}

export { ROOM_TONE, ROOM_LABEL };
