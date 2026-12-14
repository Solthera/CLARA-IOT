import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Activity, ArrowDownToLine, Database, Gauge, Zap } from 'lucide-react';
import { api, number, sourceName, time } from '../lib/api';
import type { History, PageProps, Source } from '../lib/types';
import { Chart } from '../components/Chart';
import { Badge, Filters, Loading, MetricCard, PageHeading, Panel } from '../components/ui';

export function HistoryPage({
  data,
  initialMetric,
  embedded = false,
}: PageProps & { initialMetric?: string; embedded?: boolean }) {
  const location = useLocation();
  const initial =
    new URLSearchParams(location.search).get('metric') || initialMetric || 'power';
  const [metric, setMetric] = useState(data.metrics[initial] ? initial : 'power');
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setHistory(null);
    setError('');
    api<History>(`/history?metric=${metric}&days=${days}&source=${source}`)
      .then((r) => {
        if (live) setHistory(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [metric, days, source]);

  const exportUrl = `/api/export?metric=${metric}&days=${days}&source=${source}`;

  return (
    <>
      {embedded ? (
        <div className="panel-head" style={{ marginTop: 8 }}>
          <div>
            <h2>History</h2>
            <p>Statistics computed from stored measurements in PostgreSQL.</p>
          </div>
          <a className="button" href={exportUrl}>
            <ArrowDownToLine size={15} aria-hidden="true" />
            Export CSV
          </a>
        </div>
      ) : (
        <PageHeading
          title="History"
          text="Statistics and aggregated trends computed from stored database measurements."
          action={
            <a className="button" href={exportUrl}>
              <ArrowDownToLine size={15} aria-hidden="true" />
              Export CSV
            </a>
          }
        />
      )}

      <Filters
        days={days}
        setDays={setDays}
        source={source}
        setSource={setSource}
        metric={metric}
        setMetric={setMetric}
        metrics={data.metrics}
      />

      {error && <div className="alert error">{error}</div>}

      {history ? (
        <>
          <div className="stats-grid">
            <MetricCard
              label="Average"
              value={number(history.stats.average, 2)}
              unit={history.metricInfo.unit}
              icon={Activity}
              detail="Across selected period"
            />
            <MetricCard
              label="Minimum"
              value={number(history.stats.minimum, 2)}
              unit={history.metricInfo.unit}
              icon={Gauge}
              detail="Lowest recorded reading"
            />
            <MetricCard
              label="Maximum"
              value={number(history.stats.maximum, 2)}
              unit={history.metricInfo.unit}
              icon={Zap}
              detail="Highest recorded reading"
            />
            <MetricCard
              label="Samples"
              value={number(history.stats.count, 0)}
              icon={Database}
              detail={sourceName(source)}
            />
          </div>

          <Panel
            title={history.metricInfo.label}
            subtitle={`${time(history.since, true)} — ${time(history.until, true)}`}
            action={<Badge tone="neutral">{sourceName(source)}</Badge>}
          >
            <Chart
              points={history.points}
              unit={history.metricInfo.unit}
              height={320}
              historical
            />
            <div className="panel-foot">
              <span>Interval averages</span>
              <span>Last reading: {time(history.stats.last, true)}</span>
            </div>
          </Panel>
        </>
      ) : (
        !error && <Loading />
      )}
    </>
  );
}
