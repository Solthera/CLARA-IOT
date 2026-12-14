import { useState } from 'react';
import { ArrowDownToLine, Database, LoaderCircle, ShieldCheck, Upload } from 'lucide-react';
import { api, post, time } from '../lib/api';
import type { PageProps, Source } from '../lib/types';
import { Badge, Filters, PageHeading, Panel } from '../components/ui';

type Preview = {
  token: string;
  valid: number;
  duplicates: number;
  invalid: number;
  errors: { row: number; errors: string[] }[];
  sample: {
    device_id: string;
    sensor_id: string;
    value: number;
    unit: string;
    timestamp: string;
  }[];
};

export function DataPage({ user, data, notify }: PageProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [metric, setMetric] = useState('power');

  async function validate() {
    if (!file) return;
    setBusy(true);
    setPreview(null);
    try {
      const body = new FormData();
      body.append('file', file);
      setPreview(await api<Preview>('/import/preview', { method: 'POST', body }));
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    setBusy(true);
    try {
      const result = await post<{ inserted: number; skipped: number }>('/import/commit', {
        token: preview?.token,
      });
      notify(`${result.inserted} rows imported; ${result.skipped} duplicates skipped.`);
      setPreview(null);
      setFile(null);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Import & export"
        text="Export filtered CSV measurements or import validated Excel spreadsheets separately from live data."
      />

      <Panel
        title="Export measurements"
        subtitle="CSV includes device ID, parameter, numeric value, unit, timestamp, and source."
      >
        <Filters
          days={days}
          setDays={setDays}
          source={source}
          setSource={setSource}
          metric={metric}
          setMetric={setMetric}
          metrics={data.metrics}
        />
        <a
          className="button primary"
          href={`/api/export?metric=${metric}&days=${days}&source=${source}`}
        >
          <ArrowDownToLine size={15} aria-hidden="true" />
          Download CSV
        </a>
      </Panel>

      <Panel
        title="Import spreadsheet"
        subtitle="Imported rows are stored under the Imported data source and never overwrite live telemetry."
        action={
          <a className="button" href="/api/import/template">
            <ArrowDownToLine size={14} aria-hidden="true" />
            Download template
          </a>
        }
      >
        <div className="import-layout">
          <div>
            <label className="upload-zone">
              <Upload size={26} aria-hidden="true" />
              <strong>{file?.name || 'Choose an Excel file'}</strong>
              <span>.xlsx · up to 2 MB / 5,000 rows</span>
              <input
                key={file?.name || 'empty'}
                type="file"
                accept=".xlsx"
                disabled={user.role !== 'admin' || busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                }}
              />
            </label>
            <button
              type="button"
              className="button primary full"
              disabled={!file || busy || user.role !== 'admin'}
              onClick={validate}
            >
              {busy ? (
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
              ) : (
                <ShieldCheck size={15} aria-hidden="true" />
              )}
              Validate & preview
            </button>
          </div>

          <div className="import-instructions">
            <h3>File format</h3>
            <p>
              Use the <code>Pengukuran</code> sheet in the template.
            </p>
            {[
              'device_id — device identifier',
              'sensor_id — registered parameter',
              'value — numeric reading',
              'unit — parameter unit',
              'timestamp — ISO 8601 with timezone',
            ].map((s, i) => (
              <div key={s}>
                <span>{i + 1}</span>
                {s}
              </div>
            ))}
            <p>
              Duplicate device, parameter, and timestamp combinations are skipped. Existing data is
              preserved.
            </p>
          </div>
        </div>

        {user.role !== 'admin' && (
          <p className="inline-note">
            Viewers can download files. Import requires an administrator account.
          </p>
        )}

        {preview && (
          <div className="import-preview">
            <h3>Validation results</h3>
            <div className="preview-counts">
              <Badge>{preview.valid} valid</Badge>
              <Badge tone="amber">{preview.duplicates} duplicates</Badge>
              <Badge tone={preview.invalid ? 'red' : 'neutral'}>{preview.invalid} invalid</Badge>
            </div>

            {preview.errors.length > 0 && (
              <div className="alert error">
                <div>
                  {preview.errors.map((e) => (
                    <p key={e.row}>
                      Row {e.row}: {e.errors.join('; ')}
                    </p>
                  ))}
                  <small>Showing up to 30 errors. Correct the file and upload it again.</small>
                </div>
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Parameter</th>
                    <th>Value</th>
                    <th>Unit</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((r, i) => (
                    <tr key={i}>
                      <td>{r.device_id}</td>
                      <td>{r.sensor_id}</td>
                      <td>{r.value}</td>
                      <td>{r.unit}</td>
                      <td>{time(r.timestamp, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <button
                type="button"
                className="button primary"
                disabled={busy || preview.invalid > 0 || !preview.valid}
                onClick={commit}
              >
                <Database size={15} aria-hidden="true" />
                Import {preview.valid} rows
              </button>
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}
