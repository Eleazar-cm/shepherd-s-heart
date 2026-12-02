import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.105.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const token = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (!token) return json({ error: "Missing token" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData.user) return json({ error: "Invalid session" }, 401);

    const { data: roleRow } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .eq("role", "admin")
      .maybeSingle();
    if (!roleRow) return json({ error: "Forbidden — admin only" }, 403);

    const { action, user_id, password, display_name, phone, username, pin, role } = await req.json();

    if (action === "list_pins") {
      const { data, error } = await admin.from("profiles").select("id, pin");
      if (error) return json({ error: error.message }, 400);
      return json({ pins: data ?? [] });
    }

    if (action === "create_user") {
      const uname = String(username ?? "").trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,40}$/.test(uname))
        return json({ error: "Invalid username (3-40 chars, a-z 0-9 . _ -)" }, 400);
      if (!/^\d{4}$/.test(String(pin ?? "")))
        return json({ error: "PIN must be exactly 4 digits" }, 400);
      const email = `${uname}@akotolante.local`;
      const { data: created, error: cErr } = await admin.auth.admin.createUser({
        email,
        password: `pin-${pin}`,
        email_confirm: true,
        user_metadata: { display_name: display_name || uname },
      });
      if (cErr || !created.user) return json({ error: cErr?.message ?? "Failed to create" }, 400);
      const newId = created.user.id;
      await admin.from("profiles").update({ pin: String(pin) }).eq("id", newId);
      if (role && role !== "member") {
        await admin.from("user_roles").delete().eq("user_id", newId);
        const { error: rErr } = await admin.from("user_roles").insert({ user_id: newId, role });
        if (rErr) return json({ error: rErr.message }, 400);
      }
      return json({ ok: true, user_id: newId });
    }

    if (action === "reset_password") {
      if (!user_id || !password || password.length < 8)
        return json({ error: "user_id and password (min 8 chars) required" }, 400);
      const { error } = await admin.auth.admin.updateUserById(user_id, { password });
      if (error) return json({ error: error.message }, 400);
      const m = /^pin-(\d{4})$/.exec(String(password));
      if (m) await admin.from("profiles").update({ pin: m[1] }).eq("id", user_id);
      return json({ ok: true });
    }


    if (action === "update_profile") {
      if (!user_id) return json({ error: "user_id required" }, 400);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (display_name !== undefined) patch.display_name = display_name;
      if (phone !== undefined) patch.phone = phone;
      const { error } = await admin.from("profiles").update(patch).eq("id", user_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === "delete_user") {
      if (!user_id) return json({ error: "user_id required" }, 400);
      if (user_id === userData.user.id)
        return json({ error: "You cannot delete your own account" }, 400);
      const { error } = await admin.auth.admin.deleteUser(user_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Failed" }, 500);
  }
});
