import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const A_URL = (Deno.env.get("PX_PROJECT_A_URL") ?? "").replace(/\/$/, "");
const A_KEY = Deno.env.get("PX_PROJECT_A_PUBLISHABLE_KEY") ?? "";
const ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const db = createClient(URL, KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { "Cache-Control": "no-store" } },
});

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    Vary: "Origin",
    ...(origin && ORIGINS.includes(origin)
      ? { "Access-Control-Allow-Origin": origin }
      : {}),
  };
}

function json(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders(origin),
  });
}

async function verifyProjectA(token: string) {
  if (!A_URL || !A_KEY) {
    throw new HttpError(503, "Project A verification is not configured.");
  }
  let response: Response;
  try {
    response = await fetch(`${A_URL}/functions/v1/px-authorized-auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: A_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "check" }),
      cache: "no-store",
    });
  } catch {
    throw new HttpError(502, "Could not verify the Project A session.");
  }
  const result = await response.json().catch(() => ({}));
  if (
    !response.ok ||
    result?.error ||
    result?.access?.role !== "authorized_user" ||
    result?.access?.is_active !== true
  ) {
    throw new HttpError(
      401,
      "An active Project A authorized-user session is required.",
    );
  }
  return result.access;
}

// Resolves the requested module (or all active modules) to a list of ids.
async function activeModuleIds(
  moduleId: string,
  label: string,
): Promise<string[] | null> {
  if (moduleId) {
    const { data: module, error } = await db
      .from("px_modules")
      .select("id")
      .eq("id", moduleId)
      .eq("status", "active")
      .maybeSingle();
    if (error) {
      console.error(
        `px-authorized-data ${label} module lookup error`,
        error.message,
      );
      throw new HttpError(500, "Could not verify the selected module.");
    }
    return module ? [module.id] : null;
  }
  const { data: modules, error } = await db
    .from("px_modules")
    .select("id")
    .eq("status", "active");
  if (error) {
    console.error(
      `px-authorized-data ${label} active-module lookup error`,
      error.message,
    );
    throw new HttpError(500, "Could not load active modules.");
  }
  return (modules ?? []).map((item: { id: string }) => item.id);
}

function readLimit(value: unknown): number {
  const requested = Number(value);
  return Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), 500)
    : 100;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.includes(origin)) {
      return new Response("origin not allowed", { status: 403 });
    }
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin":
          origin && ORIGINS.includes(origin) ? origin : "*",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      },
    });
  }

  if (req.method !== "POST")
    return json(405, { error: "Method not allowed." }, origin);
  if (origin && !ORIGINS.includes(origin))
    return json(403, { error: "Origin is not allowed." }, origin);
  if (!URL || !KEY) {
    return json(
      503,
      { error: "Project B service configuration is incomplete." },
      origin,
    );
  }

  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
    if (!token)
      throw new HttpError(401, "Project A authorized session is required.");

    const access = await verifyProjectA(token);
    const raw = await req.text();
    if (raw.length > 12000) throw new HttpError(413, "Request too large.");

    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("invalid object");
      body = parsed as Record<string, unknown>;
    } catch {
      throw new HttpError(400, "Invalid JSON request body.");
    }

    const action = String(body.action || "list_modules");

    // ==========================================
    // LIST ACTIVE PROJECT B MODULES (+ device locations)
    // ==========================================
    if (action === "list_modules") {
      const { data, error } = await db
        .from("px_modules")
        .select(
          "id,module_code,name,description,location,status,factors,created_at,updated_at",
        )
        .eq("status", "active")
        .order("name", { ascending: true });

      if (error) {
        console.error(
          "px-authorized-data list_modules database error",
          error.message,
        );
        throw new HttpError(500, "Could not load Project B modules.");
      }

      const modules = data ?? [];
      const ids = modules.map((m: { id: string }) => m.id);

      // NEW: attach each module's device location (latest located device wins)
      type Dev = {
        id: string;
        module_id: string;
        device_code: string;
        latitude: number | null;
        longitude: number | null;
        gps_fix: boolean | null;
        location_updated_at: string | null;
        last_seen_at: string | null;
      };
      let devices: Dev[] = [];
      if (ids.length) {
        const { data: devs, error: devError } = await db
          .from("px_module_devices")
          .select(
            "id,module_id,device_code,latitude,longitude,gps_fix,location_updated_at,last_seen_at",
          )
          .in("module_id", ids)
          .eq("status", "active");
        if (devError) {
          // location is optional: keep the module list working if the columns are missing
          console.error(
            "px-authorized-data device location error",
            devError.message,
          );
        } else {
          devices = (devs ?? []) as Dev[];
        }
      }

      const result = modules.map((m: Record<string, unknown>) => {
        const own = devices.filter((d) => d.module_id === m.id);
        const located = own
          .filter((d) => d.latitude !== null && d.longitude !== null)
          .sort((a, b) =>
            String(b.location_updated_at ?? "").localeCompare(
              String(a.location_updated_at ?? ""),
            ),
          );
        const best = located[0];
        return {
          ...m,
          latitude: best ? best.latitude : null,
          longitude: best ? best.longitude : null,
          gps_fix: best ? best.gps_fix === true : false,
          location_updated_at: best ? best.location_updated_at : null,
          devices: own.map((d) => ({
            id: d.id,
            device_code: d.device_code,
            latitude: d.latitude,
            longitude: d.longitude,
            gps_fix: d.gps_fix === true,
            location_updated_at: d.location_updated_at,
            last_seen_at: d.last_seen_at,
          })),
        };
      });

      return json(
        200,
        { access: { role: access.role }, modules: result },
        origin,
      );
    }

    // ==========================================
    // LIST ALL SENSOR MEASUREMENTS AND READINGS
    // ==========================================
    if (action === "list_readings") {
      const moduleId =
        typeof body.module_id === "string" ? body.module_id.trim() : "";
      const limit = readLimit(body.limit);
      const empty = {
        access: { role: access.role },
        module_id: moduleId || null,
        measurements: [],
        readings: [],
      };

      const moduleIds = await activeModuleIds(moduleId, "readings");
      if (!moduleIds || !moduleIds.length) return json(200, empty, origin);

      // px_module_measurements uses recorded_at and received_at.
      const { data: measurements, error: measurementError } = await db
        .from("px_module_measurements")
        .select("id,module_id,device_id,event_id,recorded_at,received_at")
        .in("module_id", moduleIds)
        .order("recorded_at", { ascending: false })
        .limit(limit);

      if (measurementError) {
        console.error(
          "px-authorized-data measurement query error",
          measurementError,
        );
        throw new HttpError(500, "Could not load sensor measurements.");
      }

      const rows = measurements ?? [];
      if (!rows.length) return json(200, empty, origin);

      // Fetch sensor readings in smaller batches.
      const ids = rows.map((row: { id: string }) => row.id);
      const sensorRows: Array<{
        id: string;
        measurement_id: string;
        factor: string;
        value: number;
        unit: string | null;
        created_at: string;
      }> = [];
      const BATCH_SIZE = 50;

      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        const batchIds = ids.slice(i, i + BATCH_SIZE);
        const { data, error } = await db
          .from("px_sensor_readings")
          .select("id,measurement_id,factor,value,unit,created_at")
          .in("measurement_id", batchIds);
        if (error) {
          console.error("px-authorized-data sensor query error", {
            message: error.message,
            code: error.code,
            details: error.details,
            hint: error.hint,
            batch: Math.floor(i / BATCH_SIZE) + 1,
            batchSize: batchIds.length,
          });
          throw new HttpError(500, "Could not load sensor reading values.");
        }
        sensorRows.push(...(data ?? []));
      }

      // Group sensor values by measurement.
      const grouped = new Map<string, Array<Record<string, unknown>>>();
      for (const reading of sensorRows) {
        const key = String(reading.measurement_id);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push({
          id: reading.id,
          measurement_id: reading.measurement_id,
          factor: reading.factor,
          value: reading.value,
          unit: reading.unit,
          created_at: reading.created_at,
        });
      }

      const result = rows.map(
        (row: {
          id: string;
          module_id: string;
          device_id: string;
          event_id: string;
          recorded_at: string;
          received_at: string;
        }) => ({
          id: row.id,
          module_id: row.module_id,
          device_id: row.device_id,
          event_id: row.event_id,
          recorded_at: row.recorded_at,
          received_at: row.received_at,
          px_sensor_readings: grouped.get(row.id) ?? [],
        }),
      );

      // Flatten readings for dashboard tables and charts.
      const flattened = result.flatMap((measurement) =>
        measurement.px_sensor_readings.map((reading) => ({
          ...reading,
          module_id: measurement.module_id,
          device_id: measurement.device_id,
          event_id: measurement.event_id,
          recorded_at: measurement.recorded_at,
          received_at: measurement.received_at,
        })),
      );

      return json(
        200,
        {
          access: { role: access.role },
          module_id: moduleId || null,
          measurements: result,
          readings: flattened,
        },
        origin,
      );
    }

    // ==========================================
    // LIST FIRE-RISK PREDICTIONS
    // ==========================================
    if (action === "list_fire_risk") {
      const moduleId =
        typeof body.module_id === "string" ? body.module_id.trim() : "";
      const limit = readLimit(body.limit);
      const empty = {
        access: { role: access.role },
        module_id: moduleId || null,
        predictions: [],
      };

      const moduleIds = await activeModuleIds(moduleId, "fire-risk");
      if (!moduleIds || !moduleIds.length) return json(200, empty, origin);

      const { data: devices, error: deviceError } = await db
        .from("px_module_devices")
        .select("id,module_id")
        .in("module_id", moduleIds)
        .eq("status", "active");
      if (deviceError) {
        console.error(
          "px-authorized-data fire-risk device lookup error",
          deviceError.message,
        );
        throw new HttpError(500, "Could not load active devices.");
      }

      const deviceMap = new Map<string, string>(
        (devices ?? []).map((device: { id: string; module_id: string }) => [
          device.id,
          device.module_id,
        ]),
      );
      const deviceIds = [...deviceMap.keys()];
      if (!deviceIds.length) return json(200, empty, origin);

      const { data: predictions, error: predictionError } = await db
        .from("px_fire_risk")
        .select(
          "id,device_id,measurement_id,fire_probability,risk_level,prediction_status,model_version,predicted_at,created_at",
        )
        .in("device_id", deviceIds)
        .order("predicted_at", { ascending: false })
        .limit(limit);
      if (predictionError) {
        console.error(
          "px-authorized-data fire-risk prediction query error",
          predictionError,
        );
        throw new HttpError(500, "Could not load fire-risk predictions.");
      }

      const result = (predictions ?? []).map((prediction) => ({
        ...prediction,
        module_id: deviceMap.get(prediction.device_id) ?? null,
      }));

      return json(
        200,
        {
          access: { role: access.role },
          module_id: moduleId || null,
          predictions: result,
        },
        origin,
      );
    }

    // ==========================================
    // UNSUPPORTED ACTION
    // ==========================================
    throw new HttpError(400, "Unsupported authorized-data action.");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (!(error instanceof HttpError)) {
      console.error("px-authorized-data unexpected error", error);
    }
    const message =
      error instanceof Error
        ? error.message
        : "Authorized data request failed.";
    return json(status, { error: message }, origin);
  }
});
