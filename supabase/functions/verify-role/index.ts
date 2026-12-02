import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.105.1";
import postgres from "https://deno.land/x/postgresjs@v3.4.5/mod.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const roleRank: Record<string, number> = {
  admin: 1,
  pastor: 2,
  finance: 3,
  family_head: 4,
  aux_secretary: 5,
  guest_preacher: 6,
  staff: 7,
  member: 8,
};
const dbUrl = Deno.env.get("SUPABASE_DB_URL") ?? "";
const sql = postgres(dbUrl, { prepare: false });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const token = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (!token) throw new Error("Missing session token");

    const auth = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) throw new Error("Invalid session token");

    const rows = await sql<{ role: string }[]>`
      select role::text as role
      from public.user_roles
      where user_id = ${data.user.id}
      order by case role
        when 'admin'::public.app_role then 1
        when 'pastor'::public.app_role then 2
        when 'finance'::public.app_role then 3
        when 'family_head'::public.app_role then 4
        when 'aux_secretary'::public.app_role then 5
        when 'guest_preacher'::public.app_role then 6
        when 'staff'::public.app_role then 7
        else 8
      end
    `;
    const roles = [...new Set(rows.map((row) => row.role))].sort((a, b) => roleRank[a] - roleRank[b]);

    return new Response(JSON.stringify({ userId: data.user.id, email: data.user.email, roles }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Role verification failed" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});