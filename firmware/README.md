# RehabSense dual-IMU firmware (protocol v2)

**Status:** see docs/HARDWARE_VALIDATION_STATUS.md. The JSON frame code
(`rs_frames.h`) is compiled on the host and its output checked against the
canonical schema by `backend/tests/test_protocol_conformance.py`. The sketch
has **not been run on physical hardware**.

Design: a FreeRTOS sampling task (fixed rate, `vTaskDelayUntil`) reads both
IMUs in the same tick with one timestamp and pushes into a lock-free ring;
`loop()` handles networking. Network stalls drop the newest samples (the
`seq` gap shows it) rather than distorting sample timing. An IMU that keeps
failing is re-initialised; until then it is sent as `null`.

## Hardware

| Part | Connection |
|---|---|
| ESP32 DevKit | — |
| MPU6050 LEFT (GY-521) | SDA→GPIO21, SCL→GPIO22, VCC→3V3, AD0→GND (0x68) |
| MPU6050 RIGHT (GY-521) | same bus, AD0→3V3 (0x69) |
| FSR402 ×N | 3V3 → FSR → ADC1 pin (32–39) + 10 kΩ to GND |

`RehabSense-BOM.xlsx` describes the earlier per-leg design (two ESP32s, four
IMUs). This build needs one ESP32 and two MPU6050s. On the I2C bus the two IMUs
then sit one per leg, so the IMU cables are longer; use shielded cable and keep
the bus at 400 kHz or lower.

### One-leg build (KNEE layout)

Both IMUs on the same leg; `config.example.h` ships with this layout.

| Part | Connection |
|---|---|
| ESP32 DevKit V1 | powered over its USB port (power bank); nothing on VIN |
| MPU6050 SHANK (GY-521) | VCC→3V3, GND→GND, SDA→GPIO21, SCL→GPIO22, **AD0→GND** (0x68) |
| MPU6050 THIGH (GY-521) | same four lines (shared), **AD0→3V3** (0x69) |
| FSR (heel, same leg) | one leg→3V3, other leg→GPIO34; **10 kΩ GPIO34→GND** |
| XDA, XCL, INT | not connected |

3V3, GND, SDA and SCL are shared, so join them on a small breadboard (or
solder Y-joints). The I2C scanner must show **0x68 and 0x69**. In `config.h`
keep `LIMB_LAYOUT "KNEE"`; `RS_RIGHT_LEG` picks the leg (0 = left, 1 = right).

### Two-leg build: two identical one-leg modules

One module per leg, wired **exactly the same** (table above). The only
difference is one line at upload time:

| Board | `config.h` | Device id | Joins |
|---|---|---|---|
| left leg | `#define RS_RIGHT_LEG 0` | `rehabsense-knee-left` | the LEFT session of a two-leg recording |
| right leg | `#define RS_RIGHT_LEG 1` | `rehabsense-knee-right` | the RIGHT session |

Both boards use `SESSION_ID 0` (auto-join). In the UI choose **Hardware → Two
legs + compare → Start two-leg recording**: the server opens one session per
leg (`POST /api/sessions/pair`) and each board joins its own leg's session
within about 3 seconds (`/ws/ingest/v2/auto`). Each leg calibrates and counts
repetitions on its own; the page compares the two legs live and after **End
both legs** (`GET /api/sessions/{id}/pair-comparison`: per-metric difference,
asymmetry and limb symmetry index).

## Build

1. Arduino IDE → Boards Manager → install **esp32 by Espressif**.
2. Library Manager → install **WebSockets** by Markus Sattler.
3. `cp config.example.h config.h` and fill in Wi-Fi and the server LAN IP. Leave
   `SESSION_ID 0` (auto-join) and set `RS_RIGHT_LEG` for the leg.
4. Run an I2C scanner first; you must see **0x68 and 0x69**.
5. Flash, open the serial monitor at 115200 baud.

## Register the device (once)

An admin or technician registers the board so its data counts as hardware:

```bash
curl -X POST http://<server>:8000/api/devices/register -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" -d '{"device_id": "rehabsense-knee-left"}'
```

Put the returned `device_key` in `config.h` (`DEVICE_KEY`). Without it the
device still streams, but its sessions are labelled `UNVERIFIED` and never
count as hardware evidence or training data.

A production API (`ENVIRONMENT=production`) refuses unregistered devices
outright (`DEVICE_NOT_REGISTERED`).

## Deployed API: use TLS

`SERVER_USE_TLS 0` (plain `ws://`) is for a bench API on your LAN only. For a
deployed API set `SERVER_USE_TLS 1`, `SERVER_HOST "api.your-domain"`,
`SERVER_PORT 443` and paste the issuing CA's PEM into `SERVER_CA_PEM`; the
board then verifies the server certificate and the device key never travels
in cleartext. Both variants compile cleanly (esp32 core 3.3.12, WebSockets
2.7.2); the TLS handshake has **not** been tested on a physical board.

## Use

1. In the RehabSense UI: **Hardware → One leg → Wait for real ESP32** (tick
   *Research recording* for data collection), or **Two legs + compare → Start
   two-leg recording** for both legs.
2. Power the board(s). With `SESSION_ID 0` a board joins the newest session
   waiting for its leg by itself (sessions started in the last 3 hours; a
   one-board session only within 15 minutes of starting and before any device
   streamed into it). With a fixed `SESSION_ID N` it always streams into N.
3. Follow the LED, which mirrors the server's calibration phase:
   double flash = sensor health check, solid = stand still in the neutral
   position, fast blink = a few slow repetitions, off = calibrated and
   streaming, very fast blink = calibration failed (press Recalibrate).
4. End the session in the UI; the device receives `SESSION_ENDED`. With
   `SESSION_ID 0` it goes back to waiting for the next session (no reset, no
   reflash); with a fixed id it halts until reset.

The server measures the real sampling rate, loss, drift and per-IMU health and
shows them on the Hardware page. Any mismatch is reported, never hidden.
