import { useState, type FormEvent, type ReactNode } from 'react';
import { api, isDemo, isPortfolioBuild, login, resetDemo, type Session } from './api';

export function Shell({ children, user, onLogout }: {
  children: ReactNode;
  user: string;
  onLogout?: () => void;
}) {
  async function changeRole(role: string) {
    await api('/demo/role', { role });
    window.location.reload();
  }

  return <div className="app">
    <header className="site-header">
      <div className="site-header-inner">
        <a className="brand" href={isDemo ? './' : './?workspace=account'}>Stockroom</a>
        <div className="header-links">
          <a href="https://jaryn2.github.io/projects/stockroom/">Project page</a>
          {user && !isDemo && <><span>{user}</span><button onClick={onLogout}>Sign out</button></>}
        </div>
      </div>
    </header>
    <main>
      {isDemo && <div className="demo-toolbar">
        <p>Sample data. Changes stay in this browser.</p>
        <div className="demo-controls">
          <label htmlFor="demo-role">View as</label>
          <select id="demo-role" value={user} onChange={event => void changeRole(event.target.value)}>
            <option value="worker">Worker</option>
            <option value="manager">Manager</option>
          </select>
          <button onClick={() => { resetDemo(); window.location.reload(); }}>Reset sample data</button>
          {!isPortfolioBuild && <a href="./?workspace=account">Use the local database</a>}
        </div>
      </div>}
      {children}
    </main>
  </div>;
}

export function SignIn({ onLogin }: { onLogin: (session: Session) => void }) {
  const [username, setUsername] = useState('worker');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { onLogin(await login(username, password)); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <Shell user="">
    <section className="login-layout">
      <h1>Use the local database</h1>
      <p>The password is in <code>.env</code> under <code>DEMO_PASSWORD</code>.</p>
      <form className="panel" onSubmit={submit}>
        <label>Account<select value={username} onChange={event => setUsername(event.target.value)}>
          <option value="worker">Worker</option>
          <option value="manager">Manager</option>
        </select></label>
        <label>Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="buttons">
          <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <a href="./">Use sample data</a>
        </div>
      </form>
    </section>
  </Shell>;
}

export function Badge({ value }: { value: string }) {
  return <span className={`badge ${value}`}>{value.replaceAll('_', ' ')}</span>;
}

export function Stat({ label, value }: { label: string; value: number }) {
  return <div className="stat"><dt>{label}</dt><dd>{value}</dd></div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function Notice({ error, message }: { error?: string; message?: string }) {
  if (error) return <p role="alert" className="notice error">{error}</p>;
  return message ? <p role="status" className="notice success">{message}</p> : null;
}
