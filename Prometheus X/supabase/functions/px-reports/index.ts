import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);
const fetchWithTimeout: typeof fetch = (input, init = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  const externalSignal = init.signal;
  const abortFromExternal = () => controller.abort();
  externalSignal?.addEventListener("abort", abortFromExternal, { once: true });
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromExternal);
  });
};
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: fetchWithTimeout },
});

function response(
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

async function requireAdmin(token: string) {
  if (token.length < 32 || token.length > 256)
    throw new Error("Admin session missing. Sign in again.");
  const { data: session, error } = await db
    .from("admin_sessions")
    .select("user_id,expires_at,revoked_at")
    .eq("token_hash", await sha256(token))
    .maybeSingle();
  if (
    error ||
    !session ||
    session.revoked_at ||
    Date.parse(session.expires_at) <= Date.now()
  ) {
    throw new Error("Admin session expired or revoked. Sign in again.");
  }
  const [
    { data: role, error: roleError },
    { data: profile, error: profileError },
  ] = await Promise.all([
    db
      .from("user_roles")
      .select("role")
      .eq("user_id", session.user_id)
      .maybeSingle(),
    db
      .from("profiles")
      .select("status,email")
      .eq("id", session.user_id)
      .maybeSingle(),
  ]);
  if (
    roleError ||
    profileError ||
    role?.role !== "admin" ||
    profile?.status !== "active"
  ) {
    throw new Error("Administrator access is not active.");
  }
  const { data: authData, error: authError } = await db.auth.admin.getUserById(
    session.user_id,
  );
  if (
    authError ||
    !authData.user?.email ||
    authData.user.email.toLowerCase() !== String(profile.email).toLowerCase()
  ) {
    throw new Error("Administrator identity could not be verified.");
  }
  return session.user_id as string;
}

async function requireAuthorizedUser(accessToken: string) {
  if (!accessToken || accessToken.length > 4096)
    throw new Error("Authorized session missing. Sign in again.");
  const { data, error } = await db.auth.getUser(accessToken);
  const user = data?.user;
  if (error || !user?.id || !user.email)
    throw new Error("Authorized session is invalid or expired. Sign in again.");
  const email = user.email.trim().toLowerCase();
  const [
    { data: approval, error: approvalError },
    { data: role, error: roleError },
  ] = await Promise.all([
    db
      .from("authorized_users")
      .select("status")
      .ilike("email", email)
      .maybeSingle(),
    db.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
  ]);
  if (
    approvalError ||
    roleError ||
    approval?.status !== "active" ||
    !["authorized_user", "authorized"].includes(String(role?.role ?? ""))
  ) {
    throw new Error(
      "This account is not currently authorized to submit reports.",
    );
  }
  return { id: user.id as string, email, metadata: user.user_metadata ?? {} };
}

const allowedCategories = new Set([
  "Website issue",
  "Access issue",
  "Data issue",
  "Suggestion",
]);
const validUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers({
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      "Access-Control-Max-Age": "86400",
    });
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Vary", "Origin");
    }
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST")
    return response(405, { error: "Method not allowed." }, origin);
  if (origin && !ALLOWED_ORIGINS.includes(origin))
    return response(403, { error: "Origin is not allowed." }, origin);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY)
    return response(
      500,
      { error: "Report service is not configured." },
      origin,
    );

  try {
    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "submit") {
      const authorization = req.headers.get("authorization") ?? "";
      const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
      const user = await requireAuthorizedUser(accessToken);
      const name = String(
        body.name ?? user.metadata.full_name ?? user.metadata.name ?? "",
      ).trim();
      const category = String(body.category ?? "").trim();
      const subject = String(body.subject ?? "").trim();
      const message = String(body.message ?? "").trim();
      if (name.length < 2 || name.length > 100)
        return response(
          400,
          { error: "Enter your name (2–100 characters)." },
          origin,
        );
      if (!allowedCategories.has(category))
        return response(
          400,
          { error: "Choose a valid report category." },
          origin,
        );
      if (subject.length < 3 || subject.length > 160)
        return response(
          400,
          { error: "Subject must be 3–160 characters." },
          origin,
        );
      if (message.length < 10 || message.length > 5000)
        return response(
          400,
          { error: "Message must be 10–5000 characters." },
          origin,
        );
      const { data, error } = await db
        .from("authorized_reports")
        .insert({
          submitter_user_id: user.id,
          submitter_name: name,
          submitter_email: user.email,
          category,
          subject,
          message,
          status: "new",
        })
        .select("id,created_at,status")
        .single();
      if (error)
        throw new Error(`Could not save your report: ${error.message}`);
      return response(201, { success: true, report: data }, origin);
    }

    if (action === "list" || action === "update_status") {
      const adminId = await requireAdmin(String(body.session_token ?? ""));
      if (action === "list") {
        const { data, error } = await db
          .from("authorized_reports")
          .select(
            "id,submitter_user_id,submitter_name,submitter_email,category,subject,message,status,created_at,updated_at,reviewed_at,resolved_at",
          )
          .order("created_at", { ascending: false })
          .limit(200);
        if (error) throw new Error(`Could not load reports: ${error.message}`);
        return response(200, { reports: data ?? [] }, origin);
      }
      const id = String(body.id ?? "").trim();
      const status = String(body.status ?? "").trim();
      if (!validUuid(id))
        return response(400, { error: "Choose a valid report." }, origin);
      if (!["new", "reviewed", "resolved"].includes(status))
        return response(
          400,
          { error: "Choose a valid report status." },
          origin,
        );
      const now = new Date().toISOString();
      const update = {
        status,
        updated_at: now,
        reviewed_at: status === "new" ? null : now,
        resolved_at: status === "resolved" ? now : null,
      };
      const { data, error } = await db
        .from("authorized_reports")
        .update(update)
        .eq("id", id)
        .select("id,status,updated_at,reviewed_at,resolved_at")
        .maybeSingle();
      if (error)
        throw new Error(`Could not update report status: ${error.message}`);
      if (!data)
        return response(
          404,
          { error: "Report not found. Refresh the inbox and try again." },
          origin,
        );
      // Best-effort audit: report status changes should not fail if the legacy audit table is absent.
      try {
        await db.from("admin_audit_log").insert({
          actor_user_id: adminId,
          action: "authorized_report_status_updated",
          target_table: "authorized_reports",
          target_id: id,
          status: "success",
          metadata: { report_status: status },
        });
      } catch (_) {
        /* Audit wiring is handled separately. */
      }
      return response(200, { success: true, report: data }, origin);
    }

    return response(400, { error: "Unsupported report action." }, origin);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Report operation failed.";
    const status =
      /session|administrator access|identity|authorized to submit|invalid or expired/i.test(
        message,
      )
        ? 401
        : 400;
    return response(status, { error: message }, origin);
  }
});
