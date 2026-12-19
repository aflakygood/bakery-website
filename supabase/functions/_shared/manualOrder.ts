// Builds the order lines for an order the owner types in by hand. Unlike website checkout,
// the owner picks each line's unit price, so only the menu structure (names, variations) is checked here.
import { lineName, parseVariants } from "./variants.ts";

export type ManualLineInput = { item_id?: string; variant_id?: string; name?: string; qty: number; price_cents: number };
export type MenuRow = { id: string; name: string; variants: unknown };
// custom marks free-form lines that are not a menu item, so they never count toward stock.
export type OrderLine = { item_id?: string; variant_id?: string; name: string; qty: number; price_cents: number; custom?: true };

// Keeps total_cents (integer column) far from overflow even with many large lines.
export const MAX_TOTAL_CENTS = 100_000_000;

export function buildManualLines(menu: MenuRow[], input: ManualLineInput[]): { lines: OrderLine[]; total_cents: number } | { error: string } {
  const lines: OrderLine[] = [];
  let total = 0;
  for (const { item_id, variant_id, name, qty, price_cents } of input) {
    if (!item_id) {
      if (!name?.trim()) return { error: "Every custom item needs a name." };
      lines.push({ name: name.trim(), qty, price_cents, custom: true });
    } else {
      const item = menu.find((m) => m.id === item_id);
      if (!item) return { error: "An item is no longer on the menu. Refresh the page." };
      const variants = parseVariants(item.variants);
      if (!variants.length) {
        if (variant_id) return { error: `The options for ${item.name} changed. Refresh the page.` };
        lines.push({ item_id, name: item.name, qty, price_cents });
      } else {
        const v = variants.find((x) => x.id === variant_id);
        if (!v) return { error: `The options for ${item.name} changed. Refresh the page.` };
        lines.push({ item_id, variant_id: v.id, name: lineName(item.name, v.label), qty, price_cents });
      }
    }
    total += qty * price_cents;
  }
  if (total > MAX_TOTAL_CENTS) return { error: "That total is too large. Check the prices and quantities." };
  return { lines, total_cents: total };
}
