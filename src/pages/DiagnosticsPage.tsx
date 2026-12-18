import { useState } from 'react';
import { Activity, CircleHelp, Cpu, Palette } from 'lucide-react';
import { number } from '../lib/api';
import type { PageProps } from '../lib/types';
import { Chart } from '../components/Chart';
import { CommandTable } from '../components/CommandTable';
import { PageHeading, Panel } from '../components/ui';

const servoNames = ['Gripper', 'Wrist rotation', 'Wrist tilt', 'Elbow', 'Shoulder', 'Base'];

export function DiagnosticsPage({ data, user, send, busy }: PageProps) {
  const [channel, setChannel] = useState(0);

  return (
    <>
      <PageHeading
        title="Servo diagnostics"
        text="Individual channel test commands and shared INA226 power supply readings."
      />

      <div className="alert">
        <CircleHelp size={18} aria-hidden="true" />
        <span>
          INA226 reads the shared supply. A channel test does not verify the actual joint position
          or servo health.
        </span>
      </div>

      <div className="control-top">
        <Panel title="Channel test" subtitle="Select Manual mode in Robot controls first.">
          <label className="field">
            Servo channel
            <select value={channel} onChange={(e) => setChannel(Number(e.target.value))}>
              {servoNames.map((s, i) => (
                <option key={s} value={i}>
                  CH {i} — {s}
                </option>
              ))}
            </select>
          </label>

          <div className="diagnostic-readout">
            <Cpu size={32} aria-hidden="true" />
            <div>
              <strong>{servoNames[channel]}</strong>
              <p>Last commanded angle: {data.state.angles[channel] ?? '—'}°</p>
            </div>
          </div>

          <button
            type="button"
            className="button primary"
            disabled={
              user.role !== 'admin' ||
              busy ||
              !data.online ||
              data.state.mode !== 'manual' ||
              data.state.running
            }
            onClick={() => send('diagnostic', { channel })}
          >
            <Activity size={15} aria-hidden="true" />
            Run {data.source === 'simulator' ? 'simulated' : 'device'} test
          </button>

          <p className="inline-note">
            Use Manual mode first. Device tests follow the procedure defined in firmware; simulated
            tests only confirm command execution.
          </p>

          <div className="form-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="button"
              disabled={user.role !== 'admin' || busy || !data.online || data.state.running}
              onClick={() => send('color')}
            >
              <Palette size={15} aria-hidden="true" />
              Read color
            </button>
            <button
              type="button"
              className="button"
              disabled={user.role !== 'admin' || busy || !data.online || data.state.running}
              onClick={() => send('calibrate')}
            >
              Calibrate white (5s)
            </button>
          </div>
        </Panel>

        <Panel title="Supply readings" subtitle="Latest values on the shared servo bus.">
          <div className="diagnostic-metrics">
            {['current', 'voltage', 'power'].map((key) => (
              <div key={key}>
                <span>{data.metrics[key].label}</span>
                <strong>
                  {number(data.latest[key]?.value, 2)} <small>{data.metrics[key].unit}</small>
                </strong>
              </div>
            ))}
          </div>
          <Chart points={data.power} height={160} />
        </Panel>
      </div>

      <Panel title="Test history" subtitle="Diagnostic command results for the active source.">
        <CommandTable commands={data.commands.filter((c) => c.type === 'diagnostic')} />
      </Panel>
    </>
  );
}
