import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  CreditCard,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { api, time } from '../lib/api';
import { PageHeading } from '../components/ui';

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
  id: number;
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

  const [uid, setUid] = useState('');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState('operator');

  const [listening, setListening] = useState(false);
  const [listenNote, setListenNote] = useState('');
  const sinceRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const deadlineRef = useRef<number>(0);
  const labelInputRef = useRef<HTMLInputElement>(null);

  const stopListen = useCallback((note?: string) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setListening(false);
    if (note !== undefined) setListenNote(note);
  }, []);

  const startListen = useCallback(async () => {
    setError('');
    setMessage('');
    setListenNote('Waiting for a card — tap it on the reader now…');
    try {
      const recent = await api<Tap[]>('/rfid/taps?limit=1');
      sinceRef.current = recent.length ? recent[0].id : 0;
    } catch (e) {
      setListenNote('');
      setError((e as Error).message);
      return;
    }

    setListening(true);
    deadlineRef.current = Date.now() + 30_000;

    timerRef.current = window.setInterval(async () => {
      if (Date.now() > deadlineRef.current) {
        stopListen('No card detected in 30 seconds. Try again.');
        return;
      }
      try {
        const fresh = await api<Tap[]>(`/rfid/taps?since=${sinceRef.current}&limit=5`);
        if (!fresh.length) return;
        const tap = fresh[fresh.length - 1];
        sinceRef.current = tap.id;
        setUid(tap.uid);
        stopListen(`Card detected: ${tap.uid}`);

        const known = cards.find((c) => c.uid === tap.uid);
        if (known) {
          setListenNote(`Card detected: ${tap.uid} — already registered as "${known.label}".`);
        } else {
          setListenNote(`Card detected: ${tap.uid}. Enter the holder name and save.`);
        }
        labelInputRef.current?.focus();
      } catch {
        /* keep listening on transient error */
      }
    }, 1500);
  }, [cards, stopListen]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    },
    [],
  );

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
    const timer = setInterval(() => {
      void load();
    }, 10000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError('');
    setMessage('');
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
    stopListen();
    setListenNote('');
    await act(async () => {
      await api('/rfid/cards', {
        method: 'POST',
        body: JSON.stringify({ uid, label, role }),
      });
      setUid('');
      setLabel('');
      setRole('operator');
    }, `Card "${label}" saved.`);
  }

  const toggle = (c: Card) =>
    act(
      () =>
        api(`/rfid/cards/${encodeURIComponent(c.uid)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: !c.active }),
        }),
      c.active ? `Card "${c.label}" disabled.` : `Card "${c.label}" enabled.`,
    );

  const remove = (c: Card) => {
    if (
      !window.confirm(
        `Delete card "${c.label}" (${c.uid})?\n\nThe card will no longer be recognised. Tap history is kept.`,
      )
    ) {
      return;
    }
    return act(
      () => api(`/rfid/cards/${encodeURIComponent(c.uid)}`, { method: 'DELETE' }),
      `Card "${c.label}" deleted.`,
    );
  };

  if (loading) return <div className="loading">Loading RFID cards…</div>;

  return (
    <>
      <PageHeading
        title="RFID cards"
        text="Cards are validated on the server via MQTT, so revoking access never requires reflashing ESP1."
        action={
          <button type="button" className="button" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        }
      />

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

      {isAdmin && (
        <form className="panel rfid-form" onSubmit={addCard}>
          <div className="panel-head">
            <div>
              <h2>
                <UserPlus size={16} aria-hidden="true" />
                Register a card
              </h2>
              <p>Tap a card while listening or type its hex UID manually.</p>
            </div>
          </div>

          <div className="rfid-fields">
            <label>
              Card UID
              <div className="rfid-uid-row">
                <input
                  value={uid}
                  onChange={(e) => setUid(e.target.value)}
                  placeholder="AA:BB:CC:DD"
                  maxLength={40}
                  required
                  spellCheck={false}
                />
                <button
                  type="button"
                  className={`button ${listening ? 'danger' : ''}`}
                  onClick={() => (listening ? stopListen('Listening stopped.') : void startListen())}
                  disabled={busy}
                  title={listening ? 'Stop listening' : 'Read the next card tap automatically'}
                >
                  {listening ? (
                    <>
                      <Square size={12} aria-hidden="true" /> Stop
                    </>
                  ) : (
                    <>
                      <Radio size={12} aria-hidden="true" /> Listen
                    </>
                  )}
                </button>
              </div>
              <small>Accepts colons, dashes, or plain hex.</small>
            </label>

            <label>
              Holder name
              <input
                ref={labelInputRef}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Farel"
                maxLength={80}
                required
              />
            </label>

            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value)}>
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
            <Radio size={13} aria-hidden="true" />
            {listening
              ? 'Listening — tap the card on the reader. The UID fills in automatically.'
              : listenNote ||
                'Press Listen to capture the next card tap automatically, or type the UID manually.'}
          </p>
        </form>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>
              <CreditCard size={16} aria-hidden="true" />
              Registered cards
            </h2>
          </div>
          <span className="badge neutral">{cards.length} cards</span>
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
                {cards.map((c) => (
                  <tr key={c.uid}>
                    <td>
                      <code>{c.uid}</code>
                    </td>
                    <td>{c.label}</td>
                    <td>
                      <span className={`badge ${roleTone[c.role] || 'green'}`}>
                        <span className="badge-dot" aria-hidden="true" />
                        {c.role}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${c.active ? 'green' : 'red'}`}>
                        <span className="badge-dot" aria-hidden="true" />
                        {c.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>{c.lastSeen ? time(c.lastSeen, true) : 'Never'}</td>
                    <td>{c.taps}</td>
                    {isAdmin && (
                      <td className="rfid-actions">
                        <button
                          type="button"
                          className="button"
                          onClick={() => void toggle(c)}
                          disabled={busy}
                        >
                          {c.active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          className="button danger icon-only"
                          onClick={() => void remove(c)}
                          disabled={busy}
                          aria-label={`Delete ${c.label}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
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
            <CreditCard size={24} aria-hidden="true" />
            <p>No cards registered yet.</p>
            <small>Register a card above so ESP1 can recognise authorised holders.</small>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>
              <Clock size={16} aria-hidden="true" />
              Recent taps
            </h2>
          </div>
          <span className="badge neutral">{taps.length} shown</span>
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
                    <td>
                      <code>{t.uid}</code>
                    </td>
                    <td>{t.label || '—'}</td>
                    <td>
                      <span
                        className={`badge ${t.result === 'granted' ? 'green' : t.result === 'inactive' ? 'amber' : 'red'}`}
                      >
                        <span className="badge-dot" aria-hidden="true" />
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
            <ShieldAlert size={24} aria-hidden="true" />
            <p>No taps recorded yet.</p>
            <small>Tap a card on the reader once the sensor station is running.</small>
          </div>
        )}

        <p className="rfid-hint">
          <ShieldCheck size={13} aria-hidden="true" />
          Rejected taps are logged too, making unauthorised attempts auditable after the fact.
        </p>
      </section>
    </>
  );
}
