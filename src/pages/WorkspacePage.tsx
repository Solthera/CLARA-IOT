import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LayoutDashboard, Search, X } from 'lucide-react';
import { number } from '../lib/api';
import { workspaceModules } from '../lib/navigation';
import type { Dashboard } from '../lib/types';
import { phaseName } from '../lib/words';
import { PageHeading } from '../components/ui';

export function WorkspacePage({
  data,
  error,
  refresh,
}: {
  data: Dashboard | null;
  error: string;
  refresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [dismissedInfo, setDismissedInfo] = useState<string | null>(null);

  const filtered = workspaceModules.filter((m) =>
    `${m.name} ${m.label} ${m.description}`.toLowerCase().includes(search.toLowerCase().trim()),
  );

  const hasAlert = Boolean(
    error ||
      (data &&
        (!data.online ||
          data.state.phase === 'Awaiting removal' ||
          data.events.some((e) => e.level !== 'info'))),
  );

  return (
    <>
      <PageHeading
        title="Workspace"
        text="CLARA · Chromatic Load-aware Automated Robotic Assortment"
      />

      {data && (
        <section className="workspace-pulse" aria-label="Live monitoring summary">
          <Link to="/operations">
            <span>Robot status</span>
            <strong>{error ? 'Unavailable' : data.online ? phaseName(data.state.phase) : 'Offline'}</strong>
          </Link>
          <Link to="/monitoring/color">
            <span>Box detection</span>
            <strong>
              {error || !data.online || !data.latest.presence
                ? '—'
                : data.latest.presence.value
                  ? 'Detected'
                  : 'Clear'}
            </strong>
          </Link>
          <Link to="/monitoring/gripper">
            <span>Grip force</span>
            <strong>
              {error || !data.online ? '—' : `${number(data.latest.grip_force?.value, 1)} N`}
            </strong>
          </Link>
          <Link to="/monitoring/power">
            <span>Power</span>
            <strong>
              {error || !data.online ? '—' : `${number(data.latest.power?.value, 1)} W`}
            </strong>
          </Link>
        </section>
      )}

      {data && (
        <Link to="/notifications" className={`workspace-alert-link ${hasAlert ? 'has-alert' : ''}`}>
          <span>
            {error
              ? 'Server disconnected'
              : !data.online
                ? 'Device offline'
                : data.state.phase === 'Awaiting removal'
                  ? 'Unknown box needs removal'
                  : data.events.some((e) => e.level !== 'info')
                    ? 'Warnings in recent activity'
                    : 'No recent warnings'}
          </span>
          <span>
            System alerts
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </Link>
      )}

      {error && (
        <div className="alert error" role="alert">
          <span>{error}</span>
          <button type="button" className="button" onClick={refresh} style={{ marginLeft: 'auto' }}>
            Retry
          </button>
        </div>
      )}

      <section className="portal-apps">
        <div className="portal-apps-head">
          <h2>
            <LayoutDashboard size={16} aria-hidden="true" />
            Applications
          </h2>
          <label className="portal-search">
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="Search applications"
              placeholder="Filter modules…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch('')}>
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </label>
        </div>

        <div className="portal-app-grid">
          {filtered.map((m) => (
            <div
              className={`app-tile ${info === m.id ? 'info-open' : ''} ${dismissedInfo === m.id ? 'info-dismissed' : ''}`}
              key={m.id}
              onMouseLeave={() => setDismissedInfo(null)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setDismissedInfo(null);
                  setInfo(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setInfo(null);
                  setDismissedInfo(m.id);
                }
              }}
            >
              <Link
                to={m.to}
                className={`portal-app-card ${info === m.id ? 'info-open' : ''}`}
                aria-label={m.label}
                aria-describedby={`description-${m.id}`}
                style={{ '--module-accent': m.accent } as CSSProperties}
              >
                <span className="app-card-icon" aria-hidden="true">
                  <m.icon size={22} />
                </span>
                <h3>{m.label}</h3>
              </Link>
              <button
                type="button"
                className="card-info"
                aria-label={`Info ${m.label}`}
                aria-expanded={info === m.id}
                aria-controls={`description-${m.id}`}
                onClick={() => {
                  if (info === m.id) {
                    setInfo(null);
                    setDismissedInfo(m.id);
                  } else {
                    setDismissedInfo(null);
                    setInfo(m.id);
                  }
                }}
              >
                ⓘ
              </button>
              <div id={`description-${m.id}`} role="tooltip" className="card-tooltip">
                {m.description}
              </div>
            </div>
          ))}
        </div>

        {!filtered.length && (
          <div className="portal-no-results">
            <Search size={24} aria-hidden="true" />
            <h3>No matching applications</h3>
            <button type="button" className="button" onClick={() => setSearch('')}>
              Show all applications
            </button>
          </div>
        )}
      </section>
    </>
  );
}
