import { FunctionsHttpError } from "@supabase/supabase-js";

// Helpers for the admin "manual order" form (orders typed in from WhatsApp / phone calls).

export const sourceLabel: Record<string, string> = { whatsapp: "whatsapp", instagram: "instagram", phone: "phone call", other: "other" };

export const paymentLabel: Record<string, string> = { zelle: "zelle", cash: "cash", card: "card" };

// Same rounding the server uses, so the preview total matches what gets saved.
export { discountCents } from "../../supabase/functions/_shared/discount.ts";

// Matches the limits enforced by the manual-order edge function.
const MAX_QTY = 500;
const MAX_PRICE_CENTS = 1_000_000;

// Blank or "0" means the item isn't part of the order; null means the text isn't a valid quantity.
export const parseQty = (text: string): number | null => {
  const t = text.trim();
  if (!t) return 0;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > MAX_QTY ? null : n;
};

// Whole-order discount typed by the owner: blank means none; null means not a whole number from 0 to 100.
export const parsePercent = (text: string): number | null => {
  const t = text.trim().replace(/%$/, "").trim();
  if (!t) return 0;
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n > 100 ? null : n;
};

// " (10% off · friends)" for website orders with a code, " (10% off)" for a manual discount.
export const discountNote = (order: { discount_percent: number | null; discount_code: string | null }) =>
  order.discount_percent ? ` (${order.discount_percent}% off${order.discount_code ? ` · ${order.discount_code}` : ""})` : "";

// Dollars typed by the owner ("12", "12.5", "12.50") as whole cents; null when invalid.
export const parseDollars = (text: string): number | null => {
  const t = text.trim();
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents > MAX_PRICE_CENTS ? null : cents;
};

export async function functionError(error: unknown) {
  if (error instanceof FunctionsHttpError) {
    try { return (await error.context.json()).error ?? "Something went wrong."; } catch { /* ignore */ }
  }
  return "Something went wrong. Please try again.";
}

type Line = { name: string; qty: number; price_cents?: number };

// "2× sourdough, 1× cake". Manual orders also show each line's unit price, since the owner sets it.
export const lineSummary = (order: { source?: string; items: Line[] }) => {
  const manual = !!order.source && order.source !== "website";
  return order.items.map((line) => `${line.qty}× ${line.name}${manual && line.price_cents != null ? ` @ $${(line.price_cents / 100).toFixed(2)}` : ""}`).join(", ");
};
