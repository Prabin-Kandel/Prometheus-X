import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(
  status: number,
  body: Record<string, unknown>,
  origin: string | null,
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });

  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }

  return new Response(JSON.stringify(body), { status, headers });
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );

  return [...new Uint8Array(digest)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}

// Preserve the existing Admin-session verification.
async function requireAdmin(token: string) {
  if (token.length < 32 || token.length > 256) {
    throw new Error("Admin session is missing. Sign in again.");
  }

  const hash = await sha256(token);

  const { data: session, error: sessionError } = await supabaseAdmin
    .from("admin_sessions")
    .select("user_id,expires_at,revoked_at")
    .eq("token_hash", hash)
    .maybeSingle();

  if (
    sessionError ||
    !session ||
    session.revoked_at ||
    new Date(session.expires_at).getTime() <= Date.now()
  ) {
    throw new Error(
      "Admin session is invalid, expired, or revoked. Sign in again.",
    );
  }

  const { data: userResult, error: userError } =
    await supabaseAdmin.auth.admin.getUserById(session.user_id);

  const email = userResult.user?.email;

  if (userError || !email) {
    throw new Error("Administrator account could not be verified.");
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("status,email")
    .eq("id", session.user_id)
    .maybeSingle();

  const { data: role, error: roleError } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", session.user_id)
    .maybeSingle();

  if (
    profileError ||
    roleError ||
    !profile ||
    profile.status !== "active" ||
    profile.email?.toLowerCase() !== email.toLowerCase() ||
    role?.role !== "admin"
  ) {
    throw new Error("Administrator permission is not active.");
  }

  return { id: session.user_id, email };
}

function normalizeEmail(value: unknown) {
  const email = String(value ?? "")
    .trim()
    .toLowerCase();

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  return email;
}

const userFields = "id,email,label,created_at,updated_at,status,approved_at";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    const headers = new Headers({
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type",
      "Access-Control-Max-Age": "86400",
    });

    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Vary", "Origin");
    }

    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed." }, origin);
  }

  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return json(403, { error: "Origin is not allowed." }, origin);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json(
      500,
      { error: "User-management service is not configured." },
      origin,
    );
  }

  try {
    const body = await req.json();
    const action = String(body.action ?? "");

    // Every operation requires a currently valid Admin session.
    const admin = await requireAdmin(String(body.session_token ?? ""));

    if (action === "list") {
      const { data, error } = await supabaseAdmin
        .from("authorized_users")
        .select(userFields)
        .order("created_at", { ascending: false })
        .limit(500);

      if (error) {
        throw new Error("Could not load authorized-user records.");
      }

      return json(200, { users: data ?? [] }, origin);
    }

    if (action === "add") {
      const email = normalizeEmail(body.email);
      const label = String(body.label ?? "").trim();

      if (label.length > 60) {
        return json(
          400,
          { error: "Label must be 60 characters or fewer." },
          origin,
        );
      }

      const { data: existing, error: lookupError } = await supabaseAdmin
        .from("authorized_users")
        .select(userFields)
        .eq("email_normalized", email)
        .maybeSingle();

      if (lookupError) {
        throw new Error("Could not check for duplicate email.");
      }

      if (existing) {
        return json(200, { user: existing, already_exists: true }, origin);
      }

      const { data, error } = await supabaseAdmin
        .from("authorized_users")
        .insert({
          email,
          label,
          created_by: admin.id,
          status: "active",
          approved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select(userFields)
        .single();

      if (error) {
        if (error.code === "23505") {
          return json(
            409,
            { error: "That email is already authorized." },
            origin,
          );
        }

        throw new Error("Database rejected the email.");
      }

      return json(201, { user: data, already_exists: false }, origin);
    }

    if (action === "set_status") {
      const email = normalizeEmail(body.email);
      const status = String(body.status ?? "").toLowerCase();

      if (!["active", "inactive"].includes(status)) {
        return json(
          400,
          { error: "Status must be active or inactive." },
          origin,
        );
      }

      const update: Record<string, unknown> = {
        status,
        updated_at: new Date().toISOString(),
      };

      if (status === "active") {
        update.approved_at = new Date().toISOString();
      }

      const { data, error } = await supabaseAdmin
        .from("authorized_users")
        .update(update)
        .eq("email_normalized", email)
        .select(userFields)
        .maybeSingle();

      if (error) {
        throw new Error("Could not update authorized-user status.");
      }

      if (!data) {
        return json(404, { error: "Authorized email was not found." }, origin);
      }

      return json(200, { user: data, success: true }, origin);
    }

    if (action === "remove") {
      const email = normalizeEmail(body.email);

      const { data, error } = await supabaseAdmin
        .from("authorized_users")
        .delete()
        .eq("email_normalized", email)
        .select("id,email")
        .maybeSingle();

      if (error) {
        throw new Error("Could not remove the authorized email.");
      }

      if (!data) {
        return json(404, { error: "Authorized email was not found." }, origin);
      }

      return json(200, { success: true, removed: data }, origin);
    }

    return json(400, { error: "Unsupported user-management action." }, origin);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "User-management request failed.";

    const status =
      /session|administrator permission|administrator account/i.test(message)
        ? 401
        : 400;

    return json(status, { error: message }, origin);
  }
});
