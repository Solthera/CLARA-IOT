import { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { api, post, sourceName, time } from '../lib/api';
import { PageHeading } from '../components/ui';

type Notification = {
  id: number;
  timestamp: string;
  source: string;
  title: string;
  detail: string;
  is_read: number;
};

export function NotificationsPage() {
  const [rows, setRows] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState('');

  async function load() {
    try {
      const r = await api<{ rows: Notification[]; unread: number }>('/notifications');
      setRows(r.rows);
      setUnread(r.unread);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  async function read(id?: number) {
    try {
      await post('/notifications/read', id ? { id } : { all: true });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <PageHeading
        title="Notifications"
        text="Device disconnects, command timeouts, and operational warnings."
        action={
          <button type="button" className="button" disabled={!unread} onClick={() => read()}>
            Mark all as read
          </button>
        }
      />

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>System alerts</h2>
          </div>
          <span className={`badge ${unread ? 'amber' : 'neutral'}`}>{unread} unread</span>
        </div>

        {rows.length ? (
          rows.map((n) => (
            <article key={n.id} className={`notification-row ${n.is_read ? 'read' : ''}`}>
              <Bell size={16} aria-hidden="true" />
              <div>
                <strong>{n.title}</strong>
                <p>{n.detail}</p>
                <small>
                  {sourceName(n.source)} · {time(n.timestamp, true)}
                </small>
              </div>
              <button
                type="button"
                className="button"
                disabled={!!n.is_read}
                onClick={() => read(n.id)}
                aria-label={`Mark notification ${n.id} as read`}
              >
                {n.is_read ? <Check size={14} aria-hidden="true" /> : 'Mark as read'}
              </button>
            </article>
          ))
        ) : (
          <div className="empty">
            <Check size={24} aria-hidden="true" />
            <p>No alerts recorded.</p>
          </div>
        )}
      </section>
    </>
  );
}
