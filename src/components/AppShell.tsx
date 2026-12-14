import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Bot,
  ChevronRight,
  LogOut,
  Menu,
  Radio,
  X,
} from 'lucide-react';
import { api, sourceName } from '../lib/api';
import { navGroups, resolveBreadcrumb } from '../lib/navigation';
import type { Dashboard, User } from '../lib/types';
import { ThemeToggle } from './ThemeToggle';

export function SourceNotice({ data }: { data: Dashboard | null }) {
  return (
    <div className={`source-banner ${data?.source === 'device' ? 'device' : ''}`}>
      <div className="source-banner-info">
        <strong>
          {!data ? 'Connecting…' : data.source === 'device' ? 'Hardware' : 'Simulation'}
        </strong>
        <span>
          {data?.source === 'device'
            ? data.online
              ? 'ESP32 connected'
              : 'ESP32 offline'
            : data
              ? 'No physical robot connected'
              : 'Waiting for server…'}
        </span>
      </div>
      <Link to="/settings">
        Change source <ArrowRight size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function AppShell({
  data,
  user,
  logout,
  error,
  children,
}: {
  data: Dashboard | null;
  user: User;
  logout: () => void;
  error: string;
  children: ReactNode;
}) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [displayName, setDisplayName] = useState(user.username);

  useEffect(() => {
    const syncName = () => {
      api<{ display_name: string }>('/account')
        .then((a) => setDisplayName(a.display_name || user.username))
        .catch(() => {});
    };
    syncName();
    window.addEventListener('clara-account-updated', syncName);
    return () => window.removeEventListener('clara-account-updated', syncName);
  }, [user.username]);

  const crumb = resolveBreadcrumb(location.pathname);
  const online = Boolean(data?.online && !error);
  const hasAlert = Boolean(
    error ||
      (data &&
        (!data.online ||
          data.state.phase === 'Awaiting removal' ||
          data.events.some((e) => e.level !== 'info'))),
  );

  return (
    <div className="app-shell">
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-head">
          <Link to="/dashboard" className="brand" onClick={() => setMobileOpen(false)}>
            <span className="brand-symbol" aria-hidden="true">
              <Bot size={17} />
            </span>
            <span className="brand-meta">
              <strong>CLARA</strong>
              <small>Robotic sorting</small>
            </span>
          </Link>
          <button
            type="button"
            className="button ghost icon-only sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Application navigation">
          {navGroups.map((group) => (
            <div className="nav-section" key={group.id}>
              <span className="nav-section-label">{group.label}</span>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/monitoring' || item.to === '/dashboard'}
                  onClick={() => setMobileOpen(false)}
                >
                  <item.icon size={16} aria-hidden="true" />
                  <span>{item.title}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="system-status">
            <span className={`status-dot ${online ? 'online' : ''}`} aria-hidden="true" />
            <span>
              {error
                ? 'Server disconnected'
                : online
                  ? `${data ? sourceName(data.source) : ''} active`
                  : 'Device offline'}
            </span>
            <Radio size={13} aria-hidden="true" />
          </div>

          <div className="user-card">
            <Link
              to="/account"
              className="user-avatar"
              aria-label="Account settings"
              onClick={() => setMobileOpen(false)}
            >
              {displayName.slice(0, 2).toUpperCase()}
            </Link>
            <Link
              to="/account"
              className="user-card-info"
              onClick={() => setMobileOpen(false)}
            >
              <strong>{displayName}</strong>
              <span>{user.role === 'admin' ? 'Administrator' : 'Viewer'}</span>
            </Link>
            <button
              type="button"
              className="user-signout"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out of CLARA"
            >
              <LogOut size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>

            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <Link to="/dashboard" className="breadcrumbs-group">
                {crumb.group}
              </Link>
              {crumb.group !== crumb.page && (
                <>
                  <ChevronRight size={13} className="breadcrumbs-sep" aria-hidden="true" />
                  <strong>{crumb.page}</strong>
                </>
              )}
            </nav>
          </div>

          <div className="topbar-right">
            <span className="live-label">
              <span className={`tiny-dot ${online ? '' : 'offline'}`} aria-hidden="true" />
              <span className="live-label-text">{online ? 'Connected' : 'Offline'}</span>
            </span>

            <Link
              to="/notifications"
              className="topbar-icon-link"
              aria-label="Notifications"
              title="System alerts"
            >
              <Bell size={16} aria-hidden="true" />
              {hasAlert && <span className="alert-dot" aria-hidden="true" />}
            </Link>

            <ThemeToggle />
          </div>
        </header>

        <main className="main-content">
          <SourceNotice data={data} />
          {children}
        </main>
      </div>
    </div>
  );
}
