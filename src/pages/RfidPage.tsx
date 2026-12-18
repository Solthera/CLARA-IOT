import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  CreditCard,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api, time } from '../lib/api';
import { Badge, MetricCard, PageHeading } from '../components/ui';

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
  inactive: 'Disabled',
  unknown: 'Unknown',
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

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [tapFilter, setTapFilter] = useState<'all' | 'granted' | 'rejected'>('all');
  const [copiedUid, setCopiedUid] = useState('');

  const [listening, setListening] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [listenNote, setListenNote] = useState('');
  const sinceRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const deadlineRef = useRef<number>(0);
  const labelInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const stopListen = useCallback((note?: string) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setListening(false);
    setSecondsLeft(0);
    if (note !== undefined) setListenNote(note);
  }, []);

  const startListen = useCallback(async () => {
    setError('');
    setMessage('');
    setListenNote('Waiting for a card — tap it on the ESP1 reader now…');
    try {
      const recent = await api<Tap[]>('/rfid/taps?limit=1');
      sinceRef.current = recent.length ? recent[0].id : 0;
    } catch (e) {
      setListenNote('');
      setError((e as Error).message);
      return;
    }

    setListening(true);
    setSecondsLeft(30);
    deadlineRef.current = Date.now() + 30_000;

    timerRef.current = window.setInterval(async () => {
      const remaining = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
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
    }, 1000);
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
        api<Tap[]>('/rfid/taps?limit=30'),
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

  function quickRegister(tapUid: string) {
    stopListen();
    setUid(tapUid);
    setListenNote(`Prefilled UID ${tapUid} from recent tap. Enter holder name and save.`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    window.setTimeout(() => labelInputRef.current?.focus(), 120);
  }

  function copyUid(value: string) {
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedUid(value);
      window.setTimeout(() => setCopiedUid((cur) => (cur === value ? '' : cur)), 1500);
    });
  }

  const summary = useMemo(() => {
    const active = cards.filter((c) => c.active).length;
    const totalTaps = cards.reduce((acc, c) => acc + c.taps, 0);
    const granted = taps.filter((t) => t.result === 'granted').length;
    const rejected = taps.length - granted;
    return { active, disabled: cards.length - active, totalTaps, granted, rejected };
  }, [cards, taps]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (statusFilter === 'active' && !c.active) return false;
      if (statusFilter === 'disabled' && c.active) return false;
      if (!q) return true;
      return c.uid.toLowerCase().includes(q) || c.label.toLowerCase().includes(q);
    });
  }, [cards, search, statusFilter]);

  const filteredTaps = useMemo(() => {
    if (tapFilter === 'granted') return taps.filter((t) => t.result === 'granted');
    if (tapFilter === 'rejected') return taps.filter((t) => t.result !== 'granted');
    return taps;
  }, [taps, tapFilter]);

  if (loading) return <div className="loading">Loading RFID cards…</div>;

  return (
    <>
      <PageHeading
        title="RFID cards"
        text="Server-side card validation over MQTT — revoke or grant access without reflashing ESP1."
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

      <div className="stats-grid">
        <MetricCard
          label="Registered cards"
          value={String(cards.length)}
          icon={CreditCard}
          detail={`${summary.active} active · ${summary.disabled} disabled`}
          accent="mint"
        />
        <MetricCard
          label="Total recorded taps"
          value={String(summary.totalTaps)}
          icon={Radio}
          detail={`${taps.length} shown in log`}
          accent="blue"
        />
        <MetricCard
          label="Granted (recent)"
          value={String(summary.granted)}
          icon={ShieldCheck}
          detail="Authorised card taps"
          accent="mint"
        />
        <MetricCard
          label="Denied / unknown"
          value={String(summary.rejected)}
          icon={ShieldAlert}
          detail="Unregistered or disabled"
          accent={summary.rejected > 0 ? 'amber' : 'mint'}
        />
      </div>

      {isAdmin && (
        <form ref={formRef} className="panel rfid-form" onSubmit={addCard}>
          <div className="panel-head">
            <div>
              <h2>
                <UserPlus size={16} aria-hidden="true" />
                Register a card
              </h2>
              <p>Capture the next tap with Listen, pick an unknown tap below, or type the UID.</p>
            </div>
            {(uid || label) && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  setUid('');
                  setLabel('');
                  setListenNote('');
                }}
              >
                <X size={14} aria-hidden="true" />
                Clear
              </button>
            )}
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
                      <Square size={12} aria-hidden="true" /> Stop ({secondsLeft}s)
                    </>
                  ) : (
                    <>
                      <Radio size={12} aria-hidden="true" /> Listen
                    </>
                  )}
                </button>
              </div>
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

          <p className={`rfid-hint ${listening ? 'listening' : ''}`}>
            <Radio size={13} aria-hidden="true" />
            {listening
              ? `Listening (${secondsLeft}s) — tap the card on the ESP1 reader. UID fills in automatically.`
              : listenNote ||
                'Accepts colons, dashes, or plain hex. Press Listen to capture the next tap automatically.'}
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
          <div className="rfid-toolbar">
            <label className="rfid-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search UID or holder…"
                aria-label="Search registered cards"
              />
            </label>
            <div className="rfid-pills" role="group" aria-label="Filter cards by status">
              {(['all', 'active', 'disabled'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`rfid-pill ${statusFilter === f ? 'active' : ''}`}
                  onClick={() => setStatusFilter(f)}
                >
                  {f === 'all' ? `All (${cards.length})` : f === 'active' ? `Active (${summary.active})` : `Disabled (${summary.disabled})`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredCards.length ? (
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
                {filteredCards.map((c) => (
                  <tr key={c.uid}>
                    <td>
                      <div className="rfid-uid-cell">
                        <code>{c.uid}</code>
                        <button
                          type="button"
                          className="rfid-copy-btn"
                          onClick={() => copyUid(c.uid)}
                          title="Copy UID"
                          aria-label={`Copy UID ${c.uid}`}
                        >
                          {copiedUid === c.uid ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                    </td>
                    <td>
                      <strong>{c.label}</strong>
                    </td>
                    <td>
                      <Badge tone={roleTone[c.role] || 'green'}>{c.role}</Badge>
                    </td>
                    <td>
                      <Badge tone={c.active ? 'green' : 'red'}>
                        {c.active ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>
                    <td>{c.lastSeen ? time(c.lastSeen, true) : 'Never'}</td>
                    <td className="tabular-nums">{c.taps}</td>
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
            <p>{cards.length ? 'No cards match your filter.' : 'No cards registered yet.'}</p>
            <small>
              {cards.length
                ? 'Try clearing the search query or switching status filter.'
                : 'Register a card above so ESP1 can recognise authorised holders.'}
            </small>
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
          <div className="rfid-pills" role="group" aria-label="Filter recent taps">
            {(['all', 'granted', 'rejected'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`rfid-pill ${tapFilter === f ? 'active' : ''}`}
                onClick={() => setTapFilter(f)}
              >
                {f === 'all'
                  ? `All (${taps.length})`
                  : f === 'granted'
                    ? `Granted (${summary.granted})`
                    : `Rejected (${summary.rejected})`}
              </button>
            ))}
          </div>
        </div>

        {filteredTaps.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>UID</th>
                  <th>Holder</th>
                  <th>Result</th>
                  <th>Device</th>
                  {isAdmin && <th>Quick action</th>}
                </tr>
              </thead>
              <tbody>
                {filteredTaps.map((t, i) => (
                  <tr key={`${t.ts}-${i}`}>
                    <td>{time(t.ts, true)}</td>
                    <td>
                      <div className="rfid-uid-cell">
                        <code>{t.uid}</code>
                        <button
                          type="button"
                          className="rfid-copy-btn"
                          onClick={() => copyUid(t.uid)}
                          title="Copy UID"
                          aria-label={`Copy UID ${t.uid}`}
                        >
                          {copiedUid === t.uid ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                    </td>
                    <td>{t.label || '—'}</td>
                    <td>
                      <Badge
                        tone={
                          t.result === 'granted'
                            ? 'green'
                            : t.result === 'inactive'
                              ? 'amber'
                              : 'red'
                        }
                      >
                        {resultText[t.result] || t.result}
                      </Badge>
                    </td>
                    <td>{t.deviceId}</td>
                    {isAdmin && (
                      <td>
                        {t.result === 'unknown' ? (
                          <button
                            type="button"
                            className="button"
                            onClick={() => quickRegister(t.uid)}
                          >
                            <Plus size={13} aria-hidden="true" />
                            Register
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <ShieldAlert size={24} aria-hidden="true" />
            <p>{taps.length ? 'No taps match this filter.' : 'No taps recorded yet.'}</p>
            <small>
              {taps.length
                ? 'Switch to All to see every tap event.'
                : 'Tap a card on the reader once the sensor station is running.'}
            </small>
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
