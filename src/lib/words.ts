// Keep stored categories compatible with existing device firmware and historical records.
export const colorName = (value: string | null | undefined) =>
  ({
    Merah: 'Red',
    Biru: 'Blue',
    Kuning: 'Yellow',
    Hijau: 'Green',
    Hitam: 'Black',
    'Tidak dikenal': 'Unknown',
    MERAH: 'Red',
    ORANYE: 'Orange',
    KUNING: 'Yellow',
    HIJAU: 'Green',
    CYAN: 'Cyan',
    BIRU: 'Blue',
    UNGU: 'Purple',
    PINK: 'Pink',
    PUTIH: 'White',
    'ABU-ABU': 'Gray',
    HITAM: 'Black',
  })[value || ''] || value || '—';

export const phaseName = (value: string | null | undefined) =>
  ({
    Siap: 'Ready',
    'Belum terhubung': 'Not connected',
    'Deteksi objek': 'Detecting box',
    'Baca warna': 'Reading color',
    Mencengkeram: 'Gripping',
    Mengangkat: 'Lifting',
    Memilah: 'Sorting',
    Melepas: 'Releasing',
    Kembali: 'Returning',
  })[value || ''] || value || '—';

export const cycleResult = (cycle: { status: string; disposition?: string }) =>
  cycle.status !== 'completed' ? 'Interrupted' : cycle.disposition === 'rejected' ? 'Rejected' : 'Sorted';
