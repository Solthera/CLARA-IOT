from pathlib import Path
from copy import deepcopy
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

TEMPLATE = Path(r'C:\Users\Lenovo\Downloads\prakiot\Template Loogbook Praktikum Pemrograman IoT tahun 2026-2027.docx')
OUT = Path(r'C:\Itenas\Semester 5\IFB-309 Pemrograman IoT\Praktikum\Word\CLARA')
MEMBERS = [
 ('152024058', 'Yuddha Wastu Pramukha', 'Integrasi sistem dan dokumentasi'),
 ('152024061', 'Muhammad Farel Firdaus', 'Firmware dan kendali robot'),
 ('152024063', 'Hamizan Ihsan', 'Mekanik dan catu daya'),
 ('152024068', 'Ade Rahma Fauzan', 'Website, backend, dan database'),
 ('152024074', 'Alfarabi Putra Bisono', 'Sensor dan pengkabelan'),
]
NAVY='0E2366'

def paragraph(d, text='', bold=False, size=10.5):
 p=d.add_paragraph(); p.paragraph_format.space_after=Pt(7); p.paragraph_format.line_spacing=1.12
 r=p.add_run(text); r.bold=bold; r.font.name='Century Gothic'; r.font.size=Pt(size)
 return p

def heading(d,text,level=1):
 p=d.add_paragraph(text,style=f'Heading {level}'); p.paragraph_format.space_before=Pt(10); p.paragraph_format.space_after=Pt(8)
 for r in p.runs: r.font.name='Century Gothic'; r.font.color.rgb=RGBColor.from_string(NAVY); r.font.size=Pt(13 if level==1 else 11); r.bold=True
 return p

def table(d,headers,rows,widths=None):
 t=d.add_table(rows=1,cols=len(headers)); t.autofit=False
 if widths:
  for c,w in zip(t.columns,widths): c.width=Cm(w)
 for c,h in zip(t.rows[0].cells,headers): c.text=h
 for row in rows:
  cells=t.add_row().cells
  for c,txt in zip(cells,row): c.text=str(txt)
 for i,row in enumerate(t.rows):
  if widths:
   for c,w in zip(row.cells,widths): c.width=Cm(w)
  for cell in row.cells:
   pr=cell._tc.get_or_add_tcPr(); sh=OxmlElement('w:shd'); sh.set(qn('w:fill'),NAVY if i==0 else ('F0F5FA' if i%2 else 'FFFFFF')); pr.append(sh)
   margins=OxmlElement('w:tcMar')
   for edge in ['top','left','bottom','right']:
    e=OxmlElement('w:'+edge);e.set(qn('w:w'),'95');e.set(qn('w:type'),'dxa');margins.append(e)
   pr.append(margins)
   for p in cell.paragraphs:
    p.paragraph_format.space_after=Pt(4);p.paragraph_format.line_spacing=1.08
    for r in p.runs:
     r.font.name='Century Gothic';r.font.size=Pt(9);r.bold=i==0
     if i==0:r.font.color.rgb=RGBColor(255,255,255)
  if i==0:
   repeat=OxmlElement('w:tblHeader');row._tr.get_or_add_trPr().append(repeat)
  else:
   no_split=OxmlElement('w:cantSplit');row._tr.get_or_add_trPr().append(no_split)
 return t

def new_doc(proposal=False):
 d=Document(TEMPLATE)
 body=d._element.body
 # Preserve original template cover and its section break; replace template sample body.
 for element in list(body)[2:]:
  if element.tag != qn('w:sectPr'): body.remove(element)
 d.styles['Normal'].font.name='Century Gothic';d.styles['Normal'].font.size=Pt(10.5)
 if proposal:
  cover=d.paragraphs[0]
  cover.clear()
  sec=d.sections[0];sec.top_margin=Cm(2.5);sec.bottom_margin=Cm(2);sec.left_margin=Cm(2);sec.right_margin=Cm(2)
  cover.paragraph_format.space_before=Pt(70);cover.paragraph_format.line_spacing=1.35
  for text,size in [('DRAFT PROPOSAL PROJECT AKHIR',19),('PRAKTIKUM PEMROGRAMAN IoT',16),('TAHUN AKADEMIK 2026/2027',12),('\nCLARA',34),('Chromatic Load-aware Automated\nRobotic Assortment',14),('\nPengembangan Lengan Robot CITRA\nMenjadi Sistem Pemilahan Objek Berbasis IoT',12),('\nKELOMPOK 3',13),('\nPROGRAM STUDI INFORMATIKA\nINSTITUT TEKNOLOGI NASIONAL BANDUNG\n2026',12)]:
   r=cover.add_run(text+'\n');r.font.name='Century Gothic';r.font.size=Pt(size);r.font.bold=True;r.font.color.rgb=RGBColor.from_string(NAVY)
 sec=d.sections[-1];sec.top_margin=Cm(2.03);sec.bottom_margin=Cm(2.03);sec.left_margin=Cm(2.03);sec.right_margin=Cm(2.03)
 sec.footer.is_linked_to_previous=False
 p=sec.footer.paragraphs[0];p.alignment=WD_ALIGN_PARAGRAPH.RIGHT
 r=p.add_run('CLARA | Kelompok 3 • ');r.font.name='Century Gothic';r.font.size=Pt(8)
 fld=OxmlElement('w:fldSimple');fld.set(qn('w:instr'),'PAGE');p._p.append(fld)
 d.core_properties.author='Kelompok 3 – Praktikum Pemrograman IoT'
 return d

def page(d,title): d.add_page_break();heading(d,title)

def make_logbook():
 d=new_doc();d.core_properties.title='Logbook Mingguan CLARA – Perencanaan dan Presentasi'
 heading(d,'LOGBOOK MINGGUAN PRAKTIKUM PEMROGRAMAN IoT')
 paragraph(d,'TAHUN AKADEMIK 2026/2027',True)
 paragraph(d,'Kelompok: 3 (Tiga)\nProyek: CLARA\nMinggu ke-: [ISI NOMOR MINGGU]\nTanggal pertemuan: [ISI TANGGAL PERTEMUAN]')
 table(d,['NRP','Nama anggota','Tanggung jawab'],MEMBERS,[2.6,6.1,8.2])
 heading(d,'1. Fokus pertemuan')
 paragraph(d,'Pertemuan difokuskan pada pembahasan arah pengembangan lengan robot CITRA menjadi CLARA, pembagian tanggung jawab anggota, rancangan sensor dan aktuator, serta kebutuhan website untuk monitoring, controlling, dan pengolahan data. Pada akhir pertemuan, kelompok mempresentasikan rancangan yang telah dibahas.')
 heading(d,'2. Ringkasan pembahasan')
 for text in [
  'Meninjau CITRA sebagai dasar proyek: lengan robot yang dikendalikan melalui Blynk menggunakan ESP32, PCA9685, dan enam servo.',
  'Membahas pengembangan menjadi pemilahan objek berdasarkan warna, deteksi kehadiran objek, umpan balik gaya cengkeraman, dan pemantauan kelistrikan.',
  'Membagi tanggung jawab integrasi, firmware, mekanik/daya, sensor/pengkabelan, serta website/database kepada lima anggota.',
  'Membahas rancangan satu ESP32 dan website terintegrasi, termasuk alur pertukaran data, penyimpanan historis, dan kendali perangkat.',
  'Menyampaikan hasil diskusi melalui presentasi kelompok sebelum pertemuan berakhir.'
 ]:paragraph(d,'• '+text,size=10)
 paragraph(d,'Cakupan catatan: diskusi, penyusunan rancangan, pembagian peran, dan presentasi. Pembuatan website setelah pertemuan serta pemasangan/pengujian sensor baru tidak dicatat sebagai kegiatan minggu ini.',size=9)

 activities=[
 (MEMBERS[0], 'Membahas hubungan antara subsistem robot, sensor, komunikasi, dan website agar rancangan membentuk satu sistem. Menyelaraskan pembagian tanggung jawab anggota dan merangkum kebutuhan dokumentasi proyek. Mengonsolidasikan pokok rancangan yang digunakan dalam presentasi kelompok.', 'Rangkuman alur sistem dan pembagian tugas sebagai acuan pengembangan.'),
 (MEMBERS[1], 'Membahas perubahan kendali manual CITRA menjadi urutan pemilahan otomatis. Menelaah kebutuhan pembacaan sensor, gerak servo bertahap, dan penerimaan perintah website. Membahas penggunaan state machine non-blocking agar proses gerak tidak menghambat komunikasi dan pembacaan sensor.', 'Rancangan kebutuhan firmware: mode manual/otomatis, urutan pemilahan, serta pelaporan status perintah.'),
 (MEMBERS[2], 'Membahas penggunaan kembali mekanik lengan dan keenam servo CITRA. Mengidentifikasi perlunya pemeriksaan posisi ambil, jangkauan wadah, batas sudut sendi, dan kebutuhan catu daya. Membahas pemisahan jalur daya servo dari daya logika dengan referensi ground bersama.', 'Daftar aspek mekanik dan kelistrikan yang harus diperiksa sebelum penambahan komponen.'),
 (MEMBERS[3], 'Membahas website sebagai pusat monitoring, controlling, dan pengolahan data. Menelaah kebutuhan dashboard utama dan sub-dashboard, penyimpanan data sensor, riwayat perintah, filter historis, impor/ekspor, dan laporan. Membahas kebutuhan backend sebagai penghubung ESP32 dan antarmuka pengguna.', 'Rancangan fungsi website dan kebutuhan data sebagai dasar implementasi berikutnya.'),
 (MEMBERS[4], 'Membahas fungsi sensor warna, IR break-beam, INA226, dan sensor gaya pada capit. Mengidentifikasi kebutuhan pemasangan, antarmuka sensor, dan kalibrasi. Menelaah bahwa sensor gaya cengkeraman tidak langsung mengukur berat benda serta tipe sensor akhir perlu ditentukan sebelum pembelian.', 'Daftar sensor beserta fungsi dan hal yang perlu dikonfirmasi dalam pemilihan komponen.'),
 ]
 for part,chunk in enumerate([activities[:2],activities[2:4],activities[4:]],1):
  page(d,f'LOGBOOK PERTEMUAN MINGGU KE- [ISI NOMOR MINGGU] — {part}/3')
  paragraph(d,'Tanggal: [ISI TANGGAL PERTEMUAN]',size=10)
  rows=[]
  for (nrp,name,role),act,result in chunk:
   rows.append(('[ISI TANGGAL]',f'{nrp} — {name}\nPeran: {role}\n\nKegiatan:\n{act}\n\nHasil pembahasan:\n{result}','[TEMPELKAN DOKUMENTASI]\n\nFoto diskusi, catatan pembagian tugas, atau materi presentasi yang benar-benar berasal dari pertemuan ini.'))
  table(d,['Tanggal','Nama Kegiatan','Dokumentasi Kegiatan'],rows,[2.3,9.9,4.7])
  if part==3:
   heading(d,'3. Hasil pertemuan dan tindak lanjut')
   paragraph(d,'Kelompok menetapkan arah pengembangan CLARA dari prototipe CITRA, menyepakati pembagian tanggung jawab, serta merumuskan fungsi sensor dan kebutuhan sistem IoT. Rancangan tersebut dipresentasikan pada akhir pertemuan. Proyek masih berada pada tahap perencanaan; tipe sensor baru, batas mekanik, dan kebutuhan daya perlu ditindaklanjuti sebelum implementasi.')
   table(d,['Tindak lanjut','Penanggung jawab'],[
    ('Menyusun draft proposal dan merapikan hasil diskusi.','Yuddha bersama seluruh anggota'),
    ('Menentukan tipe sensor dan rencana pemasangan.','Alfarabi dan Hamizan'),
    ('Menyiapkan rancangan firmware serta komunikasi data.','Farel dan Yuddha'),
    ('Menyusun struktur website, backend, dan database.','Ade dan Yuddha'),
    ('Menindaklanjuti masukan presentasi dan asistensi berikutnya.','Seluruh anggota')],[11.2,5.7])
   paragraph(d,'Masukan saat presentasi: [ISI SESUAI CATATAN KELOMPOK; BELUM DIBERIKAN].\nDokumentasi pertemuan: [LENGKAPI FOTO/MATERI PRESENTASI ASLI].',size=9)
 d.save(OUT/'C3_Logbook_CLARA_Minggu_[ISI].docx')

def make_proposal():
 d=new_doc(True);d.core_properties.title='Draft Proposal Project Akhir CLARA'
 heading(d,'IDENTITAS DAN RINGKASAN PROYEK')
 paragraph(d,'Mata kuliah: Praktikum Pemrograman IoT\nTahun akademik: 2026/2027\nKelompok: 3 (Tiga)\nNama proyek: CLARA\nKepanjangan: Chromatic Load-aware Automated Robotic Assortment\nStatus dokumen: Draft rancangan untuk pembahasan dan asistensi')
 table(d,['NRP','Nama anggota','Tanggung jawab'],MEMBERS,[2.6,6.1,8.2])
 heading(d,'Deskripsi singkat')
 paragraph(d,'CLARA merupakan pengembangan lengan robot CITRA menjadi sistem pemilahan objek ringan berdasarkan warna. Sistem dirancang menggunakan satu ESP32, driver PCA9685, dan enam servo yang sudah tersedia. Sensor kehadiran memicu pemeriksaan objek, sensor warna menentukan kategori, dan sensor gaya pada capit memberikan umpan balik saat mencengkeram. INA226 digunakan untuk memantau kondisi kelistrikan pada jalur daya yang diukur.')
 paragraph(d,'Website berfungsi sebagai pusat monitoring, controlling, dan pengolahan data. Pengguna mengakses portal utama untuk membuka sub-dashboard operasi robot, monitoring sensor, data dan laporan, serta pengaturan sistem dengan satu sesi login. Pengukuran dan riwayat proses disimpan pada database agar dapat ditinjau, dianalisis, dan dilaporkan.')
 paragraph(d,'Istilah load-aware dalam rancangan ini merujuk pada pemanfaatan umpan balik gaya cengkeraman dan pemantauan beban listrik. Pengukuran massa atau berat objek belum menjadi fitur yang dipastikan karena memerlukan sensor, konstruksi, dan kalibrasi tersendiri.',size=10)

 page(d,'1. LATAR BELAKANG, TUJUAN, DAN LINGKUP')
 heading(d,'1.1 Latar belakang',2)
 paragraph(d,'Proyek CITRA (Cekelan Intelek Tanggap Ringkas Adaptif) dikembangkan pada mata kuliah Pengantar IoT sebagai lengan robot yang dapat dikendalikan melalui Blynk. Sistem tersebut menggunakan ESP32 sebagai pengendali utama dan PCA9685 untuk menghasilkan sinyal PWM bagi enam servo. Prototipe masih berfungsi dan dapat dimanfaatkan sebagai dasar pengembangan pada Praktikum Pemrograman IoT.')
 paragraph(d,'Pada sistem awal, pengguna menentukan gerakan lengan secara langsung. Sistem belum memiliki pembacaan warna, umpan balik cengkeraman, maupun pemantauan daya pada kode yang tersedia. CLARA diusulkan untuk menambah kemampuan tersebut sekaligus mengintegrasikan perangkat dengan backend, database, dan website sesuai ketentuan project akhir.')
 heading(d,'1.2 Rumusan masalah',2)
 for s in ['Bagaimana mengembangkan CITRA agar dapat menjalankan urutan pengambilan dan pemilahan objek berdasarkan warna?', 'Bagaimana menggunakan sensor kehadiran, warna, gaya, dan daya untuk mendukung pemantauan serta kendali sistem?', 'Bagaimana menghubungkan ESP32 dengan website, menyimpan pengukuran, serta menampilkan historis dan hasil eksekusi perintah?']:paragraph(d,'• '+s,size=10)
 heading(d,'1.3 Tujuan dan manfaat',2)
 paragraph(d,'Tujuan proyek adalah menghasilkan prototipe pemilahan warna yang terintegrasi dengan sistem IoT, menyediakan umpan balik cengkeraman, serta merekam kondisi dan hasil operasional. Pengguna yang dituju adalah operator prototipe pemilahan komponen ringan atau pengguna laboratorium pendidikan. Sistem dapat digunakan untuk mempelajari otomatisasi, integrasi sensor–aktuator, komunikasi data, dan analisis hasil pengujian.')
 heading(d,'1.4 Batasan awal yang diusulkan',2)
 paragraph(d,'Objek diproses satu per satu pada titik pengambilan tetap, dengan bentuk dan ukuran relatif seragam. Kategori awal yang diusulkan adalah merah, hijau, dan biru, dengan wadah tujuan tetap. Conveyor belum dimasukkan dalam lingkup awal. Jenis benda, massa maksimum, posisi wadah, dan batas sudut setiap sendi ditetapkan setelah pemeriksaan robot. Kapasitas angkat, ketepatan pemilahan, dan waktu siklus akan dilaporkan berdasarkan pengujian, bukan diasumsikan dari rancangan.')

 page(d,'2. RANCANGAN SISTEM DAN ALUR KERJA')
 heading(d,'2.1 Arsitektur yang diusulkan',2)
 paragraph(d,'Rancangan awal menggunakan satu ESP32 untuk membaca sensor, mengatur urutan gerak, dan berkomunikasi dengan backend melalui Wi-Fi/HTTP. PCA9685 terhubung melalui I2C. Sensor lain menggunakan antarmuka sesuai modul yang akhirnya dipilih. Website mengirim perintah ke backend; ESP32 mengambil perintah dan memberikan konfirmasi hasil eksekusi (ACK).')
 table(d,['Alur','Hubungan antarkomponen'],[
 ('Pengukuran','IR + sensor warna + sensor gaya + INA226 → ESP32 → Wi-Fi/HTTP → backend → database → website'),
 ('Pengendalian','Website → backend/antrean perintah → ESP32 → PCA9685 → enam servo'),
 ('Umpan balik','ESP32 → status proses dan ACK → backend → riwayat controlling pada website'),
 ('Kelistrikan','Sumber daya → jalur servo melalui pengukuran INA226 → V+ PCA9685/servo; daya logika disesuaikan dengan ESP32 dan modul. Referensi ground disatukan.')],[3.1,13.8])
 heading(d,'2.2 Urutan pemilahan',2)
 for n,s in enumerate([
  'Inisialisasi: sistem memeriksa komunikasi sensor dan status perangkat, lalu menunggu perintah mulai otomatis.',
  'Deteksi objek: IR break-beam mendeteksi objek pada titik pengambilan. Debounce dan penguncian satu siklus mencegah pencatatan berulang.',
  'Identifikasi: sensor warna membaca kanal warna dalam kondisi pencahayaan yang dikendalikan, kemudian menentukan kategori atau status tidak dikenali.',
  'Pengambilan: lengan menuju posisi ambil; capit ditutup bertahap sambil membaca umpan balik gaya dalam batas sudut dan waktu.',
  'Pemindahan: jika syarat cengkeraman terpenuhi, lengan mengangkat dan memindahkan objek ke posisi wadah kategori.',
  'Pelepasan: capit dibuka dan lengan kembali ke posisi awal. Buzzer dapat memberikan tanda selesai jika dipasang.',
  'Pencatatan: sistem menyimpan kategori, durasi, dan status selesai/gagal, lalu kembali menunggu objek berikutnya.'
 ],1):paragraph(d,f'{n}. {s}',size=10)
 paragraph(d,'Jumlah objek terdeteksi, hasil identifikasi, dan siklus selesai harus dibedakan. Selesainya urutan kontrol belum membuktikan objek benar-benar masuk ke wadah tanpa verifikasi tambahan. Jika warna tidak dikenal atau ambang cengkeraman tidak tercapai, sistem mencatat gangguan dan menjalankan penanganan yang ditetapkan pada firmware.',size=9.5)

 page(d,'3. PERANGKAT KERAS DAN SENSOR')
 table(d,['Komponen','Fungsi dan status rancangan'],[
 ('ESP32 — 1 unit','Pengendali utama; menggunakan kembali perangkat CITRA.'),
 ('PCA9685 — 1 modul','Driver PWM I2C untuk enam servo; tersedia dari CITRA.'),
 ('Servo — 6 unit','Dasar, bahu, siku, rotasi pergelangan, tekuk pergelangan, dan capit. Jenis setiap servo harus dicocokkan dengan unit fisik.'),
 ('Sensor warna','Membaca kanal warna untuk klasifikasi. Kandidat: TCS34725; keputusan tipe belum final dan sensor belum dibeli.'),
 ('IR break-beam','Pemancar dan penerima mendeteksi objek yang memutus berkas. Tipe modul dan level keluarannya perlu dipastikan.'),
 ('INA226','Memantau tegangan dan arus jalur servo; daya dihitung dari V × I. Rating shunt dan modul harus sesuai arus sistem.'),
 ('Sensor gaya pada capit','Memberikan umpan balik kontak/cengkeraman. Kandidat: FSR untuk ambang kontak; load cell dengan penguat jika pengukuran gaya terkalibrasi diperlukan. Pilihan akhir mengikuti bentuk capit.'),
 ('Catu daya dan buck converter','Memanfaatkan sumber daya yang tersedia setelah diperiksa. Buck digunakan bila tegangan sumber perlu diturunkan; kapasitasnya harus sesuai beban.'),
 ('Buzzer — opsional','Indikator siklus selesai atau gangguan; kebutuhan driver ditentukan dari jenis dan arus buzzer.')],[4.2,12.7])
 heading(d,'3.1 Pemetaan kanal CITRA',2)
 paragraph(d,'Mengacu pada kode terakhir: dasar CH0, bahu CH2, siku CH4, rotasi pergelangan CH6, tekuk pergelangan CH8, dan capit CH10. Pemetaan tersebut menjadi acuan awal dan harus diverifikasi pada robot sebelum menjalankan gerakan otomatis.')
 heading(d,'3.2 Catatan pengukuran dan daya',2)
 paragraph(d,'Sensor gaya tidak langsung mengukur massa objek. Nilai ADC/FSR mentah tidak boleh ditampilkan sebagai Newton tanpa kalibrasi yang sesuai. Satu INA226 pada suplai bersama membaca arus gabungan, sehingga tidak dapat memastikan servo tertentu macet. Kebutuhan catu daya harus mempertimbangkan arus puncak dan kondisi beban; label 5 V 5 A belum menjamin semua servo dapat beroperasi bersamaan. Buck converter tidak menambah kemampuan daya sumber.')

 page(d,'4. FIRMWARE, WEBSITE, DAN PENGELOLAAN DATA')
 heading(d,'4.1 Rancangan firmware',2)
 paragraph(d,'Firmware direncanakan memakai state machine non-blocking berbasis waktu agar pembacaan sensor dan komunikasi tetap dilayani saat servo bergerak. Mode manual mendukung kalibrasi sudut per kanal, sedangkan mode otomatis menjalankan urutan pemilahan. Batas sudut ditentukan per sendi berdasarkan pengujian mekanik. Perintah dari website diberi identitas dan dilaporkan status eksekusinya. Pengujian diagnostik dilakukan pada satu kanal dalam batas terkalibrasi, bukan sweep penuh tanpa pemeriksaan.')
 heading(d,'4.2 Struktur website',2)
 table(d,['Modul','Fungsi'],[
 ('Portal utama','Profil akun, empat kartu aplikasi, ringkasan perangkat, status sumber data, dan akses seluruh sub-dashboard dalam satu alamat.'),
 ('Operasi Robot','Control room, mode otomatis/manual, start/stop, sudut perintah servo, dan pengujian kanal individual.'),
 ('Monitoring Sensor','Pembacaan warna/kehadiran, cengkeraman, dan kelistrikan; status koneksi serta historis pengukuran.'),
 ('Data & Laporan','Historis dan statistik, hasil pemilahan, export CSV, import/template Excel, serta laporan yang dapat dicetak menjadi PDF.'),
 ('Pengaturan Sistem','Sumber data, informasi integrasi, pengaturan akun, dan notifikasi gangguan.')],[3.8,13.1])
 paragraph(d,'Teknologi yang digunakan pada prototipe website saat ini adalah React dan TypeScript untuk antarmuka, Express untuk backend, serta SQLite untuk penyimpanan lokal. Hak akses dibagi menjadi admin dan pengamat. Semua modul menggunakan satu sesi login dalam website yang sama; rancangan ini tidak memerlukan federasi SSO lintas domain.')
 heading(d,'4.3 Data dan laporan',2)
 paragraph(d,'Pengukuran menyimpan identitas perangkat/sensor, nilai, satuan, timestamp, dan sumber data. Riwayat siklus menyimpan kategori, durasi, dan status, sedangkan riwayat controlling memuat perintah dan hasil eksekusinya. Website menyediakan filter 1, 3, 7, 14, dan 30 hari, grafik, rata-rata, minimum, maksimum, jumlah data, serta waktu pembaruan terakhir. Data simulasi, data perangkat, dan data impor dibedakan. Impor Excel menggunakan template, validasi, dan pemeriksaan duplikat sebelum penyimpanan.')
 heading(d,'4.4 Kondisi pengembangan saat penyusunan draft',2)
 paragraph(d,'Prototipe website lokal, backend, database, dan simulator sudah tersedia dan telah diuji pada tingkat software. Kegiatan tersebut merupakan progres terpisah dari logbook pertemuan perencanaan. Sensor tambahan belum dibeli dan firmware CITRA belum diintegrasikan dengan API CLARA. Karena itu, tampilan simulator dan hasil tes software belum menjadi bukti keberhasilan perangkat fisik.',size=10)

 page(d,'5. PENGUJIAN DAN PENANGANAN GANGGUAN')
 table(d,['Aspek uji','Metode dan bukti yang dicatat'],[
 ('Kehadiran objek','Melewatkan/meletakkan objek pada titik deteksi; catat kesesuaian status, pemicu ganda, dan waktu respons.'),
 ('Klasifikasi warna','Uji berulang tiap warna dengan objek dan pencahayaan yang dicatat. Hitung hasil benar/total percobaan dan kasus tidak dikenali.'),
 ('Cengkeraman','Kalibrasi sesuai jenis sensor, uji ambang kontak/gaya dan timeout. Catat keberhasilan mengambil, tergelincir, serta perubahan bentuk objek bila ada.'),
 ('Gerak dan pemilahan','Uji kanal individual dahulu, lalu urutan ambil–pindah–lepas. Catat kategori tujuan, durasi, selesai/gagal, dan pemeriksaan visual objek di wadah.'),
 ('Kelistrikan','Bandingkan pembacaan dengan alat ukur yang tersedia; rekam tegangan/arus saat diam dan bergerak. Tentukan batas operasi dari hasil uji dan spesifikasi komponen.'),
 ('Kontrol website','Kirim perintah dari akun admin, periksa tindakan robot dan ACK. Pastikan pengamat tidak dapat menjalankan perintah kontrol.'),
 ('Historis dan file','Periksa statistik menggunakan dataset diketahui, export CSV, import valid/tidak valid/duplikat, serta isi laporan periode terpilih.'),
 ('Gangguan komunikasi','Putuskan koneksi dalam skenario uji terkendali. Periksa indikator offline, timeout perintah, dan strategi penghentian/pemulihan firmware.')],[4.1,12.8])
 heading(d,'5.1 Mekanisme gangguan yang direncanakan',2)
 paragraph(d,'Rancangan mencakup penanganan warna tidak dikenal, sensor tidak terbaca, ambang cengkeraman tidak tercapai, batas waktu gerak, dan koneksi terputus. Keputusan menghentikan atau melanjutkan gerak harus dijalankan pada firmware, termasuk ketika website atau backend tidak dapat diakses. Tombol stop website adalah perintah perangkat lunak, bukan pemutus daya fisik.')
 paragraph(d,'Pemantauan INA226 dapat membantu menemukan indikasi beban berlebih saat uji satu kanal. Namun, lonjakan arus belum membuktikan stall, dan pemantauan sendiri tidak mencegah brownout. Pencegahan gangguan daya memerlukan rancangan suplai, distribusi kabel, kapasitas komponen, serta tindakan firmware yang sesuai.')
 heading(d,'5.2 Indikator hasil',2)
 paragraph(d,'Hasil yang dilaporkan meliputi ketepatan klasifikasi, jumlah dan persentase pemilahan berhasil berdasarkan verifikasi fisik, waktu siklus, kasus gangguan, dan profil daya. Target numerik ditetapkan setelah uji awal. Energi dihitung dengan integrasi daya terhadap waktu: E (Wh) = Σ[P (W) × Δt (detik) / 3600].')

 page(d,'6. RENCANA PELAKSANAAN DAN LUARAN')
 table(d,['Tahap','Kegiatan dan penanggung jawab'],[
 ('1. Finalisasi rancangan','Seluruh anggota: asistensi, penentuan objek uji, kebutuhan fitur, pilihan sensor, dan pembagian tugas.'),
 ('2. Pemeriksaan hardware','Hamizan dan Alfarabi: pemeriksaan servo, suplai, pemasangan sensor, serta rancangan pengkabelan.'),
 ('3. Firmware dan kalibrasi','Farel dengan dukungan Yuddha: pembacaan sensor, batas sendi, state machine, serta komunikasi backend.'),
 ('4. Website dan integrasi','Ade dan Yuddha: pemutakhiran prototipe web, penyimpanan telemetri aktual, ACK, dan riwayat proses.'),
 ('5. Pengujian menyeluruh','Seluruh anggota: uji berulang, gangguan, pengukuran capaian, dan perbaikan sistem.'),
 ('6. Dokumentasi akhir','Yuddha bersama seluruh anggota: logbook, laporan, diagram rangkaian, kode, dan video demonstrasi.')],[4.1,12.8])
 paragraph(d,'Tanggal dan durasi tiap tahap: [DISESUAIKAN DENGAN JADWAL PRAKTIKUM DAN BATAS PENGUMPULAN]. Anggaran tambahan: [DIISI SETELAH TIPE SENSOR, KEBUTUHAN DAYA, DAN HARGA KOMPONEN DITETAPKAN].')
 heading(d,'6.1 Kesesuaian dengan ketentuan project akhir',2)
 paragraph(d,'Rancangan menyediakan lebih dari tiga parameter monitoring, kontrol dari website, otomatisasi berbasis kondisi, backend/database, main dashboard dan sub-dashboard dalam satu alamat, historis/statistik, pengelolaan Excel/CSV, serta laporan PDF. Pemenuhan fungsi perangkat harus dibuktikan melalui integrasi dan pengujian robot asli. Rancangan dan perubahan lingkup dikonsultasikan melalui asistensi sesuai ketentuan praktikum.')
 heading(d,'6.2 Luaran yang direncanakan',2)
 paragraph(d,'Luaran meliputi prototipe CLARA terintegrasi, firmware dan kode website, dokumentasi rangkaian serta kalibrasi, dataset dan hasil pengujian, logbook, laporan akhir, dan video demonstrasi. Proposal ini menjadi acuan awal yang diperbarui setelah pemilihan komponen dan asistensi.')
 heading(d,'6.3 Acuan penyusunan',2)
 paragraph(d,'1. Ketentuan Project Akhir Pemrograman IoT, Semester Ganjil Tahun Akademik 2026/2027 (dokumen praktikum yang diberikan).\n2. Template Logbook Praktikum Pemrograman IoT Tahun 2026–2027 dan contoh C3_Logbook_Minggu_1.\n3. Kode CITRA terakhir, foto rangkaian, poster, dan video demonstrasi milik kelompok.\n4. Hasil pembahasan kelompok mengenai rancangan CLARA dan prototipe website lokal.',size=9.5)
 paragraph(d,'Bagian yang perlu difinalkan sebelum pengumpulan: minggu/tanggal logbook, dokumentasi dan masukan presentasi, tipe sensor, spesifikasi catu daya, objek uji, jadwal, anggaran, serta format tambahan dari ASLAB.',True,9.5)
 d.save(OUT/'C3_Draft_Proposal_Project_Akhir_CLARA.docx')

if __name__=='__main__':
 OUT.mkdir(parents=True,exist_ok=True)
 targets=[OUT/'C3_Logbook_CLARA_Minggu_[ISI].docx',OUT/'C3_Draft_Proposal_Project_Akhir_CLARA.docx']
 if any(p.exists() for p in targets): raise SystemExit('Output already exists. Preserve user edits; choose new filenames before regenerating.')
 make_logbook();make_proposal()
 for p in targets:
  d=Document(p)
  print(p, '\n paragraphs=',len(d.paragraphs),'tables=',len(d.tables),'sections=',len(d.sections),'bytes=',p.stat().st_size)
