# Walkthrough Phase 2: Kontrol Keyboard ESP2, Mutual Exclusion PS4, & Telemetri I2C

## Ringkasan Perubahan

1. **Jalur Cepat Jog Keyboard (`POST /api/control/jog` -> `clara/esp2/jog` QoS 0)**
   - [server/domain.mjs](file:///home/farel/CLARA-IOT/server/domain.mjs): Penyelarasan kanal servo `0..5` (`Gripper/Capit` 0–90°, `Rotate`, `Wrist`, `Elbow`, `Shoulder`, `Base` 0–180°), `HOME_ANGLES`, validasi perintah `home`, dan `validateJog()`.
   - [server/mqtt/client.mjs](file:///home/farel/CLARA-IOT/server/mqtt/client.mjs): Mendukung parameter `qos` per publish (`qos = 0` untuk jog).
   - [server/mqtt/commands.mjs](file:///home/farel/CLARA-IOT/server/mqtt/commands.mjs): `publishJog({ joint, dir })` ke `clara/esp2/jog` (QoS 0, payload `{j, d, t}`) dan sinkronisasi `deviceLinks` (`ps4`, `gamepadSupported`) dari `clara/esp2/status`.
   - [server/index.mjs](file:///home/farel/CLARA-IOT/server/index.mjs): Endpoint `POST /api/control/jog`, penyesuaian index simulator `s.angles[p.channel]` + `home`, serta registrasi collector telemetri ESP2.
   - [deploy/mqtt/acl](file:///home/farel/CLARA-IOT/deploy/mqtt/acl): Menambahkan izin `backend` write dan `esp2` read pada `clara/esp2/jog`.

2. **Telemetri ESP2 (`clara/esp2/telemetry`)**
   - [server/mqtt/esp2-telemetry.mjs](file:///home/farel/CLARA-IOT/server/mqtt/esp2-telemetry.mjs): Menerima data daya INA226/INA219 (`v`, `i`, `p`, `e`) ke tabel `measurements` dan data warna TCS34725 (`r`, `g`, `b`, `color_raw`, `exposure`) ke tabel `detections`.

3. **Frontend (Hold-to-Move & Penyelarasan Kanal CH 0–5)**
   - [src/components/KeyboardControl.tsx](file:///home/farel/CLARA-IOT/src/components/KeyboardControl.tsx): Panel kontrol keyboard Hold-to-Move (`A/D`, `W/S`, `I/K`, `J/L`, `Q/E`, `O/P`, `H` Home, `Space` Stop) dengan keepalive 200 ms dan pelepasan otomatis saat `keyup`/`blur`/`visibilitychange`.
   - [src/pages/RobotControlsPage.tsx](file:///home/farel/CLARA-IOT/src/pages/RobotControlsPage.tsx) & [src/pages/DiagnosticsPage.tsx](file:///home/farel/CLARA-IOT/src/pages/DiagnosticsPage.tsx): Kanal diselaraskan ke `CH 0..5` (Gripper 0–90° di CH0 hingga Base di CH5) + catatan mutual exclusion Web vs PS4.

4. **Firmware ESP2**
   - [firmware/esp2/config.h](file:///home/farel/CLARA-IOT/firmware/esp2/config.h), [firmware/esp2/secrets.h.example](file:///home/farel/CLARA-IOT/firmware/esp2/secrets.h.example), [firmware/esp2/README.md](file:///home/farel/CLARA-IOT/firmware/esp2/README.md), dan [firmware/esp2/esp2.ino](file:///home/farel/CLARA-IOT/firmware/esp2/esp2.ino):
     - Wi-Fi + NTP + MQTT `wss://` (`esp_crt_bundle_attach`, LWT offline).
     - Watchdog jog 500 ms pada loop 20 ms.
     - Mutual exclusion ketat: boot di `manual` (`PS4` mati), `gamepad` memanggil `PS4.begin()`, kembali ke `manual`/`auto` memanggil `PS4.end()`.
     - I2C scanner saat boot, pembacaan INA226 (default, bisa ganti ke INA219 lewat `#define USE_INA226 0`), dan modul TCS34725.

## Hal Penting Sebelum Flash ESP2
- Salin `firmware/esp2/secrets.h.example` ke `firmware/esp2/secrets.h` dan isi kredensial Wi-Fi + akun MQTT `esp2`.
- Kompilasi wajib memakai partisi **`huge_app`** (`--fqbn esp32:esp32:esp32:PartitionScheme=huge_app`).
- Pastikan alamat I2C INA tidak bentrok dengan PCA9685 (`0x40`); `config.h` memakai `INA_ADDR 0x41` secara default.
- Pastikan lampu penerangan TCS34725 tersedia karena `PIN_LED` sebelumnya ada di ESP1.
