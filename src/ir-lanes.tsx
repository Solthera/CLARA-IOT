// ── Detail lajur IR (/monitoring/ir) ────────────────────────────────────────
// Halaman ini ada karena tiga hitungan lajur sebelumnya tidak pernah tampil di
// web sama sekali. Saat asistensi, pertanyaan yang muncul bukan "berapa nilai
// terakhir" melainkan "lajur mana yang bergerak dan lajur mana yang diam".
// Karena itu tiga lajur ditampilkan berdampingan, bukan sebagai tiga grafik
// terpisah yang harus diklik satu per satu.
//
// Grafik historis diterima lewat prop `history` (bukan diimpor) karena
// HistoryPage tinggal di dalam main.tsx; mengimpornya dari sini akan membuat
// siklus impor main -> ir-lanes -> main.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { number, post, time } from './api';
import type { Dashboard } from './types';
import './sensor-overview.css';

const LANES = [
  { key: 'count_r', lane: 'r', nama: 'Lajur R', warna: '#e2575f' },
  { key: 'count_g', lane: 'g', nama: 'Lajur G', warna: '#4bbd7a' },
  { key: 'count_b', lane: 'b', nama: 'Lajur B', warna: '#5b8fe0' },
];

type Props = {
  data: Dashboard;
  history: ReactNode;
  canReset: boolean;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
};

export function IrLanes({ data, history, canReset, notify, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [konfirmasi, setKonfirmasi] = useState<string | null>(null);

  const nilai = LANES.map(l => ({
    ...l,
    n: data.latest[l.key]?.value ?? null,
    ts: data.latest[l.key]?.timestamp ?? null,
  }));

  const adaGerak = nilai.some(l => (l.n ?? 0) > 0);
  const diam = adaGerak ? nilai.filter(l => (l.n ?? 0) === 0) : [];

  // Alasan tombol tidak boleh ditekan, ditampilkan apa adanya ke pengguna.
  // Tombol yang diam tanpa penjelasan membuat orang menebak-nebak.
  const terhalang =
    data.source !== 'device' ? 'Reset hanya untuk perangkat fisik. Simulasi tidak punya penghitung lajur.'
    : !(data.stationOnline ?? data.online) ? 'ESP1 offline — perintah reset tidak bisa dikirim.'
    : null;

  async function reset(lane: string) {
    // Dua langkah: klik pertama menandai, klik kedua benar-benar mengirim.
    // Menghapus angka di alat tanpa konfirmasi terlalu mudah terjadi —
    // terutama di layar sentuh saat asistensi.
    if (konfirmasi !== lane) {
      setKonfirmasi(lane);
      setTimeout(() => setKonfirmasi(k => (k === lane ? null : k)), 5000);
      return;
    }
    setKonfirmasi(null);
    setBusy(true);
    try {
      await post<{ ok: boolean }>('/ir/reset', { lane });
      notify(`Reset lajur ${lane === 'all' ? 'R/G/B' : lane.toUpperCase()} terkirim. Menunggu konfirmasi perangkat.`);
      // Nilai baru muncul di telemetri berikutnya (heartbeat maks 10 detik).
      setTimeout(() => void refresh(), 1500);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Link to="/monitoring" className="text-link" style={{ display:'inline-flex', alignItems:'center', gap:7, fontSize:13, marginBottom:16 }}>
      <ArrowLeft size={15}/> Kembali ke ringkasan
    </Link>

    <div className="page-heading"><h1>Lajur IR</h1></div>
    <p style={{ fontSize:13, color:'var(--secondary)', margin:'-8px 0 20px', maxWidth:660, lineHeight:1.6 }}>
      Tiga sensor infra-merah, satu per lajur keluaran (R / G / B). Nilainya
      <strong> kumulatif sejak boot terakhir</strong> dan kembali ke 0 setiap ESP1
      di-restart. Sensor ini hanya menghitung objek yang lewat — tidak membaca warna.
    </p>

    <div className="ir-lane-cards">
      {nilai.map(l => <div key={l.key} className="ir-lane-card" style={{ '--lane-color': l.warna } as React.CSSProperties}>
        <span>{l.nama}</span>
        <strong>{l.n === null ? '—' : number(l.n, 0)}</strong>
        <small>{l.ts ? `diperbarui ${time(l.ts)}` : 'belum ada data'}</small>
      </div>)}
    </div>

    {diam.length > 0 && <div className="alert" style={{ marginBottom:22 }}>
      <span>
        {diam.map(l => l.nama).join(' dan ')} bernilai 0 sementara lajur lain
        bergerak. Ini bisa berarti belum ada objek masuk lajur itu, atau
        sensor/kabelnya tidak tersambung (periksa GPIO). Bukan kesimpulan
        otomatis — perlu dicek fisik.
      </span>
    </div>}

    {canReset && <div className="ir-reset-panel">
      <div>
        <h3>Reset hitungan</h3>
        <p>
          Mengembalikan penghitung lajur di <strong>perangkat</strong> ke 0.
          Angka lama hilang dan tidak bisa dikembalikan — gunakan saat memulai
          percobaan baru. Konfirmasi dicatat di log aktivitas.
        </p>
        {terhalang && <p className="ir-reset-blocked">{terhalang}</p>}
      </div>
      <div className="ir-reset-buttons">
        {nilai.map(l => <button
          key={l.key}
          type="button"
          className={`ir-reset-btn ${konfirmasi === l.lane ? 'confirming' : ''}`}
          disabled={busy || terhalang !== null}
          onClick={() => void reset(l.lane)}
        >
          <RotateCcw size={14}/>
          {konfirmasi === l.lane ? 'Yakin?' : l.nama.replace('Lajur ', '')}
        </button>)}
        <button
          type="button"
          className={`ir-reset-btn all ${konfirmasi === 'all' ? 'confirming' : ''}`}
          disabled={busy || terhalang !== null}
          onClick={() => void reset('all')}
        >
          <RotateCcw size={14}/>
          {konfirmasi === 'all' ? 'Yakin? Ketiganya' : 'Semua'}
        </button>
      </div>
    </div>}

    {history}
  </>;
}
