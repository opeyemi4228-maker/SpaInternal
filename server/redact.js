/**
 * What each person is allowed to receive. The browser hides things too, but this is the
 * real boundary: data a role may not see never leaves the server.
 */
import { access, can } from '../src/lib/permissions.js';
import { canSeeTask } from '../src/lib/tasks.js';
import { branchOn } from '../src/lib/branches.js';
import { CLINICAL_SKILLS } from '../src/lib/progress.js';

const SECRET_STAFF = ['passwordHash', 'pinHash', 'pin'];
const SECRET_SETTINGS = ['managerPin'];

/** Collections a role does not receive at all. */
function hiddenCollection(coll, role) {
  switch (coll) {
    case 'audit': return !can(role, 'audit');
    case 'conversations': return !can(role, 'inbox');
    case 'messageLog':
    case 'outbox':
    case 'calls':
    case 'loyaltyLog': return !can(role, 'clients');
    case 'treatmentPlans':
    case 'photos': return !can(role, 'progress');
    case 'consents': return !can(role, 'health');
    case 'treatmentRecords': return !['full', 'own'].includes(access(role, 'health'));
    case 'dentalFiles':
    case 'dentalRequests': return !can(role, 'dentalRecords');
    case 'expenses': return !can(role, 'finance');
    case 'cashups': return !(can(role, 'payments') || can(role, 'finance'));
    case 'giftCards':
    case 'credits': return !(can(role, 'memberships') || can(role, 'payments'));
    case 'campaigns': return !can(role, 'marketing');
    case 'orders': return !can(role, 'orders');
    case 'purchaseOrders':
    case 'stockMoves': return !can(role, 'inventory');
    case 'sales': return role === 'attendant' || role === 'hr';
    case 'sessions':
    case 'syncLog': return true;
    case 'accessRequests': return !can(role, 'settings');
    case 'courses':
    case 'students': return !can(role, 'institute');
    case 'batches': return !(can(role, 'production') || can(role, 'inventory'));
    case 'recruits': return !can(role, 'dental');
    case 'leads': return !can(role, 'leads');
    case 'ownershipLog': return !(can(role, 'ownership') || role === 'sales');
    case 'commissionPeriods':
    case 'targets': return !(can(role, 'commissions') || can(role, 'commissionRun'));
    case 'procedures': return !can(role, 'procedures');
    case 'attendance': return !can(role, 'attendance');
    default: return false;
  }
}

/** Per-user context computed once per broadcast. */
export function viewContext(state, user) {
  const ctx = { user, role: user.role };
  if (user.role === 'sales') ctx.ownClients = new Set(state.clients.filter((c) => c.ownerId === user.id).map((c) => c.id)); // their client book
  if (user.role === 'therapist') {
    ctx.ownClients = new Set();
    for (const b of state.bookings) if (b.staffId === user.id) ctx.ownClients.add(b.clientId);
  }
  return ctx;
}

function limitedClient(c) {
  return {
    id: c.id, name: c.name, gender: c.gender, tags: c.tags, createdAt: c.createdAt, source: c.source,
    preferences: c.preferences, intake: c.intake, loyaltyPoints: c.loyaltyPoints, noShows: c.noShows,
    ownerId: c.ownerId ?? null, phone: '', email: '', birthday: '', notes: '', conditions: [], allergies: [], marketing: {}, limited: true,
  };
}

export function viewEntity(coll, e, ctx) {
  const { role, user } = ctx;
  switch (coll) {
    case 'staff': {
      const out = { ...e };
      for (const k of SECRET_STAFF) delete out[k];
      if (role === 'owner') out.hasPin = !!e.pinHash;
      if (!['owner', 'hr', 'manager'].includes(role) && e.id !== user.id) delete out.hr; // HR record: HR, managers and the person
      return out;
    }
    case 'clients': {
      const lvl = access(role, 'clients');
      if (lvl === 'full') return access(role, 'health') === 'full' ? e : { ...e, skinProfile: null }; // front desk: alert flags only
      // An advisor owns the relationship, not the medical file.
      if (lvl === 'own' && ctx.ownClients?.has(e.id)) return access(role, 'health') === 'none' ? { ...e, conditions: [], allergies: [], skinProfile: null } : e;
      return limitedClient(e);
    }
    case 'bookings': {
      if (access(role, 'clients') === 'full') return e;
      if (role === 'therapist' && e.staffId === user.id) return e;
      return { ...e, notes: '', treatmentNotes: '' };
    }
    case 'sales': {
      if (role === 'sales') return ctx.ownClients?.has(e.clientId) || e.sellerId === user.id || e.credit?.some((c) => c.staffId === user.id) ? e : null;
      if (role === 'therapist') return e.items.some((l) => l.staffId === user.id) || e.tipStaffId === user.id ? e : null;
      return e;
    }
    case 'messageLog':
    case 'outbox':
    case 'calls':
    case 'loyaltyLog': {
      if (access(role, 'clients') === 'own') return ctx.ownClients?.has(e.clientId) ? e : null;
      return e;
    }
    case 'consents':
    case 'treatmentRecords': {
      if (access(role, 'health') === 'own') return ctx.ownClients?.has(e.clientId) ? e : null;
      return e;
    }
    case 'treatmentPlans':
    case 'photos': {
      if (access(role, 'progress') === 'full') return e;
      return ctx.ownClients?.has(e.clientId) && (user.skills || []).some((k) => CLINICAL_SKILLS.includes(k)) ? e : null;
    }
    case 'dentalFiles': {
      if (role === 'therapist' && !(user.skills || []).includes('dental')) return null;
      if (access(role, 'dentalRecords') === 'own') return ctx.ownClients?.has(e.clientId) ? e : null;
      // Front desk sees that a file exists and what the patient wants, not their medical history.
      if (access(role, 'health') !== 'full') return { ...e, medicalHistory: '', medications: '', notes: '', limited: true };
      return e;
    }
    case 'dentalRequests': {
      if (role === 'therapist' && !(user.skills || []).includes('dental')) return null;
      if (access(role, 'dentalRecords') === 'own') return ctx.ownClients?.has(e.clientId) ? e : null;
      return e;
    }
    case 'accessRequests': {
      const out = { ...e };
      delete out.passwordHash; // the requested password stays on the server
      return out;
    }
    case 'branches': return branchOn(e.id) ? e : null;
    case 'tasks': return canSeeTask(e, user) && branchOn(e.branchId) ? e : null;
    case 'orders': return role === 'sales' && !ctx.ownClients?.has(e.clientId) ? null : e;
    case 'leads': return access(role, 'leads') === 'own' && e.ownerId !== user.id ? null : e;
    case 'ownershipLog': return role === 'sales' && e.to !== user.id && e.from !== user.id ? null : e;
    case 'attendance': return access(role, 'attendance') === 'own' && e.staffId !== user.id ? null : e;
    case 'targets': return access(role, 'commissions') === 'full' || can(role, 'commissionRun') || e.staffId === user.id ? e : null;
    case 'commissionPeriods': {
      if (access(role, 'commissions') === 'full' || can(role, 'commissionRun')) return e;
      const mine = (x) => x.staffId === user.id;
      return { ...e, totals: e.totals ? { [user.id]: e.totals[user.id] ?? 0 } : null, adjustments: (e.adjustments || []).filter(mine), queries: (e.queries || []).filter(mine) };
    } // your own work, or everything for managers
    case 'leaveRequests':
    case 'swaps': {
      if (can(role, 'approve')) return e;
      return e.staffId === user.id || e.fromStaff === user.id || e.toStaff === user.id ? e : null;
    }
    default: return e;
  }
}

export function viewMeta(key, value) {
  if (key === 'settings') {
    const out = { ...value };
    for (const k of SECRET_SETTINGS) delete out[k];
    return out;
  }
  return value;
}

/** The full state as one user may see it. */
export function viewState(state, user) {
  const ctx = viewContext(state, user);
  const out = {};
  for (const [k, v] of Object.entries(state)) {
    if (Array.isArray(v)) {
      if (hiddenCollection(k, user.role)) { out[k] = []; continue; }
      const arr = [];
      for (const e of v) { const x = viewEntity(k, e, ctx); if (x) arr.push(x); }
      out[k] = arr;
    } else out[k] = viewMeta(k, v);
  }
  return out;
}

/** A patch as one user may see it. Returns null when nothing in it concerns them. */
export function viewOps(ops, state, user) {
  const ctx = viewContext(state, user);
  const out = [];
  let therapistClients = null;
  for (const op of ops) {
    if (op.meta) { out.push({ meta: op.meta, value: viewMeta(op.meta, op.value) }); continue; }
    if (hiddenCollection(op.coll, user.role)) continue;
    const v = { coll: op.coll, start: [], end: [], update: [], del: [...op.del] };
    for (const part of ['start', 'end', 'update']) {
      for (const e of op[part]) {
        const x = viewEntity(op.coll, e, ctx);
        if (x) v[part].push(x);
        else if (part === 'update') v.del.push(e.id); // it may have been visible before
        if (op.coll === 'bookings' && ctx.ownClients && e.staffId === user.id) (therapistClients ||= new Set()).add(e.clientId);
      }
    }
    if (v.start.length || v.end.length || v.update.length || v.del.length) out.push(v);
  }
  // A therapist who just got a new client must now see that client's full profile.
  if (therapistClients) {
    const clients = state.clients.filter((c) => therapistClients.has(c.id));
    const existing = out.find((o) => o.coll === 'clients');
    if (existing) existing.update.push(...clients.filter((c) => !existing.update.some((x) => x.id === c.id)));
    else out.push({ coll: 'clients', start: [], end: [], update: clients, del: [] });
  }
  return out.length ? out : null;
}
