'use client';
import { useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useNavigate } from '../lib/router';
import { useStore } from '../store/store';
import { access, can } from '../lib/permissions';
import { Drawer } from './ui';

const full = (cap) => (r) => access(r, cap) === 'full';
const has = (cap) => (r) => can(r, cap);
const GUIDES = [
  { q: 'Book a client', show: full('bookings'), go: '/calendar', steps: ['Click New at the top, then New booking.', 'Choose the client (or add them), the treatment and the day.', 'Pick one of the free times shown. The room and therapist are chosen for you.', 'Click Confirm booking, then tell the client on WhatsApp if you like.'] },
  { q: 'Check a client in and take payment', show: full('payments'), go: '/front-desk', steps: ['Open Front Desk. Today’s arrivals are listed by time.', 'Click Check in when they arrive.', 'When the treatment is finished, click Checkout.', 'Choose how they paid, then complete the sale.'] },
  { q: 'Sell a product or gift card', show: full('payments'), go: '/front-desk?tab=pos', steps: ['Click New, then New sale.', 'Tap what they are buying. Add the client so they earn points.', 'Check “Sold by” names the right advisor.', 'Add the payment and complete the sale.'] },
  { q: 'Follow up a possible client (lead)', show: has('leads'), go: '/sales', steps: ['Click New, then New lead. Add their name and phone number.', 'Set the next step and its date.', 'As things move on, change the stage.', 'When they agree, click Make client.'] },
  { q: 'Find a client and see their history', show: has('clients'), go: '/clients', steps: ['Click the search bar (or press ⌘K / Ctrl K).', 'Type their name or phone number.', 'Open them to see visits, spending, points and notes.'] },
  { q: 'Clock in and out', show: has('attendance'), go: '/people?tab=me', steps: ['Click New, then Clock in or out.', 'Press Clock in when you start and Clock out when you leave.', 'If you were late, add the reason. Your manager will see it.'] },
  { q: 'Give someone a task', show: full('tasks'), go: '/tasks', steps: ['Click New, then New task.', 'Say what needs doing, who does it and the deadline.', 'They get an alert. You see it move from To do to Done.', 'If it needs your sign-off, approve it when they finish.'] },
  { q: 'Finish a task', show: (r) => can(r, 'tasks') && access(r, 'tasks') !== 'full', go: '/tasks', steps: ['Open Tasks & Deadlines to see your work, soonest first.', 'Open the task and tick each step.', 'Mark it done. If you need longer, ask for more time.'] },
  { q: 'Ask for leave or swap a shift', show: has('rosters'), go: '/staff', steps: ['Open Staff & Rosters.', 'Click Request leave or Swap a shift, and choose the date.', 'Your manager is told straight away, and you see the answer there.'] },
  { q: 'See what I’ve earned', show: (r) => access(r, 'commissions') === 'own', go: '/commissions', steps: ['Open Commissions to see each sale and treatment you earned from.', 'If a line looks wrong, click Query and say why.'] },
  { q: 'Close the month’s commissions', show: has('commissionRun'), go: '/commissions', steps: ['Choose the month that has ended.', 'Answer any staff queries.', 'A manager clicks Close month, then the owner or accountant clicks Approve for payroll.', 'Click Payroll export for the file.'] },
  { q: 'Keep staff files up to date', show: has('hr'), go: '/people?tab=staff', steps: ['Open ERM · People, then Staff records.', 'Click a person to see their file.', 'Add certificates with their expiry dates. An expired one stops new bookings that need it.'] },
  { q: 'Restock or count products', show: full('inventory'), go: '/inventory', steps: ['Open Inventory. Low items are marked.', 'Use Purchase orders to reorder, and receive the delivery when it arrives.', 'Use Stock count to correct the numbers.'] },
  { q: 'Work when the internet is down', show: () => true, steps: ['Just carry on. The button at the top changes to Offline.', 'Bookings, sales and notes are saved on this device.', 'They are sent by themselves when the connection is back.', 'If something couldn’t be saved, the button turns red. Click it to sort it out.'] },
];

export default function HelpGuide({ onClose }) {
  const { role, user } = useStore();
  const nav = useNavigate();
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const list = GUIDES.filter((g) => g.show(role) && (!q || `${g.q} ${g.steps.join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <Drawer title="How do I…?" sub={`Short guides for what you do, ${user.name.split(' ')[0]}`} onClose={onClose}>
      <input className="input" placeholder="Search the guides" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the guides" />
      <div className="guide-list">
        {list.map((g) => (
          <div key={g.q} className={`guide ${open === g.q ? 'open' : ''}`}>
            <button type="button" onClick={() => setOpen(open === g.q ? null : g.q)} aria-expanded={open === g.q}>{g.q}<ChevronDown size={16} /></button>
            {open === g.q && <div><ol>{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>{g.go && <button type="button" className="btn sm primary" onClick={() => { onClose(); nav(g.go); }}>Take me there<ArrowRight size={14} /></button>}</div>}
          </div>
        ))}
        {!list.length && <p className="small muted">No guide matches “{q}”.</p>}
      </div>
    </Drawer>
  );
}
