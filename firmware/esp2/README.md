# Firmware ESP2 (Robot Arm + Gateway + INA + TCS34725)

## Persiapan
1. Salin `secrets.h.example` menjadi `secrets.h` dan isi kredensial WiFi (2.4 GHz) serta akun MQTT `esp2` dari `deploy/mqtt/.secrets.txt`.
2. **Skema Partisi Wajib `huge_app`**: Karena memakai WiFi + TLS (`wss://`) + Bluetooth Classic (`PS4Controller`), pilih Partition Scheme **Huge APP (3MB No OTA/1MB SPIFFS)** atau kompilasi dengan:
   `--fqbn esp32:esp32:esp32:PartitionScheme=huge_app`
3. **Bentrok Alamat I2C (`0x40`)**: PCA9685 dan INA226 sama-sama memakai alamat default `0x40`. Pastikan alamat INA sudah digeser (misal jumper A0 → `0x41` sesuai `INA_ADDR` di `config.h`) atau cek hasil I2C scanner di Serial Monitor saat boot.
4. **Lampu TCS34725**: `PIN_LED` sebelumnya berada di ESP1 (GPIO 4). Pastikan lampu penerangan objek dipindahkan bersama sensor TCS34725 atau gunakan penerangan tetap agar auto-exposure tidak mentok.
5. **Mutual Exclusion Web vs PS4**: ESP2 boot dalam mode `manual` (Bluetooth PS4 mati). Mengaktifkan mode `gamepad` dari web akan menyalakan `PS4.begin()`, sedangkan berpindah kembali ke `manual`/`auto` akan memanggil `PS4.end()`.
