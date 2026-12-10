// Jam yang berdetak tiap detik untuk hitung mundur.
//
// Kenapa perlu hook sendiri: dashboard hanya di-poll tiap 2 detik, dan React
// tidak akan me-render ulang di antara poll. Tanpa ticker ini, "Timed out in
// 27s" akan membeku sampai poll berikutnya — angka yang tidak bergerak justru
// membuat orang mengira halaman hang.
//
// Satu ticker per komponen yang memakainya, dengan pembersihan yang benar:
// tanpa clearInterval, berpindah tab Control bolak-balik akan menumpuk timer.
import { useEffect, useState } from 'react';

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
