// ── Ringkasan semua sensor (halaman /monitoring) ────────────────────────────
// Tujuan: saat halaman dibuka, SEMUA pembacaan sudah terlihat tanpa perlu klik.
// Klik kartu hanya untuk detail (grafik historis + tabel).
//
// Kenapa dibuat ulang: versi sebelumnya menampilkan kartu yang sebagian besar
// isinya "—" karena membaca metrik yang memang tidak pernah dikirim ESP1
// (`red`/`green`/`blue` masuk ke tabel detections, bukan measurements). Selain
// itu tiga hitungan lajur IR tidak pernah tampil sama sekali, padahal itu satu-
// satunya bukti bahwa lajur benar-benar dilewati objek.
//
// Aturan yang dipegang halaman ini: jangan pernah menampilkan angka tanpa
// menyebut umurnya. Pembacaan 2 hari lalu yang tampil sebagai "nilai terbaru"
// adalah cara termudah membuat orang salah paham saat asistensi.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Fingerprint, Palette, ScanLine, Zap } from 'lucide-react';
import { api, number, time } from './api';
import type { Dashboard } from './types';
import './sensor-overview.css';

type Detection = {
  id: number; ts: string;
  r: number; g: number; b: number;
  colorRaw: string; colorBin: string; exposure: number | null;
};

const CLASS_COLOR: Record<string, string> = {
  MERAH: '#e2575f', ORANYE: '#e08a3c', KUNING: '#d9c04a', HIJAU: '#4bbd7a',
  CYAN: '#3fb9c4', BIRU: '#5b8fe0', UNGU: '#9a6bd1', PINK: '#e07ab8',
  PUTIH: '#e6ecf2', 'ABU-ABU': '#98a5b3', HITAM: '#39434f',
};

/** Umur sebuah pembacaan, dalam bentuk yang bisa dibaca sekilas. */
function umur(iso: string | null | undefined): { text: string; stale: boolean } {
  if (!iso) return { text: 'Belum ada data', stale: true };
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return { text: 'Waktu tidak valid', stale: true };
  const m = Math.floor(ms / 60000);
  if (m < 1) return { text: 'Baru saja', stale: false };
  if (m < 60) return { text: `${m} menit lalu`, stale: m > 10 };
  const jam = Math.floor(m / 60);
  if (jam < 24) return { text: `${jam} jam lalu`, stale: true };
  return { text: `${Math.floor(jam / 24)} hari lalu`, stale: true };
}

function Freshness({ iso }: { iso: string | null | undefined }) {
  const u = umur(iso);
  return <span className={`freshness ${u.stale ? 'stale' : ''}`}>{u.text}</span>;
}

/** Angka besar dengan satuan, dipakai di dalam kartu. */
function Big({ label, value, unit, stale }: { label: string; value: string; unit?: string; stale?: boolean }) {
  return <div className={`ov-big ${stale ? 'stale' : ''}`}>
    <span>{label}</span>
    <strong>{value}{unit && <small>{unit}</small>}</strong>
  </div>;
}

export function SensorOverview({ data }: { data: Dashboard }) {
  const [deteksi, setDeteksi] = useState<Detection | null>(null);

  const muat = useCallback(async () => {
    try {
      const r = await api<{ rows: Detection[] }>('/detections?days=30&limit=1');
      setDeteksi(r.rows[0] ?? null);
    } catch { /* biarkan kartu warna memakai data state */ }
  }, []);

  useEffect(() => { void muat(); }, [muat]);
  useEffect(() => {
    const id = setInterval(() => void muat(), 5000);
    return () => clearInterval(id);
  }, [muat]);

  const L = data.latest;
  const lanes = [
    { key: 'count_merah', nama: 'Merah', warna: '#e2575f' },
    { key: 'count_kuning', nama: 'Kuning', warna: '#d9c04a' },
    { key: 'count_biru', nama: 'Biru', warna: '#5b8fe0' },
  ].map(l => ({ ...l, nilai: L[l.key]?.value ?? null, ts: L[l.key]?.timestamp ?? null }));

  // Lajur yang bernilai 0 sementara yang lain bergerak. Ini HEURISTIK, bukan
  // kesimpulan: bisa saja memang belum ada objek kuning. Karena itu kalimatnya
  // "tidak pernah menghitung", bukan "rusak".
  const adaGerak = lanes.some(l => (l.nilai ?? 0) > 0);
  const lajurDiam = adaGerak ? lanes.filter(l => (l.nilai ?? 0) === 0) : [];

  const warnaTs = deteksi?.ts ?? null;
  const warnaBaru = warnaTs ? Date.now() - Date.parse(warnaTs) : Infinity;
  const warnaStale = !(warnaBaru < 10 * 60 * 1000);

  return <>
    <div className="page-heading">
      <h1>Sensor monitoring</h1>
      <div className="ov-head-side">
        <span className={`source-pill ${data.source === 'device' ? 'live' : ''}`}>
          {data.source === 'device' ? (data.online ? 'Perangkat online' : 'Perangkat offline') : 'Mode simulasi'}
        </span>
        <Freshness iso={data.state.lastSeen}/>
      </div>
    </div>

    {data.source === 'simulator' && <div className="alert">
      <Activity size={18}/>
      <span>Simulasi aktif. Angka di bawah adalah model, bukan pembacaan perangkat.</span>
    </div>}

    <div className="ov-grid">
      {/* ── Sensor warna ─────────────────────────────────────────────────── */}
      <Link className="ov-card" to="/monitoring/color">
        <header>
          <div className="ov-icon color"><Palette size={20}/></div>
          <div><h2>Sensor warna</h2><p>TCS34725 · titik pengambilan</p></div>
          <ArrowRight size={17} className="ov-go"/>
        </header>

        <div className="ov-swatch-row">
          <span className="ov-swatch"
            style={{ background: deteksi ? `rgb(${deteksi.r},${deteksi.g},${deteksi.b})` : '#2a3745' }}/>
          <div>
            <strong>{deteksi ? deteksi.colorRaw : (data.state.category ? data.state.category : 'Belum ada')}</strong>
            <span className={warnaStale ? 'stale-note' : ''}>
              {deteksi ? `rgb(${deteksi.r},${deteksi.g},${deteksi.b})` : 'Tidak ada pembacaan'}
            </span>
          </div>
        </div>

        <div className="ov-rows">
          <div><span>Klasifikasi</span><strong>{deteksi?.colorRaw ?? '—'}</strong></div>
          <div><span>Bin sortir</span><strong>{deteksi
            ? (deteksi.colorBin === 'Tidak dikenal' ? 'Tidak disortir' : deteksi.colorBin)
            : '—'}</strong></div>
          <div><span>Exposure</span><strong>{deteksi?.exposure ?? '—'}</strong></div>
        </div>
        <footer><Freshness iso={warnaTs}/></footer>
      </Link>

      {/* ── Tiga lajur IR ────────────────────────────────────────────────── */}
      <Link className="ov-card" to="/monitoring/ir">
        <header>
          <div className="ov-icon ir"><ScanLine size={20}/></div>
          <div><h2>Lajur IR</h2><p>3 sensor · lajur keluaran</p></div>
          <ArrowRight size={17} className="ov-go"/>
        </header>

        <div className="ov-lanes">
          {lanes.map(l => <div key={l.key} className={`ov-lane ${(l.nilai ?? 0) === 0 ? 'zero' : ''}`}>
            <span className="ov-lane-dot" style={{ background: l.warna }}/>
            <span className="ov-lane-name">{l.nama}</span>
            <strong>{l.nilai ?? '—'}</strong>
          </div>)}
        </div>

        {lajurDiam.length > 0 && <p className="ov-warn">
          {lajurDiam.map(l => l.nama).join(' & ')} tidak pernah menghitung sejak boot
          terakhir, sementara lajur lain bergerak. Periksa sensor/kabel lajur itu.
        </p>}
        <footer><Freshness iso={lanes[0]?.ts}/></footer>
      </Link>

      {/* ── Daya servo ───────────────────────────────────────────────────── */}
      <Link className="ov-card" to="/monitoring/power">
        <header>
          <div className="ov-icon power"><Zap size={20}/></div>
          <div><h2>Daya servo</h2><p>INA226 · suplai bersama</p></div>
          <ArrowRight size={17} className="ov-go"/>
        </header>

        <div className="ov-bigs">
          <Big label="Tegangan" value={number(L.voltage?.value, 2)} unit="V"/>
          <Big label="Arus" value={number(L.current?.value, 2)} unit="A"/>
          <Big label="Daya" value={number(L.power?.value, 2)} unit="W"/>
          <Big label="Energi" value={number(L.energy?.value, 3)} unit="Wh"/>
        </div>
        <footer><Freshness iso={L.power?.timestamp}/></footer>
      </Link>

      {/* ── Grip force ───────────────────────────────────────────────────── */}
      <Link className="ov-card" to="/monitoring/gripper">
        <header>
          <div className="ov-icon grip"><Fingerprint size={20}/></div>
          <div><h2>Grip force</h2><p>Bantalan capit</p></div>
          <ArrowRight size={17} className="ov-go"/>
        </header>

        <div className="ov-bigs single">
          <Big label="Gaya kontak" value={number(L.grip_force?.value, 2)} unit="N"
            stale={!L.grip_force}/>
        </div>
        <p className="ov-note">
          {L.grip_force
            ? 'Nilai model. Bukan berat objek; perlu kalibrasi untuk menjadi newton yang sahih.'
            : 'Sensor ini belum mengirim data. Firmware ESP2 belum mengukur gaya capit.'}
        </p>
        <footer><Freshness iso={L.grip_force?.timestamp}/></footer>
      </Link>
    </div>

    <p className="ov-hint">
      Klik kartu untuk grafik historis dan tabel pembacaan per sensor.
    </p>
  </>;
}
