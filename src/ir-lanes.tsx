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
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { number, time } from './api';
import type { Dashboard } from './types';
import './sensor-overview.css';

const LANES = [
  { key: 'count_merah', nama: 'Lajur merah', warna: '#e2575f' },
  { key: 'count_kuning', nama: 'Lajur kuning', warna: '#d9c04a' },
  { key: 'count_biru', nama: 'Lajur biru', warna: '#5b8fe0' },
];

export function IrLanes({ data, history }: { data: Dashboard; history: ReactNode }) {
  const nilai = LANES.map(l => ({
    ...l,
    n: data.latest[l.key]?.value ?? null,
    ts: data.latest[l.key]?.timestamp ?? null,
  }));

  const adaGerak = nilai.some(l => (l.n ?? 0) > 0);
  const diam = adaGerak ? nilai.filter(l => (l.n ?? 0) === 0) : [];

  return <>
    <Link to="/monitoring" className="text-link" style={{ display:'inline-flex', alignItems:'center', gap:7, fontSize:13, marginBottom:16 }}>
      <ArrowLeft size={15}/> Kembali ke ringkasan
    </Link>

    <div className="page-heading"><h1>Lajur IR</h1></div>
    <p style={{ fontSize:13, color:'var(--secondary)', margin:'-8px 0 20px', maxWidth:640, lineHeight:1.6 }}>
      Tiga sensor infra-merah, satu per lajur keluaran. Nilainya <strong>kumulatif
      sejak boot terakhir</strong> dan kembali ke 0 setiap ESP1 di-restart. Sensor
      ini hanya menghitung objek yang lewat — tidak membaca warna.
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

    {history}
  </>;
}
