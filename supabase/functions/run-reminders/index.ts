import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.105.1";
import { sendEmail } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );


  // Recipient pool: admins, pastors, family_heads, staff
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("user_id, role")
    .in("role", ["admin", "pastor", "family_head", "staff"]);
  const leaderIds = [...new Set((roleRows ?? []).map((r) => r.user_id as string))];

  let birthdayCount = 0;
  let eventCount = 0;

  // ---- Birthdays today ----
  const today = new Date();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();
  const { data: members } = await supabase
    .from("members")
    .select("id, first_name, last_name, date_of_birth, email")
    .eq("status", "Active")
    .not("date_of_birth", "is", null);

  for (const m of members ?? []) {
    const dob = m.date_of_birth as string;
    const [, month, day] = dob.split("-").map(Number);
    if (month !== todayMonth || day !== todayDay) continue;

    const key = `birthday:${m.id}:${today.getFullYear()}`;
    const { data: existing } = await supabase.from("reminder_log").select("id").eq("reminder_key", key).maybeSingle();
    if (existing) continue;

    const name = `${m.first_name} ${m.last_name}`;
    const title = `🎂 Birthday today: ${name}`;
    const notifs = leaderIds.map((uid) => ({ user_id: uid, title, body: "Wish them well!", category: "birthday", link: "/admin?tab=birthdays" }));
    if (notifs.length) await supabase.from("notifications").insert(notifs);

    if (m.email) {
      try {
        await sendEmail({
          to: m.email as string,
          subject: `Happy Birthday, ${m.first_name}!`,
          text: `Happy birthday, ${m.first_name}! 🎉 Wishing you a joyful year ahead from all of us at church.`,
        });
      } catch {
        // Email delivery failure shouldn't block logging/notifications
      }
    }

    await supabase.from("reminder_log").insert({ reminder_key: key, trigger_type: "birthday", payload: { member_id: m.id } });
    birthdayCount++;
  }

  // ---- Events starting in next 24h ----
  const now = new Date();
  const in24 = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const { data: events } = await supabase
    .from("events")
    .select("id, title, start_time, location")
    .gte("start_time", now.toISOString())
    .lte("start_time", in24.toISOString());

  for (const ev of events ?? []) {
    const key = `event24h:${ev.id}`;
    const { data: existing } = await supabase.from("reminder_log").select("id").eq("reminder_key", key).maybeSingle();
    if (existing) continue;

    const when = new Date(ev.start_time as string).toLocaleString();
    const title = `📅 Event tomorrow: ${ev.title}`;
    const body = `${when}${ev.location ? ` • ${ev.location}` : ""}`;
    const notifs = leaderIds.map((uid) => ({ user_id: uid, title, body, category: "event", link: `/events` }));
    if (notifs.length) await supabase.from("notifications").insert(notifs);
    await supabase.from("reminder_log").insert({ reminder_key: key, trigger_type: "event24h", payload: { event_id: ev.id } });
    eventCount++;
  }

  return new Response(JSON.stringify({ ok: true, birthdayCount, eventCount, recipients: leaderIds.length }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
