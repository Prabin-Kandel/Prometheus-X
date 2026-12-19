
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Project B's single authorized Modules administrator.
const ADMIN_UID = "0ca1a0c0-53c4-42df-82b6-66ec568101ec";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

const validStatuses = ["draft", "active", "disabled", "retired"];

const validFactors = (factors: unknown): factors is string[] =>
  Array.isArray(factors) &&
  factors.length >= 1 &&
  factors.length <= 20 &&
  factors.every(
    (factor: unknown) =>
      typeof factor === "string" &&
      /^[a-z][a-z0-9_]{1,49}$/.test(factor),
  );

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  if (!PROJECT_URL || !SERVICE_ROLE_KEY) {
    console.error("Missing Supabase server configuration.");
    return json({ error: "Backend configuration is missing." }, 500);
  }

  try {
    // Require a real Project B Supabase Auth access token.
    const authorization = req.headers.get("Authorization") ?? "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1];

    if (!token) {
      return json({ error: "Authentication required." }, 401);
    }

    const supabase = createClient(PROJECT_URL, SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data: userData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || userData.user?.id !== ADMIN_UID) {
      return json({ error: "Administrator access required." }, 403);
    }

    const body = await req.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid request body." }, 400);
    }

    const action = body.action;

    // LIST MODULES
    if (action === "list_modules") {
      const { data, error } = await supabase
        .from("px_modules")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;

      return json({ modules: data ?? [] });
    }

    // CREATE MODULE
    if (action === "create_module") {
      const module = body.module ?? {};

      if (
        typeof module.module_code !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(
          module.module_code.trim(),
        ) ||
        typeof module.name !== "string" ||
        module.name.trim().length < 1 ||
        module.name.trim().length > 100
      ) {
        return json({ error: "Invalid module code or name." }, 400);
      }

      if (!validFactors(module.factors)) {
        return json({ error: "Choose valid measurement factors." }, 400);
      }

      const status = module.status ?? "draft";

      if (!validStatuses.includes(status)) {
        return json({ error: "Invalid module status." }, 400);
      }

      const { data, error } = await supabase
        .from("px_modules")
        .insert({
          module_code: module.module_code.trim(),
          name: module.name.trim(),
          description:
            typeof module.description === "string"
              ? module.description.trim().slice(0, 500)
              : "",
          location:
            typeof module.location === "string"
              ? module.location.trim().slice(0, 160)
              : "",
          status,
          factors: module.factors,
        })
        .select()
        .single();

      if (error) {
        // Handles duplicate names and duplicate codes.
        if (error.code === "23505") {
          return json(
            { error: "A module with this name or code already exists." },
            409,
          );
        }

        throw error;
      }

      return json({ module: data }, 201);
    }

    // UPDATE MODULE DETAILS
    if (action === "update_module") {
      const moduleId = body.module_id;
      const module = body.module ?? {};

      if (
        typeof moduleId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(moduleId)
      ) {
        return json({ error: "Invalid module ID." }, 400);
      }

      if (
        typeof module.name !== "string" ||
        module.name.trim().length < 1 ||
        module.name.trim().length > 100 ||
        !validFactors(module.factors)
      ) {
        return json({ error: "Invalid module details or factors." }, 400);
      }

      if (
        module.status !== undefined &&
        !validStatuses.includes(module.status)
      ) {
        return json({ error: "Invalid module status." }, 400);
      }

      const { data, error } = await supabase
        .from("px_modules")
        .update({
          name: module.name.trim(),
          description:
            typeof module.description === "string"
              ? module.description.trim().slice(0, 500)
              : "",
          location:
            typeof module.location === "string"
              ? module.location.trim().slice(0, 160)
              : "",
          factors: module.factors,
          ...(module.status ? { status: module.status } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", moduleId)
        .neq("status", "retired")
        .select()
        .maybeSingle();

      if (error) {
        // Handles duplicate names and duplicate codes during editing.
        if (error.code === "23505") {
          return json(
            { error: "A module with this name or code already exists." },
            409,
          );
        }

        throw error;
      }

      if (!data) {
        return json({
          error: "Module not found or retired modules are read-only.",
        }, 404);
      }

      return json({ module: data });
    }

    // CHANGE MODULE STATUS
    if (action === "set_module_status") {
      const { module_id, status } = body;

      if (
        typeof module_id !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(module_id) ||
        !validStatuses.includes(status)
      ) {
        return json({ error: "Invalid module ID or status." }, 400);
      }

      const { data, error } = await supabase
        .from("px_modules")
        .update({
          status,
          updated_at: new Date().toISOString(),
        })
        .eq("id", module_id)
        .neq("status", "retired")
        .select()
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return json({
          error: "Module not found or already retired.",
        }, 404);
      }

      return json({ module: data });
    }

    return json({ error: "Unknown registry action." }, 400);
  } catch (error) {
    // Keep internal database details in server logs, not API responses.
    console.error("Modules registry error:", error);

    return json(
      { error: "The Modules backend request failed." },
      500,
    );
  }
});
