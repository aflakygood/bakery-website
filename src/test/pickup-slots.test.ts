import { describe, expect, it } from "vitest";
import { parsePickupOptions, pickupWhenFor, resolvePickupSlot } from "../../supabase/functions/_shared/pickup";
import { ordersSummaryEmail, pickupGroups, type SummaryOrder } from "../../supabase/functions/_shared/ordersSummary";

const FRI = "Friday Dec 25th 10am - 12pm pickup";
const THU = "Thursday Dec 24th 2pm - 4pm pickup";

describe("pickup options", () => {
  it("keeps only non-blank strings, trimmed, from the stored list", () => {
    expect(parsePickupOptions([` ${FRI} `, "", "  ", 5, null, THU])).toEqual([FRI, THU]);
    expect(parsePickupOptions(null)).toEqual([]);
    expect(parsePickupOptions("nope")).toEqual([]);
  });

  it("gives no slot when the drop offers no choices, whatever the browser sent", () => {
    expect(resolvePickupSlot([], undefined)).toEqual({ slot: null });
    expect(resolvePickupSlot([], FRI)).toEqual({ slot: null });
  });

  it("defaults to the first option and accepts any listed option", () => {
    expect(resolvePickupSlot([FRI, THU], undefined)).toEqual({ slot: FRI });
    expect(resolvePickupSlot([FRI, THU], "")).toEqual({ slot: FRI });
    expect(resolvePickupSlot([FRI, THU], THU)).toEqual({ slot: THU });
  });

  it("rejects a time the drop doesn't offer, so an order can't carry a made-up slot", () => {
    expect(resolvePickupSlot([FRI, THU], "Sunday 3am")).toHaveProperty("error");
  });

  it("shows the chosen slot instead of the drop's own pickup time", () => {
    const drop = { pickup_info: "", pickup_date: "2026-12-25", pickup_start: "10:00:00", pickup_end: "12:00:00", pickup_location: "" };
    expect(pickupWhenFor(drop, THU)).toBe(THU);
    expect(pickupWhenFor(drop, null)).toContain("Friday Dec 25");
  });
});

describe("orders summary by pickup time", () => {
  const drop = { title: "last crumb", pickup_info: "", pickup_date: "2026-12-25", pickup_start: "10:00:00", pickup_end: "12:00:00", pickup_location: "", pickup_options: [FRI, THU] };
  const order = (id: string, over: Partial<SummaryOrder>): SummaryOrder => ({
    id, customer_name: id, email: `${id}@example.com`, phone: "", items: [{ item_id: "cookie", name: "cookies", qty: 2, price_cents: 300 }],
    subtotal_cents: null, total_cents: 600, discount_code: null, discount_percent: null, status: "paid", source: "website", payment_method: null,
    pickup_slot: null, created_at: "2026-12-20T18:00:00Z", ...over,
  });
  const menu = [{ id: "cookie", name: "cookies", variants: [], sort: 1 }];

  it("orders the groups like the drop's options, with orders that chose nothing last", () => {
    const groups = pickupGroups([order("a", { pickup_slot: THU }), order("b", {}), order("c", { pickup_slot: FRI }), order("d", { pickup_slot: THU })], [FRI, THU]);
    expect(groups.map((g) => [g.slot, g.orders.map((o) => o.id)])).toEqual([[FRI, ["c"]], [THU, ["a", "d"]], ["", ["b"]]]);
  });

  it("shows each order's pickup time and a separate 'to make' list per time", () => {
    const orders = [order("ann", { pickup_slot: FRI }), order("ben", { pickup_slot: THU }), order("cy", { pickup_slot: THU, items: [{ item_id: "cookie", name: "cookies", qty: 3, price_cents: 300 }] })];
    const { text, html } = ordersSummaryEmail(drop, orders, menu);
    expect(text).toContain(`   pickup: ${THU}`);
    expect(text).toContain("TOTAL TO MAKE\ncookies: 7");
    expect(text).toContain(`TO MAKE FOR PICKUP: ${FRI} (1 order)\ncookies: 2`);
    expect(text).toContain(`TO MAKE FOR PICKUP: ${THU} (2 orders)\ncookies: 5`);
    expect(text.indexOf(FRI, text.indexOf("TO MAKE FOR"))).toBeLessThan(text.indexOf(THU, text.indexOf("TO MAKE FOR")));
    expect(html).toContain(`pickup: ${THU}`);
  });

  it("adds no per-time lists when everyone has the same time or none was chosen", () => {
    expect(ordersSummaryEmail(drop, [order("a", { pickup_slot: FRI }), order("b", { pickup_slot: FRI })], menu).text).not.toContain("TO MAKE FOR");
    expect(ordersSummaryEmail({ ...drop, pickup_options: [] }, [order("a", {}), order("b", {})], menu).text).not.toContain("pickup:");
  });
});
