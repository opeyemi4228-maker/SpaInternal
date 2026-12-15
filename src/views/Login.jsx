'use client';
import { cloneElement, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Briefcase, ChevronDown, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, MailCheck, MessageSquare, Phone, User,
} from 'lucide-react';
import { useStore } from '../store/store';
import { ROLES } from '../lib/permissions';
import SpaArt from '../components/SpaArt';

const SAVED = 'rjv-login'; // { remember, email } — the email only, never the password
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REQUEST_ROLES = ['frontdesk', 'therapist', 'attendant', 'inventory', 'accountant', 'manager'];

function readSaved() {
  try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; }
}

async function post(path, body) {
  try {
    const res = await fetch(`/api/${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: { error: 'Can’t reach the server. Check your connection and try again.' } };
  }
}

export default function Login() {
  const { notice } = useStore();
  const [view, setView] = useState('signin'); // signin | request | forgot | sent
  const [sent, setSent] = useState(null); // { kind, email }
  const [config, setConfig] = useState(null);
  const [offline, setOffline] = useState(false);
  const [email, setEmail] = useState(() => readSaved().email || '');

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then(setConfig).catch(() => setOffline(true));
  }, []);

  const go = (v) => { setView(v); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const branch = config?.branch ? config.branch.replace(/^Rejuvenating Spa\s*—\s*/, '') : '';

  return (
    <div className="au">
      <aside className="au-art">
        <Brand />
        <div className="au-art-copy">
          <h2>One brand. Five branches. One workspace.</h2>
          <p>Derma Aesthetics, the Skincare Kitchen, Rejuvenating Spa, the Dental Clinic and the Skin Institute, all in one calm place.</p>
        </div>
        <SpaArt className="au-illustration" />
      </aside>

      <main className="au-panel">
        <div className="au-mobile-brand"><Brand /></div>
        <div className="au-card" key={view}>
          {offline && <div className="au-alert error" role="alert">Can’t reach the server. Is it running?</div>}
          {view === 'signin' && <SignIn email={email} setEmail={setEmail} notice={notice} config={config} onRequest={() => go('request')} onForgot={() => go('forgot')} />}
          {view === 'request' && <RequestAccess onBack={() => go('signin')} onSent={(e) => { setSent({ kind: 'request', email: e }); setEmail(e); go('sent'); }} />}
          {view === 'forgot' && <Forgot initial={email} onBack={() => go('signin')} onSent={(e) => { setSent({ kind: 'forgot', email: e }); go('sent'); }} />}
          {view === 'sent' && <Sent {...sent} onBack={() => go('signin')} />}
        </div>
        <footer className="au-foot">© {new Date().getFullYear()} ESB Brand{branch ? ` · ${branch}` : ''} · Staff only</footer>
      </main>
    </div>
  );
}

function Brand() {
  return (
    <div className="au-brand">
      <img src="/favicon.svg" alt="" />
      <span>ESB Brand</span>
    </div>
  );
}

/* ---------- Sign in ---------- */

function SignIn({ email, setEmail, notice, config, onRequest, onForgot }) {
  const { login } = useStore();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => readSaved().remember ?? true);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const emailRef = useRef();
  const pwRef = useRef();

  useEffect(() => { (email ? pwRef : emailRef).current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = async (em, pw) => {
    setBusy(true);
    setError('');
    const err = await login(em, pw, remember);
    setBusy(false);
    if (err) { setError(err); pwRef.current?.focus(); return; }
    localStorage.setItem(SAVED, JSON.stringify(remember ? { remember: true, email: em } : { remember: false }));
  };

  const submit = (e) => {
    e.preventDefault();
    const em = email.trim();
    const next = {};
    if (!EMAIL_RE.test(em)) next.email = em ? 'That doesn’t look like an email address.' : 'Enter your work email.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (next.email) return emailRef.current?.focus();
    if (next.password) return pwRef.current?.focus();
    signIn(em, password);
  };

  const demo = config?.demo ? config.demoAccounts.filter((a, i, all) => all.findIndex((x) => x.role === a.role) === i) : [];

  return (
    <>
      <Header title="Sign in" sub="Welcome back! Please enter your details to continue." />
      <Switch view="signin" onRequest={onRequest} />
      {notice && <div className="au-alert warn" role="status">{notice}</div>}
      <form onSubmit={submit} noValidate className="au-form">
        <Field id="si-email" label="Email address" icon={Mail} error={errors.email}>
          <input id="si-email" ref={emailRef} type="email" inputMode="email" autoComplete="username" placeholder="name@rejuvenatingspa.ng"
            value={email} onChange={(e) => { setEmail(e.target.value); setErrors({ ...errors, email: '' }); }} />
        </Field>
        <PasswordField id="si-pw" inputRef={pwRef} label="Password" value={password} autoComplete="current-password" placeholder="Enter your password"
          onChange={(v) => { setPassword(v); setErrors({ ...errors, password: '' }); }} error={errors.password} />

        <div className="au-row">
          <label className="au-check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span className="au-box" aria-hidden />
            Remember me
          </label>
          <button type="button" className="au-link" onClick={onForgot}>Forgot password?</button>
        </div>
        <p className="au-hint">{remember ? 'You’ll stay signed in on this device for 30 days.' : 'You’ll be signed out when you close the browser. Use this on shared computers.'}</p>

        {error && <div className="au-alert error" role="alert">{error}</div>}
        <button type="submit" className="au-btn" disabled={busy}>
          {busy ? <><Loader2 size={18} className="au-spin" />Signing in…</> : <>Sign in<ArrowRight size={18} /></>}
        </button>
      </form>

      <p className="au-alt">New to the team? <button type="button" className="au-link" onClick={onRequest}>Request access</button></p>

      {demo.length > 0 && (
        <div className="au-demo">
          <div className="au-or"><span>Demo mode · sign in as</span></div>
          <div className="au-demo-grid">
            {demo.map((a) => (
              <button key={a.email} type="button" className="au-demo-btn" disabled={busy} onClick={() => { setEmail(a.email); setPassword(config.demoPassword); signIn(a.email, config.demoPassword); }}>
                <span className="au-demo-role">{ROLES[a.role]?.label}</span>
                <span className="au-demo-name">{a.name}</span>
              </button>
            ))}
          </div>
          <p className="au-demo-note">Password <code>{config.demoPassword}</code> · Manager PIN {config.demoPins.manager} · Owner PIN {config.demoPins.owner}</p>
        </div>
      )}
    </>
  );
}

/* ---------- Request access ---------- */

function RequestAccess({ onBack, onSent }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', role: '', password: '', confirm: '', note: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refs = { name: useRef(), email: useRef(), phone: useRef(), role: useRef(), password: useRef(), confirm: useRef() };
  const set = (k) => (v) => { setF((x) => ({ ...x, [k]: v })); setErrors((x) => ({ ...x, [k]: '' })); };

  useEffect(() => { refs.name.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (f.name.trim().length < 2) next.name = 'Enter your full name.';
    if (!EMAIL_RE.test(f.email.trim())) next.email = 'Enter a valid email address.';
    if (f.phone && !/^[+\d][\d\s()-]{6,}$/.test(f.phone.trim())) next.phone = 'Enter a valid phone number.';
    if (!f.role) next.role = 'Choose the role you work in.';
    if (f.password.length < 8) next.password = 'Use at least 8 characters.';
    if (f.confirm !== f.password) next.confirm = 'The passwords don’t match.';
    setErrors(next);
    setError('');
    const first = Object.keys(refs).find((k) => next[k]);
    if (first) return refs[first].current?.focus();
    setBusy(true);
    const { status, data } = await post('signup', { name: f.name, email: f.email, phone: f.phone, role: f.role, password: f.password, note: f.note });
    setBusy(false);
    if (status === 200) return onSent(f.email.trim().toLowerCase());
    if (data.errors) { setErrors(data.errors); const k = Object.keys(refs).find((x) => data.errors[x]); if (k) refs[k].current?.focus(); }
    setError(data.error || 'Something went wrong. Try again.');
  };

  return (
    <>
      <Header title="Request access" sub="New to the team? Tell us who you are. The owner reviews every request and sets your access." />
      <Switch view="request" onSignIn={onBack} />
      <form onSubmit={submit} noValidate className="au-form">
        <Field id="ra-name" label="Full name" icon={User} error={errors.name}>
          <input id="ra-name" ref={refs.name} autoComplete="name" placeholder="e.g. Kemi Adebayo" value={f.name} onChange={(e) => set('name')(e.target.value)} />
        </Field>
        <div className="au-two">
          <Field id="ra-email" label="Work email" icon={Mail} error={errors.email}>
            <input id="ra-email" ref={refs.email} type="email" inputMode="email" autoComplete="email" placeholder="you@email.com" value={f.email} onChange={(e) => set('email')(e.target.value)} />
          </Field>
          <Field id="ra-phone" label="Phone" optional icon={Phone} error={errors.phone}>
            <input id="ra-phone" ref={refs.phone} type="tel" inputMode="tel" autoComplete="tel" placeholder="+234 …" value={f.phone} onChange={(e) => set('phone')(e.target.value)} />
          </Field>
        </div>
        <Field id="ra-role" label="Your role" icon={Briefcase} error={errors.role} hint={f.role ? ROLES[f.role].desc : 'The owner confirms this before you can sign in.'} select>
          <select id="ra-role" ref={refs.role} value={f.role} onChange={(e) => set('role')(e.target.value)} className={f.role ? '' : 'placeholder'}>
            <option value="" disabled>Choose your role…</option>
            {REQUEST_ROLES.map((k) => <option key={k} value={k}>{ROLES[k].label}</option>)}
          </select>
        </Field>
        <PasswordField id="ra-pw" inputRef={refs.password} label="Create a password" value={f.password} autoComplete="new-password" placeholder="At least 8 characters"
          onChange={set('password')} error={errors.password} meter />
        <PasswordField id="ra-pw2" inputRef={refs.confirm} label="Confirm password" value={f.confirm} autoComplete="new-password" placeholder="Type it again"
          onChange={set('confirm')} error={errors.confirm} ok={f.confirm && f.confirm === f.password} />
        <Field id="ra-note" label="Anything the owner should know?" optional icon={MessageSquare} multiline>
          <textarea id="ra-note" rows={2} maxLength={300} placeholder="e.g. Started Monday on the front desk" value={f.note} onChange={(e) => set('note')(e.target.value)} />
        </Field>
        {error && <div className="au-alert error" role="alert">{error}</div>}
        <button type="submit" className="au-btn" disabled={busy}>
          {busy ? <><Loader2 size={18} className="au-spin" />Sending…</> : <>Send request<ArrowRight size={18} /></>}
        </button>
      </form>
      <p className="au-alt">Already have an account? <button type="button" className="au-link" onClick={onBack}>Sign in</button></p>
    </>
  );
}

/* ---------- Forgot password ---------- */

function Forgot({ initial, onBack, onSent }) {
  const [email, setEmail] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) { setErr('Enter the email you sign in with.'); return ref.current?.focus(); }
    setBusy(true);
    const { status, data } = await post('forgot', { email });
    setBusy(false);
    if (status === 200) return onSent(email.trim().toLowerCase());
    setErr(data.errors?.email || data.error || 'Something went wrong. Try again.');
  };
  return (
    <>
      <button type="button" className="au-back" onClick={onBack}><ArrowLeft size={16} />Back to sign in</button>
      <Header icon={KeyRound} title="Forgot password?" sub="Enter your work email. We’ll ask the owner to set a temporary password for you." />
      <form onSubmit={submit} noValidate className="au-form">
        <Field id="fp-email" label="Email address" icon={Mail} error={err}>
          <input id="fp-email" ref={ref} type="email" inputMode="email" autoComplete="username" placeholder="name@rejuvenatingspa.ng" value={email} onChange={(e) => { setEmail(e.target.value); setErr(''); }} />
        </Field>
        <button type="submit" className="au-btn" disabled={busy}>
          {busy ? <><Loader2 size={18} className="au-spin" />Sending…</> : 'Ask for a new password'}
        </button>
      </form>
      <p className="au-hint center">For your security, the new password is given to you in person or by phone, never by email.</p>
    </>
  );
}

function Sent({ kind, email, onBack }) {
  const request = kind === 'request';
  return (
    <div className="au-sent">
      <span className="au-sent-icon">{request ? <BadgeCheck size={30} /> : <MailCheck size={30} />}</span>
      <h1>{request ? 'Request sent' : 'Owner notified'}</h1>
      {request ? (
        <p>Thanks! If <b>{email}</b> isn’t registered yet, the owner will review your request. Once it’s approved, sign in with this email and the password you just created.</p>
      ) : (
        <p>If <b>{email}</b> belongs to an active account, the owner has been asked to set a temporary password. They’ll give it to you in person or by phone.</p>
      )}
      <ol className="au-steps">
        {request
          ? <><li>The owner checks your details</li><li>They confirm your role and approve</li><li>You sign in</li></>
          : <><li>The owner sets a temporary password</li><li>They tell you in person or by phone</li><li>Sign in and change it under your name menu</li></>}
      </ol>
      <button type="button" className="au-btn" onClick={onBack}><ArrowLeft size={18} />Back to sign in</button>
    </div>
  );
}

/* ---------- Building blocks ---------- */

function Header({ title, sub, icon: Icon }) {
  return (
    <div className="au-head">
      {Icon && <span className="au-head-icon"><Icon size={22} /></span>}
      <h1>{title}</h1>
      <p>{sub}</p>
    </div>
  );
}

function Switch({ view, onRequest, onSignIn }) {
  return (
    <div className="au-switch" role="tablist" aria-label="Sign in or request access">
      <button type="button" role="tab" aria-selected={view === 'signin'} className={view === 'signin' ? 'on' : ''} onClick={onSignIn}>Sign in</button>
      <button type="button" role="tab" aria-selected={view === 'request'} className={view === 'request' ? 'on' : ''} onClick={onRequest}>Request access</button>
      <span className={`au-switch-pill ${view === 'request' ? 'right' : ''}`} aria-hidden />
    </div>
  );
}

function Field({ id, label, icon: Icon, error, hint, optional, select, multiline, ok, children, right }) {
  const msgId = `${id}-msg`;
  return (
    <div className={`au-field ${error ? 'invalid' : ''} ${ok ? 'ok' : ''}`}>
      <label htmlFor={id}>{label}{optional && <span className="au-opt">Optional</span>}</label>
      <div className={`au-input ${select ? 'select' : ''} ${multiline ? 'multi' : ''}`}>
        {Icon && <Icon size={18} className="au-input-icon" aria-hidden />}
        {cloneWithAria(children, error || hint ? msgId : undefined, !!error)}
        {right}
        {select && <ChevronDown size={18} className="au-chevron" aria-hidden />}
      </div>
      {(error || hint) && <div id={msgId} className={error ? 'au-error' : 'au-field-hint'}>{error || hint}</div>}
    </div>
  );
}

function cloneWithAria(child, describedBy, invalid) {
  if (!child) return child;
  return cloneElement(child, { 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined });
}

function PasswordField({ id, inputRef, label, value, onChange, error, autoComplete, placeholder, meter, ok }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const capsCheck = (e) => setCaps(!!e.getModifierState?.('CapsLock'));
  const s = meter ? strength(value) : null;
  return (
    <div>
      <Field id={id} label={label} icon={Lock} error={error} ok={ok} hint={!error && caps ? 'Caps Lock is on' : undefined}
        right={(
          <button type="button" className="au-eye" onClick={() => setShow((x) => !x)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} aria-controls={id}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}>
        <input id={id} ref={inputRef} type={show ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder} value={value}
          onChange={(e) => onChange(e.target.value)} onKeyUp={capsCheck} onKeyDown={capsCheck} onBlur={() => setCaps(false)} />
      </Field>
      {meter && value && (
        <div className={`au-meter s${s.score}`} aria-live="polite">
          <div className="au-meter-bars">{[0, 1, 2, 3].map((i) => <span key={i} className={i < s.score ? 'on' : ''} />)}</div>
          <span>{s.label}</span>
        </div>
      )}
    </div>
  );
}

function strength(pw) {
  if (pw.length < 8) return { score: 1, label: `${8 - pw.length} more character${8 - pw.length === 1 ? '' : 's'}` };
  let score = 1;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  else if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 0.5;
  score = Math.min(4, Math.max(2, Math.floor(score)));
  return { score, label: ['', 'Too short', 'Okay', 'Good', 'Strong'][score] };
}
