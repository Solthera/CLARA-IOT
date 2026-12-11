-- 007_ir_lane_rgb.sql
--
-- Kenapa: tiga sensor IR ada di lajur keluaran dan lajurnya mengikuti kanal
-- RGB (lajur 1 = R, lajur 2 = G, lajur 3 = B). Penamaan lama memakai nama
-- warna (merah/kuning/biru) sehingga lajur kedua tercatat "kuning" padahal
-- fisiknya lajur G. Nama baru menyamakan metrik dengan kabel dan dengan
-- triplet RGB dari sensor warna, supaya tidak ada terjemahan tersembunyi
-- antara "kuning" di dashboard dan "G" di alat.
--
-- Data lama TIDAK dibuang. Ia dipindahkan, karena lajurnya sama secara fisik
-- (GPIO 32/33/25 tidak berubah) -- hanya namanya yang tadinya salah. Tanpa
-- pemindahan ini, riwayat 254 pembacaan akan hilang dari grafik.
--
-- Aman dijalankan berulang: hanya menyentuh nama lama yang masih ada.

UPDATE measurements SET sensor_id = 'count_r' WHERE sensor_id = 'count_merah';
UPDATE measurements SET sensor_id = 'count_g' WHERE sensor_id = 'count_kuning';
UPDATE measurements SET sensor_id = 'count_b' WHERE sensor_id = 'count_biru';
