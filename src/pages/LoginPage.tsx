import { useState } from 'react';
import { ArrowRight, Bot, LoaderCircle, ShieldCheck } from 'lucide-react';
import { post } from '../lib/api';
import type { User } from '../lib/types';
import { RobotDiagram } from '../components/RobotDiagram';
import { ThemeToggle } from '../components/ThemeToggle';

export function LoginPage({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLogin(await post<User>('/login', { username, password }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-theme-corner">
        <ThemeToggle />
      </div>

      <div className="login-art">
        <div className="brand">
          <span className="brand-symbol" aria-hidden="true">
            <Bot size={17} />
          </span>
          <span className="brand-meta">
            <strong>CLARA</strong>
            <small>Robotic sorting</small>
          </span>
        </div>

        <div className="login-art-copy">
          <h1>Automated color-sorting robotic arm.</h1>
          <p>
            CLARA — IoT monitoring and supervisory control room for the CITRA 6-DOF
            robotic arm platform.
          </p>
        </div>

        <RobotDiagram />
      </div>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <div className="brand login-form-brand">
            <span className="brand-symbol" aria-hidden="true">
              <Bot size={17} />
            </span>
            <span className="brand-meta">
              <strong>CLARA</strong>
              <small>Robotic sorting</small>
            </span>
          </div>

          <h2>Sign in to CLARA</h2>
          <p>Use an administrator or viewer account to continue.</p>

          <label>
            Username
            <input
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Enter your password"
            />
          </label>

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          <button className="button primary login-submit" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={16} aria-hidden="true" />
            ) : (
              <>
                Sign in
                <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
          </button>

          <div className="login-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              Role-based access control. Accounts are provisioned by an administrator —
              self-registration is disabled.
            </span>
          </div>
        </form>

        <div className="login-bottom">CLARA · IoT Programming · 2026 / 2027</div>
      </div>
    </div>
  );
}
