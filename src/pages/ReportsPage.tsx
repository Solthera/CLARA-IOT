import { useEffect, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { api, number, sourceName, time } from '../lib/api';
import type { History, PageProps, Source } from '../lib/types';
import { colorName, cycleResult } from '../lib/words';
import { Chart } from '../components/Chart';
import { Badge, Filters, Loading, PageHeading } from '../components/ui';

type Report = {
  generated: string;
  since: string;
  until: string;
  metrics: History[];
  cycles: {
    category: string;
    status: string;
    count: number;
    duration: number;
    disposition: string;
  }[];
};

export function ReportsPage({ data }: PageProps) {
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setReport(null);
    setError('');
    api<Report>(`/reports?days=${days}&source=${source}`)
      .then((r) => {
        if (live) setReport(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [days, source]);

  return (
    <>
      <div className="no-print">
        <PageHeading
          title="Reports"
          text="Printable operational summary with measurement statistics, power chart, and sorting results."
          action={
            <button
              type="button"
              className="button primary"
              disabled={!report}
              onClick={() => window.print()}
            >
              <ArrowDownToLine size={15} aria-hidden="true" />
              Print / save PDF
            </button>
          }
        />
        <Filters days={days} setDays={setDays} source={source} setSource={setSource} />
      </div>

      {error && <div className="alert error">{error}</div>}

      {report ? (
        <article className="report-document">
          <div className="report-header">
            <div>
              <h2>CLARA · Operational report</h2>
            </div>
            <Badge tone={source === 'device' ? 'green' : 'amber'}>{sourceName(source)}</Badge>
          </div>

          <div className="report-meta">
            <span>
              Period
              <strong>
                {time(report.since, true)} — {time(report.until, true)}
              </strong>
            </span>
            <span>
              Generated
              <strong>{time(report.generated, true)}</strong>
            </span>
          </div>

          <h3>Measurement summary</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Unit</th>
                  <th>Average</th>
                  <th>Min.</th>
                  <th>Max.</th>
                  <th>Samples</th>
                </tr>
              </thead>
              <tbody>
                {report.metrics.map((m) => (
                  <tr key={m.metric}>
                    <td>{m.metricInfo.label}</td>
                    <td>{m.metricInfo.unit}</td>
                    <td>{number(m.stats.average, 2)}</td>
                    <td>{number(m.stats.minimum, 2)}</td>
                    <td>{number(m.stats.maximum, 2)}</td>
                    <td>{m.stats.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Power consumption</h3>
          <Chart
            points={report.metrics.find((m) => m.metric === 'power')?.points || []}
            height={230}
            historical
          />

          <h3>Sorting results</h3>
          {report.cycles.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Color</th>
                    <th>Status</th>
                    <th>Cycles</th>
                    <th>Average duration</th>
                  </tr>
                </thead>
                <tbody>
                  {report.cycles.map((c, i) => (
                    <tr key={i}>
                      <td>{colorName(c.category)}</td>
                      <td>{cycleResult(c)}</td>
                      <td>{c.count}</td>
                      <td>{number(c.duration)} sec</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No cycles recorded for this source and period.</p>
          )}

          <div className="report-notes">
            <strong>Data source</strong>
            <p>
              {source === 'simulator'
                ? 'This report contains simulated data, not physical test results.'
                : source === 'import'
                  ? 'This report contains historical data imported from spreadsheets.'
                  : 'This report contains measurements submitted by the connected hardware.'}
            </p>
            <p>
              Last measurement:{' '}
              {time(
                report.metrics.reduce<string | null>(
                  (latest, m) =>
                    m.stats.last && (!latest || m.stats.last > latest) ? m.stats.last : latest,
                  null,
                ),
                true,
              )}
              . Completed cycles indicate a finished control sequence, not verified placement.
            </p>
          </div>

          <footer>
            <span>CLARA · IoT Project · 2026/2027</span>
            <span>
              {sourceName(source)} / {days} {days === 1 ? 'day' : 'days'}
            </span>
          </footer>
        </article>
      ) : (
        !error && <Loading />
      )}
    </>
  );
}
