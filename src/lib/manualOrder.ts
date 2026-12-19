import { FunctionsHttpError } from "@supabase/supabase-js";

// Helpers for the admin "manual order" form (orders typed in from WhatsApp / phone calls).

export const sourceLabel: Record<string, string> = { whatsapp: "whatsapp", phone: "phone call", other: "other" };

export const paymentLabel: Record<string, string> = { zelle: "zelle", cash: "cash", card: "card" };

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
