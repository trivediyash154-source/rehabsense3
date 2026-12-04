// RehabSense wiring test -- run this BEFORE the main firmware.
//
// Checks the one-leg build (KNEE layout) on the bench, without Wi-Fi or the
// server:
//   * scans the I2C bus: you must see 0x68 (shank, AD0->GND) AND 0x69 (thigh, AD0->3V3)
//   * reads each MPU6050's WHO_AM_I register
//   * then prints, 5 times a second, the tilt of each IMU and the FSR reading,
//     so you can move one part at a time and see that the right number changes.
//
// Board: "ESP32 Dev Module". Serial Monitor: 115200 baud.

#include <Wire.h>
#include <math.h>

const int SDA_PIN = 21;   // D21
const int SCL_PIN = 22;   // D22
const int FSR_PIN = 34;   // D34 (ADC1: still works when Wi-Fi is on)

const uint8_t ADDR[2] = {0x68, 0x69};
const char* NAME[2] = {"SHANK IMU (0x68, AD0 to GND)", "THIGH IMU (0x69, AD0 to 3V3)"};
bool present[2] = {false, false};

bool readRegs(uint8_t addr, uint8_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)addr, (int)n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

void wake(uint8_t addr) {
  Wire.beginTransmission(addr);
  Wire.write(0x6B);   // PWR_MGMT_1
  Wire.write(0x00);   // wake up (defaults: +-2 g)
  Wire.endTransmission();
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(100000);
  analogReadResolution(12);
  analogSetPinAttenuation(FSR_PIN, ADC_11db);

  Serial.println();
  Serial.println("=== RehabSense wiring test ===");
  int found = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.printf("I2C device found at 0x%02X\n", a);
      found++;
    }
  }
  if (found == 0) {
    Serial.println("NO I2C DEVICE. Check: VCC to 3V3, GND to GND, SDA to D21, SCL to D22,");
    Serial.println("and that the breadboard + / - rails are connected along their whole length.");
  }
  for (int i = 0; i < 2; i++) {
    uint8_t who = 0;
    if (readRegs(ADDR[i], 0x75, &who, 1)) {
      present[i] = true;
      wake(ADDR[i]);
      Serial.printf("%s: OK, WHO_AM_I = 0x%02X%s\n", NAME[i], who,
                    who == 0x68 ? "" : "  (not 0x68: a clone chip, usually fine)");
    } else {
      Serial.printf("%s: NOT FOUND\n", NAME[i]);
    }
  }
  if (present[0] && !present[1]) {
    Serial.println("Only 0x68: the thigh IMU's AD0 is not reaching 3V3 (or the thigh IMU is not wired).");
  }
  if (!present[0] && present[1]) {
    Serial.println("Only 0x69: the shank IMU's AD0 is not reaching GND (or the shank IMU is not wired).");
  }
  Serial.println("Now move ONE part at a time: tilt the shank IMU, tilt the thigh IMU, press the FSR.");
  Serial.println("FSR: about 0 when untouched, rises when pressed. Stuck at 4095 = resistor missing.");
  Serial.println();
}

float tiltDeg(uint8_t addr) {
  uint8_t b[6];
  if (!readRegs(addr, 0x3B, b, 6)) return NAN;
  float ax = (int16_t)((b[0] << 8) | b[1]) / 16384.0f;
  float ay = (int16_t)((b[2] << 8) | b[3]) / 16384.0f;
  float az = (int16_t)((b[4] << 8) | b[5]) / 16384.0f;
  float n = sqrtf(ax * ax + ay * ay + az * az);
  if (n < 0.2f) return NAN;
  float c = az / n;
  if (c > 1.0f) c = 1.0f;
  if (c < -1.0f) c = -1.0f;
  return acosf(c) * 180.0f / (float)M_PI;   // angle of the board from flat
}

void loop() {
  float t0 = present[0] ? tiltDeg(ADDR[0]) : NAN;
  float t1 = present[1] ? tiltDeg(ADDR[1]) : NAN;
  int raw = analogRead(FSR_PIN);
  Serial.printf("shank tilt %6.1f deg | thigh tilt %6.1f deg | FSR raw %4d (%.2f)\n",
                t0, t1, raw, raw / 4095.0f);
  delay(200);
}
