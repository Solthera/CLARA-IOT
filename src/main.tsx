import React, { useEffect, useState, useCallback, useId } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  Routes,
  Route,
  Navigate,
  useLocation,
  Link,
} from "react-router-dom";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Cpu,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Fingerprint,
  Gauge,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Palette,
  Play,
  Radio,
  RefreshCw,
  ScanLine,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Terminal,
  Upload,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { api, post, number, time, sourceName } from "./api";
import type { User, Dashboard, Point, History, Source, Command } from "./types";
import "./styles.css";
import { Portal, ModuleShell } from "./portal";
import { AccountPage, NotificationsPage, CyclesPage, ThemeToggle } from './features';
import './interface.css';
import { Operations, RobotControls, Network } from './robot';
import { colorName, cycleResult } from './words';

type IconType = typeof Activity;
const servoNames = [
  "Base",
  "Shoulder",
  "Elbow",
  "Wrist rotation",
  "Wrist tilt",
  "Gripper",
];
const categories = ["Merah", "Kuning", "Biru"];
const colors: Record<string, string> = {
  Merah: "#f47e87",
  Hijau: "#62d8a4",
  Kuning: "#d4ae52",
  Biru: "#6eabff",
};
const phases = [
  "Siap",
  "Deteksi objek",
  "Baca warna",
  "Mencengkeram",
  "Mengangkat",
  "Memilah",
  "Melepas",
  "Kembali",
];

function Badge({
  children,
  tone = "green",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return (
    <span className={`badge ${tone}`}>
      <span className="badge-dot" />
      {children}
    </span>
  );
}
function Chart({
  points,
  unit = "W",
    color = "var(--chart-accent)",
  height = 200,
  historical = false,
}: {
  points: Point[];
  unit?: string;
  color?: string;
  height?: number;
  historical?: boolean;
}) {
  const id = useId().replaceAll(":", "");
  if (!points.length)
    return (
      <div className="empty-chart" style={{ height }}>
        <Activity size={28} />
        <span>No measurements in this period</span>
      </div>
    );
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={points}
          margin={{ top: 10, right: 8, bottom: 0, left: -18 }}
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.25} />
              <stop offset="100%" stopColor={color} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            stroke="var(--border)"
            vertical={false}
            strokeDasharray="3 5"
          />
          <XAxis
            dataKey="timestamp"
            tickFormatter={(v) =>
              historical
                ? new Date(v).toLocaleString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : time(v).slice(0, 5)
            }
            minTickGap={55}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={50}
          />
          <Tooltip
            contentStyle={{
              background: "var(--panel)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              color: "var(--text)",
              fontSize: 12,
            }}
            labelFormatter={(v) => time(String(v), true)}
            formatter={(v) => [`${number(Number(v), 2)} ${unit}`, "Reading"]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function MetricCard({
  label,
  value,
  unit,
  icon: Icon,
  detail,
  accent = "mint",
}: {
  label: string;
  value: string;
  unit?: string;
  icon: IconType;
  detail: string;
  accent?: string;
}) {
  return (
    <div className={`metric-card ${accent}`}>
      <div className="metric-top">
        <span>{label}</span>
        <Icon size={18} />
      </div>
      <div className="metric-value">
        {value}
        <small>{unit}</small>
      </div>
    </div>
  );
}
function RobotDiagram({
  running = false,
  angle = 90,
}: {
  running?: boolean;
  angle?: number | null;
}) {
  return (
    <svg
      className={`robot-diagram ${running ? "working" : ""}`}
      viewBox="0 0 660 390"
      role="img"
      aria-label="Ilustrasi lengan robot CLARA, bukan pengukuran posisi aktual"
    >
      <defs>
        <linearGradient id="arm" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#a4b5c0" />
          <stop offset=".5" stopColor="#5b6f7c" />
          <stop offset="1" stopColor="#334754" />
        </linearGradient>
        <linearGradient id="armLight">
          <stop stopColor="#dbe7e9" />
          <stop offset="1" stopColor="#879ba8" />
        </linearGradient>
        <radialGradient id="floor">
          <stop stopColor="#39c8a5" stopOpacity=".13" />
          <stop offset="1" stopColor="#39c8a5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="330" cy="307" rx="260" ry="70" fill="url(#floor)" />
      <g stroke="#233b3c" strokeWidth="1" opacity=".7">
        <path
          d="M60 292l270-100 270 100-270 95zM120 314l270-100M180 337l270-100M240 360l270-100M120 270l270 100M180 247l270 100M240 225l270 100"
          fill="none"
        />
        <ellipse
          cx="308"
          cy="304"
          rx="130"
          ry="40"
          fill="none"
          strokeDasharray="5 7"
        />
      </g>
      <g>
        <path d="M227 300l64-24 91 27-65 29z" fill="#253945" stroke="#57777f" />
        <path
          d="M227 300v11l90 30v-9M317 332l65-29v11l-65 27"
          fill="#172832"
          stroke="#46616d"
        />
        <ellipse cx="304" cy="290" rx="42" ry="17" fill="#607684" />
        <path d="M262 268v23c0 21 84 21 84 0v-23" fill="url(#arm)" />
        <ellipse cx="304" cy="268" rx="42" ry="17" fill="#a6b9c2" />
        <ellipse cx="304" cy="268" rx="26" ry="10" fill="#263e48" />
      </g>
      <g
        className="arm-art"
        style={{
          transform: `rotate(${running ? ((angle ?? 90) - 90) / 20 : 0}deg)`,
          transformOrigin: "304px 268px",
        }}
      >
        <path
          d="M288 267l-18-104 34-9 20 107z"
          fill="url(#armLight)"
          stroke="#d0dfe1"
        />
        <path d="M297 260l-14-90 11-3 17 91" fill="#405963" />
        <circle
          cx="286"
          cy="163"
          r="27"
          fill="#314b59"
          stroke="#b5c9d0"
          strokeWidth="5"
        />
        <circle
          cx="286"
          cy="163"
          r="15"
          fill="#1c303b"
          stroke="#799da7"
          strokeWidth="3"
        />
        <circle cx="286" cy="163" r="5" fill="#65e3c1" />
        <path
          d="M290 144l112-59 17 28-113 65z"
          fill="url(#armLight)"
          stroke="#d5e5e7"
        />
        <path d="M307 150l84-44 6 10-84 46z" fill="#415965" />
        <circle
          cx="412"
          cy="98"
          r="22"
          fill="#395563"
          stroke="#b1c4cd"
          strokeWidth="4"
        />
        <circle
          cx="412"
          cy="98"
          r="12"
          fill="#1e3440"
          stroke="#789ba7"
          strokeWidth="3"
        />
        <path
          d="M429 92l39 22-12 23-40-23z"
          fill="url(#arm)"
          stroke="#a7bec9"
        />
        <path d="M457 110l18 9-10 23-19-9z" fill="#273f4b" stroke="#74d5be" />
        <path
          d="M472 123l24 14-4 26-13-3 3-17-17-9M464 139l8 26 25 13 6-11-20-10-6-23"
          fill="none"
          stroke="#b2c9d3"
          strokeWidth="7"
          strokeLinejoin="round"
        />
        <path
          d="M279 250q-28-59-11-87t127-80"
          fill="none"
          stroke="#dba858"
          strokeWidth="3"
          opacity=".8"
        />
      </g>
      <g fontFamily="monospace" fontSize="10">
        <path d="M263 159h-73l-16-14" fill="none" stroke="#5b8d88" />
        <circle cx="263" cy="159" r="3" fill="#65e3c1" />
        <text x="90" y="139" fill="#91b7b5">
          06 SERVO / PCA9685
        </text>
        <path d="M477 126h66l18-16" fill="none" stroke="#5b8d88" />
        <text x="495" y="100" fill="#91b7b5">
          GRIPPER
        </text>
        <path d="M329 278h90l20 18" fill="none" stroke="#5b8d88" />
        <text x="443" y="302" fill="#91b7b5">
          ESP32
        </text>
      </g>
      <g transform="translate(514 265)">
        <path d="M0 0l25-9 25 9-25 10z" fill="#559a88" />
        <path d="M0 0v25l25 11V10z" fill="#32675c" />
        <path d="M25 10l25-10v25L25 36z" fill="#254f48" />
      </g>
    </svg>
  );
}

function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(await post<User>("/login", { username, password }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <div className="login-art">
        <div className="brand">
          <div className="brand-symbol">
            <Bot />
          </div>
          <span>CLARA</span>
        </div>
        <h1>
          Lengan robot
          <br />
          pemilah warna.
        </h1>
        <p>
          CLARA — pengembangan robot CITRA.
          <br />
          Praktikum Pemrograman IoT, 2026/2027.
        </p>
        <RobotDiagram />
      </div>
      <div className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <h2>Masuk ke CLARA</h2>
          <p>Gunakan akun admin atau pengamat untuk melanjutkan.</p>
          <label>
            Nama pengguna
            <input
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>
          <label>
            Kata sandi
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Masukkan kata sandi"
            />
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="button primary login-submit" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={18} />
            ) : (
              <>
                Masuk
                <ArrowRight size={18} />
              </>
            )}
          </button>
          <div className="login-note">
            <ShieldCheck size={18} />
            <span>
              Akses berbasis peran.
              <br />
              Admin mengoperasikan, pengamat memantau.
            </span>
          </div>
          <details className="demo-credentials">
            <summary>Akun awal pengembangan lokal</summary>
            <p>
              Admin: <code>admin / ClaraAdmin2026!</code>
            </p>
            <p>
              Pengamat: <code>pengamat / ClaraView2026!</code>
            </p>
            <small>
              Kredensial awal dapat ditentukan melalui .env sebelum database
              pertama dibuat.
            </small>
          </details>
        </form>
        <div className="login-bottom">
          CLARA · Pemrograman IoT <span>2026 / 2027</span>
        </div>
      </div>
    </div>
  );
}

type PageProps = {
  data: Dashboard;
  user: User;
  send: (type: string, payload?: object) => Promise<void>;
  busy: boolean;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
};
function Overview({ data, user, send, busy }: PageProps) {
  const v = (key: string) => data.latest[key]?.value;
  const total = data.totals.total;
  const phaseIndex = phases.indexOf(data.state.phase);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Ringkasan Operasi</h1>
          <p>Status perangkat dan aktivitas pemilahan hari ini.</p>
        </div>
        <div className="heading-actions">
          <span className="date-label">
            {new Date().toLocaleDateString("id-ID", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </span>
          <Link to="/reports" className="button">
            <FileBarChart2 size={16} />
            Lihat laporan
          </Link>
        </div>
      </div>
      <div className="stats-grid">
        <MetricCard
          label="Siklus selesai hari ini"
          value={number(total, 0)}
          unit="objek"
          icon={ScanLine}
          detail={`${data.failures} siklus gagal / dihentikan`}
        />
        <MetricCard
          label="Daya sesaat"
          value={number(v("power"), 2)}
          unit="W"
          icon={Zap}
          detail={`${number(v("voltage"), 2)} V · ${number(v("current"), 2)} A`}
          accent="blue"
        />
        <MetricCard
          label="Gaya cengkeraman"
          value={number(v("grip_force"), 2)}
          unit="N"
          icon={Fingerprint}
          detail={
            data.source === "simulator"
              ? "Nilai model simulasi"
              : "Memerlukan kalibrasi sensor"
          }
          accent="purple"
        />
        <MetricCard
          label="Rata-rata waktu siklus"
          value={number(data.totals.avgDuration)}
          unit="dtk"
          icon={Clock3}
          detail="Dari siklus selesai hari ini"
          accent="amber"
        />
      </div>
      <div className="overview-main">
        <Panel
          title="Lengan robot"
          subtitle="CLARA-01 · 6 kanal servo"
          action={
            <Badge tone={data.state.running ? "green" : "neutral"}>
              {data.state.running ? "Beroperasi" : "Siap"}
            </Badge>
          }
          className="robot-panel"
        >
          <div className="robot-stage">
            <RobotDiagram
              running={data.state.running}
              angle={data.state.angles[0]}
            />
            <div className="stage-caption">
              <span>
                <Radio size={13} />{" "}
                {data.online ? "Koneksi aktif" : "Perangkat offline"}
              </span>
              <span>Sudut perintah · bukan posisi terukur</span>
            </div>
          </div>
          <div className="robot-bottom">
            <div>
              <span className="label">STATUS PROSES</span>
              <strong>
                <span
                  className={`tiny-dot ${data.state.running ? "pulse" : ""}`}
                />
                {data.state.phase}
              </strong>
            </div>
            <div className="robot-buttons">
              {user.role === "admin" && (
                <button
                  className={`button ${data.state.running ? "danger" : "primary"}`}
                  disabled={
                    busy ||
                    !data.online ||
                    (!data.state.running && data.state.mode !== "auto")
                  }
                  onClick={() => send(data.state.running ? "stop" : "start")}
                >
                  {data.state.running ? (
                    <Square size={14} />
                  ) : (
                    <Play size={14} />
                  )}{" "}
                  {data.state.running ? "Hentikan" : "Mulai otomatis"}
                </button>
              )}
              <Link
                to="/control"
                className="button icon-button"
                aria-label="Buka kontrol robot"
              >
                <SlidersHorizontal size={17} />
              </Link>
            </div>
          </div>
        </Panel>
        <div className="overview-side">
          <Panel
            title="Hasil pemilahan"
            subtitle="Distribusi siklus selesai hari ini"
            action={<span className="small-chip">3 warna</span>}
          >
            <div className="sorting-total">
              <strong>{number(total, 0)}</strong>
              <span>Total objek / siklus</span>
              <div className="mini-bars">
                {categories.map((c) => (
                  <i
                    key={c}
                    style={{
                      background: colors[c],
                      height: `${25 + ((data.cycles.find((x) => x.category === c)?.count || 0) / Math.max(total, 1)) * 50}px`,
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="distribution-bar">
              {categories.map((c) => (
                <i
                  key={c}
                  style={{
                    background: colors[c],
                    flex: total
                      ? data.cycles.find((x) => x.category === c)?.count ||
                        0.001
                      : 1,
                  }}
                />
              ))}
            </div>
            <div className="category-list">
              {categories.map((c) => {
                const count =
                  data.cycles.find((x) => x.category === c)?.count || 0;
                return (
                  <div key={c}>
                    <span>
                      <i style={{ background: colors[c] }} />
                      {c}
                    </span>
                    <strong>
                      {count}
                      <small>
                        {total ? Math.round((count / total) * 100) : 0}%
                      </small>
                    </strong>
                  </div>
                );
              })}
            </div>
          </Panel>
          <Panel
            title="Kondisi sensor"
            action={
              <Link to="/monitoring" className="text-link">
                Detail <ArrowRight size={13} />
              </Link>
            }
            className="sensor-health"
          >
            <SensorRow
              icon={Palette}
              title="Sensor warna"
              value={data.state.category || "Menunggu objek"}
              active={data.online}
            />
            <SensorRow
              icon={ScanLine}
              title="IR break-beam"
              value={v("presence") === 1 ? "Objek terdeteksi" : "Area kosong"}
              active={data.online}
            />
            <SensorRow
              icon={Fingerprint}
              title="Sensor cengkeraman"
              value={`${number(v("grip_force"), 2)} N`}
              active={data.online}
            />
            <SensorRow
              icon={Zap}
              title="INA226"
              value={`${number(v("voltage"), 2)} V`}
              active={data.online}
            />
          </Panel>
        </div>
      </div>
      <div className="overview-lower">
        <Panel
          title="Konsumsi daya"
          subtitle="Pengukuran terbaru · diperbarui setiap 2 detik"
          action={
            <Link to="/history?metric=power" className="text-link">
              Analitik <ArrowRight size={13} />
            </Link>
          }
        >
          <div className="chart-headline">
            <strong>
              {number(v("power"), 2)} <small>W</small>
            </strong>
            <span>
              <i className="tiny-dot" /> Daya sesaat
            </span>
            <span className="energy-label">
              Energi kumulatif <b>{number(v("energy"), 3)} Wh</b>
            </span>
          </div>
          <Chart points={data.power} />
        </Panel>
        <Panel
          title="Aktivitas terbaru"
          subtitle="Perintah dan kejadian terakhir"
          action={<Terminal size={17} className="muted" />}
        >
          <div className="activity-list">
            {data.events.length ? (
              data.events.slice(0, 4).map((event) => (
                <div className="activity-item" key={event.id}>
                  <div className={`activity-icon ${event.level}`}>
                    {event.level === "success" ? (
                      <Check size={13} />
                    ) : (
                      <Activity size={13} />
                    )}
                  </div>
                  <div>
                    <strong>{event.title}</strong>
                    <p>{event.detail}</p>
                    <time>{time(event.timestamp)}</time>
                  </div>
                </div>
              ))
            ) : (
              <Empty text="Belum ada aktivitas untuk sumber ini" />
            )}
          </div>
        </Panel>
      </div>
      <Panel
        title="Alur otomatisasi"
        action={
          <span className="muted small">
            {data.state.running
              ? "Siklus sedang berjalan"
              : "Menunggu perintah mulai"}
          </span>
        }
        className="flow-panel"
      >
        <div className="flow-steps">
          {[
            "Deteksi objek",
            "Baca warna",
            "Mencengkeram",
            "Memilah",
            "Melepas",
            "Kembali",
          ].map((step, i) => (
            <React.Fragment key={step}>
              <div
                className={
                  data.state.running && phases.indexOf(step) === phaseIndex
                    ? "active"
                    : ""
                }
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                {step}
              </div>
              {i < 5 && <ChevronRight size={14} />}
            </React.Fragment>
          ))}
        </div>
      </Panel>
    </>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Database size={24} />
      <p>{text}</p>
    </div>
  );
}
function SensorRow({
  icon: Icon,
  title,
  value,
  active,
}: {
  icon: IconType;
  title: string;
  value: string;
  active: boolean;
}) {
  return (
    <div className="sensor-row">
      <div className="sensor-icon">
        <Icon size={16} />
      </div>
      <span>{title}</span>
      <small>{value}</small>
      <i className={`status-dot ${active ? "online" : ""}`} />
    </div>
  );
}
function PageHeading({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
      </div>
      {action}
    </div>
  );
}
function CommandTable({ commands }: { commands: Command[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
             <th>Time</th>
             <th>Command</th>
             <th>Operator</th>
             <th>Status</th>
             <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {commands.map((c) => (
            <tr key={c.id}>
              <td>{time(c.timestamp)}</td>
              <td>
                <code>#{c.id}</code> {c.type}
              </td>
              <td>{c.username}</td>
              <td>
                <Badge
                  tone={
                    c.status === "completed"
                      ? "green"
                      : c.status === "failed"
                        ? "red"
                        : "amber"
                  }
                >
                  {
                    (
                      {
                        pending: "Queued",
                        dispatched: "Sent",
                        completed: "Completed",
                        failed: "Failed",
                      } as Record<string, string>
                    )[c.status]
                  }
                </Badge>
              </td>
              <td>{c.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!commands.length && (
        <Empty text="No commands for this source" />
      )}
    </div>
  );
}

function Monitoring({ data }: PageProps) {
  return (
    <>
      <PageHeading
        title="Sensors"
        text="Pembacaan sensor terbaru dan status subsistem CLARA."
      />
      <div className="sensor-grid">
        {[
          {
            title: "Color sensor",
            icon: Palette,
            id: "COLOR",
            desc: "Klasifikasi objek berdasarkan kanal warna",
            keys: ["red", "green", "blue"],
          },
          {
            title: "Box detection",
            icon: ScanLine,
            id: "IR",
            desc: "Status objek pada area pengambilan",
            keys: ["presence"],
          },
          {
            title: "Grip force",
            icon: Fingerprint,
            id: "GRIPPER",
            desc: "Gaya kontak pada bantalan capit",
            keys: ["grip_force"],
          },
          {
            title: "Servo power",
            icon: Zap,
            id: "INA226",
            desc: "Pemantauan jalur daya servo",
            keys: ["voltage", "current", "power", "energy"],
          },
        ].map((sensor) => (
          <Panel
            key={sensor.id}
            title={sensor.title}
            subtitle={sensor.desc}
            action={
              <div className="sensor-icon large">
                <sensor.icon size={22} />
              </div>
            }
          >
            {sensor.id === "COLOR" && (
              <div
                className="color-detected"
                style={{ borderColor: colors[data.state.category || ""] }}
              >
                <span
                  className="color-orb"
                  style={{
                    background: colors[data.state.category || ""] || "#344152",
                  }}
                />
                <div>
                  <small>Last detected</small>
                  <strong>
                    {data.state.category ? colorName(data.state.category) : "No reading"}
                  </strong>
                </div>
              </div>
            )}
            <div className="sensor-readings">
              {sensor.keys.filter(key => sensor.id !== 'COLOR' && (sensor.id !== 'INA226' || key === 'power')).map((key) => (
                <div key={key}>
                  <span>{data.metrics[key].label}</span>
                  <strong>
                    {key === "presence"
                      ? data.latest[key]
                        ? data.latest[key]?.value
                          ? "Detected"
                          : "Clear"
                        : "—"
                      : number(
                          data.latest[key]?.value,
                          key === "energy" ? 3 : 2,
                        )}
                    <small>
                      {key !== "presence" && data.metrics[key].unit}
                    </small>
                  </strong>
                  <Link
                    to={`/history?metric=${key}`}
                    aria-label={`View ${key} history`}
                  >
                    <ArrowRight size={16} />
                  </Link>
                </div>
              ))}
            </div>
            <Link className="text-link sensor-detail-link" to={`/monitoring/${sensor.id === 'INA226' ? 'power' : sensor.id === 'GRIPPER' ? 'gripper' : 'color'}`}>Readings & history<ArrowRight size={15}/></Link>
            {sensor.id === "GRIPPER" && (
              <details className="technical-note"><summary>About grip force</summary><p>Simulated force is a model value. Physical readings require calibration. Grip force is not box weight.</p></details>
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}
function Controls(props: PageProps) {
  const { data, user, send, busy } = props;
  const [angles, setAngles] = useState([90, 90, 90, 90, 90, 90]);
  const can = user.role === "admin";
  return (
    <>
      <PageHeading
        title="Kontrol Robot"
        text="Kelola mode operasi dan sudut perintah keenam servo."
        action={
          <Badge tone={data.online ? "green" : "red"}>
            {data.online ? "Terhubung" : "Offline"}
          </Badge>
        }
      />
      {!can && (
        <div className="alert">
          <ShieldCheck size={18} />
          Akun pengamat dapat melihat status. Pengendalian tersedia untuk admin.
        </div>
      )}
      <div className="control-top">
        <Panel
          title="Mode operasional"
          subtitle="Hentikan proses sebelum mengganti mode"
        >
          <div className="mode-options">
            {(["auto", "manual"] as const).map((mode) => (
              <button
                className={`mode-card ${data.state.mode === mode ? "selected" : ""}`}
                disabled={!can || busy || data.state.running || !data.online}
                onClick={() => send("mode", { mode })}
                key={mode}
              >
                {mode === "auto" ? (
                  <Bot size={24} />
                ) : (
                  <SlidersHorizontal size={24} />
                )}
                <strong>{mode === "auto" ? "Otomatis" : "Manual"}</strong>
                <small>
                  {mode === "auto"
                    ? "Pemilahan berbasis sensor"
                    : "Kontrol tiap kanal servo"}
                </small>
                {data.state.mode === mode && <CheckCircle2 size={18} />}
              </button>
            ))}
          </div>
        </Panel>
        <Panel
          title="Operasi sistem"
          subtitle={`Status saat ini: ${data.state.phase}`}
        >
          <div className="operation-buttons">
            <button
              className="button primary"
              disabled={
                !can ||
                busy ||
                !data.online ||
                data.state.running ||
                data.state.mode !== "auto"
              }
              onClick={() => send("start")}
            >
              <Play size={17} />
              Mulai otomatisasi
            </button>
            <button
              className="button danger"
              disabled={!can || busy || !data.online}
              onClick={() => send("stop")}
            >
              <Square size={17} />
              Hentikan proses
            </button>
          </div>
          <p className="inline-note">
            Stop adalah perintah perangkat lunak, bukan pemutus daya fisik. Pada
            ESP32, status selesai menunggu ACK dari firmware.
          </p>
        </Panel>
      </div>
      <Panel
        title="Kontrol servo individual"
        subtitle="PCA9685 · kanal 0, 2, 4, 6, 8, 10 · aktif pada mode manual"
        action={<Badge tone="neutral">Sudut perintah</Badge>}
      >
        <div className="servo-grid">
          {servoNames.map((name, i) => (
            <div className="servo-card" key={name}>
              <div>
                <span className="servo-id">0{i + 1}</span>
                <strong>{name}</strong>
                <code>CH {i * 2}</code>
              </div>
              <div className="servo-angle">
                <strong>
                  {angles[i]}
                  <small>°</small>
                </strong>
                <span>Terakhir: {data.state.angles[i] ?? "—"}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="180"
                aria-label={`Sudut ${name}`}
                value={angles[i]}
                disabled={
                  !can || data.state.mode !== "manual" || data.state.running
                }
                onChange={(e) =>
                  setAngles((a) =>
                    a.map((v, j) => (j === i ? Number(e.target.value) : v)),
                  )
                }
              />
              <div className="range-labels">
                <span>0°</span>
                <span>90°</span>
                <span>180°</span>
              </div>
              <button
                className="button full"
                disabled={
                  !can ||
                  busy ||
                  !data.online ||
                  data.state.running ||
                  data.state.mode !== "manual"
                }
                onClick={() =>
                  send("servo", { channel: i * 2, angle: angles[i] })
                }
              >
                Kirim sudut
                <ArrowRight size={14} />
              </button>
            </div>
          ))}
        </div>
        <p className="inline-note">
          Rentang UI 0–180° adalah rentang perintah. Firmware wajib menerapkan
          batas mekanis hasil kalibrasi setiap sendi.
        </p>
      </Panel>
      <Panel
        title="Riwayat perintah"
        subtitle="Status penerimaan dan hasil eksekusi perintah"
      >
        <CommandTable commands={data.commands} />
      </Panel>
    </>
  );
}
function Diagnostics({ data, user, send, busy }: PageProps) {
  const [channel, setChannel] = useState(0);
  return (
    <>
      <PageHeading
        title="Servo diagnostics"
        text="Pengujian kanal individual dan pencatatan indikasi gangguan."
      />
      <div className="alert">
        <CircleHelp size={20} />
        <span>
          INA226 reads the shared supply. A channel test does not verify the actual joint position or servo health.
        </span>
      </div>
      <div className="control-top">
        <Panel
          title="Channel test"
          subtitle="Pilih mode manual di halaman Kontrol Robot terlebih dahulu"
        >
          <label className="field">
            Servo channel
            <select
              value={channel}
              onChange={(e) => setChannel(Number(e.target.value))}
            >
              {servoNames.map((s, i) => (
                <option key={s} value={i * 2}>
                  CH {i * 2} — {s}
                </option>
              ))}
            </select>
          </label>
          <div className="diagnostic-readout">
            <Cpu size={40} />
            <div>
              <strong>{servoNames[channel / 2]}</strong>
              <p>
                Last commanded angle: {data.state.angles[channel / 2] ?? "—"}
                °
              </p>
            </div>
          </div>
          <button
            className="button primary"
            disabled={
              user.role !== "admin" ||
              busy ||
              !data.online ||
              data.state.mode !== "manual" ||
              data.state.running
            }
            onClick={() => send("diagnostic", { channel })}
          >
            <Activity size={16} />
            Run {data.source === "simulator" ? "simulated" : "device"} test
          </button>
          <p className="inline-note">
            Use Manual mode first. Device tests follow the procedure defined in firmware; simulated tests only confirm command execution.
          </p>
        </Panel>
        <Panel
          title="Supply readings"
          subtitle="Nilai terbaru pada suplai bersama"
        >
          <div className="diagnostic-metrics">
            {["current", "voltage", "power"].map((key) => (
              <div key={key}>
                <span>{data.metrics[key].label}</span>
                <strong>
                  {number(data.latest[key]?.value, 2)}{" "}
                  <small>{data.metrics[key].unit}</small>
                </strong>
              </div>
            ))}
          </div>
          <Chart points={data.power} height={150} />
        </Panel>
      </div>
      <Panel
        title="Test history"
        subtitle="Hasil perintah diagnostik pada sumber aktif"
      >
        <CommandTable
          commands={data.commands.filter((c) => c.type === "diagnostic")}
        />
      </Panel>
    </>
  );
}
function Filters({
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
  metrics?: Dashboard["metrics"];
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
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as Source)}
        >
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
              className={days === d ? "active" : ""}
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
function HistoryPage({
  data,
  initialMetric,
  embedded = false,
}: PageProps & { initialMetric?: string; embedded?: boolean }) {
  const location = useLocation();
  const initial =
    new URLSearchParams(location.search).get("metric") ||
    initialMetric ||
    "power";
  const [metric, setMetric] = useState(
    data.metrics[initial] ? initial : "power",
  );
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setHistory(null);
    setError("");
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
  return (
    <>
      {embedded ? <div className="panel-head"><h2>History</h2><a className="button" href={`/api/export?metric=${metric}&days=${days}&source=${source}`}><ArrowDownToLine size={16}/>Export CSV</a></div> : <PageHeading
        title="History"
        text="Statistik dihitung dari pengukuran yang tersimpan dalam database."
        action={
          <a
            className="button"
            href={`/api/export?metric=${metric}&days=${days}&source=${source}`}
          >
            <ArrowDownToLine size={16} />
            Export CSV
          </a>
        }
      />}
      <Filters
        {...{ days, setDays, source, setSource, metric, setMetric }}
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
              detail="Seluruh data dalam periode"
            />
            <MetricCard
              label="Minimum"
              value={number(history.stats.minimum, 2)}
              unit={history.metricInfo.unit}
              icon={Gauge}
              detail="Nilai pengukuran terendah"
              accent="blue"
            />
            <MetricCard
              label="Maximum"
              value={number(history.stats.maximum, 2)}
              unit={history.metricInfo.unit}
              icon={Zap}
              detail="Nilai pengukuran tertinggi"
              accent="amber"
            />
            <MetricCard
              label="Samples"
              value={number(history.stats.count, 0)}
              icon={Database}
              detail={sourceName(source)}
              accent="purple"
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
            <div className="panel-foot split">
              <span>
                Interval averages
              </span>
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
function DataPage({ user, data, notify }: PageProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [metric, setMetric] = useState("power");
  async function validate() {
    if (!file) return;
    setBusy(true);
    setPreview(null);
    try {
      const body = new FormData();
      body.append("file", file);
      setPreview(
        await api<Preview>("/import/preview", { method: "POST", body }),
      );
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    setBusy(true);
    try {
      const result = await post<{ inserted: number; skipped: number }>(
        "/import/commit",
        { token: preview?.token },
      );
      notify(
        `${result.inserted} rows imported; ${result.skipped} duplicates skipped.`,
      );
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
        text="Import historis terverifikasi dan export pengukuran berdasarkan periode."
      />
      <Panel
        title="Export measurements"
        subtitle="File CSV berisi identitas perangkat, parameter, nilai, satuan, timestamp, dan sumber"
      >
        <Filters
          {...{ days, setDays, source, setSource, metric, setMetric }}
          metrics={data.metrics}
        />
        <a
          className="button primary"
          href={`/api/export?metric=${metric}&days=${days}&source=${source}`}
        >
          <ArrowDownToLine size={16} />
          Download CSV
        </a>
      </Panel>
      <Panel
        title="Import spreadsheet"
        subtitle="Data impor disimpan terpisah dari pengukuran langsung dan simulasi"
        action={
          <a className="button" href="/api/import/template">
            <ArrowDownToLine size={15} />
            Download template
          </a>
        }
      >
        <div className="import-layout">
          <div>
            <label className="upload-zone">
              <Upload size={30} />
              <strong>{file?.name || "Choose an Excel file"}</strong>
              <span>.xlsx · up to 2 MB / 5,000 rows</span>
              <input
                key={file?.name || "empty"}
                type="file"
                accept=".xlsx"
                disabled={user.role !== "admin" || busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                }}
              />
            </label>
            <button
              className="button primary full"
              disabled={!file || busy || user.role !== "admin"}
              onClick={validate}
            >
              {busy ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <ShieldCheck size={16} />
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
              "device_id — device identifier",
              "sensor_id — registered parameter",
              "value — numeric reading",
              "unit — parameter unit",
              "timestamp — ISO 8601 with timezone",
            ].map((s, i) => (
              <div key={s}>
                <span>{i + 1}</span>
                {s}
              </div>
            ))}
            <p>
              Duplicate device, parameter, and timestamp combinations are skipped. Existing data is preserved.
            </p>
          </div>
        </div>
        {user.role !== "admin" && (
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
              <Badge tone={preview.invalid ? "red" : "neutral"}>
                {preview.invalid} invalid
              </Badge>
            </div>
            {preview.errors.length > 0 && (
              <div className="alert error">
                <div>
                  {preview.errors.map((e) => (
                    <p key={e.row}>
                      Row {e.row}: {e.errors.join("; ")}
                    </p>
                  ))}
                  <small>
                    Showing up to 30 errors. Correct the file and upload it again.
                  </small>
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
            <button
              className="button primary"
              disabled={busy || preview.invalid > 0 || !preview.valid}
              onClick={commit}
            >
              <Database size={16} />
              Import {preview.valid} rows
            </button>
          </div>
        )}
      </Panel>
    </>
  );
}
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
function Reports({ data }: PageProps) {
  const [days, setDays] = useState(1);
  const [source, setSource] = useState<Source>(data.source);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setReport(null);
    setError("");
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
          text="Ringkasan data, grafik, dan statistik untuk dokumentasi proyek."
          action={
            <button
              className="button primary"
              disabled={!report}
              onClick={() => window.print()}
            >
              <ArrowDownToLine size={16} />
              Print / save PDF
            </button>
          }
        />
        <Filters {...{ days, setDays, source, setSource }} />
      </div>
      {error && <div className="alert error">{error}</div>}
      {report ? (
        <article className="report-document">
          <div className="report-header">
            <div>
              <h2>CLARA · Operational report</h2>
            </div>
            <Badge tone={source === "device" ? "green" : "amber"}>
              {sourceName(source)}
            </Badge>
          </div>
          <div className="report-meta">
            <span>
              Period
              <strong>
                {time(report.since, true)} — {time(report.until, true)}
              </strong>
            </span>
            <span>
              Generated<strong>{time(report.generated, true)}</strong>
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
            points={
              report.metrics.find((m) => m.metric === "power")?.points || []
            }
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
                      <td>
                        {cycleResult(c)}
                      </td>
                      <td>{c.count}</td>
                      <td>{number(c.duration)} sec</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">
              No cycles recorded for this source and period.
            </p>
          )}
          <div className="report-notes">
            <strong>Data source</strong>
            <p>
              {source === "simulator"
                ? "This report contains simulated data, not physical test results."
                : source === "import"
                  ? "This report contains historical data imported from spreadsheets."
                  : "This report contains measurements submitted by the device API."}
            </p>
            <p>
              Last measurement:{" "}
              {time(
                report.metrics.reduce<string | null>(
                  (latest, m) =>
                    m.stats.last && (!latest || m.stats.last > latest)
                      ? m.stats.last
                      : latest,
                  null,
                ),
                true,
              )}
              . Completed cycles indicate a finished control sequence, not verified placement.
            </p>
          </div>
          <footer>
            CLARA · IoT Project · 2026/2027{" "}
            <span>
              {sourceName(source)} / {days} days
            </span>
          </footer>
        </article>
      ) : (
        !error && <Loading />
      )}
    </>
  );
}
function Settings({ data, user, notify, refresh }: PageProps) {
  const [busy, setBusy] = useState(false);
  async function change(value: string) {
    setBusy(true);
    try {
      await post("/source", { source: value });
      await refresh();
      notify(`Active source: ${sourceName(value)}`);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="System settings"
        text="Sumber data dan koneksi perangkat."
      />
      <div className="control-top">
        <Panel
          title="Data source"
          subtitle="Data simulasi, perangkat, dan impor tidak dicampurkan"
        >
          <div className="source-options">
            {["simulator", "device"].map((s) => (
              <button
                key={s}
                className={`mode-card ${data.source === s ? "selected" : ""}`}
                onClick={() => change(s)}
                disabled={busy || user.role !== "admin" || data.state.running}
              >
                {s === "simulator" ? <Bot size={24} /> : <Wifi size={24} />}
                <strong>{sourceName(s)}</strong>
                {data.source === s && <CheckCircle2 size={18} />}
              </button>
            ))}
          </div>
          <p className="inline-note">
            Stop the robot before switching sources. Device telemetry expires after 15 seconds.
          </p>
        </Panel>
        <Panel title="System information">
          <div className="settings-list">
            <div>
              <span>User</span>
              <strong>{user.username}</strong>
            </div>
            <div>
              <span>Role</span>
              <Badge>
                {user.role === "admin" ? "Administrator" : "Viewer"}
              </Badge>
            </div>
            <div>
              <span>Backend / database</span>
              <strong>Express / SQLite</strong>
            </div>
            <div>
              <span>Firmware</span>
              <strong>HTTP API available</strong>
            </div>
            <div>
              <span>Physical sensors</span>
              <strong>Integration pending</strong>
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Device architecture"><Network data={data}/><details className="technical-note"><summary>Hardware integration</summary><p>ESP32 · 02 detects a box and reads its color at the fixed pickup station. ESP-NOW carries the result to ESP32 · 01, which drives PCA9685 and the six servos. The robot controller publishes telemetry to this website over HTTP. Sensor choice, poses, packet acknowledgement, and PS4 mappings are pending firmware integration.</p></details></Panel>
      <Panel
        title="Device API"
        subtitle="Kontrak API tersedia di docs/ESP32-API.md"
      >
        <div className="api-routes">
          {[
            [
              "POST",
              "/api/device/telemetry",
              "Publish sensor readings and device state",
            ],
            [
              "GET",
              "/api/device/commands",
              "Fetch commands; deduplicate by ID",
            ],
            [
              "POST",
              "/api/device/commands/:id/ack",
              "Acknowledge command execution",
            ],
            ["POST", "/api/device/cycles", "Record cycle results"],
          ].map(([method, url, desc]) => (
            <div key={url}>
              <code>{method}</code>
              <strong>{url}</strong>
              <span>{desc}</span>
            </div>
          ))}
        </div>
        <p className="inline-note">
          API contract: docs/ESP32-API.md. Device credentials: data/device-token.txt or DEVICE_TOKEN in .env.
        </p>
      </Panel>
    </>
  );
}
function Loading() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={24} />
      <span>Loading CLARA…</span>
    </div>
  );
}
function SensorWorkspace(props: PageProps) {
  const location = useLocation();
  const section = location.pathname.split("/")[2];
  const configuration =
    section === "color"
      ? {
          title: "Color & box detection",
          metric: "red",
          keys: ["red", "green", "blue", "presence"],
          icon: Palette,
        }
      : section === "gripper"
        ? {
            title: "Grip force",
            metric: "grip_force",
            keys: ["grip_force"],
            icon: Fingerprint,
          }
        : {
            title: "Power & energy",
            metric: "power",
            keys: ["voltage", "current", "power", "energy"],
            icon: Zap,
          };
  return (
    <>
      {!section ? (
        <Monitoring {...props} />
      ) : (
        <>
          <PageHeading
            title={configuration.title}
            text="Nilai terbaru dari sumber aktif, dengan historis dan statistik tersimpan."
          />
          <div className="stats-grid">
            {configuration.keys.map((key) => (
              <MetricCard
                key={key}
                label={props.data.metrics[key].label}
                value={number(
                  props.data.latest[key]?.value,
                  key === "presence" ? 0 : 2,
                )}
                unit={props.data.metrics[key].unit}
                icon={configuration.icon}
                detail={time(props.data.latest[key]?.timestamp)}
              />
            ))}
          </div>
          <div className="sensor-drilldown">
            <HistoryPage
              key={section}
              {...props}
              initialMetric={configuration.metric}
              embedded
            />
          </div>
        </>
      )}
    </>
  );
}
function Workspace({ user, logout }: { user: User; logout: () => void }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const location = useLocation();
  const refresh = useCallback(async () => {
    try {
      setData(await api<Dashboard>("/dashboard"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh();
      if (!stopped) timer = setTimeout(poll, 2000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  function notify(message: string, error = false) {
    setToast({ message, error });
  }
  async function send(type: string, payload: object = {}) {
    setBusy(true);
    try {
      const r = await post<{ id: number }>("/commands", { type, payload });
      notify(`Command #${r.id} queued. Waiting for acknowledgement.`);
      await refresh();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  const props = data ? { data: error ? { ...data, online: false } : data, user, send, busy, notify, refresh } : null;
  if (location.pathname === "/") return <Navigate to="/dashboard" replace />;
  return (
    <>
      {location.pathname === "/dashboard" ? (
        <Portal {...{ data, user, logout, error, refresh }} />
      ) : (
        <ModuleShell
          key={location.pathname.split("/")[1]}
          {...{ data, user, logout, error }}
        >
          {error && (
            <div className="alert error">
              <WifiOff size={18} />
              {error}. Displayed data may be out of date.
              <button className="text-link" onClick={refresh}>
                Retry
              </button>
            </div>
          )}
          {props ? (
            <Routes>
              <Route path="/operations" element={<Operations {...props} />} />
              <Route
                path="/monitoring"
                element={<SensorWorkspace {...props} />}
              />
              <Route
                path="/monitoring/:section"
                element={<SensorWorkspace {...props} />}
              />
              <Route path="/control" element={<RobotControls {...props} />} />
              <Route path="/diagnostics" element={<Diagnostics {...props} />} />
              <Route path="/history" element={<HistoryPage {...props} />} />
              <Route path="/data" element={<DataPage {...props} />} />
              <Route path="/reports" element={<Reports {...props} />} />
              <Route path="/settings" element={<Settings {...props} />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/cycles" element={<CyclesPage data={props.data} />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          ) : (
            <Loading />
          )}
        </ModuleShell>
      )}
      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} role="status">
          {toast.error ? <CircleHelp size={20} /> : <CheckCircle2 size={20} />}
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)} aria-label="Dismiss notification">
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api<User>("/me")
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const expired = () => setUser(null);
    const validate = () => {
      if (document.visibilityState === "visible")
        api<User>("/me")
          .then(setUser)
          .catch(() => {});
    };
    window.addEventListener("clara-session-expired", expired);
    window.addEventListener("focus", validate);
    return () => {
      window.removeEventListener("clara-session-expired", expired);
      window.removeEventListener("focus", validate);
    };
  }, []);
  async function logout() {
    try {
      await post("/logout");
      setUser(null);
    } catch {
      window.alert("Tidak dapat keluar. Periksa koneksi server dan coba lagi.");
    }
  }
  if (loading) return <Loading />;
  return <><ThemeToggle/>{user ? (
    <Workspace user={user} logout={logout} />
  ) : (
    <Login onLogin={setUser} />
  )}</>;
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
