import { useEffect, useState } from 'react';
import { Bell, Check, Moon, Sun } from 'lucide-react';
import { api, post, number, sourceName, time } from './api';
import { colorName, cycleResult } from './words';
import type { Dashboard } from './types';
import './refinements.css';

export function ThemeToggle() {
  const [theme, setTheme] = useState(() => localStorage.getItem('clara-theme') === 'light' ? 'light' : 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('clara-theme', theme);
  }, [theme]);
  return <button className="theme-toggle" aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} title={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button>;
}

export function AccountPage() {
  const [name,setName] = useState('');
  const [username,setUsername] = useState('');
  const [current,setCurrent] = useState('');
  const [password,setPassword] = useState('');
  const [confirm,setConfirm] = useState('');
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => { api<{username:string;display_name:string}>('/account').then(a => {setName(a.display_name || a.username);setUsername(a.username);}).catch(e => setError(e.message)); }, []);
  async function save(e:React.FormEvent) {
    e.preventDefault();setError('');setMessage('');
    if(password !== confirm){setError('Passwords do not match.');return;}
    setBusy(true);
    try {
      const r = await post<{relogin?:boolean}>('/account',{display_name:name,current_password:current,new_password:password});
      if(r.relogin) window.dispatchEvent(new Event('clara-session-expired'));
      else {setMessage('Changes saved.');window.dispatchEvent(new Event('clara-account-updated'));}
    } catch(e) {setError((e as Error).message);} finally {setBusy(false);}
  }
  return <>
    <div className="page-heading"><h1>Account</h1></div>
    <form className="panel account-form" onSubmit={save}>
      <label>Username<input value={username} disabled/></label>
      <label>Display name<input value={name} maxLength={60} required onChange={e=>setName(e.target.value)}/></label>
      <details className="password-section"><summary>Change password</summary>
        <p>Changing your password signs you out of all sessions.</p>
        <label>Current password<input type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)}/></label>
        <label>New password<input type="password" autoComplete="new-password" minLength={10} value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
      </details>
      {error&&<div className="alert error" role="alert">{error}</div>}
      {message&&<div className="alert" role="status">{message}</div>}
      <button className="button primary" disabled={busy||!username}>{busy?'Saving…':'Save changes'}</button>
    </form>
  </>;
}

type Notification = {id:number;timestamp:string;source:string;title:string;detail:string;is_read:number};
export function NotificationsPage() {
  const [rows,setRows]=useState<Notification[]>([]);
  const [unread,setUnread]=useState(0);
  const [error,setError]=useState('');
  async function load(){try{const r=await api<{rows:Notification[];unread:number}>('/notifications');setRows(r.rows);setUnread(r.unread);setError('');}catch(e){setError((e as Error).message);}}
  useEffect(()=>{void load();const t=setInterval(load,5000);return()=>clearInterval(t);},[]);
  async function read(id?:number){try{await post('/notifications/read',id?{id}:{all:true});await load();}catch(e){setError((e as Error).message);}}
  return <>
    <div className="page-heading"><h1>Notifications</h1><button className="button" disabled={!unread} onClick={()=>read()}>Mark all as read</button></div>
    {error&&<div className="alert error" role="alert">{error}</div>}
    <section className="panel"><div className="panel-head"><h2>System alerts</h2><span className="badge">{unread} unread</span></div>
      {rows.length?rows.map(n=><article key={n.id} className={`notification-row ${n.is_read?'read':''}`}><Bell size={18}/><div><strong>{n.title}</strong><p>{n.detail}</p><small>{sourceName(n.source)} · {time(n.timestamp,true)}</small></div><button className="button" disabled={!!n.is_read} onClick={()=>read(n.id)} aria-label={`Mark notification ${n.id} as read`}>{n.is_read?<Check size={15}/>:'Mark as read'}</button></article>):<div className="empty"><Check size={25}/><p>No alerts recorded.</p></div>}
    </section>
  </>;
}

type CycleResult={rows:{id:number;timestamp:string;category:string;duration:number;status:string;disposition:string}[];stats:{total:number;completed:number;failed:number;average:number|null};page:number;pages:number};
export function CyclesPage({data}:{data:Dashboard}) {
  const [days,setDays]=useState(1);
  const [source,setSource]=useState(data.source as string);
  const [status,setStatus]=useState('all');
  const [category,setCategory]=useState('all');
  const [page,setPage]=useState(1);
  const [result,setResult]=useState<CycleResult|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;setResult(null);
    api<CycleResult>(`/cycles?days=${days}&source=${source}&status=${status}&category=${encodeURIComponent(category)}&page=${page}`).then(r=>{if(active){setResult(r);setError('');}}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[days,source,status,category,page]);
  return <>
    <div className="page-heading"><h1>Sorting results</h1></div>
    <div className="filters">
      <label>Period<select value={days} onChange={e=>{setDays(Number(e.target.value));setPage(1);}}>{[1,3,7,14,30].map(d=><option key={d} value={d}>{d} {d===1?'day':'days'}</option>)}</select></label>
      <label>Source<select value={source} onChange={e=>{setSource(e.target.value);setPage(1);}}><option value="simulator">Simulation</option><option value="device">ESP32 hardware</option></select></label>
      <label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">All statuses</option><option value="completed">Completed</option><option value="failed">Interrupted</option></select></label>
      <label>Color<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}>{['all','Biru','Merah','Kuning','Hijau','Hitam','Tidak dikenal'].map(c=><option key={c} value={c}>{c==='all'?'All colors':colorName(c)}</option>)}</select></label>
    </div>
    {error&&<div className="alert error" role="alert">{error}</div>}
    {result?<>
      <div className="operation-metrics">{[['Total cycles',result.stats.total],['Completed',result.stats.completed||0],['Interrupted',result.stats.failed||0],['Average duration',`${number(result.stats.average)} s`]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <div className="panel"><div className="table-wrap"><table><thead><tr><th>Cycle</th><th>Time</th><th>Color</th><th>Duration</th><th>Result</th></tr></thead><tbody>{result.rows.map(r=><tr key={r.id}><td>#{r.id}</td><td>{time(r.timestamp,true)}</td><td>{colorName(r.category)}</td><td>{number(r.duration)} s</td><td>{cycleResult(r)}</td></tr>)}</tbody></table>{!result.rows.length&&<div className="empty">No cycles match these filters.</div>}</div><div className="pagination"><button className="button" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>{page} / {result.pages}</span><button className="button" disabled={page>=result.pages} onClick={()=>setPage(page+1)}>Next</button></div></div>
    </>:!error&&<div className="loading">Loading sorting results…</div>}
  </>;
}
