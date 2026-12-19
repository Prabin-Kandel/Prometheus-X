import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ADMIN_UID =
  Deno.env.get("PX_MODULE_ADMIN_UID") ?? "0ca1a0c0-53c4-42df-82b6-66ec568101ec";
const ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
const db = createClient(URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
      ...(origin && ORIGINS.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    },
  });
const enc = (v: string) => new TextEncoder().encode(v);
async function hash(v: string) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc(v)));
  return btoa(String.fromCharCode(...b))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
function token() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
async function requireAdmin(req: Request) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) throw new Error("Module Admin session is required.");
  const { data, error } = await db.auth.getUser(m[1]);
  if (error || !data.user || data.user.id !== ADMIN_UID)
    throw new Error("Module Admin authorization failed.");
  return data.user.id;
}
const CODE = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,99}$/;
Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.includes(origin))
      return new Response("origin not allowed", { status: 403 });
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin || "*",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      },
    });
  }
  if (req.method !== "POST")
    return json(405, { error: "Method not allowed." }, origin);
  if (origin && !ORIGINS.includes(origin))
    return json(403, { error: "Origin is not allowed." }, origin);
  try {
    if (!URL || !SERVICE_KEY)
      throw new Error("Project B server environment is not configured.");
    const actor = await requireAdmin(req);
    const raw = await req.text();
    if (raw.length > 20000)
      return json(413, { error: "Request too large." }, origin);
    let body: any;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Invalid JSON." }, origin);
    }
    const action = String(body.action || "");
    if (action === "list_devices") {
      const moduleId = String(body.module_id || "");
      if (!moduleId) throw new Error("Module ID is required.");
      const { data, error } = await db
        .from("px_module_devices")
        .select(
          "id,module_id,device_code,credential_version,status,last_seen_at,created_at,updated_at",
        )
        .eq("module_id", moduleId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json(200, { devices: data || [] }, origin);
    }
    if (action === "provision_device") {
      const moduleId = String(body.module_id || "");
      const code = String(body.device_code || "").trim();
      if (!CODE.test(code))
        throw new Error(
          "Device code must be 3–100 letters, numbers, dots, underscores, colons or hyphens.",
        );
      const { data: mod, error: me } = await db
        .from("px_modules")
        .select("id,status")
        .eq("id", moduleId)
        .maybeSingle();
      if (me || !mod || mod.status === "retired")
        throw new Error("Module was not found or is retired.");
      const secret = token();
      const { data, error } = await db
        .from("px_module_devices")
        .insert({
          module_id: moduleId,
          device_code: code,
          credential_hash: await hash(secret),
          credential_version: 1,
          status: "active",
        })
        .select("id,module_id,device_code,credential_version,status,created_at")
        .single();
      if (error)
        throw new Error(
          error.code === "23505"
            ? "That device code already exists."
            : "Could not register device.",
        );
      return json(
        201,
        {
          device: data,
          device_secret: secret,
          warning: "Copy this device secret now. It cannot be retrieved later.",
        },
        origin,
      );
    }
    if (action === "rotate_device") {
      const id = String(body.device_id || "");
      if (!id) throw new Error("Device ID is required.");
      const { data: current, error: ce } = await db
        .from("px_module_devices")
        .select("id,credential_version")
        .eq("id", id)
        .maybeSingle();
      if (ce || !current) throw new Error("Device not found.");
      const secret = token();
      const { data: updated, error } = await db
        .from("px_module_devices")
        .update({
          credential_hash: await hash(secret),
          credential_version: (current.credential_version || 0) + 1,
          status: "active",
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select(
          "id,module_id,device_code,credential_version,status,last_seen_at,created_at,updated_at",
        )
        .single();
      if (error) throw new Error("Could not rotate device credential.");
      return json(
        200,
        {
          device: updated,
          device_secret: secret,
          warning: "Copy this device secret now. It cannot be retrieved later.",
        },
        origin,
      );
    }
    if (action === "set_device_status") {
      const id = String(body.device_id || "");
      const status = String(body.status || "");
      if (!id || !["active", "disabled", "revoked"].includes(status))
        throw new Error("Choose a valid device and status.");
      const { data: current, error: ce } = await db
        .from("px_module_devices")
        .select("id,status")
        .eq("id", id)
        .maybeSingle();
      if (ce || !current) throw new Error("Device not found.");
      if (current.status === "revoked" && status !== "revoked")
        throw new Error(
          "Revoked credentials cannot be reactivated. Rotate the credential to issue a new secret.",
        );
      const { data, error } = await db
        .from("px_module_devices")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select(
          "id,module_id,device_code,credential_version,status,last_seen_at,created_at,updated_at",
        )
        .maybeSingle();
      if (error) throw new Error("Could not update device status.");
      if (!data) throw new Error("Device not found.");
      return json(200, { device: data }, origin);
    }
    return json(400, { error: "Unsupported device action." }, origin);
  } catch (e) {
    const msg =
      e instanceof Error ? e.message : "Device administration failed.";
    const status = /session|authorization/i.test(msg) ? 401 : 400;
    return json(status, { error: msg }, origin);
  }
});
