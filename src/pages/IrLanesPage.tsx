import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { number, post, time } from '../lib/api';
import type { PageProps } from '../lib/types';
import { PageHeading } from '../components/ui';
import { HistoryPage } from './HistoryPage';

const LANES = [
  { key: 'count_r', lane: 'r', name: 'Lane R', color: '#e2575f' },
  { key: 'count_g', lane: 'g', name: 'Lane G', color: '#4bbd7a' },
  { key: 'count_b', lane: 'b', name: 'Lane B', color: '#5b8fe0' },
];

export function IrLanesPage(props: PageProps) {
  const { data, user, notify, refresh } = props;
  const canReset = user.role === 'admin';
  const [busy, setBusy] = useState(false);
  const [confirmLane, setConfirmLane] = useState<string | null>(null);

  const values = LANES.map((l) => ({
    ...l,
    n: data.latest[l.key]?.value ?? null,
    ts: data.latest[l.key]?.timestamp ?? null,
  }));

  const hasActivity = values.some((l) => (l.n ?? 0) > 0);
  const idle = hasActivity ? values.filter((l) => (l.n ?? 0) === 0) : [];

  const blockedReason =
    data.source !== 'device'
      ? 'Reset is only available for physical hardware. Simulation does not track IR lane counters.'
      : !(data.stationOnline ?? data.online)
        ? 'ESP1 is offline — reset command cannot be sent.'
        : null;

  async function reset(lane: string) {
    if (confirmLane !== lane) {
      setConfirmLane(lane);
      setTimeout(() => setConfirmLane((k) => (k === lane ? null : k)), 5000);
      return;
    }
    setConfirmLane(null);
    setBusy(true);
    try {
      await post<{ ok: boolean }>('/ir/reset', { lane });
      notify(
        `Reset command for lane ${lane === 'all' ? 'R/G/B' : lane.toUpperCase()} sent. Waiting for device confirmation.`,
      );
      setTimeout(() => void refresh(), 1500);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div style={{ marginBottom: 14 }}>
        <Link to="/monitoring" className="text-link">
          <ArrowLeft size={14} aria-hidden="true" />
          Back to sensors
        </Link>
      </div>

      <PageHeading
        title="IR lanes"
        text="Three infrared break-beam counters for output lanes (R / G / B). Counts are cumulative since last ESP1 boot and only detect passing objects — not color."
      />

      <div className="ir-lane-cards">
        {values.map((l) => (
          <div
            key={l.key}
            className="ir-lane-card"
            style={{ '--lane-color': l.color } as CSSProperties}
          >
            <span>{l.name}</span>
            <strong>{l.n === null ? '—' : number(l.n, 0)}</strong>
            <small>{l.ts ? `Updated ${time(l.ts)}` : 'No data yet'}</small>
          </div>
        ))}
      </div>

      {idle.length > 0 && (
        <div className="alert warn">
          <span>
            {idle.map((l) => l.name).join(' and ')} remained at 0 while other lanes incremented.
            This may mean no objects entered that lane yet, or the sensor/GPIO wiring should be
            checked physically.
          </span>
        </div>
      )}

      {canReset && (
        <div className="ir-reset-panel">
          <div>
            <h3>Reset counters</h3>
            <p>
              Resets lane counters on the <strong>physical device</strong> back to 0. Previous
              on-device counts cannot be undone — use when starting a new run. Confirmation is
              recorded in activity logs.
            </p>
            {blockedReason && <p className="ir-reset-blocked">{blockedReason}</p>}
          </div>
          <div className="ir-reset-buttons">
            {values.map((l) => (
              <button
                key={l.key}
                type="button"
                className={`button ir-reset-btn ${confirmLane === l.lane ? 'confirming' : ''}`}
                disabled={busy || blockedReason !== null}
                onClick={() => void reset(l.lane)}
              >
                <RotateCcw size={13} aria-hidden="true" />
                {confirmLane === l.lane ? 'Confirm?' : l.name.replace('Lane ', '')}
              </button>
            ))}
            <button
              type="button"
              className={`button ir-reset-btn ${confirmLane === 'all' ? 'confirming' : ''}`}
              disabled={busy || blockedReason !== null}
              onClick={() => void reset('all')}
            >
              <RotateCcw size={13} aria-hidden="true" />
              {confirmLane === 'all' ? 'Confirm all?' : 'All lanes'}
            </button>
          </div>
        </div>
      )}

      <HistoryPage key="ir" {...props} initialMetric="count_r" embedded />
    </>
  );
}
