import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CheckCircle2, CircleHelp, WifiOff, X } from 'lucide-react';
import { api, post } from './lib/api';
import type { Dashboard, PageProps, User } from './lib/types';
import { AppShell } from './components/AppShell';
import { Loading } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { OperationsPage } from './pages/OperationsPage';
import { RobotControlsPage } from './pages/RobotControlsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { SensorsOverviewPage } from './pages/SensorsOverviewPage';
import { ColorMonitorPage } from './pages/ColorMonitorPage';
import { IrLanesPage } from './pages/IrLanesPage';
import { SensorDetailPage } from './pages/SensorDetailPage';
import { HistoryPage } from './pages/HistoryPage';
import { CyclesPage } from './pages/CyclesPage';
import { DataPage } from './pages/DataPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { RfidPage } from './pages/RfidPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AccountPage } from './pages/AccountPage';

function Workspace({ user, logout }: { user: User; logout: () => void }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const location = useLocation();

  const refresh = useCallback(async () => {
    try {
      setData(await api<Dashboard>('/dashboard'));
      setError('');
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

  function notify(message: string, isError = false) {
    setToast({ message, error: isError });
  }

  async function send(type: string, payload: object = {}) {
    setBusy(true);
    try {
      const r = await post<{ id: number }>('/commands', { type, payload });
      notify(`Command #${r.id} queued. Waiting for acknowledgement.`);
      await refresh();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  const effectiveData = data ? (error ? { ...data, online: false } : data) : null;
  const props: PageProps | null = effectiveData
    ? { data: effectiveData, user, send, busy, notify, refresh }
    : null;

  if (location.pathname === '/') return <Navigate to="/dashboard" replace />;

  return (
    <>
      <AppShell data={effectiveData} user={user} logout={logout} error={error}>
        {error && location.pathname !== '/dashboard' && (
          <div className="alert error" role="alert">
            <WifiOff size={16} aria-hidden="true" />
            <span>{error}. Displayed data may be out of date.</span>
            <button type="button" className="text-link" onClick={refresh} style={{ marginLeft: 'auto' }}>
              Retry
            </button>
          </div>
        )}

        <Routes>
          <Route
            path="/dashboard"
            element={<WorkspacePage data={effectiveData} error={error} refresh={refresh} />}
          />
          <Route path="/operations" element={props ? <OperationsPage {...props} /> : <Loading />} />
          <Route path="/control" element={props ? <RobotControlsPage {...props} /> : <Loading />} />
          <Route path="/diagnostics" element={props ? <DiagnosticsPage {...props} /> : <Loading />} />
          <Route
            path="/monitoring"
            element={props ? <SensorsOverviewPage data={props.data} /> : <Loading />}
          />
          <Route path="/monitoring/color" element={<ColorMonitorPage />} />
          <Route path="/monitoring/ir" element={props ? <IrLanesPage {...props} /> : <Loading />} />
          <Route
            path="/monitoring/gripper"
            element={props ? <SensorDetailPage {...props} section="gripper" /> : <Loading />}
          />
          <Route
            path="/monitoring/power"
            element={props ? <SensorDetailPage {...props} section="power" /> : <Loading />}
          />
          <Route path="/history" element={props ? <HistoryPage {...props} /> : <Loading />} />
          <Route path="/cycles" element={props ? <CyclesPage data={props.data} /> : <Loading />} />
          <Route path="/data" element={props ? <DataPage {...props} /> : <Loading />} />
          <Route path="/reports" element={props ? <ReportsPage {...props} /> : <Loading />} />
          <Route path="/settings" element={props ? <SettingsPage {...props} /> : <Loading />} />
          <Route path="/rfid" element={<RfidPage isAdmin={user.role === 'admin'} />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AppShell>

      {toast && (
        <div className={`toast ${toast.error ? 'error' : ''}`} role="status">
          {toast.error ? (
            <CircleHelp size={18} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} aria-hidden="true" />
          )}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<User>('/me')
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const expired = () => setUser(null);
    const validate = () => {
      if (document.visibilityState === 'visible') {
        api<User>('/me')
          .then(setUser)
          .catch(() => {});
      }
    };
    window.addEventListener('clara-session-expired', expired);
    window.addEventListener('focus', validate);
    return () => {
      window.removeEventListener('clara-session-expired', expired);
      window.removeEventListener('focus', validate);
    };
  }, []);

  async function logout() {
    try {
      await post('/logout');
      setUser(null);
    } catch {
      window.alert('Unable to sign out. Check your server connection and try again.');
    }
  }

  if (loading) return <Loading />;

  return user ? <Workspace user={user} logout={logout} /> : <LoginPage onLogin={setUser} />;
}
