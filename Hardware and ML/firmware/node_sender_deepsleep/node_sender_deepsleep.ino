// PROMETHEUS X node with DEEP SLEEP
// Wakes up, reads all sensors, sends ONE LoRa packet, then deep-sleeps.
// Adaptive: sleeps long when conditions are calm, wakes often when it is hot/dry or smoke is seen.
// Same packet format as sender.ino, so the receiver, the bridge and app.py need no change.
#include <SPI.h>
#include <LoRa.h>
#include <Wire.h>
#include <Adafruit_BMP280.h>
#include <DHT.h>
#include <TinyGPSPlus.h>
#include "esp_sleep.h"

#define LORA_SCK  18
#define LORA_MISO 19
#define LORA_MOSI 23
#define LORA_NSS   5
#define LORA_RST  14
#define LORA_DIO0 26
#define DHT_PIN    4
#define SOIL_PIN  34
#define MQ2_PIN   35
#define GPS_RX    16
#define GPS_TX    17

// Fixed location used when the GPS has no fix (change to the venue's coordinates)
#define FIXED_LAT 28.209600
#define FIXED_LNG 83.985600

// ---------- SLEEP SETTINGS ----------
// DEMO values so the website keeps updating during the presentation.
// For a real forest deployment use e.g. NORMAL 600 s (10 min) and ALERT 60 s.
#define SLEEP_NORMAL_S   20     // calm conditions
#define SLEEP_ALERT_S     5     // hot / dry / smoke: report often ("Stage 2 awake")
// local alert rules (the ML risk runs on the laptop; the node only uses simple thresholds)
#define ALERT_TEMP_C     35.0
#define ALERT_HUM_PCT    35.0
#define ALERT_MQ2_RAW  2500     // raw ADC; your normal air is roughly 100-1500
#define GPS_LISTEN_MS  1500     // how long to read the GPS after waking
// ------------------------------------

Adafruit_BMP280 bmp;
DHT dht(DHT_PIN, DHT22);
TinyGPSPlus gps;
HardwareSerial GPSSerial(2);

// RTC memory survives deep sleep (normal variables are reset on every wake)
RTC_DATA_ATTR uint32_t counter = 0;
RTC_DATA_ATTR uint32_t bootCount = 0;
RTC_DATA_ATTR double lastLat = FIXED_LAT;
RTC_DATA_ATTR double lastLng = FIXED_LNG;
RTC_DATA_ATTR bool haveLastFix = false;

float safe(float v) { return isnan(v) ? -999.0 : v; }

bool startLoRa() {
  LoRa.setPins(LORA_NSS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(433E6)) return false;
  LoRa.setSpreadingFactor(7);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.setSyncWord(0x12);
  LoRa.setTxPower(14);
  LoRa.enableCrc();
  return true;
}

void goToSleep(uint32_t seconds) {
  Serial.printf("awake %lu ms, deep sleep for %lu s\n", millis(), (unsigned long)seconds);
  Serial.flush();
  LoRa.sleep();                                   // radio into its own sleep mode (~1 uA)
  esp_sleep_enable_timer_wakeup((uint64_t)seconds * 1000000ULL);
  esp_deep_sleep_start();                         // never returns; the ESP32 restarts at setup()
}

void setup() {
  Serial.begin(115200);
  bootCount++;
  Serial.printf("\nwake #%lu (%s)\n", (unsigned long)bootCount,
                esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_TIMER ? "timer" : "power on");

  Wire.begin(21, 22);
  bool bmpOk = bmp.begin(0x76) || bmp.begin(0x77);
  if (bmpOk) {
    // forced mode: one measurement on request, then the sensor sleeps
    bmp.setSampling(Adafruit_BMP280::MODE_FORCED,
                    Adafruit_BMP280::SAMPLING_X2,
                    Adafruit_BMP280::SAMPLING_X16,
                    Adafruit_BMP280::FILTER_OFF,
                    Adafruit_BMP280::STANDBY_MS_1);
  }
  dht.begin();
  analogReadResolution(12);
  GPSSerial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);

  // listen to the GPS for a moment (it stays powered, so it keeps its fix while we sleep)
  unsigned long t0 = millis();
  while (millis() - t0 < GPS_LISTEN_MS) {
    while (GPSSerial.available()) gps.encode(GPSSerial.read());
  }
  bool fix = gps.location.isValid() && gps.location.age() < 5000;
  if (fix) { lastLat = gps.location.lat(); lastLng = gps.location.lng(); haveLastFix = true; }
  int sats = gps.satellites.isValid() ? gps.satellites.value() : 0;
  // no fix now: use the last real fix if we ever had one, otherwise the fixed location
  double lat = fix ? lastLat : (haveLastFix ? lastLat : FIXED_LAT);
  double lng = fix ? lastLng : (haveLastFix ? lastLng : FIXED_LNG);

  // sensors (the DHT22 needs a moment after the ESP32 wakes; the GPS wait above covers it)
  float t = NAN, p = NAN;
  if (bmpOk && bmp.takeForcedMeasurement()) {
    t = bmp.readTemperature();
    p = bmp.readPressure() / 100.0;
  }
  float h = dht.readHumidity();
  float tDht = dht.readTemperature();
  if (isnan(h)) { delay(300); h = dht.readHumidity(); tDht = dht.readTemperature(); }
  int soil = analogRead(SOIL_PIN);
  int mq2 = analogRead(MQ2_PIN);

  // id,temp,hum,pres,soil,mq2,dhtTemp,lat,lng,sats,gpsFix   (same as sender.ino)
  char msg[150];
  snprintf(msg, sizeof(msg), "%lu,%.2f,%.1f,%.2f,%d,%d,%.2f,%.6f,%.6f,%d,%d",
           (unsigned long)counter, safe(t), safe(h), safe(p), soil, mq2, safe(tDht),
           lat, lng, sats, fix ? 1 : 0);
  Serial.print("sending: "); Serial.println(msg);

  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_NSS);
  bool ok = false;
  for (int attempt = 0; attempt < 3 && !ok; attempt++) {
    if (!startLoRa()) { delay(200); continue; }
    if (LoRa.beginPacket()) {
      LoRa.print(msg);
      ok = (LoRa.endPacket() == 1);
    }
  }
  if (ok) { Serial.println("sent"); counter++; }
  else Serial.println("SEND FAILED (will try again next wake)");

  // adaptive sleep: wake often when it looks dangerous
  float temp = !isnan(t) ? t : tDht;
  bool alert = (!isnan(temp) && temp >= ALERT_TEMP_C) ||
               (!isnan(h) && h <= ALERT_HUM_PCT) ||
               (mq2 >= ALERT_MQ2_RAW);
  if (alert) Serial.println("ALERT conditions: short sleep");
  goToSleep(alert ? SLEEP_ALERT_S : SLEEP_NORMAL_S);
}

void loop() {
  // never reached: the node restarts in setup() after every deep sleep
}
