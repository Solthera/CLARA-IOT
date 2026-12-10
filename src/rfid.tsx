// ── Halaman RFID: daftar kartu + log tap ────────────────────────────────────
// Kartu dikelola di sini, bukan di firmware. Alasannya: mencabut akses tidak
// boleh menuntut flashing ulang, dan UID tidak boleh tersebar di kode yang
// di-commit.
//
// Halaman ini sengaja menampilkan dua hal berdampingan:
//   atas  = daftar putih (siapa yang boleh)
//   bawah = log tap (apa yang benar-benar terjadi, termasuk penolakan)
// Tanpa log, halaman ini hanya form; dengan log, ini alat audit.
import { useCallback, useEffect, useState } from 'react';
import { CreditCard, RefreshCw, Trash2, UserPlus, ShieldAlert, ShieldCheck, Clock } from 'lucide-react';
import { api, time } from './api';
import './refinements.css';
import './rfid.css';

type Card = {
  uid: string;
  label: string;
  role: string;
  active: boolean;
  createdAt: string;
  lastSeen: string | null;
  taps: number;
};

type Tap = {
  ts: string;
  uid: string;
  deviceId: string;
  result: string;
  label: string;
};

const roleTone: Record<string, string> = {
  admin: 'green',
  operator: 'blue',
  viewer: 'amber',
};

const resultText: Record<string, string> = {
  granted: 'Granted',
  inactive: 'Card disabled',
  unknown: 'Unknown card',
  denied: 'Denied',
};

export function RfidPage({ isAdmin }: { isAdmin: boolean }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [taps, setTaps] = useState<Tap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // form tambah kartu
  const [uid, setUid] = useState('');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState('operator');

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([
        api<Card[]>('/rfid/cards'),
        api<Tap[]>('/rfid/taps?limit=25'),
      ]);
      setCards(c);
      setTaps(t);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Log tap bertambah dari perangkat kapan saja; 10 detik cukup responsif
    // tanpa membebani server.
    const timer = setInterval(() => { void load(); }, 10000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      await fn();
      setMessage(ok);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addCard(e: React.FormEvent) {
    e.preventDefault();
    await act(async () => {
      await api('/rfid/cards', {
        method: 'POST',
        body: JSON.stringify({ uid, label, role }),
      });
      setUid(''); setLabel(''); setRole('operator');
    }, `Card "${label}" saved.`);
  }

  const toggle = (c: Card) => act(
    () => api(`/rfid/cards/${encodeURIComponent(c.uid)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !c.active }),
    }),
    c.active ? `Card "${c.label}" disabled.` : `Card "${c.label}" enabled.`,
  );

  const remove = (c: Card) => {
    if (!window.confirm(`Delete card "${c.label}" (${c.uid})?\n\nThe card will no longer be recognised. Tap history is kept.`)) return;
    return act(
      () => api(`/rfid/cards/${encodeURIComponent(c.uid)}`, { method: 'DELETE' }),
      `Card "${c.label}" deleted.`,
    );
  };

  if (loading) return <div className="loading">Loading RFID cards…</div>;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>RFID cards</h1>
          <p>
            Cards are validated on the server, not in the firmware, so revoking
            access never requires reflashing the device.
          </p>
        </div>
        <button className="button" onClick={() => void load()} disabled={busy}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && <div className="alert error" role="alert">{error}</div>}
      {message && <div className="alert" role="status">{message}</div>}

      {isAdmin && (
        <form className="panel rfid-form" onSubmit={addCard}>
          <div className="panel-head">
            <h2><UserPlus size={17} /> Register a card</h2>
          </div>
          <div className="rfid-fields">
            <label>
              Card UID
              <input
                value={uid}
                onChange={e => setUid(e.target.value)}
                placeholder="AA:BB:CC:DD"
                maxLength={40}
                required
                spellCheck={false}
              />
              <small>Accept whatever format the reader prints — colons, dashes, or none.</small>
            </label>
            <label>
              Holder name
              <input
                value={label}
                onChange={e => setLabel(e.target.value)}
                placeholder="Farel"
                maxLength={80}
                required
              />
            </label>
            <label>
              Role
              <select value={role} onChange={e => setRole(e.target.value)}>
                <option value="operator">Operator</option>
                <option value="admin">Administrator</option>
                <option value="viewer">Viewer</option>
              </select>
            </label>
            <button className="button primary" disabled={busy}>
              {busy ? 'Saving…' : 'Register card'}
            </button>
          </div>
          <p className="rfid-hint">
            Tip: don't know the UID yet? Tap the card on the reader while the
            device is running — it appears in the activity log below as
            “Unknown card”. Copy the UID from there.
          </p>
        </form>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2><CreditCard size={17} /> Registered cards</h2>
          <span className="badge">{cards.length} cards</span>
        </div>
        {cards.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>UID</th>
                  <th>Holder</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last tap</th>
                  <th>Taps</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {cards.map(c => (
                  <tr key={c.uid}>
                    <td><code>{c.uid}</code></td>
                    <td>{c.label}</td>
                    <td><span className={`badge ${roleTone[c.role] || 'green'}`}><span className="badge-dot" />{c.role}</span></td>
                    <td>
                      <span className={`badge ${c.active ? 'green' : 'red'}`}>
                        <span className="badge-dot" />
                        {c.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>{c.lastSeen ? time(c.lastSeen, true) : 'Never'}</td>
                    <td>{c.taps}</td>
                    {isAdmin && (
                      <td className="rfid-actions">
                        <button className="button" onClick={() => void toggle(c)} disabled={busy}>
                          {c.active ? 'Disable' : 'Enable'}
                        </button>
                        <button className="button danger" onClick={() => void remove(c)} disabled={busy} aria-label={`Delete ${c.label}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <CreditCard size={25} />
            <p>No cards registered yet.</p>
            <small>Register a card above to give the reader someone to recognise.</small>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2><Clock size={17} /> Recent taps</h2>
          <span className="badge">{taps.length} shown</span>
        </div>
        {taps.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>UID</th>
                  <th>Holder</th>
                  <th>Result</th>
                  <th>Device</th>
                </tr>
              </thead>
              <tbody>
                {taps.map((t, i) => (
                  <tr key={`${t.ts}-${i}`}>
                    <td>{time(t.ts, true)}</td>
                    <td><code>{t.uid}</code></td>
                    <td>{t.label || '—'}</td>
                    <td>
                      <span className={`badge ${t.result === 'granted' ? 'green' : t.result === 'inactive' ? 'amber' : 'red'}`}>
                        <span className="badge-dot" />
                        {resultText[t.result] || t.result}
                      </span>
                    </td>
                    <td>{t.deviceId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <ShieldAlert size={25} />
            <p>No taps recorded yet.</p>
            <small>Tap a card on the reader once the sensor station is running.</small>
          </div>
        )}
        <p className="rfid-hint">
          <ShieldCheck size={14} /> Rejected taps are logged too — that is what
          makes an unauthorised attempt visible after the fact.
        </p>
      </section>
    </>
  );
}
