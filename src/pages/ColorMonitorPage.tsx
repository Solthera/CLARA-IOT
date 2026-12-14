import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Palette, RefreshCw } from 'lucide-react';
import { api, time } from '../lib/api';
import { colorName } from '../lib/words';
import { PageHeading } from '../components/ui';

type Detection = {
  id: number;
  deviceId: string;
  ts: string;
  r: number;
  g: number;
  b: number;
  colorRaw: string;
  colorBin: string;
  exposure: number | null;
};

type Payload = {
  rows: Detection[];
  window: {
    days: number;
    total: number;
    saturated: number;
    classes: { color_raw: string; color_bin: string; n: number }[];
  };
};

const CLASS_COLOR: Record<string, string> = {
  MERAH: '#e2575f',
  ORANYE: '#e08a3c',
  KUNING: '#d9c04a',
  HIJAU: '#4bbd7a',
  CYAN: '#3fb9c4',
  BIRU: '#5b8fe0',
  UNGU: '#9a6bd1',
  PINK: '#e07ab8',
  PUTIH: '#e6ecf2',
  'ABU-ABU': '#98a5b3',
  HITAM: '#39434f',
};

const blueness = (d: Detection) => d.b - d.r;

export function ColorMonitorPage() {
  const [days, setDays] = useState(7);
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<Payload>(`/detections?days=${days}&limit=2000`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [days]);

  const totalPages = data ? Math.max(1, Math.ceil(data.rows.length / perPage)) : 1;
  const pageNow = Math.min(page, totalPages);
  const firstIndex = (pageNow - 1) * perPage;
  const pageRows = data ? data.rows.slice(firstIndex, firstIndex + perPage) : [];

  const perClass = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, Detection[]>();
    for (const d of data.rows) {
      if (!map.has(d.colorRaw)) map.set(d.colorRaw, []);
      map.get(d.colorRaw)!.push(d);
    }
    return [...map.entries()]
      .map(([kelas, rows]) => {
        const vals = rows.map(blueness).sort((a, b) => a - b);
        const avg = (f: (d: Detection) => number) =>
          rows.reduce((a, d) => a + f(d), 0) / rows.length;
        return {
          kelas,
          rows,
          n: rows.length,
          avgR: Math.round(avg((d) => d.r)),
          avgG: Math.round(avg((d) => d.g)),
          avgB: Math.round(avg((d) => d.b)),
          minBlue: vals[0],
          maxBlue: vals[vals.length - 1],
          medianBlue: vals[Math.floor(vals.length / 2)],
        };
      })
      .sort((a, b) => b.n - a.n);
  }, [data]);

  const overlap = useMemo(() => {
    const blue = perClass.find((k) => k.kelas === 'BIRU');
    const white = perClass.find((k) => k.kelas === 'PUTIH');
    if (!blue || !white) return null;
    const overlapStart = Math.max(blue.minBlue, white.minBlue);
    const overlapEnd = Math.min(blue.maxBlue, white.maxBlue);
    return { exists: overlapStart <= overlapEnd, overlapStart, overlapEnd, blue, white };
  }, [perClass]);

  const saturatedPct =
    data && data.window.total ? Math.round((data.window.saturated / data.window.total) * 100) : 0;

  return (
    <>
      <PageHeading
        title="Color sensor"
        text="RGB channel separation, saturation diagnostics, and raw swatch history from TCS34725."
        action={
          <div className="monitor-actions">
            <label className="monitor-range">
              Window
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[1, 3, 7, 14, 30].map((d) => (
                  <option key={d} value={d}>
                    {d} {d === 1 ? 'day' : 'days'}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="button" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" />
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        }
      />

      {error && <div className="alert error">{error}</div>}

      {data && data.window.total === 0 && (
        <div className="alert">
          No readings in the last {days} day(s). Widen the window or check that the sensor station
          is publishing to <code>clara/esp1/telemetry</code>.
        </div>
      )}

      {data && data.window.total > 0 && (
        <>
          <div className="monitor-stats">
            <div>
              <span>Readings</span>
              <strong>{data.window.total}</strong>
            </div>
            <div>
              <span>Classes seen</span>
              <strong>{data.window.classes.length}</strong>
            </div>
            <div className={saturatedPct > 10 ? 'warn' : ''}>
              <span>Saturated (255,255,255)</span>
              <strong>
                {data.window.saturated}
                <small>
                  · {saturatedPct}% of {data.window.total}
                </small>
              </strong>
            </div>
            <div>
              <span>Window</span>
              <strong>
                {days}
                <small>days</small>
              </strong>
            </div>
          </div>

          {saturatedPct > 10 && (
            <div className="alert error">
              <AlertTriangle size={17} aria-hidden="true" />
              <span>
                <strong>
                  {data.window.saturated} readings ({saturatedPct}%) are fully saturated.
                </strong>{' '}
                All three channels hit 255, so the real color is lost before classification runs.
                Adjust exposure or distance first — thresholds cannot recover a clipped reading.
              </span>
            </div>
          )}

          {overlap?.exists && (
            <div className="alert error">
              <AlertTriangle size={17} aria-hidden="true" />
              <span>
                <strong>Blue (BIRU) and White (PUTIH) overlap.</strong> Blue−red spans{' '}
                {overlap.blue.minBlue}…{overlap.blue.maxBlue} for BIRU and {overlap.white.minBlue}…
                {overlap.white.maxBlue} for PUTIH — sharing {overlap.overlapStart}…
                {overlap.overlapEnd}. Adjust lighting or merge classes before sorting.
              </span>
            </div>
          )}

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Channel separation per class</h2>
                <p>
                  Blue−red separates blue from white. Overlapping bars indicate overlapping classes.
                </p>
              </div>
            </div>
            <div className="class-bars">
              {perClass.map((k) => {
                const span = 80;
                const toPct = (v: number) => Math.max(0, Math.min(100, ((v + 40) / span) * 100));
                return (
                  <div className="class-bar" key={k.kelas}>
                    <div className="class-bar-head">
                      <span
                        className="color-dot"
                        style={{ background: CLASS_COLOR[k.kelas] || '#7f8c9b' }}
                      />
                      <strong>
                        {colorName(k.kelas)} ({k.kelas})
                      </strong>
                      <span className="muted">n={k.n}</span>
                      <span className="class-avg">
                        rgb({k.avgR},{k.avgG},{k.avgB})
                      </span>
                    </div>
                    <div className="class-bar-track">
                      <span className="bar-zero" style={{ left: `${toPct(0)}%` }} />
                      <span
                        className="bar-range"
                        style={{
                          left: `${toPct(k.minBlue)}%`,
                          width: `${Math.max(0.8, toPct(k.maxBlue) - toPct(k.minBlue))}%`,
                          background: CLASS_COLOR[k.kelas] || '#7f8c9b',
                        }}
                      />
                      <span className="bar-median" style={{ left: `${toPct(k.medianBlue)}%` }} />
                    </div>
                    <div className="class-bar-foot">
                      <span>{k.minBlue}</span>
                      <span className="muted">median {k.medianBlue}</span>
                      <span>{k.maxBlue}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="inline-note">
              Bar = observed blue−red range. Vertical line = median. Zero mark indicates neutral
              blue tint.
            </p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Latest readings</h2>
                <p>Newest first. Swatch renders the actual RGB tuple sent by the sensor.</p>
              </div>
              <label className="monitor-range">
                Show
                <select
                  value={perPage}
                  onChange={(e) => {
                    setPerPage(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[10, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Swatch</th>
                    <th>RGB</th>
                    <th>Blue−red</th>
                    <th>Class sent</th>
                    <th>Sorting bin</th>
                    <th>Exposure</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((d) => (
                    <tr key={d.id}>
                      <td>{time(d.ts)}</td>
                      <td>
                        <span
                          className="color-dot large"
                          style={{ background: `rgb(${d.r},${d.g},${d.b})` }}
                        />
                      </td>
                      <td>
                        <code>
                          {d.r},{d.g},{d.b}
                        </code>
                      </td>
                      <td className={blueness(d) > 0 ? '' : 'muted'}>{blueness(d)}</td>
                      <td>
                        <span
                          className="color-dot"
                          style={{ background: CLASS_COLOR[d.colorRaw] || '#7f8c9b' }}
                        />{' '}
                        {d.colorRaw}
                      </td>
                      <td>
                        {d.colorBin === 'Tidak dikenal' ? (
                          <span className="muted">Not sorted</span>
                        ) : (
                          colorName(d.colorBin)
                        )}
                      </td>
                      <td>{d.exposure ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.rows.length && (
              <div className="empty">
                <Palette size={22} aria-hidden="true" />
                <p>No readings in this window.</p>
              </div>
            )}
            {totalPages > 1 && (
              <div className="pagination">
                <button
                  type="button"
                  className="button"
                  disabled={pageNow === 1}
                  onClick={() => setPage(Math.max(1, pageNow - 1))}
                >
                  Previous
                </button>
                <span>
                  {pageNow} / {totalPages}
                </span>
                <button
                  type="button"
                  className="button"
                  disabled={pageNow >= totalPages}
                  onClick={() => setPage(Math.min(totalPages, pageNow + 1))}
                >
                  Next
                </button>
              </div>
            )}
            {data.rows.length > 0 && (
              <p className="inline-note">
                Showing {firstIndex + 1}–{Math.min(firstIndex + perPage, data.rows.length)} of{' '}
                {data.rows.length} readings in this window.
              </p>
            )}
          </section>
        </>
      )}
    </>
  );
}
