import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { post } from '../lib/api';
import type { Dashboard, User } from '../lib/types';

// Hold-to-move: tahan tombol = gerak, lepas = berhenti. Keepalive 200 ms;
// watchdog 500 ms di ESP2 menghentikan gerakan kalau paket berhenti datang.
const KEYS: Record<string, { joint: string; dir: 1 | -1; label: string }> = {
  a: { joint: 'base', dir: -1, label: 'Base −' },
  d: { joint: 'base', dir: 1, label: 'Base +' },
  s: { joint: 'shoulder', dir: -1, label: 'Shoulder −' },
  w: { joint: 'shoulder', dir: 1, label: 'Shoulder +' },
  k: { joint: 'elbow', dir: -1, label: 'Elbow −' },
  i: { joint: 'elbow', dir: 1, label: 'Elbow +' },
  j: { joint: 'wrist', dir: -1, label: 'Wrist −' },
  l: { joint: 'wrist', dir: 1, label: 'Wrist +' },
  q: { joint: 'rotate', dir: -1, label: 'Rotate −' },
  e: { joint: 'rotate', dir: 1, label: 'Rotate +' },
  o: { joint: 'claw', dir: -1, label: 'Claw close' },
  p: { joint: 'claw', dir: 1, label: 'Claw open' },
};
const KEEPALIVE_MS = 200;

type Props = {
  data: Dashboard;
  user: User;
  send: (type: string, payload?: Record<string, unknown>) => unknown;
};

export function KeyboardControl({ data, user, send }: Props) {
  const [on, setOn] = useState(false);
  const [down, setDown] = useState<string[]>([]);
  const [error, setError] = useState('');
  const held = useRef<Map<string, number>>(new Map());
  const sendRef = useRef(send);
  sendRef.current = send;

  const ready =
    data.online && user.role === 'admin' && data.state.mode === 'manual' && !data.state.running;
  const enabled = on && ready;

  useEffect(() => {
    if (!enabled) return;
    const map = held.current;

    const jog = (joint: string, dir: number) =>
      post('/control/jog', { joint, dir })
        .then(() => setError(''))
        .catch((e: Error) => setError(e.message));

    const release = (k: string) => {
      const timer = map.get(k);
      if (timer === undefined) return;
      clearInterval(timer);
      map.delete(k);
      void jog(KEYS[k].joint, 0);
      setDown([...map.keys()]);
    };
    const releaseAll = () => [...map.keys()].forEach(release);

    const onDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'h' || k === ' ') {
        if (e.repeat) return;
        e.preventDefault();
        releaseAll();
        sendRef.current(k === 'h' ? 'home' : 'stop');
        return;
      }
      if (!KEYS[k]) return;
      e.preventDefault();
      if (e.repeat || map.has(k)) return;
      const { joint, dir } = KEYS[k];
      void jog(joint, dir);
      map.set(k, window.setInterval(() => void jog(joint, dir), KEEPALIVE_MS));
      setDown([...map.keys()]);
    };
    const onUp = (e: KeyboardEvent) => release(e.key.toLowerCase());
    const onHide = () => document.hidden && releaseAll();

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onHide);
      releaseAll();
    };
  }, [enabled]);

  return (
    <section className="keyboard-control" aria-label="Keyboard control">
      <div className="keyboard-head">
        <div>
          <h3>
            <Keyboard size={16} aria-hidden="true" /> Keyboard control
          </h3>
          <p>
            Hold a key to move, release to stop. Web control and the PS4 controller are mutually
            exclusive on ESP2.
          </p>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={on}
            disabled={!ready}
            onChange={(e) => setOn(e.target.checked)}
          />
          Enable
        </label>
      </div>
      {!ready && (
        <p className="keyboard-hint">
          Requires an administrator, an online robot, Manual mode active, and no running cycle.
        </p>
      )}
      <div className="keycap-grid">
        {Object.entries(KEYS).map(([k, v]) => (
          <div className={`keycap ${down.includes(k) ? 'active' : ''}`} key={k}>
            <kbd>{k.toUpperCase()}</kbd>
            <span>{v.label}</span>
          </div>
        ))}
        <div className="keycap">
          <kbd>H</kbd>
          <span>Home</span>
        </div>
        <div className="keycap">
          <kbd>Space</kbd>
          <span>Stop</span>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}
    </section>
  );
}
