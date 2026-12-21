import { branchOn } from './branches.js';

export const ROLES = {
  owner: { label: 'Owner', desc: 'Everything: settings, pricing, finance, users' },
  manager: { label: 'Spa Manager', desc: 'Schedules, approvals, inventory, reports' },
  frontdesk: { label: 'Front Desk', desc: 'Bookings, check-in/out, payments, inbox' },
  therapist: { label: 'Therapist', desc: 'Own schedule, own clients, own earnings' },
  attendant: { label: 'Spa Attendant', desc: 'Rooms, wet-area checks, checklists' },
  inventory: { label: 'Inventory Officer', desc: 'Stock, purchase orders, deliveries' },
  accountant: { label: 'Accountant', desc: 'Read-only finance, reports, exports' },
  sales: { label: 'Client Advisor', desc: 'Own client book, leads, sales and commission' },
  hr: { label: 'HR Manager', desc: 'Staff records, attendance, leave, certifications' },
};

/** Section 4.2 permission matrix. full | view | own | none */
const M = {
  calendar:     { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'own', attendant: 'view', inventory: 'none', accountant: 'view' },
  bookings:     { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  clients:      { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'own', attendant: 'none', inventory: 'none', accountant: 'none' },
  health:       { owner: 'full', manager: 'full', frontdesk: 'flags', therapist: 'own', attendant: 'none', inventory: 'none', accountant: 'none' },
  payments:     { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  approve:      { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  prices:       { owner: 'full', manager: 'own', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  catalog:      { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'view', attendant: 'none', inventory: 'none', accountant: 'view' },
  rosters:      { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'own', attendant: 'own', inventory: 'none', accountant: 'none' },
  commissions:  { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'own', attendant: 'none', inventory: 'none', accountant: 'view' },
  inventory:    { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'full', accountant: 'view' },
  rooms:        { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'own', attendant: 'full', inventory: 'none', accountant: 'none' },
  finance:      { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'full' },
  settings:     { owner: 'full', manager: 'none', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  audit:        { owner: 'full', manager: 'view', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' },
  inbox:        { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  orders:       { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'full', accountant: 'view' },
  memberships:  { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' },
  marketing:    { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' },
  /* ESB Brand: the whole brand and its branches */
  brand:        { owner: 'full', manager: 'view', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' },
  derma:        { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'view', attendant: 'none', inventory: 'view', accountant: 'view' },
  production:   { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'full', accountant: 'view' },
  dental:       { owner: 'full', manager: 'view', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' },
  dentalRecords:{ owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'own', attendant: 'none', inventory: 'none', accountant: 'none' },
  institute:    { owner: 'full', manager: 'full', frontdesk: 'own', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' },
  progress:     { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'own', attendant: 'none', inventory: 'none', accountant: 'none' }, // treatment plans, scores and photos
  /* Tasks & deadlines: full = give work to anyone and sign it off; own = your own tasks and to-dos */
  tasks:        { owner: 'full', manager: 'full', frontdesk: 'own', therapist: 'own', attendant: 'own', inventory: 'own', accountant: 'own' },
  /* Internal Platform Specification §5–11 */
  ownership:    { owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' }, // assign / reassign client owners
  leads:        { owner: 'full', manager: 'full', frontdesk: 'full', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'view' }, // pipeline
  commissionRun:{ owner: 'full', manager: 'full', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'full' }, // close, approve, adjust, targets
  procedures:   { owner: 'full', manager: 'full', frontdesk: 'view', therapist: 'view', attendant: 'view', inventory: 'view', accountant: 'none' }, // protocol library
  hr:           { owner: 'full', manager: 'view', frontdesk: 'none', therapist: 'none', attendant: 'none', inventory: 'none', accountant: 'none' }, // staff records
  attendance:   { owner: 'full', manager: 'full', frontdesk: 'own', therapist: 'own', attendant: 'own', inventory: 'own', accountant: 'own' }, // clock-in and exceptions
};

/* The two roles added by the specification, across every area (anything not listed is 'none'). */
const NEW_ROLES = {
  sales: {
    calendar: 'view', bookings: 'full', clients: 'own', payments: 'full', catalog: 'view', commissions: 'own', rosters: 'own', memberships: 'full',
    marketing: 'view', derma: 'view', tasks: 'own', leads: 'own', procedures: 'view', attendance: 'own', orders: 'view',
  },
  hr: {
    rosters: 'full', approve: 'full', tasks: 'full', hr: 'full', attendance: 'full', procedures: 'view', audit: 'view', calendar: 'view',
  },
};
for (const [role, caps] of Object.entries(NEW_ROLES)) for (const [cap, lvl] of Object.entries(caps)) if (M[cap]) M[cap][role] = lvl;

/* A branch that is switched off is off for everyone: page, menu, actions and data. */
if (!branchOn('br_institute')) M.institute = {};

/** Ranks someone can ask for on the sign-in page. Owner access is only given from Users. */
export const REQUEST_ROLES = ['frontdesk', 'therapist', 'sales', 'attendant', 'inventory', 'accountant', 'hr', 'manager'];

export const access = (role, cap) => M[cap]?.[role] ?? 'none';
export const can = (role, cap) => access(role, cap) !== 'none';
export const canEdit = (role, cap) => ['full', 'own'].includes(access(role, cap));
