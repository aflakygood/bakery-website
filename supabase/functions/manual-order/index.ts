import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { EMAIL_RE } from "../_shared/contact.ts";
import { discountCents } from "../_shared/discount.ts";
import { sendOrderEmail } from "../_shared/email.ts";
import { buildManualLines } from "../_shared/manualOrder.ts";
import { MAX_PICKUP_OPTION_LENGTH, parsePickupOptions, resolvePickupSlot } from "../_shared/pickup.ts";

const Line = z.object({
  item_id: z.string().uuid().optional(),
  variant_id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(100).optional(),
  qty: z.number().int().min(1).max(500),
  price_cents: z.number().int().min(0).max(1_000_000),
});

const Method = z.enum(["zelle", "cash", "card"]);

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    drop_id: z.string().uuid(),
    customer_name: z.string().trim().min(1).max(100),
    email: z.string().trim().max(254).regex(EMAIL_RE),
    phone: z.string().trim().max(30).regex(/^[0-9+()\-.\s]*$/).optional().default(""),
    source: z.enum(["whatsapp", "instagram", "phone", "other"]),
    discount_percent: z.number().int().min(0).max(100).optional().default(0),
    payment: z.union([z.literal("unpaid"), Method]),
    pickup_slot: z.string().max(MAX_PICKUP_OPTION_LENGTH + 20).optional(),
    lines: z.array(Line).min(1).max(40),
  }),
  z.object({ action: z.literal("mark_paid"), order_id: z.string().uuid(), payment_method: Method }),
]);

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Owner-only: prices and paid status for hand-entered orders are accepted here, never straight from the browser.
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
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      const message = field === "email" ? "Enter a valid email address (e.g. name@example.com)."
        : field === "phone" ? "Enter a valid phone number."
        : field === "discount_percent" ? "Enter a discount from 0 to 100."
        : field === "payment_method" ? "Choose how the order was paid."
        : "Please check the order details and try again.";
      return json({ error: message }, 400);
    }
    const input = parsed.data;

    if (input.action === "mark_paid") {
      const { data } = await db.from("orders").update({ status: "paid", payment_method: input.payment_method }).eq("id", input.order_id).eq("status", "unpaid").select("id");
      if (!data?.length) return json({ error: "Order not found." }, 404);
      return json({ ok: true });
    }

    // Manual orders always go into the current drop (the newest drop that isn't a draft).
    const { data: drop } = await db.from("drops").select("*").eq("is_draft", false).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!drop || drop.id !== input.drop_id) return json({ error: "That is no longer the current drop. Refresh the page." }, 409);

    const slot = resolvePickupSlot(parsePickupOptions(drop.pickup_options), input.pickup_slot);
    if ("error" in slot) return json({ error: slot.error }, 409);

    const { data: menu, error: menuError } = await db.from("drop_items").select("id, name, variants").eq("drop_id", drop.id).eq("archived", false);
    if (menuError) throw menuError;
    const built = buildManualLines(menu ?? [], input.lines);
    if ("error" in built) return json({ error: built.error }, 400);

    const paid = input.payment !== "unpaid";
    const subtotal = built.total_cents;
    const total = subtotal - discountCents(subtotal, input.discount_percent);
    const { data: order, error: orderError } = await db.from("orders").insert({
      drop_id: drop.id, customer_name: input.customer_name, email: input.email, phone: input.phone, sms_opt_in: false,
      items: built.lines, total_cents: total, subtotal_cents: subtotal, discount_percent: input.discount_percent || null,
      status: paid ? "paid" : "unpaid", payment_method: paid ? input.payment : null, source: input.source, is_test: false,
      ...(slot.slot ? { pickup_slot: slot.slot } : {}),
    }).select("id").single();
    if (orderError) throw orderError;

    const { data: address } = await db.from("private_settings").select("value").eq("key", "pickup_address").maybeSingle();
    const emailSent = await sendOrderEmail(input.email, {
      customer_name: input.customer_name,
      items: built.lines.map(({ name, qty, price_cents }) => ({ name, qty, price_cents })),
      subtotal_cents: subtotal, total_cents: total, discount_percent: input.discount_percent || null,
      pickup: drop, pickup_address: address?.value ?? null, paid, pickup_slot: slot.slot,
    });
    return json({ ok: true, order_id: order.id, email_sent: emailSent });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
