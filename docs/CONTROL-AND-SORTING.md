# CLARA: controls and sorting architecture

Updated 28 November 2026.

## Three mutually exclusive modes

| Website | API mode | Control owner |
|---|---|---|
| Manual | `manual` | Website sends individual joint angles, 0–180° |
| PS4 controller | `gamepad` | Existing PS4 firmware controls the joints |
| Autonomous | `auto` | Firmware runs a fixed-pickup, color-directed sequence |

Changing the visible tab does not change the active robot mode. Use **Activate** and wait for execution/telemetry. Backend rejects manual servo commands outside Manual mode and autonomous starts outside Autonomous mode. Stop before changing mode.

The PS4 browser preview uses the Gamepad API and sends **no robot commands**. A controller connected to the computer is distinct from one connected to the ESP32. Stick/button-to-joint mappings remain unassigned until the existing `.ino` is supplied. The device must report `links.gamepadSupported: true` before the website can request PS4 mode. Simulator mode selection works, but browser gamepad input does not drive the simulator.

## Proposed hardware topology

```text
Color sensor + box-presence sensor
                 │
           ESP32 · 02 (sensor station)
                 │ ESP-NOW
           ESP32 · 01 (CLARA robot) ← Bluetooth ← PS4
                 ├─ PCA9685 → six servos
                 └─ Wi-Fi / HTTP → CLARA backend → website
```

ESP32 · 02 stays at the single fixed pickup point. ESP32 · 01 owns motion and is the HTTP gateway for its readings and forwarded station state. Station packets must not command motion in Manual or PS4 mode.

Proposed sequence: detect a stationary box → classify color → transmit a unique detection packet → robot accepts only when ready and Autonomous → pick up → move to destination → release → return → wait for the station to clear before accepting another box.

Firmware still needs packet IDs, acknowledgements, retry deduplication, station-clear rearming, stale-packet expiry, and tested disconnect/stop behavior. ESP-NOW and Wi-Fi channel coexistence must be checked on the chosen boards. These are integration requirements, not existing firmware claims.

## Sorting rules

- Accepted colors: **blue, red, yellow**.
- Blue → upper left; red → upper right are the user's example locations, editable as layout labels.
- Yellow remains **Not assigned** until the group chooses its position.
- Unknown includes green, black, and unreadable/ambiguous classifications.
- Recommended final behavior: **dedicated reject tray**. Do not return an unknown box to the pickup loop.
- Before a reject tray exists: **hold at pickup**, do not grip, ask the operator to remove the box. This is the initial policy.

The destination editor persists descriptive labels and the unknown policy. It does not program physical poses or send routes to firmware. The simulator uses example joint poses and applies the saved unknown policy; device firmware must implement calibrated routes and policy. Adding a destination label is not calibration.

A completed reject movement uses `status: completed`, `disposition: rejected`. A normal route uses `disposition: sorted`; interrupted movements use `status: failed`. Held boxes are not completed cycles. Existing records retain their original categories and default to `sorted`; historical green records are not reclassified.

## Sensor choice

“Presence” means box detection, not attendance. The UI labels it **Box detected**. An IR break-beam can suit a fixed station because it detects beam interruption; reflective IR may respond differently to dark surfaces. A short-range distance/ToF sensor is another option depending on mounting and box size. Test blue, red, yellow, green, and black samples before choosing thresholds.

Yellow is a classified color, not another RGB channel. Keep raw red/green/blue readings and classify after calibration under consistent lighting. Ambiguous readings should become Unknown rather than a guessed accepted color.

## Implemented now

- Three-mode UI and backend validation; manual angle commands and simulator execution.
- PS4 browser preview; separate firmware-reported connection state.
- Persisted destination plan; simulated box injection for all six categories.
- Simulator hold-before-pickup and reject routing; explicit rejection results.
- Optional firmware-reported station, ESP-NOW, and PS4 links.

## Required for physical integration

1. Existing PS4 `.ino`, board models, and Bluetooth library.
2. Sensor models and mounting dimensions.
3. Actual pickup/tray positions, including yellow and reject.
4. Calibrated six-joint poses and mechanical limits.
5. ESP-NOW packet/ACK protocol and robot-side state machine.

The website is not evidence of completed hardware integration.
