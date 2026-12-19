
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const B_URL = Deno.env.get("SUPABASE_URL") ?? "";
const B_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const A_URL = (Deno.env.get("PX_PROJECT_A_URL") ?? "").replace(/\/+$/, "");
const A_KEY = Deno.env.get("PX_PROJECT_A_PUBLISHABLE_KEY") ?? "";
const ORIGINS = (Deno.env.get("PX_ALLOWED_ORIGINS") ?? "")
  .split(",").map((v) => v.trim()).filter(Boolean);

const db = createClient(B_URL, B_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function headers(origin: string | null) {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "Vary": "Origin",
    ...(origin && ORIGINS.includes(origin)
      ? { "Access-Control-Allow-Origin": origin }
      : {}),
  };
}

function json(status: number, body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function verifyAdminSession(token: string) {
  if (!A_URL || !A_KEY) {
    throw new HttpError(503, "Project A session verification is not configured.");
  }

  let response: Response;
  try {
    response = await fetch(`${A_URL}/functions/v1/px-admin-auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: A_KEY,
        Authorization: `Bearer ${A_KEY}`,
      },
      body: JSON.stringify({ action: "session", session_token: token }),
      cache: "no-store",
    });
  } catch {
    throw new HttpError(502, "Could not verify the administrator session.");
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.error ||
      result?.authenticated !== true || !result?.email) {
    throw new HttpError(401, "A valid administrator session is required.");
  }
  return String(result.email);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.includes(origin)) {
      return new Response("origin not allowed", { status: 403 });
    }
    return new Response("ok", {
      status: 200,
      headers: {
        ...(origin && ORIGINS.includes(origin)
          ? { "Access-Control-Allow-Origin": origin }
          : {}),
        "Access-Control-Allow-Headers": "authorization, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin",
      },
    });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed." }, origin);
  }
  if (origin && !ORIGINS.includes(origin)) {
    return json(403, { error: "Origin is not allowed." }, origin);
  }
  if (!B_URL || !B_SERVICE_KEY) {
    return json(503, { error: "Project B service configuration is incomplete." }, origin);
  }

  try {
    const raw = await req.text();
    if (raw.length > 10000) throw new HttpError(413, "Request too large.");

    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error();
      }
      body = parsed as Record<string, unknown>;
    } catch {
      throw new HttpError(400, "Invalid request body.");
    }

    const action = text(body.action, 40);

    if (action === "submit") {
      if (text(body.website, 200)) return json(200, { success: true }, origin);

      const name = text(body.name, 120);
      const email = text(body.email, 254).toLowerCase();
      const purpose = text(body.purpose, 200);
      const message = text(body.message, 5000);

      if (!name || !email || !purpose || !message) {
        throw new HttpError(400, "Complete all required fields.");
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new HttpError(400, "Enter a valid email address.");
      }
      if (name.length < 2 || purpose.length < 3 || message.length < 10) {
        throw new HttpError(400, "Please provide more detail in each field.");
      }

      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count, error: countError } = await db
        .from("px_public_access_requests")
        .select("id", { count: "exact", head: true })
        .eq("email", email)
        .gte("created_at", since);

      if (countError) {
        console.error("Request throttle lookup failed", countError.message);
        throw new HttpError(500, "Could not accept the request right now.");
      }
      if ((count ?? 0) >= 3) {
        throw new HttpError(429, "Too many requests. Please try again later.");
      }

      const { data, error } = await db
        .from("px_public_access_requests")
        .insert({ name, email, purpose, message })
        .select("id,created_at,status")
        .single();

      if (error || !data) {
        console.error("Request insert failed", error?.message);
        throw new HttpError(500, "Could not save your request.");
      }

      return json(201, {
        success: true,
        request: { id: data.id, created_at: data.created_at, status: data.status },
        message: "Your access request has been received.",
      }, origin);
    }

    if (!["list", "update_status"].includes(action)) {
      throw new HttpError(400, "Unsupported action.");
    }

    const token = text(body.session_token, 256);
    if (token.length < 32) {
      throw new HttpError(401, "Administrator session is missing.");
    }
    const adminEmail = await verifyAdminSession(token);

    if (action === "list") {
      const status = text(body.status, 20);
      let query = db.from("px_public_access_requests")
        .select("id,name,email,purpose,message,status,created_at,updated_at,reviewed_at,reviewed_by")
        .order("created_at", { ascending: false }).limit(500);

      if (["pending", "approved", "rejected"].includes(status)) {
        query = query.eq("status", status);
      }

      const { data, error } = await query;
      if (error) {
        console.error("Request list failed", error.message);
        throw new HttpError(500, "Could not load public requests.");
      }
      return json(200, { requests: data ?? [] }, origin);
    }

    const id = text(body.id, 64);
    const status = text(body.status, 20);
    if (!/^[0-9a-f-]{36}$/i.test(id) ||
        !["pending", "approved", "rejected"].includes(status)) {
      throw new HttpError(400, "Request ID or status is invalid.");
    }

    const now = new Date().toISOString();
    const { data, error } = await db.from("px_public_access_requests")
      .update({
        status,
        updated_at: now,
        reviewed_at: status === "pending" ? null : now,
        reviewed_by: status === "pending" ? null : adminEmail,
      })
      .eq("id", id)
      .select("id,status,updated_at,reviewed_at,reviewed_by")
      .maybeSingle();

    if (error) {
      console.error("Request update failed", error.message);
      throw new HttpError(500, "Could not update the request.");
    }
    if (!data) throw new HttpError(404, "Request not found.");

    return json(200, { request: data }, origin);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (!(error instanceof HttpError)) console.error("px-public-requests error", error);
    return json(status, {
      error: error instanceof Error ? error.message : "Request failed.",
    }, origin);
  }
});
