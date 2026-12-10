-- 006: jalur pengiriman perintah
--
-- Sebelum ini, `POST /api/commands` hanya menulis baris 'pending' lalu berhenti.
-- Perintah menggantung selamanya, dan karena ada penjagaan "satu perintah
-- aktif per source", klik berikutnya ditolak 409 sampai tabel dibersihkan
-- manual. Satu klik = tombol mati.
--
-- Dengan kolom ini backend bisa mencatat LEWAT MANA perintah dikirim:
--   mqtt → sudah dipublish ke clara/esp2/cmd, menunggu ACK
--   http → perangkat mengambilnya sendiri lewat GET /api/device/commands
--   null → belum terkirim; masih boleh diambil jalur HTTP (cadangan)
--
-- Kenapa perlu dibedakan, bukan sekadar 'dispatched': jalur HTTP memungut
-- ulang perintah berstatus dispatched sampai ada ACK (itu memang disengaja,
-- untuk tahan packet loss). Tanpa kolom ini, perintah yang sudah dikirim
-- lewat MQTT akan IKUT dipungut jalur HTTP → perangkat menerima dua kali.
-- Perangkat diwajibkan deduplikasi per id, tapi lebih baik tidak
-- mengirimkannya dua kali sejak awal.
ALTER TABLE commands ADD COLUMN IF NOT EXISTS transport TEXT;

-- Hanya untuk perintah device; simulator tidak pernah lewat MQTT.
CREATE INDEX IF NOT EXISTS commands_transport
  ON commands (source, transport, status);
