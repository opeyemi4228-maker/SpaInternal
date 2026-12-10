import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BedDouble, CalendarCheck, CalendarPlus, Download, Gauge as GaugeIcon, Search, ShoppingBag, Sparkles,
  TrendingUp, UserPlus, Users, Wallet, X,
} from 'lucide-react';
import { useStore, useLookups } from '../store/store';
import { Avatar, Badge, Empty, StatusBadge } from '../components/ui';
import { AreaChart, AttentionDeck, DeltaPill, Gauge, Help, KpiCard, Ring } from '../components/dash';
import { BookingDrawer, NewBookingModal, SOURCES } from '../components/booking';
import { addDays, fmtDate, fmtDuration, fmtTime, naira, pct, sum } from '../lib/format';
import { ORDER_COUNTED, computeKpis, orderNet, revenueByDay, saleNet, useAlerts } from '../lib/selectors';
import { ACTIVE, shiftFor } from '../lib/availability';
import { OPEN, CLOSE } from '../lib/clock';
import { can } from '../lib/permissions';
import MyDay from './MyDay';
import '../dashboard.css';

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

export default function Dashboard() {
  const { role } = useStore();
  if (role === 'therapist') return <MyDay />;
  if (role === 'attendant') return <Navigate to="/rooms" replace />;
  if (role === 'inventory') return <Navigate to="/inventory" replace />;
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
  const [metric, setMetric] = useState(null);
  const [newBooking, setNewBooking] = useState(null);
  const [open, setOpen] = useState(null);
  const { today, mins } = now;

  const finance = can(role, 'finance');
  const canBook = can(role, 'bookings');

  // Selected period and the equal-length period before it (for "Today": the same weekday last week)
  const span = range === 'today' ? 1 : range;
  const from = addDays(today, -(span - 1));
  const pFrom = range === 'today' ? addDays(today, -7) : addDays(from, -span);
  const pTo = range === 'today' ? addDays(today, -7) : addDays(from, -1);
  const periodLabel = range === 'today' ? `last ${fmtDate(today, { weekday: 'long' })}` : `previous ${span} days`;

  const kNow = useMemo(() => computeKpis(state, from, today), [state, from, today]);
  const kPrev = useMemo(() => computeKpis(state, pFrom, pTo), [state, pFrom, pTo]);

  // Chart: daily points over the period (Today shows the last 14 days for context)
  const cSpan = range === 'today' ? 14 : span;
  const cFrom = addDays(today, -(cSpan - 1));
  const series = useMemo(() => daily(state, cFrom, today), [state, cFrom, today]);
  const prevSeries = useMemo(() => daily(state, addDays(cFrom, -cSpan), addDays(cFrom, -1)), [state, cFrom, cSpan]);
  const period = range === 'today' ? series.slice(-1) : series;

  const bookingsNow = sum(period, (d) => d.bookings);
  const bookingsPrev = state.bookings.filter((b) => b.date >= pFrom && b.date <= pTo && ACTIVE.includes(b.status)).length;

  // Today's revenue is compared with last week *up to the same time*, so a half-day isn't measured against a full one
  const hourlyToday = useMemo(() => hourly(state, today, finance), [state, today, finance]);
  const hourlyLastWeek = useMemo(() => hourly(state, addDays(today, -7), finance), [state, today, finance]);
  const revenuePrev = range === 'today' ? hourlyLastWeek.at(mins) : kPrev.revenue;

  const change = (a, b) => (b ? ((a - b) / b) * 100 : null);
  const vsTitle = `vs ${periodLabel}${range === 'today' ? ' by this time' : ''}`;

  const kpis = [
    finance && { key: 'revenue', label: 'Revenue', icon: Wallet, sub: range === 'today' ? 'Today so far' : `Last ${span} days`, help: 'Services, retail and online orders, net of discounts and refunds.', value: naira(kNow.revenue), delta: change(kNow.revenue, revenuePrev), spark: series.map((d) => d.revenue) },
    { key: 'bookings', label: 'Bookings', icon: CalendarCheck, sub: range === 'today' ? `${period[0]?.completed ?? 0} done · ${Math.max(0, bookingsNow - (period[0]?.completed ?? 0))} to go` : `${(bookingsNow / span).toFixed(1)} a day`, help: 'Bookings that hold a therapist and room: pending, booked, confirmed, checked in, in treatment or completed.', value: bookingsNow.toLocaleString('en-NG'), delta: change(bookingsNow, bookingsPrev), spark: series.map((d) => d.bookings) },
    { key: 'utilization', label: 'Utilization', icon: GaugeIcon, sub: 'Target 65–75%', help: 'Booked treatment minutes divided by rostered therapist minutes.', value: pct(kNow.utilization), delta: kNow.utilization - kPrev.utilization, unit: ' pts', spark: series.map((d) => d.utilization) },
    finance
      ? { key: 'ticket', label: 'Average ticket', icon: TrendingUp, sub: 'Per completed visit', help: 'Revenue divided by the number of client visits completed in the period.', value: kNow.visits ? naira(kNow.avgTicket) : '—', delta: kNow.visits && kPrev.visits ? change(kNow.avgTicket, kPrev.avgTicket) : null, spark: series.map((d) => d.avgTicket) }
      : { key: 'online', label: 'Online share', icon: TrendingUp, sub: 'Target ≥ 40%', help: 'Share of bookings made on the website or WhatsApp.', value: pct(kNow.onlineShare), delta: kNow.onlineShare - kPrev.onlineShare, unit: ' pts', spark: series.map((d) => d.online) },
  ].filter(Boolean);

  const metrics = [
    finance && { id: 'revenue', label: 'Revenue', format: naira },
    { id: 'bookings', label: 'Bookings', format: (v) => (v ?? 0).toLocaleString('en-NG', { maximumFractionDigits: 0 }) },
    { id: 'utilization', label: 'Utilization', format: (v) => pct(v) },
  ].filter(Boolean);
  const m = metrics.find((x) => x.id === metric) ?? metrics[0];
  // Revenue for today is still accumulating, so the revenue trend uses full days only
  const partial = m.id === 'revenue';
  const cs = partial ? series.slice(0, -1) : series;
  const ps = partial ? prevSeries.slice(0, -1) : prevSeries;
  const chartData = cs.map((d, i) => ({
    label: fmtDate(d.date, { day: 'numeric', month: 'short' }),
    sub: `${fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}${d.date === today ? ' · so far' : ''}`,
    value: d[m.id],
    prev: ps[i]?.[m.id] ?? 0,
  }));
  const chartTotal = m.id === 'utilization' ? null : sum(cs, (d) => d[m.id]);
  const chartPrevTotal = m.id === 'utilization' ? null : sum(ps, (d) => d[m.id]);
  const days = cs.length;
  const daysLabel = partial ? `${days} full days` : `${days} days`;

  // Today's floor
  const todays = state.bookings.filter((b) => b.date === today);
  const capacity = useMemo(() => capacityToday(state, today), [state, today]);

  const exportCsv = () => {
    const rows = period.map((d) => [d.date, d.bookings, d.completed, d.utilization.toFixed(1), ...(finance ? [Math.round(d.revenue), Math.round(d.service), Math.round(d.retail)] : [])]);
    const head = ['Date', 'Bookings', 'Completed', 'Utilization %', ...(finance ? ['Revenue (NGN)', 'Services (NGN)', 'Retail (NGN)'] : [])];
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `spa-dashboard-${from}${from !== today ? `-to-${today}` : ''}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onSite = todays.filter((b) => ['checked_in', 'in_treatment'].includes(b.status)).length;
  const firstName = user.name.replace(/^(Mrs?\.?|Ms\.?|Dr\.?)\s+/i, '').split(' ')[0];

  return (
    <div className="dx">
      <header className="dx-head">
        <div>
          <div className="dx-eyebrow">{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {fmtTime(mins)}</div>
          <h1 className="dx-hello">{greet(mins)}, {firstName}!</h1>
          <p className="dx-lede">
            <b>{todays.filter((b) => ACTIVE.includes(b.status)).length}</b> bookings today · <b>{onSite}</b> guests on site
            {alerts.list.length > 0 && <> · <b>{alerts.list.length}</b> item{alerts.list.length > 1 ? 's' : ''} need attention</>}
          </p>
        </div>
        {canBook && (
          <div className="dx-actions">
            <button className="dx-btn" onClick={() => setNewBooking({ source: 'walkin' })}><UserPlus size={17} />Walk-in</button>
            <button className="dx-btn dark" onClick={() => setNewBooking({})}><CalendarPlus size={17} />New booking</button>
          </div>
        )}
      </header>

      <div className="dx-toolbar">
        <div className="dx-seg" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.value} className={range === r.value ? 'on' : ''} aria-pressed={range === r.value} onClick={() => setRange(r.value)}>{r.label}</button>
          ))}
        </div>
        <span className="dx-compare">Compared with {periodLabel}</span>
        <button className="dx-btn ghost" onClick={exportCsv}><Download size={16} />Export CSV</button>
      </div>

      <section className="dx-kpis" style={{ '--n': kpis.length }} aria-label="Key figures">
        {kpis.map(({ key, ...k }) => <KpiCard key={key} {...k} deltaTitle={vsTitle} />)}
      </section>

      <div className="dx-grid dx-2-1">
        <div className="dx-card">
          <div className="dx-card-head">
            <div>
              <div className="dx-title">{m.label} trend <Help text={`Daily ${m.label.toLowerCase()} for the last ${daysLabel}${partial ? ' (today is still in progress, so it is left out)' : ''}. The dashed line is the ${days} days before. Hover or use the arrow keys to read values.`} /></div>
              <div className="dx-big num">
                {chartTotal != null ? m.format(chartTotal) : pct(sum(cs, (d) => d.utilization) / cs.length)}
                <DeltaPill value={chartTotal != null ? change(chartTotal, chartPrevTotal) : sum(cs, (d) => d.utilization) / cs.length - sum(ps, (d) => d.utilization) / ps.length} unit={chartTotal != null ? '%' : ' pts'} title={`vs the ${days} days before`} />
              </div>
              <div className="dx-sub">{chartTotal != null ? `Last ${daysLabel}` : `Average over the last ${daysLabel}`}</div>
            </div>
            <div className="dx-seg sm" role="group" aria-label="Chart metric">
              {metrics.map((x) => <button key={x.id} className={m.id === x.id ? 'on' : ''} aria-pressed={m.id === x.id} onClick={() => setMetric(x.id)}>{x.label}</button>)}
            </div>
          </div>
          {finance && m.id === 'revenue' && (
            <div className="dx-split">
              <div><span className="dx-swatch" style={{ background: 'var(--dx-line)' }} />Services <b className="num">{naira(sum(cs, (d) => d.serviceNet))}</b></div>
              <div><span className="dx-swatch" style={{ background: 'var(--cat-2)' }} />Retail & online <b className="num">{naira(sum(cs, (d) => d.retailNet))}</b></div>
              <div><span className="dx-swatch dashed" />Previous {days} days</div>
            </div>
          )}
          {!(finance && m.id === 'revenue') && <div className="dx-split"><div><span className="dx-swatch dashed" />Previous {days} days</div></div>}
          <AreaChart data={chartData} format={m.format} showPrev prevLabel={`${days} days before`} ariaLabel={`${m.label} by day, last ${daysLabel}`} highlightLast />
        </div>

        <CapacityCard cap={capacity} />
      </div>

      <div className="dx-grid dx-2-1">
        {can(role, 'calendar') && <Activity todays={todays} L={L} now={now} finance={finance} showClients={can(role, 'clients')} onOpen={canBook ? setOpen : null} />}
        <div className="dx-stack">
          <HeroCard finance={finance} today={hourlyToday} lastWeek={hourlyLastWeek} mins={mins} weekday={fmtDate(today, { weekday: 'long' })} onSite={onSite} />
          <AttentionDeck alerts={alerts.list} />
        </div>
      </div>

      <div className="dx-grid dx-auto">
        {can(role, 'rosters') && <Therapists state={state} today={today} mins={mins} L={L} />}
        <Channels state={state} from={from} to={today} k={kNow} range={range} span={span} />
        {can(role, 'rooms') && <Rooms rooms={state.rooms} />}
      </div>

      {(finance || can(role, 'orders')) && (
        <div className="dx-grid dx-auto">
          {finance && <TopServices state={state} from={from} to={today} L={L} label={range === 'today' ? 'Today' : `Last ${span} days`} />}
          {can(role, 'orders') && <Orders state={state} L={L} />}
        </div>
      )}

      {newBooking && <NewBookingModal initial={newBooking} onClose={() => setNewBooking(null)} />}
      {open && <BookingDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ---------- Cards ---------- */

function CapacityCard({ cap }) {
  const segs = [
    { key: 'done', label: 'Completed', value: cap.done, color: 'var(--cat-1)' },
    { key: 'live', label: 'In progress', value: cap.live, color: 'var(--cat-3)' },
    { key: 'ahead', label: 'Booked ahead', value: cap.ahead, color: 'var(--cat-2)' },
  ];
  const booked = cap.done + cap.live + cap.ahead;
  const total = Math.max(cap.shift, booked);
  const free = Math.max(0, cap.shift - booked);
  return (
    <div className="dx-card dx-capacity">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Therapist capacity <Help text="Today's rostered therapist minutes, split into completed, in-progress and booked-ahead treatment time. The rest is free to sell." /></div>
          <div className="dx-sub">Today · {cap.onShift} therapist{cap.onShift === 1 ? '' : 's'} on shift</div>
        </div>
      </div>
      {cap.shift ? (
        <>
          <Gauge segments={segs} total={total} center={pct((booked / cap.shift) * 100)} sub={`booked of ${fmtDuration(cap.shift)}`} />
          <div className="dx-legend">
            {segs.map((s) => <div key={s.key}><i style={{ background: s.color }} />{s.label}<b className="num">{fmtDuration(s.value)}</b></div>)}
            <div><i className="free" />Free to sell<b className="num">{fmtDuration(free)}</b></div>
          </div>
        </>
      ) : <Empty icon={Users} title="Nobody on shift today" />}
    </div>
  );
}

function HeroCard({ finance, today, lastWeek, mins, weekday, onSite }) {
  const fmt = finance ? naira : (v) => `${Math.round(v)} arrivals`;
  const nowVal = today.at(mins);
  const thenVal = lastWeek.at(mins);
  const d = thenVal ? ((nowVal - thenVal) / thenVal) * 100 : null;
  const data = today.points.map((p, i) => ({
    label: p.label, sub: `By ${p.label}`,
    value: p.mins <= Math.max(mins, OPEN) ? p.value : null,
    prev: lastWeek.points[i].value,
  }));
  return (
    <div className="dx-card dx-hero">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">{finance ? 'Takings today' : 'Arrivals today'}</div>
          <div className="dx-sub">Hour by hour vs last {weekday}</div>
        </div>
        <span className="dx-hero-chip">{onSite} on site</span>
      </div>
      <div className="dx-hero-value num">{finance ? naira(nowVal) : Math.round(nowVal)}</div>
      <div className="dx-hero-delta">
        {d == null ? 'No comparison yet' : <><b>{d >= 0 ? '▲' : '▼'} {Math.abs(d).toFixed(0)}%</b> vs last {weekday} by now</>}
      </div>
      <AreaChart data={data} format={fmt} height={110} compact showPrev prevLabel={`Last ${weekday}`} ariaLabel="Cumulative today by hour" highlightLast />
    </div>
  );
}

function Activity({ todays, L, now, finance, showClients, onOpen }) {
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
    <div className="dx-card dx-activity">
      <div className="dx-card-head wrap">
        <div>
          <div className="dx-title">Today's guests <Help text={`Every booking for today. Search by ${showClients ? 'client, phone, ' : ''}service, therapist, room or reference.`} /></div>
          <div className="dx-sub">{todays.length} bookings · {new Set(todays.map((b) => b.clientId)).size} clients</div>
        </div>
        <label className="dx-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={showClients ? 'Search guests, services, staff…' : 'Search services, staff, rooms…'} aria-label="Search today's bookings" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search"><X size={14} /></button>}
        </label>
      </div>
      <div className="dx-tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
            {x.label}<span className="num">{counts[x.id]}</span>
          </button>
        ))}
      </div>
      <div className="dx-rows">
        {list.map((b) => {
          // Roles without client access see the booking, not who it is for
          const c = showClients ? L.client[b.clientId] : { name: 'Guest' };
          const s = L.service[b.serviceId];
          const late = now.mins - b.start;
          const Row = onOpen ? 'button' : 'div';
          return (
            <Row key={b.id} className={`dx-row ${onOpen ? 'clickable' : ''}`} onClick={onOpen ? () => onOpen(b.id) : undefined}>
              <span className="dx-time num">{fmtTime(b.start)}</span>
              <Avatar name={c?.name ?? '?'} />
              <span className="dx-row-main">
                <span className="dx-row-title">
                  {c?.name ?? 'Guest'}
                  {late > 0 && ['booked', 'confirmed'].includes(b.status) && <Badge tone={late >= 15 ? 'critical' : 'warn'}>{late}m late</Badge>}
                </span>
                <span className="dx-row-sub">{s?.name} · {fmtDuration(b.duration)} · {L.staff[b.staffId]?.name.split(' ')[0]} · {L.room[b.roomId]?.name}</span>
              </span>
              {finance && <span className="dx-row-price num">{naira(b.price)}</span>}
              <StatusBadge status={b.status} />
            </Row>
          );
        })}
        {!list.length && <Empty icon={CalendarCheck} title={term ? 'No matches' : tab === 'next' ? 'No more arrivals today' : 'Nothing here yet'}>{term ? `Nothing in “${t.label}” matches “${q}”.` : null}</Empty>}
      </div>
      <Link to="/calendar" className="dx-foot-link">Open calendar <ArrowRight size={14} /></Link>
    </div>
  );
}

function Therapists({ state, today, mins, L }) {
  const rows = state.staff.filter((s) => s.role === 'therapist').map((t) => {
    const sh = shiftFor(state, t.id, today);
    const mine = state.bookings.filter((b) => b.date === today && b.staffId === t.id && ACTIVE.includes(b.status)).sort((a, b) => a.start - b.start);
    const booked = sum(mine, (b) => b.duration);
    const current = mine.find((b) => b.status === 'in_treatment');
    const next = mine.find((b) => b.start >= mins && ['pending', 'booked', 'confirmed', 'checked_in'].includes(b.status));
    const p = sh ? (booked / (sh.end - sh.start)) * 100 : 0;
    let status;
    if (!sh) status = { tone: '', text: 'Off today' };
    else if (current) status = { tone: 'live', text: `With ${L.client[current.clientId]?.name.split(' ')[0]} until ${fmtTime(current.start + current.duration)}` };
    else if (mins < sh.start) status = { tone: '', text: `Starts ${fmtTime(sh.start)}` };
    else if (mins >= sh.end) status = { tone: '', text: 'Shift finished' };
    else if (next) status = { tone: 'free', text: `Free · next at ${fmtTime(next.start)}` };
    else status = { tone: 'free', text: `Free until ${fmtTime(sh.end)}` };
    return { t, sh, p, count: mine.length, booked, status };
  }).sort((a, b) => (!!b.sh - !!a.sh) || b.p - a.p);
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Therapists today <Help text="Ring shows booked minutes as a share of each therapist's shift." /></div>
          <div className="dx-sub">{rows.filter((r) => r.sh).length} on shift</div>
        </div>
        <Link to="/staff" className="dx-link">Roster <ArrowRight size={14} /></Link>
      </div>
      <div className="dx-list">
        {rows.map(({ t, sh, p, count, booked, status }) => (
          <div key={t.id} className={`dx-person ${sh ? '' : 'off'}`}>
            <Ring value={p} tone={p > 90 ? 'warn' : p < 40 ? 'low' : ''} />
            <div className="dx-person-main">
              <div className="dx-row-title">{t.name}</div>
              <div className={`dx-state ${status.tone}`}>{status.text}</div>
            </div>
            <div className="dx-person-meta">
              <span><b className="num">{count}</b> booking{count === 1 ? '' : 's'}</span>
              <span>{sh ? fmtDuration(booked) : '—'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Channels({ state, from, to, k, range, span }) {
  const inR = (d) => d >= from && d <= to;
  const hasVisits = state.sales.some((s) => inR(s.date) && s.items.some((i) => i.kind === 'service'));
  const hasDecided = state.bookings.some((b) => inR(b.date) && ['completed', 'no_show', 'cancelled'].includes(b.status));
  const hasReviews = state.reviews.some((r) => inR(r.date));
  const rows = Object.entries(SOURCES).map(([key, label]) => ({
    key, label, value: state.bookings.filter((b) => b.date >= from && b.date <= to && b.source === key).length,
  })).filter((c) => c.value).sort((a, b) => b.value - a.value);
  const total = sum(rows, (r) => r.value);
  const targets = [
    { label: 'No-show rate', has: hasDecided, text: pct(k.noShowRate, 1), target: '< 5%', ok: k.noShowRate < 5 },
    { label: 'Rebooking', has: hasVisits, text: pct(k.rebooking), target: '≥ 40%', ok: k.rebooking >= 40 },
    { label: 'Cancellations', has: hasDecided, text: pct(k.cancelRate, 1), target: '< 10%', ok: k.cancelRate < 10 },
    { label: 'NPS', has: hasReviews, text: String(k.nps), target: '≥ 60', ok: k.nps >= 60 },
  ];
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div>
          <div className="dx-title">Bookings by channel</div>
          <div className="dx-sub">{range === 'today' ? 'Today' : `Last ${span} days`} · online share {pct(k.onlineShare)}</div>
        </div>
      </div>
      {total ? (
        <>
          <div className="dx-stackbar" role="img" aria-label={rows.map((r) => `${r.label} ${r.value}`).join(', ')}>
            {rows.map((r, i) => <span key={r.key} style={{ width: `${(r.value / total) * 100}%`, background: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }} title={`${r.label}: ${r.value}`} />)}
          </div>
          <div className="dx-channel-list">
            {rows.map((r, i) => (
              <div key={r.key}><i style={{ background: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }} />{r.label}<b className="num">{r.value}</b><span className="num">{pct((r.value / total) * 100)}</span></div>
            ))}
          </div>
        </>
      ) : <Empty icon={CalendarCheck} title="No bookings in this period" />}
      <div className="dx-targets">
        {targets.map((t) => (
          <div key={t.label} className={`dx-target ${!t.has ? 'none' : t.ok ? 'ok' : 'watch'}`}>
            <div className="dx-target-label">{t.label}</div>
            <div className="dx-target-value num">{t.has ? t.text : '—'}</div>
            <div className="dx-target-foot">{!t.has ? 'No data yet' : t.ok ? 'On target' : 'Watch'} · {t.target}</div>
          </div>
        ))}
      </div>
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
        <Link to="/rooms" className="dx-link">Board <ArrowRight size={14} /></Link>
      </div>
      <div className="dx-rooms">
        {rooms.map((r) => (
          <Link to="/rooms" key={r.id} className={`dx-room ${ROOM_TONE[r.status]}`}>
            <span className="dx-room-icon"><BedDouble size={16} /></span>
            <span className="dx-room-name">{r.name}</span>
            <span className="dx-room-sub">{r.label}</span>
            <span className="dx-room-status"><i />{ROOM_LABEL[r.status]}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function TopServices({ state, from, to, L, label }) {
  const m = {};
  state.sales.filter((s) => s.date >= from && s.date <= to).forEach((s) => s.items.filter((i) => i.kind === 'service').forEach((i) => {
    const sv = L.service[i.refId];
    const name = sv ? `${sv.name} · ${sv.duration}m` : i.name;
    m[name] ??= { value: 0, count: 0 };
    m[name].value += i.price * (i.qty ?? 1);
    m[name].count += i.qty ?? 1;
  }));
  const rows = Object.entries(m).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value).slice(0, 6);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Top services</div><div className="dx-sub">{label} · by revenue</div></div>
        <Link to="/catalog" className="dx-link">Catalog <ArrowRight size={14} /></Link>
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

const ORDER_STEPS = ['paid', 'packed', 'dispatched', 'delivered'];
function Orders({ state, L }) {
  const nav = useNavigate();
  const open = state.orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  return (
    <div className="dx-card">
      <div className="dx-card-head">
        <div><div className="dx-title">Online orders</div><div className="dx-sub">{open.length} in progress · {state.orders.filter((o) => o.status === 'paid').length} to pack</div></div>
        <Link to="/orders" className="dx-link">Queue <ArrowRight size={14} /></Link>
      </div>
      <div className="dx-list">
        {open.slice(0, 5).map((o) => {
          const step = ORDER_STEPS.indexOf(o.status);
          return (
            <button key={o.id} className="dx-order" onClick={() => nav('/orders')}>
              <span className="dx-room-icon"><ShoppingBag size={16} /></span>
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
