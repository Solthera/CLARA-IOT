import { time } from '../lib/api';
import type { Command } from '../lib/types';
import { StageBadge } from './CommandLifecycle';
import { Empty } from './ui';

export function CommandTable({ commands }: { commands: Command[] }) {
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
                {c.transport && (
                  <span className="small-chip" style={{ marginLeft: 6 }}>
                    {c.transport === 'mqtt' ? 'MQTT' : 'HTTP'}
                  </span>
                )}
              </td>
              <td>{c.username}</td>
              <td>
                <StageBadge command={c} />
              </td>
              <td>{c.message || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!commands.length && <Empty text="No commands for this source" />}
    </div>
  );
}
