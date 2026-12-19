#include <SPI.h>
#include <LoRa.h>

#define LORA_SCK  18
#define LORA_MISO 19
#define LORA_MOSI 23
#define LORA_NSS   5
#define LORA_RST  14
#define LORA_DIO0 26

unsigned long lastPacket = 0;
unsigned long lastBeat = 0;
int maxNoise = -200;

void setup() {
  Serial.begin(115200);
  delay(500);
  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_NSS);
  LoRa.setPins(LORA_NSS, LORA_RST, LORA_DIO0);
  while (!LoRa.begin(433E6)) { Serial.println("LoRa init failed, retrying"); delay(1000); }
  LoRa.setSpreadingFactor(7);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.setSyncWord(0x12);
  LoRa.enableCrc();
  LoRa.receive();
  Serial.println("GATEWAY ready");
  lastPacket = lastBeat = millis();
}

void loop() {
  int size = LoRa.parsePacket();
  if (size) {
    char buf[170];
    int n = 0;
    while (LoRa.available() && n < (int)sizeof(buf) - 1) buf[n++] = (char)LoRa.read();
    buf[n] = '\0';
    int rssi = LoRa.packetRssi();
    float snr = LoRa.packetSnr();

    // id,temp,hum,pres,soil,mq2,dhtTemp,lat,lng,sats,gpsFix
    unsigned long id; float temp, hum, pres, dhtTemp; int soil, mq2, sats, gpsFix; double lat, lng;
    int got = sscanf(buf, "%lu,%f,%f,%f,%d,%d,%f,%lf,%lf,%d,%d",
                     &id, &temp, &hum, &pres, &soil, &mq2, &dhtTemp, &lat, &lng, &sats, &gpsFix);

    if (got == 11) {
      Serial.println("----------------------------------------");
      Serial.printf("Packet #%lu   RSSI %d dBm   SNR %.1f\n", id, rssi, snr);
      Serial.printf("BMP280  Temp: %.2f C   Pressure: %.2f hPa\n", temp, pres);
      Serial.printf("DHT22   Temp: %.2f C   Humidity: %.1f %%\n", dhtTemp, hum);
      Serial.printf("Soil    Raw: %d\n", soil);
      Serial.printf("MQ-2    Raw: %d\n", mq2);
      Serial.printf("GPS     Lat: %.6f  Lng: %.6f  Sats: %d  %s\n", lat, lng, sats, gpsFix ? "(live fix)" : "(fixed location)");
      Serial.printf("DATA,%lu,%.2f,%.1f,%.2f,%d,%d,%.2f,%.6f,%.6f,%d,%d,%d,%.1f\n",
                    id, temp, hum, pres, soil, mq2, dhtTemp, lat, lng, sats, gpsFix, rssi, snr);
    } else {
      Serial.printf("RAW (%d fields parsed): %s   RSSI %d\n", got, buf, rssi);
    }
    lastPacket = millis();
  }

  int noise = LoRa.rssi();
  if (noise > maxNoise) maxNoise = noise;

  if (millis() - lastBeat > 5000) {
    if (millis() - lastPacket > 5000)
      Serial.printf("waiting... no packet. strongest channel signal in last 5 s: %d dBm\n", maxNoise);
    maxNoise = -200;
    lastBeat = millis();
  }
}