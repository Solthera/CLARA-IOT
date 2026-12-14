import { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import { PageHeading } from '../components/ui';

export function AccountPage() {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ username: string; display_name: string }>('/account')
      .then((a) => {
        setName(a.display_name || a.username);
        setUsername(a.username);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const r = await post<{ relogin?: boolean }>('/account', {
        display_name: name,
        current_password: current,
        new_password: password,
      });
      if (r.relogin) {
        window.dispatchEvent(new Event('clara-session-expired'));
      } else {
        setMessage('Changes saved.');
        window.dispatchEvent(new Event('clara-account-updated'));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Account"
        text="Manage your display name and account password."
      />

      <form className="panel account-form" onSubmit={save}>
        <label>
          Username
          <input value={username} disabled />
        </label>
        <label>
          Display name
          <input
            value={name}
            maxLength={60}
            required
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <details className="password-section">
          <summary>Change password</summary>
          <p>Changing your password signs you out of all active sessions.</p>
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </label>
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
        </details>

        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        {message && (
          <div className="alert" role="status">
            {message}
          </div>
        )}

        <div>
          <button className="button primary" disabled={busy || !username}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </>
  );
}
