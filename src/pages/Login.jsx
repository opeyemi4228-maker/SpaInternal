import { useEffect, useState } from 'react';
import { LogIn, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useStore } from '../store/store';
import { ROLES } from '../lib/permissions';
import { Avatar } from '../components/ui';

export default function Login() {
  const { login, notice } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState(null);

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then(setConfig).catch(() => setError('Can’t reach the server. Is it running?'));
  }, []);

  const submit = async (e, creds) => {
    e?.preventDefault();
    const em = creds?.email ?? email;
    const pw = creds?.password ?? password;
    if (!em || !pw) return setError('Enter your email and password.');
    setBusy(true);
    setError('');
    const err = await login(em, pw);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="login">
      <div className="login-card card">
        <div className="row" style={{ gap: 12, marginBottom: 22 }}>
          <img src="/favicon.svg" className="brand-mark" alt="" />
          <div>
            <div className="display" style={{ fontSize: 22, lineHeight: 1.1 }}>Rejuvenating Spa</div>
            <div className="xs muted">Operations Platform{config?.branch ? ` · ${config.branch.replace('Rejuvenating Spa — ', '')}` : ''}</div>
          </div>
        </div>
        <h1 className="login-title">Staff sign-in</h1>
        {notice && <div className="callout warn" style={{ marginBottom: 12 }}>{notice}</div>}
        <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
          <label className="field">
            <span>Work email</span>
            <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </label>
          <label className="field">
            <span>Password</span>
            <div style={{ position: 'relative' }}>
              <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ width: '100%', paddingRight: 40 }} />
              <button type="button" className="btn ghost icon sm" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)' }}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          {error && <div className="callout critical" role="alert">{error}</div>}
          <button className="btn primary" disabled={busy} style={{ height: 44 }}><LogIn size={16} />{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <p className="xs muted" style={{ marginTop: 14 }}>Forgot your password? Ask the owner to set a new one in Settings → Users.</p>
      </div>

      {config?.demo && (
        <div className="login-card card" style={{ maxWidth: 460 }}>
          <div className="card-head" style={{ padding: 0, marginBottom: 6 }}>
            <span className="card-title">Demo accounts</span>
            <span className="badge sand"><KeyRound size={11} />{config.demoPassword}</span>
          </div>
          <p className="xs muted" style={{ marginBottom: 10 }}>Sample data. Every account uses the password above. Manager PIN {config.demoPins.manager}, owner PIN {config.demoPins.owner}. Pick a role to sign in as that person.</p>
          <div className="list">
            {config.demoAccounts.filter((a, i, all) => all.findIndex((x) => x.role === a.role) === i).map((a) => (
              <button key={a.email} className="list-item clickable" style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left' }} disabled={busy}
                onClick={() => { setEmail(a.email); setPassword(config.demoPassword); submit(null, { email: a.email, password: config.demoPassword }); }}>
                <Avatar name={a.name} size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="small strong">{ROLES[a.role]?.label} <span className="muted" style={{ fontWeight: 400 }}>· {a.name}</span></div>
                  <div className="xs muted">{ROLES[a.role]?.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
