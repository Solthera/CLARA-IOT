import type { ReactNode } from 'react';
import { Activity, Database, LoaderCircle } from 'lucide-react';
import type { Dashboard, Source } from '../lib/types';

type IconType = typeof Activity;

export function Badge({
  children,
  tone = 'green',
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <span className={`badge ${tone}`.trim()}>
      <span className="badge-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function PageHeading({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {action && <div className="heading-actions">{action}</div>}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function MetricCard({
  label,
  value,
  unit,
  icon: Icon,
  detail,
  accent = 'mint',
}: {
  label: string;
  value: string;
  unit?: string;
  icon: IconType;
  detail?: string;
  accent?: string;
}) {
  return (
    <div className={`metric-card ${accent}`}>
      <div className="metric-top">
        <span>{label}</span>
        <Icon size={16} aria-hidden="true" />
      </div>
      <div className="metric-value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {detail && <span className="metric-detail">{detail}</span>}
    </div>
  );
}

export function Filters({
  days,
  setDays,
  source,
  setSource,
  metric,
  setMetric,
  metrics,
}: {
  days: number;
  setDays: (v: number) => void;
  source: Source;
  setSource: (v: Source) => void;
  metric?: string;
  setMetric?: (v: string) => void;
  metrics?: Dashboard['metrics'];
}) {
  return (
    <div className="filters">
      {metric && metrics && (
        <label>
          Parameter
          <select value={metric} onChange={(e) => setMetric?.(e.target.value)}>
            {Object.entries(metrics).map(([key, m]) => (
              <option value={key} key={key}>
                {m.label} ({m.unit})
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Data source
        <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
          <option value="simulator">Simulation</option>
          <option value="device">ESP32 hardware</option>
          <option value="import">Imported data</option>
        </select>
      </label>
      <div className="period-filter">
        <span>Period</span>
        <div className="segmented">
          {[1, 3, 7, 14, 30].map((d) => (
            <button
              type="button"
              className={days === d ? 'active' : ''}
              key={d}
              onClick={() => setDays(d)}
            >
              {d} {d === 1 ? 'day' : 'days'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Database size={22} aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

export function Loading() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={20} aria-hidden="true" />
      <span>Loading CLARA…</span>
    </div>
  );
}
