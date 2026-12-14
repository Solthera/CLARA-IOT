# CLARA — ESP2 Connectivity, Low-Latency Web Keyboard Control & I2C Telemetry Plan

## Goal Description

Integrate **ESP2** ([firmware/esp2/esp2.ino](../firmware/esp2/esp2.ino)) with the **CLARA** backend and web dashboard so operators can:
1. **Control the 6-DOF robotic arm via Web Keyboard (Hold-to-Move)** with minimal WAN latency (~90 ms one-way over Cloudflare Tunnel), smooth 50 Hz local interpolation on ESP2, and a **500 ms deadman watchdog**.
2. **Enforce strict mutual exclusion between Web Control and PS4 Bluetooth:** when ESP2 is controlled from the Web (`manual` / `auto`), PS4 Bluetooth is disabled and cannot connect; when `gamepad` (PS4) mode is active, Web servo/jog controls are locked.
3. **Stream shared I2C sensor telemetry (GPIO 21 SDA / GPIO 22 SCL):** drive **PCA9685** (CH 0–5), read **INA226 / INA219** power metrics (1 Hz), and read **TCS34725** color detections on the same I2C bus, publishing live data to PostgreSQL and the web dashboard.

---

## User Review Required

> [!IMPORTANT]
> **ESP32 Flash Partition Scheme (`Huge APP 3MB`)**
> Because ESP2 keeps `PS4Controller.h` (Bluetooth Classic) alongside Wi-Fi + TLS (`wss://mqtt.farelfirdaus.site:443`), the default 1.3 MB app partition will overflow. Compiling and uploading ESP2 requires **`Huge APP (3MB No OTA/1MB SPIFFS)`** in Arduino IDE or `--fqbn esp32:esp32:esp32:PartitionScheme=huge_app` in `arduino-cli`.

> [!WARNING]
> **PCA9685 Channel Alignment (Breaking Change for Legacy CITRA Channels)**
> [firmware/esp2/esp2.ino](../firmware/esp2/esp2.ino) uses physical channels **0–5** (`0=Claw [0–90°]`, `1=Rotate`, `2=Wrist`, `3=Elbow`, `4=Shoulder`, `5=Base`), whereas legacy backend/UI code used even channels `0, 2, 4, 6, 8, 10`. This plan aligns backend validation, simulator, and UI controls to **CH 0–5** matching `esp2.ino`.

> [!NOTE]
> **Power Sensor Auto-Discovery (INA226 vs. INA219)**
> Since the exact INA chip/address wasn't recalled, `firmware/esp2/config.h` will default to **INA226** (matching `METRICS` in `server/domain.mjs`) with a 1-line switch for **INA219** and a built-in **I2C bus scanner** at boot that prints every detected device address on GPIO 21/22 to Serial Monitor (`115200`).

---

## Architecture & Low-Latency Data Flow

```mermaid
flowchart LR
  subgraph Web["Browser (/control · Manual Mode)"]
    KB["Keyboard Listener\nkeydown → dir ±1\n200ms keepalive\nkeyup/blur → dir 0"]
    CMD["Command Buttons\nMode / Home / Stop / Start"]
  end

  subgraph Server["Home Server (farel-server)"]
    JOG_API["POST /api/control/jog\n(In-memory auth, 0ms DB)"]
    CMD_API["POST /api/commands\n(PostgreSQL + ACK tracking)"]
    COL["esp2-telemetry.mjs\n(INA -> measurements\nTCS -> detections)"]
    MQ["Mosquitto Broker\nlocalhost:1883 / :9001"]
  end

  subgraph ESP2["ESP2 (WROOM-32 · Wi-Fi + BT Exclusive)"]
    MQTT["esp_mqtt_client\nwss://mqtt.farelfirdaus.site:443"]
    ARB["Mode Gate\nMANUAL/AUTO: BT OFF\nGAMEPAD: PS4 ON, Jog OFF"]
    LOOP["20ms (50Hz) Servo Loop\n+ 500ms Watchdog\nPCA9685 CH 0..5"]
    I2C["Shared I2C (GPIO 21/22)\nPCA9685 · INA · TCS34725"]
  end

  KB -->|"HTTPS HTTP/2"| JOG_API -->|"clara/esp2/jog (QoS 0)"| MQ
  CMD -->|"HTTPS"| CMD_API -->|"clara/esp2/cmd (QoS 1)"| MQ
  MQ <-->|"Cloudflare Tunnel WSS 443"| MQTT
  MQTT --> ARB --> LOOP --> I2C
  I2C -->|"1Hz Power + Color"| MQTT -->|"clara/esp2/telemetry"| MQ --> COL
```

### Mutual Exclusion Rules (Web vs. PS4)

| Active Mode | PS4 Bluetooth on ESP2 | Web Keyboard Jog / Manual Servo | Mode Switch / Stop from Web |
|---|---|---|---|
| `manual` | **Disabled (`PS4.end()`)** — cannot connect | **Allowed** (50 Hz local loop + 500 ms watchdog) | Allowed |
| `auto` | **Disabled (`PS4.end()`)** — cannot connect | Rejected (`409`) | Allowed |
| `gamepad` | **Enabled (`PS4.begin()`)** — PS4 owns servos | **Rejected (`409` at backend & ignored on ESP2)** | Allowed (switching back to `manual` disconnects PS4) |

---

## Proposed Changes

### 1. Mosquitto ACL (`deploy/mqtt/`)

#### [MODIFY] [deploy/mqtt/acl](../deploy/mqtt/acl)
- Grant `esp2` read access to `clara/esp2/jog`.
- Grant `backend` write access to `clara/esp2/jog`.
- Apply updated ACL to `acl.runtime` and reload `clara-mosquitto` so the new fast-path topic is live immediately.

---

### 2. Backend Fast-Path Jog & ESP2 Telemetry (`server/`)

#### [MODIFY] [server/domain.mjs](../server/domain.mjs)
- Update valid servo channels from `[0, 2, 4, 6, 8, 10]` to `[0, 1, 2, 3, 4, 5]` (matching `esp2.ino`: `0=Claw [0..90°]`, `1=Rotate`, `2=Wrist`, `3=Elbow`, `4=Shoulder`, `5=Base`).
- Add `home` to allowed `validateCommand` types (requires `manual` mode and `!running`).
- Add `JOG_JOINTS = ['claw', 'rotate', 'wrist', 'elbow', 'shoulder', 'base']` and `validateJog({ joint, dir })` where `dir ∈ {-1, 0, 1}` (or `joint: 'all', dir: 0` for stop-all).

#### [MODIFY] [server/mqtt/commands.mjs](../server/mqtt/commands.mjs)
- Add `TOPICS.jog = 'clara/esp2/jog'`.
- Export `publishJog({ joint, dir, ts })` publishing directly with `{ qos: 0, retain: false }` (zero PostgreSQL write).
- Extend `handleStatus()` to accept optional `links: { ps4, gamepadSupported }` so the dashboard accurately reflects PS4 connection state reported by ESP2.

#### [NEW] `server/mqtt/esp2-telemetry.mjs`
- Subscribe to `clara/esp2/telemetry`.
- Validate & insert INA power readings (`voltage`, `current`, `power`, `energy`) into `measurements` (`source = 'device'`, `device_id = 'CLARA-ESP2'`).
- Validate & insert TCS34725 color readings (`r`, `g`, `b`, `color_raw`, `exposure`) into `detections` using existing `colorToBin()` so `/monitoring` and `/monitoring/color` populate automatically from ESP2.

#### [MODIFY] [server/index.mjs](../server/index.mjs)
- Wire `esp2TelemetryCollector` into the MQTT message dispatcher.
- Add `POST /api/control/jog`:
  - Requires authenticated `admin` session (no DB command queue lock).
  - Rejects with `409` if `state.mode !== 'manual'` or `state.running` (enforcing mutual exclusion with `gamepad` and `auto`).
  - If `source === 'device'`: calls `commandBridge.publishJog(...)` immediately and returns `{ ok: true, transport: 'mqtt' }`.
  - If `source === 'simulator'`: applies a smooth step update directly to `states.simulator.angles` so keyboard control can also be tested offline without hardware!
- Support `home` command in simulator and align simulator channel indices `0..5`.

---

### 3. Web Keyboard Control UI (`src/`)

#### [MODIFY] [src/pages/RobotControlsPage.tsx](../src/pages/RobotControlsPage.tsx)
- Align `joints` array to `esp2.ino` (`CH 0` Claw `0–90°`, `CH 1` Rotate, `CH 2` Wrist, `CH 3` Elbow, `CH 4` Shoulder, `CH 5` Base).
- Add a clean **Keyboard control (Hold-to-Move)** card inside the `Manual` tab:
  - Toggle button: **Enable keyboard control** (auto-disabled when not in `Manual` mode, when viewer, or when offline; ignores keystrokes while typing in inputs).
  - Interactive keycap map (`A/D` Base, `W/S` Shoulder, `I/K` Elbow, `J/L` Wrist, `Q/E` Rotate, `O/P` Claw, `H` Home, `Space` Stop) with live active-key highlights.
  - Hold-to-move engine:
    - `keydown` (non-repeat) → `POST /api/control/jog { joint, dir: ±1 }`
    - `200 ms` keepalive interval while key is held
    - `keyup` / `window.blur` / tab hidden → `POST /api/control/jog { joint, dir: 0 }`
    - `H` → sends `home` command; `Space` → sends `stop` command.
- Display clear mutual-exclusion note in both `Manual` and `PS4 controller` tabs explaining that PS4 Bluetooth is disabled while Web control is active and vice versa.

#### [MODIFY] [src/pages/DiagnosticsPage.tsx](../src/pages/DiagnosticsPage.tsx)
- Update servo channel dropdown from `0, 2, 4, 6, 8, 10` to `0..5` matching `esp2.ino`.

#### [MODIFY] [src/styles/pages.css](../src/styles/pages.css)
- Add Clean Minimalist SaaS styles for the Keyboard Control keycap grid, active pressed-key states, and live watchdog/latency indicator.

---

### 4. ESP2 Firmware (`firmware/esp2/`)

#### [NEW] `firmware/esp2/config.h`
- I2C pins (`SDA=21`, `SCL=22`), `PCA9685_ADDR=0x40`, `TCS_ADDR=0x29`, configurable `POWER_SENSOR_INA226` (default `1`) / `INA219` + `INA_ADDR` (`0x41` default, auto-detected by I2C scanner if `0x40`/`0x41`/`0x44`/`0x45`).
- Servo channels `0..5`, angle limits (`Claw 0..90°`, others `0..180°`), `STEP_SIZE=1`, `UPDATE_INTERVAL_MS=20`, `JOG_WATCHDOG_MS=500`.
- TCS34725 hue/neutral thresholds copied from [firmware/tcs-backup/README.md](../firmware/tcs-backup/README.md).
- MQTT broker URI `wss://mqtt.farelfirdaus.site:443` and topic constants (`clara/esp2/cmd`, `clara/esp2/jog`, `clara/esp2/ack`, `clara/esp2/status`, `clara/esp2/telemetry`).

#### [NEW] `firmware/esp2/secrets.h.example`
- Template for `WIFI_SSID`, `WIFI_PASS`, `MQTT_USER="esp2"`, `MQTT_PASS`.

#### [MODIFY] [firmware/esp2/esp2.ino](../firmware/esp2/esp2.ino)
- Keep all existing PCA9685 servo movement & PS4 stick logic (`stepSize=1`, `20ms` interval, `Triangle` Home, `L2/R2` Claw).
- Add **I2C Scanner** on `Wire.begin(21, 22)` at boot.
- Add **Wi-Fi + NTP + `esp_mqtt_client` (`wss://` + `esp_crt_bundle_attach`)** with LWT `offline` retained status.
- Implement **strict mutual exclusion**:
  - Boot default: `MODE_MANUAL` (PS4 Bluetooth **OFF**, Web keyboard ready).
  - On `mode: "gamepad"` command → stop jog, call `PS4.begin()`, publish status with `links.gamepadSupported: true, links.ps4: <connected>`.
  - On `mode: "manual"` or `"auto"` command → call `PS4.end()` (disconnects & blocks PS4), publish updated retained status.
- Implement **500 ms Deadman Watchdog** on `clara/esp2/jog`: any active `jogDir[i]` auto-zeroes if `millis() - lastJogMs > 500`.
- Integrate **INA power monitoring** (1 Hz `voltage`, `current`, `power`, `energy`) and **TCS34725 color module** (adapted from `firmware/tcs-backup/tcs34725-module.ino.txt`) publishing to `clara/esp2/telemetry`.

#### [NEW] `firmware/esp2/README.md`
- Library list (`Adafruit PWM Servo Driver`, `Adafruit TCS34725`, `INA226_WE` / `Adafruit INA219`, `PS4Controller`), **`Huge APP (3MB No OTA/1MB SPIFFS)`** board configuration, I2C wiring table, and Serial Monitor diagnostics guide.

---

## Verification Plan

### Automated Tests
1. **Backend & Unit Tests:**
   ```bash
   set -a && . ./.env && set +a && npm test
   ```
   Add/update unit tests covering `validateJog`, `POST /api/control/jog` (including `409` rejection when in `gamepad` mode), `home` command, CH `0..5` validation, and `esp2-telemetry` ingestion.
2. **Mosquitto ACL Verification:**
   Verify `backend` can publish to `clara/esp2/jog`, `esp2` can subscribe to `clara/esp2/jog`, and `esp1` / anonymous are denied.
3. **Frontend Build & Playwright E2E:**
   ```bash
   npm run build
   ```
   Update and run Playwright tests for updated channel labels (`CH 0`–`CH 5`) and Keyboard Control toggle/mutual-exclusion UI.
4. **Firmware Compilation Check (if `arduino-cli` is available):**
   ```bash
   arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=huge_app firmware/esp2
   ```

### Manual Verification (Hardware on Desk)
1. Flash `firmware/esp2/esp2.ino` with `Huge APP (3MB)` partition and open Serial Monitor (`115200`).
2. Confirm the boot I2C scanner lists PCA9685 (`0x40`), TCS34725 (`0x29`), and the INA sensor address.
3. In Web `/control` → `Manual` mode: enable Keyboard Control, hold `A`/`D`/`W`/`S` and confirm smooth servo motion, immediate stop on key release, and automatic stop within 500 ms if Wi-Fi is interrupted. Confirm PS4 controller **cannot** connect while in Manual mode.
4. Switch to `PS4 controller` mode in Web → press PS button on controller → confirm PS4 connects and moves arm, while Web keyboard controls are locked.
5. Check `/monitoring` and `/monitoring/color` to verify live INA power and TCS34725 color telemetry from ESP2.
