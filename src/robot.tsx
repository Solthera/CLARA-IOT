import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Box, Check, Cpu, Gamepad2, Hand, Play, Radio, RotateCcw, Save, SlidersHorizontal, Square, Unplug } from 'lucide-react';
import { number, post, time } from './api';
import type { Dashboard, SortingPlan, User } from './types';
import { colorName, phaseName } from './words';
import { Disclosure } from './disclosure';
import { CommandLifecycle, StageBadge, stageOf } from './command-lifecycle';
import { useNow } from './use-now';
import './robot.css';
import './command-lifecycle.css';

type Props = {
  data: Dashboard; user: User; busy: boolean;
  send: (type: string, payload?: object) => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
};
type Mode = Dashboard['state']['mode'];
const joints = ['Base', 'Shoulder', 'Elbow', 'Wrist rotation', 'Wrist tilt', 'Gripper'];
const modes: { id: Mode; name: string; icon: typeof Hand }[] = [
  { id: 'manual', name: 'Manual', icon: SlidersHorizontal },
  { id: 'gamepad', name: 'PS4 controller', icon: Gamepad2 },
  { id: 'auto', name: 'Autonomous', icon: Box },
];
export const modeName = (mode: Mode) => modes.find(m => m.id === mode)?.name || mode;
const pending = (data: Dashboard) => data.commands.some(c => ['pending', 'dispatched'].includes(c.status));

export function Network({ data }: { data: Dashboard }) {
  const sim = data.source === 'simulator';
  const status = (value: boolean | null) => sim ? 'Simulated' : !data.online ? 'Offline' : value === null ? 'Not reported' : value ? 'Connected' : 'Disconnected';
  return <div className="network-path" aria-label="Two ESP32 system architecture">
    <div><Radio size={22}/><span>Sensor station<strong>ESP32 · 02</strong></span><em>{status(data.links.sensorStation)}</em></div>
    <span className="network-link">ESP-NOW<ArrowRight size={18}/><em>{status(data.links.espNow)}</em></span>
    <div><Cpu size={22}/><span>Robot controller<strong>ESP32 · 01</strong></span><em>{sim ? 'Simulated' : data.online ? 'Connected' : 'Offline'}</em></div>
  </div>;
}

function SortingMap({ data }: { data: Dashboard }) {
  const current = data.state.running || data.state.phase === 'Awaiting removal' ? data.state.category : null;
  const destinations = [
    { color: 'Biru', name: 'Blue', target: data.sortingPlan.blue, css: 'blue' },
    { color: 'Merah', name: 'Red', target: data.sortingPlan.red, css: 'red' },
    { color: 'Kuning', name: 'Yellow', target: data.sortingPlan.yellow, css: 'yellow' },
  ];
  return <div className="sorting-map">
    <div className="map-destinations">{destinations.map(d => <div className={`map-bin ${d.css} ${current === d.color ? 'detected' : ''}`} key={d.color}><span className="bin-swatch"/><strong>{d.name}</strong><span>{d.target}</span></div>)}</div>
    <svg className="map-tracks" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true"><path d="M300 85V55Q300 30 275 30H100V0 M300 55V0 M300 55Q300 30 325 30H500V0"/></svg>
    <div className="map-pickup"><Box size={30}/><div><strong>Fixed pickup</strong><span>{current ? colorName(current) : 'Waiting for a box'}</span></div><span className="pickup-dot"/></div>
    <div className="map-unknown"><span className="bin-swatch unknown"/><strong>Unknown</strong><span>{data.sortingPlan.unknownPolicy === 'reject' ? 'Separate reject tray' : 'Hold for operator'}</span></div>
  </div>;
}

export function Operations({ data }: Props) {
  const summary = [
    ['Completed today', number(data.totals.total, 0), 'boxes'],
    ['Average cycle', number(data.totals.avgDuration), 'sec'],
    ['Interrupted', String(data.failures), 'cycles'],
  ];
  return <>
    <div className="page-heading"><h1>Overview</h1><Link className="button primary" to="/control">Open controls<ArrowUpRight size={16}/></Link></div>
    <section className="panel operation-focus">
      <div><span className="focus-label">Robot status</span><h2>{phaseName(data.state.phase)}</h2><span className="focus-mode">{modeName(data.state.mode)} mode</span></div>
      <div className="focus-detection"><span>Pickup point</span><strong>{!data.online || !data.latest.presence ? 'No live reading' : data.latest.presence.value ? 'Box detected' : 'Clear'}</strong></div>
    </section>
    {data.state.phase === 'Awaiting removal' && <div className="alert" role="status">Unknown box at pickup. Remove it before restarting from Robot controls.</div>}
    <div className="operation-metrics">{summary.map(([label,value,unit]) => <div key={label}><span>{label}</span><strong>{value}<small>{unit}</small></strong></div>)}</div>
    <nav className="overview-links" aria-label="Operation details">
      <Link to="/monitoring">Sensor readings<ArrowRight size={17}/></Link>
      <Link to="/cycles">Sorting results<ArrowRight size={17}/></Link>
    </nav>
    <Disclosure title="Device connections"><Network data={data}/><Link className="text-link" to="/settings">Connection settings<ArrowRight size={15}/></Link></Disclosure>
  </>;
}

export function RobotControls(props: Props) {
  const { data, user, busy, send } = props;
  const [params, setParams] = useSearchParams();
  const selected = params.get('mode');
  const tab = modes.some(m => m.id === selected) ? selected as Mode : data.state.mode;
  const nowMs = useNow();

  // Perintah yang belum final. Dipakai untuk menjelaskan keadaan DAN untuk
  // menahan perintah berikutnya — tapi TIDAK untuk menahan Stop.
  const inFlight = data.commands.find(c => ['queued', 'sent'].includes(stageOf(c)));
  const waiting = !!inFlight;
  const locked = busy || waiting || !data.online || user.role !== 'admin';

  // Stop hanya butuh: bukan viewer, tidak sedang mengirim, perangkat online.
  // Penjagaan antrean sengaja TIDAK dipakai di sini: kalau ESP2 tidak pernah
  // mengirim ACK, tombol Stop akan mati 30 detik justru saat robot bergerak.
  // Backend kini mengizinkan stop kapan pun dan menandai perintah yang
  // digantikannya sebagai 'superseded'.
  const stopLocked = busy || !data.online || user.role !== 'admin';

  const active = tab === data.state.mode;
  function tabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % modes.length : event.key === 'ArrowLeft' ? (index + modes.length - 1) % modes.length : event.key === 'Home' ? 0 : event.key === 'End' ? modes.length - 1 : null;
    if (next === null) return;
    event.preventDefault();setParams({mode:modes[next].id});
    document.getElementById(`tab-${modes[next].id}`)?.focus();
  }
  return <>
    <div className="page-heading"><h1>Robot controls</h1><button className="button danger" disabled={stopLocked} onClick={() => send('stop')}><Square size={15}/>Stop robot</button></div>
    <div className="control-tabs" role="tablist" aria-label="Control modes">{modes.map((m,index) => <button type="button" role="tab" tabIndex={tab === m.id ? 0 : -1} aria-selected={tab === m.id} aria-controls={`mode-${m.id}`} id={`tab-${m.id}`} key={m.id} onKeyDown={e => tabKey(e,index)} onClick={() => setParams({ mode: m.id })}><m.icon size={20}/>{m.name}{data.state.mode === m.id && <span className="active-mode-dot" aria-label="Active mode"/>}</button>)}</div>
    <div className="control-status"><span className="status-label"><i/>{phaseName(data.state.phase)}</span><span>Active mode: <strong>{modeName(data.state.mode)}</strong></span>{!active && <button className="button primary" disabled={locked || data.state.running || (tab === 'gamepad' && data.source === 'device' && !data.links.gamepadSupported)} onClick={() => send('mode', { mode: tab })}>Activate {modeName(tab)}<ArrowRight size={15}/></button>}</div>
    {inFlight && <CommandLifecycle command={inFlight} nowMs={nowMs}/>}
    {user.role !== 'admin' && <div className="alert">Viewer access. Robot controls are available to administrators.</div>}
    <div role="tabpanel" id={`mode-${tab}`} aria-labelledby={`tab-${tab}`}>
      {tab === 'manual' && <Manual {...props} disabled={locked || !active || data.state.running}/>}
      {tab === 'gamepad' && <Controller data={data}/>}
      {tab === 'auto' && <Autonomous {...props} disabled={locked || !active}/>}
    </div>
    <details className="command-history"><summary>Command history <span>{data.commands.length}</span></summary><div className="table-wrap"><table><thead><tr><th>Time</th><th>Command</th><th>Operator</th><th>Status</th><th>Detail</th></tr></thead><tbody>{data.commands.map(c => <tr key={c.id}><td>{time(c.timestamp)}</td><td>#{c.id} · {c.type}{c.transport && <span className="small-chip">{c.transport === 'mqtt' ? ' MQTT' : ' HTTP'}</span>}</td><td>{c.username}</td><td><StageBadge command={c}/></td><td>{c.message || '—'}</td></tr>)}</tbody></table>{!data.commands.length && <div className="empty">No commands yet.</div>}</div></details>
  </>;
}

function Manual({ data, send, disabled }: Props & { disabled: boolean }) {
  const [angles, setAngles] = useState(() => data.state.angles.map(a => a ?? 90));
  return <section className="panel manual-panel"><div className="panel-head"><h2>Joint control</h2><button className="button" onClick={() => setAngles(data.state.angles.map(a => a ?? 90))}><RotateCcw size={14}/>Reset inputs</button></div><div className="joint-grid">{joints.map((name,i) => <div className="joint-control" key={name}><div className="joint-title"><h3>{name}</h3><code>CH {i * 2}</code></div><div className="joint-value"><input aria-label={`${name} angle`} type="number" min={0} max={180} step={1} value={angles[i]} disabled={disabled} onChange={e => setAngles(a => a.map((v,j) => j === i ? Math.max(0,Math.min(180,Number(e.target.value))) : v))}/><span>°</span></div><input type="range" min={0} max={180} step={1} aria-label={`${name} slider`} value={angles[i]} disabled={disabled} onChange={e => setAngles(a => a.map((v,j) => j === i ? Number(e.target.value) : v))}/><div className="range-labels"><span>0°</span><span>90°</span><span>180°</span></div><div className="joint-send"><span>Last command <strong>{data.state.angles[i] == null ? '—' : `${data.state.angles[i]}°`}</strong></span><button className="button" disabled={disabled} onClick={() => send('servo',{channel:i*2,angle:angles[i]})} aria-label={`Send ${name} angle`}>Send<ArrowRight size={14}/></button></div></div>)}</div><details className="technical-note"><summary>Joint limits</summary><p>0–180° is the command range. The firmware must enforce the calibrated mechanical limits of each joint. Displayed angles are commands, not measured positions.</p></details></section>;
}

type Pad = { id: string; axes: number[]; buttons: number[]; mapping: string };
function Controller({ data }: { data: Dashboard }) {
  const [pad,setPad] = useState<Pad | null>(null);
  const [preview,setPreview] = useState(false);
  const [padError,setPadError] = useState('');
  const lastFrame = useRef(0);
  useEffect(() => {
    if (!preview) { setPad(null); return; }
    let frame = 0;
    function sample(t: number) {
      if (t - lastFrame.current > 50) {
        try {
          const gamepad = Array.from(navigator.getGamepads?.() || []).find(p => p?.connected);
          setPad(gamepad ? { id: gamepad.id, axes: [...gamepad.axes], buttons: gamepad.buttons.map(b => b.value), mapping: gamepad.mapping } : null);
          lastFrame.current = t;
        } catch { setPadError('Controller access is unavailable in this browser.'); return; }
      }
      frame = requestAnimationFrame(sample);
    }
    frame = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(frame);
  }, [preview]);
  const robotStatus = data.source === 'simulator' ? 'Not connected to hardware' : !data.online ? 'Robot offline' : data.links.ps4 === null ? 'Not reported' : data.links.ps4 ? 'Connected to robot' : 'Disconnected';
  const axes = pad?.axes || [0,0,0,0];
  return <>
    {data.source === 'device' && !data.links.gamepadSupported && <div className="alert">PS4 mode is unavailable until the robot firmware reports support.</div>}
    <section className="panel controller-panel">
      <div className="panel-head"><h2>PS4 controller</h2><span className="status-label">{robotStatus}</span></div>
      <svg className="controller-drawing" viewBox="0 0 640 380" role="img" aria-label="Controller input preview">
        <path className="pad-body" d="M156 75C110 65 88 92 72 151L40 286C28 344 79 363 112 319L167 254H473L528 319C561 363 612 344 600 286L568 151C552 92 530 65 484 75L437 92H203Z"/>
        <rect className="pad-touch" x="245" y="87" width="150" height="92" rx="15"/>
        <path className="pad-cross" d="M134 120H166V148H194V180H166V208H134V180H106V148H134Z"/>
        {[{x:490,y:123,label:'△',i:3},{x:532,y:164,label:'○',i:1},{x:490,y:205,label:'×',i:0},{x:448,y:164,label:'□',i:2}].map(b => <g key={b.i} className={(pad?.buttons[b.i] || 0) > .5 ? 'pressed' : ''}><circle className="pad-button" cx={b.x} cy={b.y} r="18"/><text x={b.x} y={b.y+6} textAnchor="middle">{b.label}</text></g>)}
        {[0,1].map(i => <g key={i}><circle className="stick-well" cx={235+i*170} cy="244" r="39"/><circle className="pad-stick" cx={235+i*170+(axes[i*2]||0)*18} cy={244+(axes[i*2+1]||0)*18} r="25"/></g>)}
        <path className="pad-light" d="M275 66H365"/>
      </svg>
      <div className="controller-preview"><div><strong>Browser input check</strong><span>{pad ? pad.id : preview ? 'Connect a controller, then press a button.' : 'Local preview only · does not move the robot.'}</span></div><button className="button" onClick={() => {setPadError('');setPreview(!preview);}}>{preview ? 'Close preview' : 'Test controller'}</button></div>
      {preview && <p className="controller-note">Preview only. The browser does not send robot commands.</p>}
      {padError && <div className="alert error">{padError}</div>}
      {preview && <div className="axis-readouts">{['Left X','Left Y','Right X','Right Y'].map((name,i) => <div key={name}><span>{name}</span><strong>{number(axes[i] || 0,2)}</strong></div>)}</div>}
    </section>
    <Disclosure title="Connection & mapping">
      <div className="controller-route"><Gamepad2 size={22}/><span>PS4</span><ArrowRight size={16}/><span>Bluetooth</span><ArrowRight size={16}/><Cpu size={22}/><span>ESP32 · 01</span></div>
      <div className="integration-state"><Unplug size={22}/><div><strong>Firmware mapping pending</strong><p>The existing PS4 firmware is needed to assign sticks and buttons to joints.</p></div></div>
      <p className="controller-note">Controller connection to the robot is reported by firmware, separately from this browser preview.</p>
    </Disclosure>
  </>;
}

function Autonomous({ data, user, busy, send, notify, refresh, disabled }: Props & { disabled: boolean }) {
  const [plan,setPlan] = useState<SortingPlan>(data.sortingPlan);
  const [saving,setSaving] = useState(false);
  const [box,setBox] = useState('Biru');
  const [injecting,setInjecting] = useState(false);
  const [saved,setSaved] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();setSaving(true);setSaved(false);
    try { await post('/sorting-plan',plan);await refresh();setSaved(true); }
    catch(e) { notify((e as Error).message,true); }
    finally {setSaving(false);}
  }
  async function queueBox() {
    setInjecting(true);
    try { await post('/simulation/box',{category:box});await refresh(); }
    catch(e) {notify((e as Error).message,true);}
    finally {setInjecting(false);}
  }
  return <>
    <section className="panel"><div className="panel-head"><h2>Sorting run</h2><button className="button primary" disabled={disabled || data.state.running} onClick={() => send('start')}><Play size={16}/>{data.state.phase === 'Awaiting removal' ? 'Box removed · restart' : 'Start sorting'}</button></div>{data.state.phase === 'Awaiting removal' && <div className="alert" role="status">Unknown box at the pickup point. Remove it before restarting.</div>}<SortingMap data={data}/></section>
    <Disclosure title="Destination plan">
      <form className="routing-form" onSubmit={save}>
        <p className="plan-note">Layout labels only, not calibrated servo positions. The unknown-color policy applies to simulation.</p>
        {(['blue','red','yellow'] as const).map(key => <label className="destination-field" key={key}><span className={`bin-swatch ${key}`}/><span>{key[0].toUpperCase()+key.slice(1)}</span><input aria-label={`${key} destination`} value={plan[key]} maxLength={40} required disabled={user.role !== 'admin' || saving || data.state.running} onChange={e => {setSaved(false);setPlan(p => ({...p,[key]:e.target.value}));}}/></label>)}
        <label className="unknown-policy">Unknown color<select value={plan.unknownPolicy} disabled={user.role !== 'admin' || saving || data.state.running} onChange={e => {setSaved(false);setPlan(p => ({...p,unknownPolicy:e.target.value as SortingPlan['unknownPolicy']}));}}><option value="hold">Hold at pickup · operator removes box</option><option value="reject">Move to a separate reject tray</option></select></label>
        <p className="plan-note">Green, black, and unreadable boxes use this policy instead of a color tray.</p>
        <div className="form-actions"><button className="button" disabled={user.role !== 'admin' || busy || saving || pending(data) || data.state.running}><Save size={15}/>{saving ? 'Saving…' : 'Save plan'}</button>{saved && <span className="save-status" role="status"><Check size={15}/>Saved</span>}</div>
      </form>
    </Disclosure>
    {data.source === 'simulator' && <Disclosure title="Test a simulated box"><div className="simulation-box"><div><select aria-label="Simulated box color" value={box} onChange={e => setBox(e.target.value)}>{['Biru','Merah','Kuning','Hijau','Hitam','Tidak dikenal'].map(c => <option key={c} value={c}>{colorName(c)}</option>)}</select><button type="button" className="button" disabled={user.role !== 'admin' || injecting} onClick={queueBox}>Queue box</button></div><span role="status">{data.nextBox ? `Next box: ${colorName(data.nextBox)}` : 'The selected color will be used on the next detection.'}</span></div></Disclosure>}
  </>;
}
