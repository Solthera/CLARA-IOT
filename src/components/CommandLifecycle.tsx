// Command lifecycle indicator: queued -> sent -> done / failed / superseded
// Shows stage, transport (MQTT vs HTTP fallback), and 30s timeout countdown.
import { AlertTriangle, Check, Clock, Radio, Send, X } from 'lucide-react';
import type { Command } from '../lib/types';

export const ACK_TIMEOUT_MS = 30_000;

export type Stage = 'queued' | 'sent' | 'done' | 'failed' | 'superseded';

export function stageOf(command: Command): Stage {
  switch (command.status) {
    case 'completed':
      return 'done';
    case 'failed':
      return 'failed';
    case 'superseded':
      return 'superseded';
    case 'dispatched':
      return 'sent';
    default:
      return 'queued';
  }
}

const label: Record<Stage, string> = {
  queued: 'Queued',
  sent: 'Sent',
  done: 'Completed',
  failed: 'Failed',
  superseded: 'Superseded',
};

const tone: Record<Stage, string> = {
  queued: 'amber',
  sent: 'amber',
  done: '',
  failed: 'red',
  superseded: 'neutral',
};

function StageIcon({ stage }: { stage: Stage }) {
  const size = 12;
  switch (stage) {
    case 'done':
      return <Check size={size} aria-hidden="true" />;
    case 'failed':
      return <X size={size} aria-hidden="true" />;
    case 'superseded':
      return <AlertTriangle size={size} aria-hidden="true" />;
    case 'sent':
      return <Send size={size} aria-hidden="true" />;
    default:
      return <Clock size={size} aria-hidden="true" />;
  }
}

export function secondsLeft(command: Command, nowMs = Date.now()): number | null {
  const stage = stageOf(command);
  if (stage !== 'queued' && stage !== 'sent') return null;
  const age = nowMs - Date.parse(command.timestamp);
  if (!Number.isFinite(age)) return null;
  return Math.max(0, Math.ceil((ACK_TIMEOUT_MS - age) / 1000));
}

export function StageBadge({ command }: { command: Command }) {
  const stage = stageOf(command);
  return (
    <span className={`badge ${tone[stage]}`.trim()}>
      <StageIcon stage={stage} />
      {label[stage]}
    </span>
  );
}

export function explain(command: Command, nowMs = Date.now()): string {
  const stage = stageOf(command);
  if (stage === 'done') return command.message || 'Robot acknowledged the command.';
  if (stage === 'superseded') return 'Replaced by a Stop command. The robot never executed this.';
  if (stage === 'failed') return command.message || 'The robot did not confirm this command.';

  const left = secondsLeft(command, nowMs);
  const where =
    command.transport === 'http'
      ? 'Waiting for the robot to collect it over HTTP (broker offline).'
      : command.transport === 'mqtt'
        ? 'Sent over MQTT. Waiting for the robot to acknowledge.'
        : 'Queued. Not sent yet.';
  if (left === null) return where;
  return `${where} Timed out in ${left}s if unanswered.`;
}

export function CommandLifecycle({ command, nowMs }: { command: Command; nowMs: number }) {
  const stage = stageOf(command);
  const left = secondsLeft(command, nowMs);
  const urgent = left !== null && left <= 10;

  return (
    <div className={`command-lifecycle ${urgent ? 'urgent' : ''}`} role="status">
      <div className="lifecycle-head">
        <span className="status-label">
          <i aria-hidden="true" />
          {label[stage]} · <code>#{command.id}</code> {command.type}
        </span>
        {command.transport && (
          <span className="small-chip">
            {command.transport === 'mqtt' ? (
              <Radio size={11} aria-hidden="true" />
            ) : (
              <Clock size={11} aria-hidden="true" />
            )}
            {command.transport === 'mqtt' ? 'MQTT' : 'HTTP'}
          </span>
        )}
      </div>
      <div className="lifecycle-track" aria-hidden="true">
        <span className={stage === 'queued' || stage === 'sent' ? 'on' : 'done'}>Queued</span>
        <span className={stage === 'sent' ? 'on' : stage === 'done' ? 'done' : ''}>Sent</span>
        <span className={stage === 'done' ? 'done' : ''}>Confirmed</span>
      </div>
      <p className="lifecycle-note">{explain(command, nowMs)}</p>
    </div>
  );
}
