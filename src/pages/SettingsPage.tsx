import { useState } from 'react';
import { Bot, CheckCircle2, Wifi } from 'lucide-react';
import { post, sourceName } from '../lib/api';
import type { PageProps } from '../lib/types';
import { NetworkDiagram } from '../components/NetworkDiagram';
import { Badge, PageHeading, Panel } from '../components/ui';

export function SettingsPage({ data, user, notify, refresh }: PageProps) {
  const [busy, setBusy] = useState(false);

  async function change(value: string) {
    setBusy(true);
    try {
      await post('/source', { source: value });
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
        text="Active telemetry source, device topology, and integration endpoints."
      />

      <div className="control-top">
        <Panel
          title="Data source"
          subtitle="Simulation, physical hardware, and imported records are kept strictly separate."
        >
          <div className="source-options">
            {['simulator', 'device'].map((s) => (
              <button
                type="button"
                key={s}
                className={`mode-card ${data.source === s ? 'selected' : ''}`}
                onClick={() => change(s)}
                disabled={busy || user.role !== 'admin' || data.state.running}
              >
                {s === 'simulator' ? (
                  <Bot size={20} aria-hidden="true" />
                ) : (
                  <Wifi size={20} aria-hidden="true" />
                )}
                <strong>{sourceName(s)}</strong>
                {data.source === s && <CheckCircle2 size={16} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="inline-note">
            Stop the robot before switching sources. Device telemetry expires after 15 seconds.
          </p>
        </Panel>

        <Panel title="System information" subtitle="Active session and backend runtime details.">
          <div className="settings-list">
            <div>
              <span>User</span>
              <strong>{user.username}</strong>
            </div>
            <div>
              <span>Role</span>
              <Badge>{user.role === 'admin' ? 'Administrator' : 'Viewer'}</Badge>
            </div>
            <div>
              <span>Backend / database</span>
              <strong>Express / PostgreSQL</strong>
            </div>
            <div>
              <span>Device transport</span>
              <strong>MQTT-over-WSS &amp; HTTP</strong>
            </div>
            <div>
              <span>Physical sensors</span>
              <strong>ESP1 station + ESP2 robot</strong>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Device architecture" subtitle="Two-node ESP32 topology over ESP-NOW and MQTT.">
        <NetworkDiagram data={data} />
        <details className="technical-note">
          <summary>Hardware integration</summary>
          <p>
            ESP1 monitors output IR lanes and RFID taps, while ESP2 drives the PCA9685 six-servo
            arm, INA226 power monitor, and color sensor. Telemetry and commands flow via
            MQTT-over-WSS through Cloudflare Tunnel to the home server backend and PostgreSQL.
          </p>
        </details>
      </Panel>

      <Panel title="Device API" subtitle="Legacy HTTP contract documented in docs/ESP32-API.md.">
        <div className="api-routes">
          {[
            ['POST', '/api/device/telemetry', 'Publish sensor readings and device state'],
            ['GET', '/api/device/commands', 'Fetch commands; deduplicate by ID'],
            ['POST', '/api/device/commands/:id/ack', 'Acknowledge command execution'],
            ['POST', '/api/device/cycles', 'Record cycle results'],
          ].map(([method, url, desc]) => (
            <div key={url}>
              <code>{method}</code>
              <strong>{url}</strong>
              <span>{desc}</span>
            </div>
          ))}
        </div>
        <p className="inline-note">
          API contract: docs/ESP32-API.md. Device credentials: data/device-token.txt or
          DEVICE_TOKEN in .env.
        </p>
      </Panel>
    </>
  );
}
