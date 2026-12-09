// Copy to config.h and fill in. config.h is gitignored: it holds credentials.
#pragma once

// ---- network ----
#define WIFI_SSID      "your-ssid"
#define WIFI_PASSWORD  "your-password"
// The RehabSense backend (uvicorn). Use the laptop's LAN IP, not localhost.
#define SERVER_HOST    "192.168.1.50"
#define SERVER_PORT    8000
// Transport. 0 = plain ws:// (bench / LAN development against uvicorn only).
// 1 = wss:// with server-certificate verification against SERVER_CA_PEM:
// REQUIRED for any deployed API, otherwise DEVICE_KEY crosses the network in
// cleartext. For a deployed API use SERVER_HOST "api.your-domain", port 443,
// and paste the PEM of the CA (root or intermediate) that issued its
// certificate, e.g. ISRG Root X1 for Let's Encrypt.
#define SERVER_USE_TLS 0
static const char SERVER_CA_PEM[] =
    "-----BEGIN CERTIFICATE-----\n"
    "...paste the issuing CA certificate here...\n"
    "-----END CERTIFICATE-----\n";
// Which session to stream into.
//   0 = auto-join (recommended): the board waits until a session is started
//       on the Hardware page and joins it by itself (a KNEE board joins the
//       newest session started for its leg). When that session ends it waits
//       for the next one. Upload once, never again per session.
//   N = always stream into session N (old behaviour).
#define SESSION_ID     0

// USB link: 1 = send the data through the USB cable to the computer
// (run firmware/usb_bridge.py there) instead of Wi-Fi. Use it when the
// hotspot is 5 GHz only: the ESP32 radio is 2.4 GHz only.
#define RS_USB_LINK 0

// ---- which leg this board is on ----
// Two-leg build: one identical board per leg. This line is the ONLY
// difference between the two uploads: 0 for the left-leg board, 1 for the
// right-leg board.
#ifndef RS_RIGHT_LEG
#define RS_RIGHT_LEG 0
#endif

// ---- identity ----
#if RS_RIGHT_LEG
#define DEVICE_ID        "rehabsense-knee-right"
#else
#define DEVICE_ID        "rehabsense-knee-left"
#endif
#define FIRMWARE_VERSION "knee-0.3.0"
// The per-device key issued by POST /api/devices/register (admin/technician).
// Only a registered device presenting its own key is recorded as LIVE
// hardware; without one, sessions are labelled UNVERIFIED.
#define DEVICE_KEY       ""

// ---- sampling ----
// Declared to the server, which measures the real rate and reports any
// mismatch. 100 Hz is comfortably within the ESP32 + Wi-Fi + JSON budget.
#define SAMPLE_RATE_HZ   100
#define SAMPLES_PER_PACKET 10

// ---- IMUs (both on one I2C bus) ----
#define I2C_SDA 21
#define I2C_SCL 22
// 100 kHz: reliable over the ~30-60 cm of wire a wearable needs; a 100 Hz
// read of both IMUs still takes only ~3 ms of each 10 ms tick.
#define I2C_HZ  100000
// AD0 -> GND = 0x68 (LEFT slot), AD0 -> 3V3 = 0x69 (RIGHT slot).
#define IMU_LEFT_ADDR  0x68
#define IMU_RIGHT_ADDR 0x69

// ---- limb layout: how the two IMUs are worn ----
// Pick ONE block.
//
// (a) KNEE -- the one-leg build: both IMUs on the same leg.
//     0x68 (AD0 -> GND) on the SHANK, 0x69 (AD0 -> 3V3) on the THIGH, one heel
//     FSR on that leg. The server reports that leg's knee angle.
//     The leg comes from RS_RIGHT_LEG above; the wiring is the same on both.
#define LIMB_LAYOUT          "KNEE"
#define IMU_LEFT_PLACEMENT   "SHANK"     // fixed for KNEE: 0x68 = shank
#define IMU_RIGHT_PLACEMENT  "THIGH"     // fixed for KNEE: 0x69 = thigh
#define FORCE_COUNT 1
static const int   FORCE_PINS[]  = {34};
#if RS_RIGHT_LEG
#define KNEE_LEG             "RIGHT"
static const char* FORCE_IDS[]   = {"heel_right"};
static const char* FORCE_SIDES[] = {"RIGHT"};
#else
#define KNEE_LEG             "LEFT"
static const char* FORCE_IDS[]   = {"heel_left"};
static const char* FORCE_SIDES[] = {"LEFT"};
#endif
//
// (b) BILATERAL -- one IMU per leg: 0x68 on the left shank, 0x69 on the right
//     shank, one heel FSR per leg. Comment out block (a) and use:
// #define LIMB_LAYOUT          "BILATERAL"
// #define KNEE_LEG             ""
// #define IMU_LEFT_PLACEMENT   "SHANK"
// #define IMU_RIGHT_PLACEMENT  "SHANK"
// #define FORCE_COUNT 2
// static const int   FORCE_PINS[]  = {34, 35};
// static const char* FORCE_IDS[]   = {"heel_left", "heel_right"};
// static const char* FORCE_SIDES[] = {"LEFT", "RIGHT"};   // or "null"

// ---- force channels ----
// ADC1 pins only (GPIO 32-39). ADC2 is unusable while Wi-Fi is on.
// Set FORCE_COUNT to 0 if no force sensor is fitted (keep one placeholder
// entry in each array above: C++ does not allow empty arrays).
static const char* FORCE_LOCATION = "HEEL";

// ---- optional battery divider (ADC1). -1 to disable. ----
#define BATTERY_ADC_PIN -1
#define BATTERY_DIVIDER 2.0f   // Vbat = Vadc * divider

// ---- status LED ----
#define LED_PIN 2
