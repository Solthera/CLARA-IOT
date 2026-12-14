import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { number } from '../lib/api';
import type { PageProps } from '../lib/types';
import { phaseName } from '../lib/words';
import { Disclosure } from '../components/Disclosure';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { PageHeading } from '../components/ui';

const modeLabels = {
  manual: 'Manual',
  gamepad: 'PS4 controller',
  auto: 'Autonomous',
} as const;

export function OperationsPage({ data }: PageProps) {
  const summary = [
    ['Completed today', number(data.totals.total, 0), 'boxes'],
    ['Average cycle', number(data.totals.avgDuration), 'sec'],
    ['Interrupted', String(data.failures), 'cycles'],
  ];

  return (
    <>
      <PageHeading
        title="Overview"
        text="Current robot state, pickup detection, and daily sorting throughput."
        action={
          <Link className="button primary" to="/control">
            Open controls
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        }
      />

      <section className="panel operation-focus">
        <div>
          <span className="focus-label">Robot status</span>
          <h2>{phaseName(data.state.phase)}</h2>
          <span className="focus-mode">{modeLabels[data.state.mode] || data.state.mode} mode</span>
        </div>
        <div className="focus-detection">
          <span>Pickup point</span>
          <strong>
            {!data.online || !data.latest.presence
              ? 'No live reading'
              : data.latest.presence.value
                ? 'Box detected'
                : 'Clear'}
          </strong>
        </div>
      </section>

      {data.state.phase === 'Awaiting removal' && (
        <div className="alert warn" role="status">
          Unknown box at pickup. Remove it before restarting from Robot controls.
        </div>
      )}

      <div className="operation-metrics">
        {summary.map(([label, value, unit]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>
              {value}
              <small>{unit}</small>
            </strong>
          </div>
        ))}
      </div>

      <nav className="overview-links" aria-label="Operation details">
        <Link to="/monitoring">
          Sensor readings
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <Link to="/cycles">
          Sorting results
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </nav>

      <Disclosure title="Device connections">
        <NetworkDiagram data={data} />
        <div style={{ marginTop: 16 }}>
          <Link className="text-link" to="/settings">
            Connection settings
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </Disclosure>
    </>
  );
}
