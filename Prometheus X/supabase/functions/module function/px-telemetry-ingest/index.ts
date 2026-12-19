
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);

const db = createClient(URL, KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const enc = (v: string) => new TextEncoder().encode(v);

async function hash(v: string) {
  const b = new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc(v))
  );

  return btoa(String.fromCharCode(...b))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

const units: Record<string, string> = {
  temperature: "°C",
  relative_humidity: "%",
  humidity: "%",
  wind_speed: "m/s",
  wind_direction: "°",
  atmospheric_pressure: "hPa",
  pressure: "hPa",
  soil_moisture: "%",
  pm1: "µg/m³",
  pm25: "µg/m³",
  pm2_5: "µg/m³",
  pm10: "µg/m³",
  mq2_raw: "raw ADC",
  mq2: "raw ADC",
  air_quality: "µg/m³",
  precipitation: "mm",
};

const RISK_LEVELS = new Set([
  "Low",
  "Moderate",
  "High",
  "Critical",
]);

const json = (
  status: number,
  body: unknown,
  origin: string | null
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Vary": "Origin",
      ...(origin && ORIGINS.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    },
  });

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.includes(origin)) {
      return new Response("origin not allowed", {
        status: 403,
      });
    }

    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin || "*",
        "Access-Control-Allow-Headers":
          "content-type, x-device-code, x-device-token, apikey",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }

  if (req.method !== "POST") {
    return json(405, {
      error: "Method not allowed.",
    }, origin);
  }

  if (origin && !ORIGINS.includes(origin)) {
    return json(403, {
      error: "Origin is not allowed.",
    }, origin);
  }

  try {
    if (!URL || !KEY) {
      throw new Error("Telemetry service is not configured.");
    }

    // --------------------------------------------------
    // 1. DEVICE AUTHENTICATION
    // --------------------------------------------------

    const deviceCode = (
      req.headers.get("x-device-code") || ""
    ).trim();

    const secret = req.headers.get("x-device-token") || "";

    if (!deviceCode || secret.length < 32) {
      return json(401, {
        error: "Device code and credential are required.",
      }, origin);
    }

    const { data: device, error: de } = await db
      .from("px_module_devices")
      .select("id,module_id,status,credential_hash")
      .eq("device_code", deviceCode)
      .maybeSingle();

    if (
      de ||
      !device ||
      device.status !== "active" ||
      device.credential_hash !== await hash(secret)
    ) {
      return json(401, {
        error: "Invalid or disabled device credential.",
      }, origin);
    }

    const { data: mod, error: me } = await db
      .from("px_modules")
      .select("id,status,factors")
      .eq("id", device.module_id)
      .maybeSingle();

    if (me || !mod || mod.status !== "active") {
      return json(403, {
        error: "The parent module is not active.",
      }, origin);
    }

    // --------------------------------------------------
    // 2. VALIDATE REQUEST BODY
    // --------------------------------------------------

    const raw = await req.text();

    if (raw.length > 65536) {
      return json(413, {
        error: "Payload exceeds 64 KB.",
      }, origin);
    }

    let body: any;

    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, {
        error: "Payload must be valid JSON.",
      }, origin);
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return json(400, {
        error: "Payload must be a JSON object.",
      }, origin);
    }

    const eventId = String(body.event_id || "");
    const timestamp = Date.parse(body.recorded_at);
    const readings = body.readings;
    const now = Date.now();

    // --------------------------------------------------
    // 2A. TEMPORARY TELEMETRY DIAGNOSTICS
    // --------------------------------------------------

    console.log("TELEMETRY DEBUG:", {
      device_code: deviceCode,
      event_id: body.event_id,
      received_factors: Array.isArray(readings)
        ? readings.map((r: any) => r?.factor)
        : [],
      received_mq2: Array.isArray(readings)
        ? readings.find(
            (r: any) => r?.factor === "mq2_raw"
          )?.value ?? null
        : null,
      received_mq2_alias: Array.isArray(readings)
        ? readings.find(
            (r: any) => r?.factor === "mq2"
          )?.value ?? null
        : null,
      received_location: body.location ?? null,
      received_fire_risk: body.fire_risk ?? null,
    });

    if (
      !/^[A-Za-z0-9._:-]{1,120}$/.test(eventId) ||
      !Number.isFinite(timestamp) ||
      Math.abs(now - timestamp) > 7 * 86400000 ||
      !Array.isArray(readings) ||
      readings.length < 1 ||
      readings.length > 30
    ) {
      return json(400, {
        error:
          "Provide a valid event_id, recorded_at within seven days, and 1–30 readings.",
      }, origin);
    }

    // --------------------------------------------------
    // 3. VALIDATE FIRE-RISK PREDICTION
    // --------------------------------------------------

    let fireRisk: {
      fire_probability: number;
      risk_level: string;
      prediction_status: string;
      model_version: string | null;
    } | null = null;

    if (
      body.fire_risk !== undefined &&
      body.fire_risk !== null
    ) {
      const fr = body.fire_risk;

      const p = Number(fr?.fire_probability);
      const level = String(fr?.risk_level || "");
      const status = String(
        fr?.prediction_status || "predicted"
      ).slice(0, 40);

      const version = fr?.model_version
        ? String(fr.model_version).slice(0, 60)
        : null;

      if (
        !Number.isFinite(p) ||
        p < 0 ||
        p > 100 ||
        !RISK_LEVELS.has(level)
      ) {
        return json(400, {
          error:
            "fire_risk needs fire_probability 0-100 and risk_level Low, Moderate, High or Critical.",
        }, origin);
      }

      fireRisk = {
        fire_probability: Math.round(p * 100) / 100,
        risk_level: level,
        prediction_status: status,
        model_version: version,
      };
    }

    // --------------------------------------------------
    // 4. VALIDATE GPS LOCATION
    // --------------------------------------------------

    let location: {
      latitude: number;
      longitude: number;
      gps_fix: boolean;
    } | null = null;

    if (
      body.location !== undefined &&
      body.location !== null
    ) {
      const lat = Number(body.location?.latitude);
      const lng = Number(body.location?.longitude);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180 ||
        (lat === 0 && lng === 0)
      ) {
        return json(400, {
          error:
            "location needs latitude -90..90 and longitude -180..180.",
        }, origin);
      }

      location = {
        latitude: Math.round(lat * 1e6) / 1e6,
        longitude: Math.round(lng * 1e6) / 1e6,
        gps_fix: body.location?.gps_fix === true,
      };
    }

    // --------------------------------------------------
    // 5. VALIDATE SENSOR READINGS
    // --------------------------------------------------

    const allowed = Array.isArray(mod.factors)
      ? new Set(
          mod.factors.filter(
            (x: unknown) => typeof x === "string"
          )
        )
      : new Set<string>();

    const seen = new Set<string>();
    const normalized = [];

    for (const r of readings) {
      const factor = String(r?.factor || "");
      const value = r?.value;

      if (
        !factor ||
        !allowed.has(factor) ||
        !units[factor]
      ) {
        return json(400, {
          error:
            `Factor is not configured or has no unit mapping: ${factor}`,
        }, origin);
      }

      if (seen.has(factor)) {
        return json(400, {
          error: `Duplicate factor in event: ${factor}`,
        }, origin);
      }

      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        Math.abs(value) > 1e12
      ) {
        return json(400, {
          error: `Invalid numeric value for ${factor}.`,
        }, origin);
      }

      seen.add(factor);

      normalized.push({
        factor,
        value,
        unit: units[factor],
      });
    }

    // --------------------------------------------------
    // 5A. VALIDATED PAYLOAD DIAGNOSTICS
    // --------------------------------------------------

    console.log("TELEMETRY VALIDATED:", {
      device_code: deviceCode,
      event_id: eventId,
      normalized_factors: normalized.map((r) => r.factor),
      mq2_stored_in_payload:
        normalized.find((r) => r.factor === "mq2_raw")?.value ?? null,
      gps_location_validated: location,
    });

    // --------------------------------------------------
    // 6. STORE SENSOR MEASUREMENTS
    // --------------------------------------------------

    const { data, error } = await db.rpc(
      "px_store_measurement",
      {
        p_module_id: device.module_id,
        p_device_id: device.id,
        p_event_id: eventId,
        p_recorded_at: new Date(timestamp).toISOString(),
        p_readings: normalized,
      }
    );

    if (error) {
      console.error("Measurement storage failed:", error.message);

      throw new Error(
        "Measurement storage failed; confirm the Project B telemetry migration is deployed."
      );
    }

    await db
      .from("px_module_devices")
      .update({
        last_seen_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", device.id);

    // --------------------------------------------------
    // 7. SAVE GPS LOCATION
    // --------------------------------------------------

    let locationSaved: boolean | null = null;
    let locationError: string | null = null;

    if (location) {
      const locationUpdatedAt = new Date().toISOString();

      const { error: le } = await db
        .from("px_module_devices")
        .update({
          latitude: location.latitude,
          longitude: location.longitude,
          gps_fix: location.gps_fix,
          location_updated_at: locationUpdatedAt,
        })
        .eq("id", device.id);

      if (le) {
        console.error(
          "Device location update failed:",
          le.message
        );

        locationSaved = false;
        locationError = le.message;
      } else {
        locationSaved = true;
      }
    }

    // --------------------------------------------------
    // 8. STORE FIRE-RISK PREDICTION
    // --------------------------------------------------

    let fireRiskSaved = false;
    let fireRiskError: string | null = null;

    if (fireRisk) {
      const { data: m, error: measurementError } = await db
        .from("px_module_measurements")
        .select("id")
        .eq("device_id", device.id)
        .eq("event_id", eventId)
        .order("received_at", {
          ascending: false,
        })
        .limit(1)
        .maybeSingle();

      if (measurementError) {
        console.error(
          "Measurement lookup failed:",
          measurementError.message
        );

        fireRiskError = "Could not find linked measurement.";
      } else {
        const { error: fe } = await db
          .from("px_fire_risk")
          .insert({
            device_id: device.id,
            measurement_id: m?.id ?? null,
            fire_probability: fireRisk.fire_probability,
            risk_level: fireRisk.risk_level,
            prediction_status: fireRisk.prediction_status,
            model_version: fireRisk.model_version,
            predicted_at: new Date(timestamp).toISOString(),
          });

        if (fe) {
          console.error(
            "Fire-risk insert failed:",
            fe.message
          );

          fireRiskError = fe.message;
        } else {
          fireRiskSaved = true;
        }
      }
    }

    // --------------------------------------------------
    // 9. RETURN RESULT
    // --------------------------------------------------

    return json(200, {
      success: true,
      ...(data || {}),
      device_id: device.id,

      // Temporary diagnostic response fields
      received_factors: normalized.map((r) => r.factor),
      received_mq2:
        normalized.find((r) => r.factor === "mq2_raw")?.value ?? null,
      received_location: location,

      location_saved: locationSaved,
      ...(locationError
        ? { location_error: locationError }
        : {}),
      fire_risk_saved: fireRiskSaved,
      ...(fireRiskError
        ? { fire_risk_error: fireRiskError }
        : {}),
    }, origin);

  } catch (e) {
    console.error("Telemetry ingestion error:", e);

    return json(400, {
      error:
        e instanceof Error
          ? e.message
          : "Telemetry ingestion failed.",
    }, origin);
  }
});
