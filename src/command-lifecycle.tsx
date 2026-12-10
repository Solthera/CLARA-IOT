// ── Indikator lifecycle perintah ────────────────────────────────────────────
// Fase C: "Indikator pending→dispatched→failed per perintah".
//
// Sebelum ini halaman Control hanya menampilkan teks status mentah dari DB
// ("pending", "dispatched"), tanpa menjelaskan apa artinya atau berapa lama
// lagi sebelum menyerah. Padahal inilah satu-satunya tempat pengguna tahu
// apakah perintah benar-benar sampai ke robot atau tidak.
//
// Tiga hal yang ditampilkan dan alasannya:
//   1. Tahap        — queued → sent → done/failed. Warna, bukan hanya kata.
//   2. Transport    — mqtt atau http. Kalau http, artinya broker mati:
//                     perintah menunggu perangkat mengambilnya sendiri.
//   3. Sisa waktu   — backend menandai gagal setelah 30 detik tanpa ACK
//                     (lihat tick() di server/index.mjs). Hitung mundur ini
//                     membuat "menunggu" bisa dibedakan dari "macet".
import { AlertTriangle, Check, Clock, Radio, Send, X } from 'lucide-react';
import type { Command } from './types';

/** Backend menandai gagal setelah 30 detik tanpa ACK. */
export const ACK_TIMEOUT_MS = 30_000;

export type Stage = 'queued' | 'sent' | 'done' | 'failed' | 'superseded';

export function stageOf(command: Command): Stage {
  switch (command.status) {
    case 'completed': return 'done';
    case 'failed': return 'failed';
    // 'superseded' = digantikan perintah Stop. Bukan gagal, bukan selesai:
    // perangkat tidak pernah mengeksekusinya. Menampilkannya sebagai "failed"
    // akan membuat riwayat tampak penuh kegagalan padahal operator menekan Stop.
    case 'superseded': return 'superseded';
    case 'dispatched': return 'sent';
    default: return 'queued';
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

const Icon = ({ stage }: { stage: Stage }) => {
  const size = 13;
  switch (stage) {
    case 'done': return <Check size={size}/>;
    case 'failed': return <X size={size}/>;
    case 'superseded': return <AlertTriangle size={size}/>;
    case 'sent': return <Send size={size}/>;
    default: return <Clock size={size}/>;
  }
};

/** Sisa detik sebelum backend menyerah. null kalau perintah sudah final. */
export function secondsLeft(command: Command, nowMs = Date.now()): number | null {
  const stage = stageOf(command);
  if (stage !== 'queued' && stage !== 'sent') return null;
  const age = nowMs - Date.parse(command.timestamp);
  if (!Number.isFinite(age)) return null;
  return Math.max(0, Math.ceil((ACK_TIMEOUT_MS - age) / 1000));
}

/** Satu baris ringkas: ikon + label tahap. Untuk dipakai di tabel. */
export function StageBadge({ command }: { command: Command }) {
  const stage = stageOf(command);
  return <span className={`badge ${tone[stage]}`.trim()}><Icon stage={stage}/>{label[stage]}</span>;
}

/** Penjelasan satu kalimat: kenapa perintah ini belum selesai. */
export function explain(command: Command, nowMs = Date.now()): string {
  const stage = stageOf(command);
  if (stage === 'done') return command.message || 'Robot acknowledged the command.';
  if (stage === 'superseded') return 'Replaced by a Stop command. The robot never executed this.';
  if (stage === 'failed') return command.message || 'The robot did not confirm this command.';

  // Masih berjalan: sebut transport dan sisa waktu.
  const left = secondsLeft(command, nowMs);
  const where = command.transport === 'http'
    ? 'Waiting for the robot to collect it over HTTP (broker offline).'
    : command.transport === 'mqtt'
      ? 'Sent over MQTT. Waiting for the robot to acknowledge.'
      : 'Queued. Not sent yet.';
  if (left === null) return where;
  return `${where} Timed out in ${left}s if unanswered.`;
}

/**
 * Panel lifecycle untuk perintah yang sedang berjalan.
 * Hanya dirender kalau ada perintah belum final — supaya tidak mengambil
 * ruang saat semuanya tenang.
 */
export function CommandLifecycle({ command, nowMs }: { command: Command; nowMs: number }) {
  const stage = stageOf(command);
  const left = secondsLeft(command, nowMs);
  const urgent = left !== null && left <= 10;

  return <div className={`command-lifecycle ${urgent ? 'urgent' : ''}`} role="status">
    <div className="lifecycle-head">
      <span className="status-label"><i/>{label[stage]} · <code>#{command.id}</code> {command.type}</span>
      {command.transport && <span className="small-chip">
        {command.transport === 'mqtt' ? <Radio size={11}/> : <Clock size={11}/>}
        {command.transport === 'mqtt' ? 'MQTT' : 'HTTP'}
      </span>}
    </div>
    <div className="lifecycle-track" aria-hidden="true">
      <span className={stage === 'queued' || stage === 'sent' ? 'on' : 'done'}>Queued</span>
      <span className={stage === 'sent' ? 'on' : stage === 'done' ? 'done' : ''}>Sent</span>
      <span className={stage === 'done' ? 'done' : ''}>Confirmed</span>
    </div>
    <p className="lifecycle-note">{explain(command, nowMs)}</p>
  </div>;
}
