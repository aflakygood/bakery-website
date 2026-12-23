// Builds the "all orders in a drop" email the owner can send to herself: every order, then the
// combined quantity of each menu item so it is clear how much to make. Pure (no network), so it is unit-testable.
import { formatPickupDate, parsePickupOptions, pickupWhen, type PickupFields } from "./pickup.ts";
import { parseVariants } from "./variants.ts";

// The only place the summary is ever sent; the browser cannot choose a recipient.
export const ORDERS_EMAIL = "aflakygood@gmail.com";

export type SummaryLine = { item_id?: string; variant_id?: string; name: string; qty: number; price_cents?: number; custom?: boolean };
export type SummaryOrder = {
  id: string; customer_name: string; email: string; phone: string; items: SummaryLine[];
  subtotal_cents: number | null; total_cents: number; discount_code: string | null; discount_percent: number | null;
  status: string; source?: string | null; payment_method?: string | null; pickup_slot?: string | null; created_at: string;
};
export type SummaryMenuItem = { id: string; name: string; variants: unknown; sort: number };
export type SummaryDrop = PickupFields & { title: string; pickup_options?: unknown };

const GREEN = "#1f5133";
const CREAM = "#fffef3";
const LAVENDER = "#ebecf5";
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const sourceName: Record<string, string> = { website: "website", whatsapp: "whatsapp", instagram: "instagram", phone: "phone call", other: "other" };

export type ProductionGroup = { name: string; total: number; parts: { label: string; qty: number }[] };
export type Production = { groups: ProductionGroup[]; custom: { name: string; qty: number }[]; units: number };

// Combines every order's lines into one quantity per menu item (with a breakdown per variation).
// Free-form manual lines are kept apart because they aren't on the menu.
export function productionTotals(orders: SummaryOrder[], menu: SummaryMenuItem[]): Production {
  const byId = new Map(menu.map((m) => [m.id, m]));
  const byName = new Map(menu.map((m) => [m.name, m]));
  type Group = { name: string; sort: number; total: number; parts: Map<string, { label: string; qty: number; order: number }> };
  const groups = new Map<string, Group>();
  const custom = new Map<string, { name: string; qty: number }>();
  let units = 0;

  for (const order of orders) {
    for (const line of order.items) {
      units += line.qty;
      if (line.custom) {
        const key = line.name.trim().toLowerCase();
        const entry = custom.get(key) ?? { name: line.name.trim(), qty: 0 };
        entry.qty += line.qty;
        custom.set(key, entry);
        continue;
      }
      // Older lines may lack item_id; fall back to the name like the admin page does.
      const item = line.item_id ? byId.get(line.item_id) : byName.get(line.name);
      const key = item ? `item:${item.id}` : `name:${line.name}`;
      const group = groups.get(key) ?? { name: item?.name ?? line.name, sort: item ? item.sort : Number.MAX_SAFE_INTEGER, total: 0, parts: new Map() };
      group.total += line.qty;
      if (item && line.variant_id) {
        const variants = parseVariants(item.variants);
        const index = variants.findIndex((v) => v.id === line.variant_id);
        const label = index >= 0 ? variants[index].label : line.name;
        const part = group.parts.get(label) ?? { label, qty: 0, order: index >= 0 ? index : variants.length };
        part.qty += line.qty;
        group.parts.set(label, part);
      }
      groups.set(key, group);
    }
  }

  return {
    groups: [...groups.values()]
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
      .map((g) => ({ name: g.name, total: g.total, parts: [...g.parts.values()].sort((a, b) => a.order - b.order).map(({ label, qty }) => ({ label, qty })) })),
    custom: [...custom.values()].sort((a, b) => a.name.localeCompare(b.name)),
    units,
  };
}

const placed = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
}).toLowerCase();

// "whatsapp", "paid · zelle", "paid · cash · picked up", "NOT PAID YET"
export function orderTags(o: Pick<SummaryOrder, "status" | "source" | "payment_method">) {
  const tags = [sourceName[o.source ?? "website"] ?? o.source ?? "website"];
  if (o.status === "unpaid") tags.push("NOT PAID YET");
  else {
    tags.push(["paid", o.payment_method].filter(Boolean).join(" · "));
    if (o.status === "picked_up") tags.push("picked up");
  }
  return tags;
}

// Orders split by the pickup time the customer chose, in the drop's option order; orders with no choice come last.
export function pickupGroups(orders: SummaryOrder[], options: string[]) {
  const slotOf = (o: SummaryOrder) => o.pickup_slot?.trim() || "";
  const rank = (slot: string) => (slot === "" ? Infinity : options.includes(slot) ? options.indexOf(slot) : options.length);
  return [...new Set(orders.map(slotOf))].sort((a, b) => rank(a) - rank(b))
    .map((slot) => ({ slot, orders: orders.filter((o) => slotOf(o) === slot) }));
}

export function ordersSummaryEmail(drop: SummaryDrop, orders: SummaryOrder[], menu: SummaryMenuItem[]) {
  const production = productionTotals(orders, menu);
  const groups = pickupGroups(orders, parsePickupOptions(drop.pickup_options));
  // Only worth splitting the totals when customers actually picked different pickup times.
  const byPickup = groups.length > 1 ? groups.map((g) => ({ ...g, production: productionTotals(g.orders, menu) })) : [];
  const received = orders.filter((o) => o.status !== "unpaid").reduce((n, o) => n + o.total_cents, 0);
  const owed = orders.filter((o) => o.status === "unpaid").reduce((n, o) => n + o.total_cents, 0);
  const unpaidCount = orders.filter((o) => o.status === "unpaid").length;
  const noun = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const when = pickupWhen(drop).replace(/\u00a0/g, " ").toLowerCase();
  const date = drop.pickup_date ? formatPickupDate(drop.pickup_date).toLowerCase() : "";
  const title = drop.title?.trim() || "this week's drop";
  const subject = `orders${date ? ` for pickup ${date}` : ` · ${title}`} · ${noun(orders.length, "order")} · a flaky good.`;
  const overview = [
    noun(orders.length, "order"), noun(production.units, "item"), `${money(received)} paid`,
    ...(unpaidCount ? [`${money(owed)} not paid yet (${unpaidCount})`] : []),
  ].join(" · ");

  const totals = (o: SummaryOrder) => {
    const subtotal = o.subtotal_cents ?? o.total_cents;
    const off = o.discount_percent ? subtotal - o.total_cents : 0;
    return { subtotal, off };
  };

  const productionLines = (p: Production) => [
    ...p.groups.flatMap((g) => [`${g.name}: ${g.total}`, ...g.parts.map((part) => `    ${part.label}: ${part.qty}`)]),
    ...(p.custom.length ? ["", "custom items (not on the menu)", ...p.custom.map((c) => `${c.name}: ${c.qty}`)] : []),
  ];

  const text = [
    "a flaky good. · orders summary",
    title,
    when,
    overview,
    "",
    `ORDERS (${orders.length})`,
    ...orders.flatMap((o, i) => {
      const { subtotal, off } = totals(o);
      return [
        "",
        `${i + 1}. ${o.customer_name.trim()} · placed ${placed(o.created_at)}`,
        `   ${[o.email, o.phone].filter(Boolean).join(" · ")}`,
        `   ${orderTags(o).join(" · ")}`,
        ...(o.pickup_slot ? [`   pickup: ${o.pickup_slot}`] : []),
        ...o.items.map((l) => `   ${l.qty} x ${l.name}${l.price_cents != null ? `  ${money(l.qty * l.price_cents)}` : ""}`),
        ...(off ? [`   subtotal  ${money(subtotal)}`, `   ${o.discount_percent}% discount${o.discount_code ? ` (${o.discount_code})` : ""}  -${money(off)}`] : []),
        `   ${o.status === "unpaid" ? "total due" : "total"}  ${money(o.total_cents)}`,
      ];
    }),
    "",
    "TOTAL TO MAKE",
    ...productionLines(production),
    "",
    `${noun(production.units, "item")} in total`,
    ...byPickup.flatMap((g) => [
      "",
      `TO MAKE FOR ${g.slot ? `PICKUP: ${g.slot}` : "NO PICKUP TIME CHOSEN"} (${noun(g.orders.length, "order")})`,
      ...productionLines(g.production),
      "",
      `${noun(g.production.units, "item")} for this pickup time`,
    ]),
  ].join("\n");

  const cell = (left: string, right: string, style = "") =>
    `<tr><td style="padding:3px 0;${style}">${left}</td><td align="right" style="padding:3px 0;white-space:nowrap;${style}">${right}</td></tr>`;
  const tag = (label: string) => {
    const warn = label === "NOT PAID YET";
    return `<span style="display:inline-block;margin:0 6px 4px 0;padding:2px 8px;border-radius:10px;font-size:11px;background:${warn ? "#f8dcd8" : LAVENDER};color:${warn ? "#a32b1d" : GREEN};">${esc(label)}</span>`;
  };
  const orderBlocks = orders.map((o, i) => {
    const { subtotal, off } = totals(o);
    return `<tr><td style="padding:14px 0;border-bottom:1px solid #e4e6dc;">
      <div style="font-size:15px;font-weight:900;">${i + 1}. ${esc(o.customer_name.trim())} <span style="font-weight:400;font-size:12px;color:#5b7a66;">placed ${esc(placed(o.created_at))}</span></div>
      <div style="font-size:12px;color:#5b7a66;padding:2px 0 6px;">${esc([o.email, o.phone].filter(Boolean).join(" · "))}</div>
      <div>${orderTags(o).map(tag).join("")}</div>
      ${o.pickup_slot ? `<div style="font-size:13px;font-weight:900;padding:0 0 6px;">pickup: ${esc(o.pickup_slot)}</div>` : ""}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:${GREEN};">
        ${o.items.map((l) => cell(`${l.qty} &times; ${esc(l.name)}`, l.price_cents != null ? money(l.qty * l.price_cents) : "")).join("")}
        ${off ? cell("subtotal", money(subtotal), "color:#5b7a66;") + cell(`${o.discount_percent}% discount${o.discount_code ? ` (${esc(o.discount_code)})` : ""}`, `&minus;${money(off)}`, "color:#5b7a66;") : ""}
        ${cell(`<strong>${o.status === "unpaid" ? "total due" : "total"}</strong>`, `<strong>${money(o.total_cents)}</strong>`)}
      </table></td></tr>`;
  }).join("");

  const makeRows = (p: Production) => p.groups.map((g) =>
    cell(`<strong>${esc(g.name)}</strong>`, `<strong style="font-size:18px;">${g.total}</strong>`, "padding-top:8px;")
    + g.parts.map((part) => cell(`&nbsp;&nbsp;&nbsp;${esc(part.label)}`, String(part.qty), "color:#5b7a66;font-size:13px;")).join("")).join("")
    + (p.custom.length
      ? `<tr><td colspan="2" style="padding:14px 0 2px;font-size:12px;color:#5b7a66;">custom items (not on the menu)</td></tr>${p.custom.map((c) => cell(esc(c.name), `<strong>${c.qty}</strong>`)).join("")}`
      : "");
  const makeBox = (heading: string, p: Production, closing: string) => `<tr><td style="height:16px;"></td></tr>
  <tr><td style="background:${LAVENDER};border-radius:6px;padding:20px 22px;">
    <div style="font-size:18px;font-weight:900;padding-bottom:6px;">${esc(heading)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;color:${GREEN};">${makeRows(p)}
      ${cell(`<strong>${esc(closing)}</strong>`, "", "padding-top:12px;border-top:1px solid #c9cde0;")}
    </table>
  </td></tr>`;

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:${CREAM};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${FONT};color:${GREEN};">
  <tr><td style="font-size:28px;font-weight:900;letter-spacing:-0.5px;padding-bottom:4px;">orders.</td></tr>
  <tr><td style="font-size:15px;padding-bottom:2px;">${esc(title)}</td></tr>
  ${when ? `<tr><td style="font-size:13px;color:#5b7a66;padding-bottom:2px;">${esc(when)}</td></tr>` : ""}
  <tr><td style="font-size:13px;color:#5b7a66;padding-bottom:20px;">${esc(overview)}</td></tr>
  <tr><td style="border:1px solid #dfe3d6;border-radius:6px;padding:8px 20px;">
    <div style="font-size:18px;font-weight:900;padding:12px 0 0;">orders (${orders.length})</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${orderBlocks || `<tr><td style="padding:14px 0;font-size:14px;">no orders yet.</td></tr>`}</table>
  </td></tr>
  ${makeBox("total to make", production, `${noun(production.units, "item")} in total`)}
  ${byPickup.map((g) => makeBox(`to make · ${g.slot ? `pickup: ${g.slot}` : "no pickup time chosen"} (${noun(g.orders.length, "order")})`, g.production, `${noun(g.production.units, "item")} for this pickup time`)).join("")}
  <tr><td style="font-size:12px;color:#5b7a66;padding-top:20px;">a flaky good. &middot; sent from the admin page</td></tr>
</table></td></tr></table></body></html>`;

  return { subject, text, html };
}
