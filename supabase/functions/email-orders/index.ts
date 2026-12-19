import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { sendSummaryEmail } from "../_shared/email.ts";
import { ORDERS_EMAIL, ordersSummaryEmail, type SummaryOrder } from "../_shared/ordersSummary.ts";

const Body = z.object({ drop_id: z.string().uuid() });

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Owner-only. The recipient is fixed server-side, so this can't be used to mail customer data anywhere else.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Sign in as the owner first." }, 401);
    const { data: isAdmin } = await db.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isAdmin) return json({ error: "Not allowed." }, 403);

    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return json({ error: "Choose a drop to send." }, 400);

    const { data: drop } = await db.from("drops").select("*").eq("id", parsed.data.drop_id).maybeSingle();
    if (!drop) return json({ error: "Drop not found." }, 404);

    // Test orders and abandoned/failed checkouts aren't real orders.
    const { data: orders, error: ordersError } = await db.from("orders").select("*")
      .eq("drop_id", drop.id).eq("is_test", false).in("status", ["paid", "unpaid", "picked_up"]).order("created_at", { ascending: true });
    if (ordersError) throw ordersError;
    if (!orders?.length) return json({ error: "This drop has no orders to send yet." }, 400);

    // Archived items are included: they may still be in orders placed earlier in the drop.
    const { data: menu, error: menuError } = await db.from("drop_items").select("id, name, variants, sort").eq("drop_id", drop.id);
    if (menuError) throw menuError;

    const mail = ordersSummaryEmail(drop, orders as SummaryOrder[], menu ?? []);
    const sent = await sendSummaryEmail(ORDERS_EMAIL, mail);
    if (!sent) return json({ error: "The email couldn't be sent. Please try again." }, 502);
    return json({ ok: true, count: orders.length, to: ORDERS_EMAIL });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
