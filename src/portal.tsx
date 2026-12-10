import { useState, useEffect } from "react";
import { api, number, sourceName } from './api';
import { phaseName } from './words';
import type { ReactNode, CSSProperties } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  Cpu,
  CreditCard,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Fingerprint,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Radio,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import type { User, Dashboard } from "./types";
import "./portal.css";

export const modules = [
  {
    id: "operations",
    name: "Robot operations",
    label: "Robot operations",
    icon: Bot,
    color: "#64e5c2",
    description:
      "Manual joints, PS4 controller, and autonomous sorting.",
    to: "/operations",
    paths: ["/operations", "/control", "/diagnostics"],
    links: [
      { to: "/operations", title: "Overview", icon: LayoutDashboard },
      { to: "/control", title: "Robot controls", icon: SlidersHorizontal },
      { to: "/diagnostics", title: "Diagnostics", icon: Cpu },
    ],
  },
  {
    id: "monitoring",
    name: "Sensor monitoring",
    label: "Sensor monitoring",
    icon: Activity,
    color: "#8cafff",
    description:
      "Color, box detection, grip force, and power readings.",
    to: "/monitoring",
    paths: ["/monitoring"],
    links: [
      { to: "/monitoring", title: "All sensors", icon: Activity },
      { to: "/monitoring/color", title: "Color & detection", icon: Palette },
      {
        to: "/monitoring/gripper",
        title: "Grip force",
        icon: Fingerprint,
      },
      { to: "/monitoring/power", title: "Power & energy", icon: Zap },
    ],
  },
  {
    id: "analytics",
    name: "Data & reports",
    label: "Data & reports",
    icon: FileBarChart2,
    color: "#baa2f5",
    description:
      "Measurement history, sorting results, spreadsheets, and reports.",
    to: "/history",
    paths: ["/history", "/data", "/reports", "/cycles"],
    links: [
      { to: "/history", title: "History", icon: FileBarChart2 },
      { to: "/cycles", title: "Sorting results", icon: Palette },
      { to: "/data", title: "Import & export", icon: Database },
      { to: "/reports", title: "Reports", icon: FileSpreadsheet },
    ],
  },
  {
    id: "system",
    name: "System settings",
    label: "System settings",
    icon: Settings2,
    color: "#e7bc72",
    description:
      "Data sources, device integration, notifications, and account settings.",
    to: "/settings",
    paths: ["/settings", "/account", "/notifications", "/rfid"],
    links: [
      { to: "/settings", title: "Configuration", icon: Settings2 },
      { to: "/rfid", title: "RFID cards", icon: CreditCard },
      { to: "/account", title: "Account", icon: ShieldCheck },
      { to: "/notifications", title: "Notifications", icon: Radio },
    ],
  },
];
export function currentModule(pathname: string) {
  return (
    modules.find((m) =>
      m.paths.some((p) => pathname === p || pathname.startsWith(p + "/")),
    ) || modules[0]
  );
}
function Brand() {
  return (
    <Link to="/dashboard" className="brand">
      <div className="brand-symbol">
        <Bot size={25} />
      </div>
      <span>CLARA</span>
    </Link>
  );
}
export function SourceNotice({ data }: { data: Dashboard | null }) {
  return (
    <div
      className={`source-banner ${data?.source === "device" ? "device" : ""}`}
    >
      <div>
        <strong>
          {!data ? 'Connecting…' : data.source === "device" ? "Hardware" : "Simulation"}
        </strong>
        <span>
          {data?.source === "device" ? data.online ? 'ESP32 connected' : 'ESP32 offline' : data ? 'No physical robot connected' : ''}
        </span>
      </div>
      <Link to="/settings">
        Change source <ArrowRight size={13} />
      </Link>
    </div>
  );
}
export function Portal({
  data,
  user,
  logout,
  error,
  refresh,
}: {
  data: Dashboard | null;
  user: User;
  logout: () => void;
  error: string;
  refresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [dismissedInfo, setDismissedInfo] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(user.username);
  useEffect(() => { api<{display_name:string}>('/account').then(a => setDisplayName(a.display_name || user.username)).catch(() => {}); }, [user.username]);
  const filtered = modules.filter((m) =>
    `${m.name} ${m.label} ${m.description}`
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  return (
    <div className="portal-page">
      <header className="portal-topbar">
        <Brand />
        <div className="portal-topbar-right">
          <span className="session-chip">
            <ShieldCheck size={14} />
            {user.role === 'admin' ? 'Administrator' : 'Viewer'}
          </span>
          <Link to="/account" className="portal-topbar-name" aria-label="Account settings">{displayName}</Link>
          <button className="button" onClick={logout}>
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      </header>
      <main className="portal-main">
        <div className="portal-welcome">
          <div>
            <h1>
              Workspace
            </h1>
            <p>CLARA · Robotic arm sorting system</p>
          </div>
        </div>
        <SourceNotice data={data} />
        {data && <section className="workspace-pulse" aria-label="Live monitoring summary">
          <Link to="/operations"><span>Robot</span><strong>{error ? 'Unavailable' : data.online ? phaseName(data.state.phase) : 'Offline'}</strong></Link>
          <Link to="/monitoring/color"><span>Box detection</span><strong>{error || !data.online || !data.latest.presence ? '—' : data.latest.presence.value ? 'Detected' : 'Clear'}</strong></Link>
          <Link to="/monitoring/gripper"><span>Grip force</span><strong>{error || !data.online ? '—' : `${number(data.latest.grip_force?.value, 1)} N`}</strong></Link>
          <Link to="/monitoring/power"><span>Power</span><strong>{error || !data.online ? '—' : `${number(data.latest.power?.value, 1)} W`}</strong></Link>
        </section>}
        {data && <Link to="/notifications" className={`workspace-alert-link ${error || !data.online || data.state.phase === 'Awaiting removal' || data.events.some(e => e.level !== 'info') ? 'has-alert' : ''}`}>
          <span>{error ? 'Server disconnected' : !data.online ? 'Device offline' : data.state.phase === 'Awaiting removal' ? 'Box needs removal' : data.events.some(e => e.level !== 'info') ? 'Warnings in recent activity' : 'No recent warnings'}</span><span>System alerts<ArrowRight size={14}/></span>
        </Link>}
        {error && (
          <div className="alert error" role="alert">
            {error}
            <button className="button" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        <div className="portal-layout">
          <section className="portal-apps">
            <div className="portal-apps-head">
              <div>
                <h2>
                  <LayoutDashboard size={19} />
                  Applications
                </h2>
              </div>
              <label className="portal-search">
                <Search size={16} />
                <input
                  aria-label="Search applications"
                  placeholder="Search…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                  >
                    <X size={14} />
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
                  onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) { setDismissedInfo(null); setInfo(null); } }}
                  onKeyDown={e => { if (e.key === 'Escape') { setInfo(null); setDismissedInfo(m.id); } }}
                >
                <Link
                  key={m.id}
                  to={m.to}
                  className={`portal-app-card ${info === m.id ? 'info-open' : ''}`}
                  aria-label={m.label}
                  aria-describedby={`description-${m.id}`}
                  style={{ "--module-accent": m.color } as CSSProperties}
                >
                  <div className="app-card-top">
                    <span className="app-card-icon">
                      <m.icon size={28} />
                    </span>
                  </div>
                  <h3>{m.label}</h3>
                </Link>
                <button type="button" className="card-info" aria-label={`Info ${m.label}`} aria-expanded={info === m.id} aria-controls={`description-${m.id}`} onClick={() => setInfo(info === m.id ? null : m.id)}>ⓘ</button>
                <div id={`description-${m.id}`} role="tooltip" className="card-tooltip">{m.description}</div>
                </div>
              ))}
            </div>
            {!filtered.length && (
              <div className="portal-no-results">
                <Search size={28} />
                <h3>No matching applications</h3>
                <button className="button" onClick={() => setSearch("")}>
                  Show all applications
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

export function ModuleShell({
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
  const module = currentModule(location.pathname);
  const [mobile, setMobile] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const title =
    module.links.find((link) => link.to === location.pathname)?.title ||
    module.label;
  const online = data?.online && !error;
  return (
    <div
      className="app-shell module-shell"
      style={{ "--module-accent": module.color } as CSSProperties}
    >
      {mobile && (
        <button
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <Brand />
        <Link to="/dashboard" className="back-to-portal">
          <ArrowLeft size={14} />
          Workspace
        </Link>
        <div className="module-identity">
          <span className="module-icon">
            <module.icon size={25} />
          </span>
          <div>
            <strong>{module.name}</strong>
          </div>
        </div>
        <div className="module-switch-wrap">
          <button
            className="module-switch-button"
            aria-expanded={switcher}
            onClick={() => setSwitcher(!switcher)}
          >
            <LayoutDashboard size={15} />
            Switch application
            <ChevronRight size={14} />
          </button>
          {switcher && (
            <nav className="module-switch-menu" aria-label="Choose application">
              {modules.map((m) => (
                <Link
                  key={m.id}
                  to={m.to}
                  onClick={() => {
                    setSwitcher(false);
                    setMobile(false);
                  }}
                >
                  <m.icon size={15} />
                  {m.label}
                  {m.id === module.id && <CheckCircle2 size={14} />}
                </Link>
              ))}
            </nav>
          )}
        </div>
        <nav aria-label="Application navigation">
          {module.links.map((link) => (
            <NavLink
              end
              to={link.to}
              key={link.to}
              onClick={() => setMobile(false)}
            >
              <link.icon size={18} />
              <span>{link.title}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="system-status">
            <span className={`status-dot ${online ? "online" : ""}`} />
            <span>
              {error
                ? "Server disconnected"
                : online
                  ? `${data ? sourceName(data.source) : ""} active`
                  : "Device offline"}
            </span>
            <Radio size={13} />
          </div>
          <div className="user-card">
            <div className="user-avatar">
              {user.username.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <strong>{user.username}</strong>
              <span>
                {user.role === "admin" ? "Administrator" : "Viewer"}
              </span>
            </div>
            <button
              onClick={logout}
              aria-label="Sign out"
              title="Sign out of CLARA"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={20} />
            </button>
            <Link to="/dashboard">Workspace</Link>
            <ChevronRight size={13} />
            <span>{module.label}</span>
            <ChevronRight size={13} />
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            <span className="live-label">
              <span className={`tiny-dot ${online ? "pulse" : "offline"}`} />
              {online ? "Connected" : "Offline"}
            </span>
            <Link
              to="/dashboard"
              className="portal-shortcut"
              aria-label="All applications"
              title="All applications"
            >
              <LayoutDashboard size={17} />
            </Link>
            <span className="topbar-avatar">
              {user.username[0].toUpperCase()}
            </span>
          </div>
        </header>
        <main>
          <SourceNotice data={data} />
          {children}
        </main>
      </div>
    </div>
  );
}
