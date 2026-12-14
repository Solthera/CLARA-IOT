import { useEffect, useState } from 'react';
import { api, number, time } from '../lib/api';
import type { Dashboard } from '../lib/types';
import { colorName, cycleResult } from '../lib/words';
import { PageHeading } from '../components/ui';

type CycleResult = {
  rows: {
    id: number;
    timestamp: string;
    category: string;
    duration: number;
    status: string;
    disposition: string;
  }[];
  stats: {
    total: number;
    completed: number;
    failed: number;
    average: number | null;
  };
  page: number;
  pages: number;
};

export function CyclesPage({ data }: { data: Dashboard }) {
  const [days, setDays] = useState(1);
  const [source, setSource] = useState(data.source as string);
  const [status, setStatus] = useState('all');
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CycleResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setResult(null);
    api<CycleResult>(
      `/cycles?days=${days}&source=${source}&status=${status}&category=${encodeURIComponent(category)}&page=${page}`,
    )
      .then((r) => {
        if (active) {
          setResult(r);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [days, source, status, category, page]);

  return (
    <>
      <PageHeading
        title="Sorting results"
        text="Completed, rejected, and interrupted sorting cycles filtered by period, source, and color."
      />

      <div className="filters">
        <label>
          Period
          <select
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setPage(1);
            }}
          >
            {[1, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? 'day' : 'days'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source
          <select
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
          >
            <option value="simulator">Simulation</option>
            <option value="device">ESP32 hardware</option>
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="failed">Interrupted</option>
          </select>
        </label>
        <label>
          Color
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            {['all', 'Biru', 'Merah', 'Kuning', 'Hijau', 'Hitam', 'Tidak dikenal'].map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? 'All colors' : colorName(c)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}

      {result ? (
        <>
          <div className="operation-metrics cols-4">
            {[
              ['Total cycles', result.stats.total],
              ['Completed', result.stats.completed || 0],
              ['Interrupted', result.stats.failed || 0],
              ['Average duration', `${number(result.stats.average)} s`],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>

          <section className="panel">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cycle</th>
                    <th>Time</th>
                    <th>Color</th>
                    <th>Duration</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <code>#{r.id}</code>
                      </td>
                      <td>{time(r.timestamp, true)}</td>
                      <td>{colorName(r.category)}</td>
                      <td>{number(r.duration)} s</td>
                      <td>{cycleResult(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!result.rows.length && <div className="empty">No cycles match these filters.</div>}
            </div>

            <div className="pagination">
              <button
                type="button"
                className="button"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span>
                {page} / {result.pages}
              </span>
              <button
                type="button"
                className="button"
                disabled={page >= result.pages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </section>
        </>
      ) : (
        !error && <div className="loading">Loading sorting results…</div>
      )}
    </>
  );
}
