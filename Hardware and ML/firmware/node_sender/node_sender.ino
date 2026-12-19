#include <SPI.h>
#include <LoRa.h>
#include <Wire.h>
#include <Adafruit_BMP280.h>
#include <DHT.h>
#include <TinyGPSPlus.h>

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

Adafruit_BMP280 bmp;
DHT dht(DHT_PIN, DHT22);
TinyGPSPlus gps;
HardwareSerial GPSSerial(2);

bool bmpOk = false;
uint32_t counter = 0;
int failStreak = 0;
unsigned long lastSend = 0;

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

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin(21, 22);
  bmpOk = bmp.begin(0x76) || bmp.begin(0x77);
  if (bmpOk) {
    bmp.setSampling(Adafruit_BMP280::MODE_NORMAL,
                    Adafruit_BMP280::SAMPLING_X2,
                    Adafruit_BMP280::SAMPLING_X16,
                    Adafruit_BMP280::FILTER_OFF,
                    Adafruit_BMP280::STANDBY_MS_1);
  }
  Serial.println(bmpOk ? "BMP280 ok" : "BMP280 NOT FOUND");
  dht.begin();
  analogReadResolution(12);
  GPSSerial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);
  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_NSS);
  while (!startLoRa()) { Serial.println("LoRa init failed, retrying"); delay(1000); }
  Serial.println("NODE ready");
}

void loop() {
  while (GPSSerial.available()) gps.encode(GPSSerial.read());

  if (millis() - lastSend < 2000) return;
  lastSend = millis();

  float t = bmpOk ? bmp.readTemperature() : NAN;
  float p = bmpOk ? bmp.readPressure() / 100.0 : NAN;
  float h = dht.readHumidity();
  float tDht = dht.readTemperature();
  int soil = analogRead(SOIL_PIN);
  int mq2 = analogRead(MQ2_PIN);

  bool fix = gps.location.isValid();
  double lat = fix ? gps.location.lat() : FIXED_LAT;
  double lng = fix ? gps.location.lng() : FIXED_LNG;
  int sats = gps.satellites.isValid() ? gps.satellites.value() : 0;

  // id,temp,hum,pres,soil,mq2,dhtTemp,lat,lng,sats,gpsFix
  char msg[150];
  snprintf(msg, sizeof(msg), "%lu,%.2f,%.1f,%.2f,%d,%d,%.2f,%.6f,%.6f,%d,%d",
           (unsigned long)counter, safe(t), safe(h), safe(p), soil, mq2, safe(tDht),
           lat, lng, sats, fix ? 1 : 0);
  Serial.print("sending: "); Serial.println(msg);

  LoRa.idle();
  bool ok = false;
  if (LoRa.beginPacket()) {
    LoRa.print(msg);
    ok = (LoRa.endPacket() == 1);
  }
  LoRa.sleep();

  if (ok) { Serial.println("sent"); failStreak = 0; counter++; }
  else {
    Serial.println("SEND FAILED");
    if (++failStreak >= 3) {
      Serial.println("resetting LoRa");
      LoRa.end(); delay(100); startLoRa(); failStreak = 0;
    }
  }
}