import { Fingerprint, Zap } from 'lucide-react';
import { number, time } from '../lib/api';
import type { PageProps } from '../lib/types';
import { MetricCard, PageHeading } from '../components/ui';
import { HistoryPage } from './HistoryPage';

export function SensorDetailPage({
  section,
  ...props
}: PageProps & { section: 'gripper' | 'power' }) {
  const config =
    section === 'gripper'
      ? {
          title: 'Grip force',
          metric: 'grip_force',
          keys: ['grip_force'],
          icon: Fingerprint,
        }
      : {
          title: 'Power & energy',
          metric: 'power',
          keys: ['voltage', 'current', 'power', 'energy'],
          icon: Zap,
        };

  return (
    <>
      <PageHeading
        title={config.title}
        text="Latest values from the active source alongside stored historical trends."
      />

      <div className="stats-grid">
        {config.keys.map((key) => (
          <MetricCard
            key={key}
            label={props.data.metrics[key].label}
            value={number(props.data.latest[key]?.value, key === 'presence' ? 0 : 2)}
            unit={props.data.metrics[key].unit}
            icon={config.icon}
            detail={`Updated ${time(props.data.latest[key]?.timestamp)}`}
          />
        ))}
      </div>

      <HistoryPage key={section} {...props} initialMetric={config.metric} embedded />
    </>
  );
}
