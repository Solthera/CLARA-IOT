import { ArrowRight, Cpu, Radio } from 'lucide-react';
import type { Dashboard } from '../lib/types';

export function NetworkDiagram({ data }: { data: Dashboard }) {
  const sim = data.source === 'simulator';
  const status = (value: boolean | null) =>
    sim
      ? 'Simulated'
      : !data.online
        ? 'Offline'
        : value === null
          ? 'Not reported'
          : value
            ? 'Connected'
            : 'Disconnected';

  return (
    <div className="network-path" aria-label="Two ESP32 system architecture">
      <div>
        <Radio size={20} aria-hidden="true" />
        <span>
          Sensor station
          <strong>ESP1 · Station</strong>
        </span>
        <em>{status(data.links.sensorStation)}</em>
      </div>
      <span className="network-link">
        ESP-NOW
        <ArrowRight size={16} aria-hidden="true" />
        <em>{status(data.links.espNow)}</em>
      </span>
      <div>
        <Cpu size={20} aria-hidden="true" />
        <span>
          Robot controller
          <strong>ESP2 · Gateway</strong>
        </span>
        <em>{sim ? 'Simulated' : data.online ? 'Connected' : 'Offline'}</em>
      </div>
    </div>
  );
}
