'use client';
import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Handshake, ListPlus, LogIn, Plus, ShoppingCart, UserPlus } from 'lucide-react';
import { useNavigate } from '../lib/router';
import { useStore } from '../store/store';
import { access, can } from '../lib/permissions';
import { NewBookingModal } from './booking';

/** Everyday jobs this role can start from anywhere. Also listed in search. */
export function quickActions(role) {
  return [
    access(role, 'bookings') === 'full' && { id: 'booking', label: 'New booking', sub: 'Pick a client, treatment and time', icon: CalendarPlus },
    access(role, 'payments') === 'full' && { id: 'sale', label: 'New sale', sub: 'Treatments, products, gift cards', icon: ShoppingCart, go: '/front-desk?tab=pos' },
    access(role, 'clients') === 'full' && { id: 'client', label: 'New client', sub: 'Name and phone number', icon: UserPlus, go: '/clients?new=1' },
    ['full', 'own'].includes(access(role, 'leads')) && { id: 'lead', label: 'New lead', sub: 'Someone who might buy', icon: Handshake, go: '/sales?new=1' },
    can(role, 'tasks') && { id: 'task', label: access(role, 'tasks') === 'full' ? 'New task' : 'New to-do', sub: access(role, 'tasks') === 'full' ? 'Give someone work and a deadline' : 'A reminder for yourself', icon: ListPlus, go: '/tasks?new=1' },
    can(role, 'attendance') && { id: 'clock', label: 'Clock in or out', sub: 'Start or finish your day', icon: LogIn, go: '/people?tab=me' },
  ].filter(Boolean);
}

export default function QuickNew() {
  const { role } = useStore();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [booking, setBooking] = useState(false);
  const ref = useRef(null);
  const items = quickActions(role);
  useEffect(() => {
    const start = () => setBooking(true);
    window.addEventListener('esb:new-booking', start);
    return () => window.removeEventListener('esb:new-booking', start);
  }, []);
  useEffect(() => { if (open) ref.current?.querySelector('button')?.focus(); }, [open]);
  const keys = (e) => {
    if (e.key === 'Escape') return setOpen(false);
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return undefined;
    e.preventDefault();
    const list = [...ref.current.querySelectorAll('button')];
    return list[(list.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
  };
  if (!items.length) return null;
  return (
    <div className="qnew">
      <button type="button" className="quick-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}><Plus size={17} /><span>New</span></button>
      {open && (
        <>
          <div className="quick-shade" onClick={() => setOpen(false)} />
          <div className="quick-menu" role="menu" ref={ref} onKeyDown={keys}>
            {items.map((a) => (
              <button key={a.id} type="button" role="menuitem" onClick={() => { setOpen(false); if (a.go) nav(a.go); else setBooking(true); }}>
                <span><a.icon size={17} /></span><span><b>{a.label}</b><small>{a.sub}</small></span>
              </button>
            ))}
          </div>
        </>
      )}
      {booking && <NewBookingModal onClose={() => setBooking(false)} />}
    </div>
  );
}
