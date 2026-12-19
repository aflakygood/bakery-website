import { describe, expect, it } from "vitest";
import { ORDERS_EMAIL, orderTags, ordersSummaryEmail, productionTotals, type SummaryOrder } from "../../supabase/functions/_shared/ordersSummary";

const menu = [
  { id: "cookie", name: "cookies", variants: [], sort: 2 },
  {
    id: "focaccia", name: "focaccia", sort: 1,
    variants: [{ id: "mini", label: "mini", price_cents: 800 }, { id: "big", label: "big", price_cents: 2400 }],
  },
  { id: "old", name: "retired loaf", variants: [], sort: 3 },
];

const order = (id: string, over: Partial<SummaryOrder>): SummaryOrder => ({
  id, customer_name: id, email: `${id}@example.com`, phone: "", items: [], subtotal_cents: null, total_cents: 0,
  discount_code: null, discount_percent: null, status: "paid", source: "website", payment_method: null, created_at: "2026-10-20T18:00:00Z", ...over,
});

const orders = [
  order("alice", {
    items: [
      { item_id: "focaccia", variant_id: "big", name: "focaccia — big", qty: 1, price_cents: 2400 },
      { item_id: "cookie", name: "cookies", qty: 6, price_cents: 300 },
    ],
    total_cents: 4200,
  }),
  order("bob", {
    status: "unpaid", source: "instagram", phone: "555-0100",
    items: [
      { item_id: "focaccia", variant_id: "mini", name: "focaccia — mini", qty: 2, price_cents: 800 },
      { item_id: "focaccia", variant_id: "big", name: "focaccia — big", qty: 2, price_cents: 2400 },
      { name: "Birthday Cake ", qty: 1, price_cents: 4550, custom: true },
    ],
    subtotal_cents: 10950, discount_percent: 10, total_cents: 9855,
  }),
  order("cara", {
    status: "picked_up", source: "whatsapp", payment_method: "zelle",
    items: [{ name: "birthday cake", qty: 2, price_cents: 4000, custom: true }, { name: "cookies", qty: 1, price_cents: 300 }, { item_id: "old", name: "retired loaf", qty: 1, price_cents: 500 }],
    total_cents: 8800,
  }),
];

describe("productionTotals", () => {
  it("combines every order into one quantity per menu item, with variations broken out in menu order", () => {
    const { groups, units } = productionTotals(orders, menu);
    expect(groups).toEqual([
      { name: "focaccia", total: 5, parts: [{ label: "mini", qty: 2 }, { label: "big", qty: 3 }] },
      // cara's legacy line has no item_id, so it falls back to the menu item with the same name
      { name: "cookies", total: 7, parts: [] },
      { name: "retired loaf", total: 1, parts: [] },
    ]);
    expect(units).toBe(16);
  });

  it("lists free-form lines apart from menu items, merging repeats regardless of case", () => {
    expect(productionTotals(orders, menu).custom).toEqual([{ name: "Birthday Cake", qty: 3 }]);
  });

  it("keeps lines for items no longer on the menu under their own name", () => {
    const { groups } = productionTotals([order("x", { items: [{ item_id: "gone", name: "mystery pie", qty: 3 }] })], menu);
    expect(groups).toEqual([{ name: "mystery pie", total: 3, parts: [] }]);
  });
});

describe("orderTags", () => {
  it("shows source, payment and pickup state", () => {
    expect(orderTags(orders[0])).toEqual(["website", "paid"]);
    expect(orderTags(orders[1])).toEqual(["instagram", "NOT PAID YET"]);
    expect(orderTags(orders[2])).toEqual(["whatsapp", "paid · zelle", "picked up"]);
  });
});

describe("ordersSummaryEmail", () => {
  const drop = { title: "fall bake", pickup_info: "", pickup_date: "2026-10-24", pickup_start: "09:00:00", pickup_end: "11:00:00", pickup_location: "" };
  const mail = ordersSummaryEmail(drop, orders, menu);

  it("is addressed to the owner's fixed inbox", () => {
    expect(ORDERS_EMAIL).toBe("aflakygood@gmail.com");
  });

  it("puts the pickup date and order count in the subject", () => {
    expect(mail.subject).toBe("orders for pickup saturday oct 24 · 3 orders · a flaky good.");
  });

  it("summarizes paid vs unpaid money and items made", () => {
    expect(mail.text).toContain("3 orders · 16 items · $130.00 paid · $98.55 not paid yet (1)");
  });

  it("lists each order before the combined quantities", () => {
    const { text } = mail;
    expect(text.indexOf("1. alice")).toBeGreaterThan(-1);
    expect(text.indexOf("2. bob")).toBeGreaterThan(text.indexOf("1. alice"));
    expect(text.indexOf("TOTAL TO MAKE")).toBeGreaterThan(text.indexOf("3. cara"));
    expect(text).toContain("bob@example.com · 555-0100");
    expect(text).toContain("instagram · NOT PAID YET");
    expect(text).toContain("10% discount  -$10.95");
    expect(text).toContain("total due  $98.55");
    expect(text).toContain("whatsapp · paid · zelle · picked up");
  });

  it("totals each item to make, with variations and custom items", () => {
    const make = mail.text.slice(mail.text.indexOf("TOTAL TO MAKE"));
    expect(make).toContain("focaccia: 5\n    mini: 2\n    big: 3");
    expect(make).toContain("cookies: 7");
    expect(make).toContain("custom items (not on the menu)\nBirthday Cake: 3");
    expect(make).toContain("16 items in total");
    expect(mail.html).toContain("total to make");
  });

  it("escapes customer-supplied text in the html", () => {
    const evil = ordersSummaryEmail(drop, [order("<b>x</b>", { customer_name: "<script>alert(1)</script>", items: [{ name: "<img src=x>", qty: 1, custom: true }] })], menu);
    expect(evil.html).not.toContain("<script>");
    expect(evil.html).not.toContain("<img src=x>");
    expect(evil.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("handles a drop with no pickup date", () => {
    const m = ordersSummaryEmail({ ...drop, pickup_date: null, pickup_info: "Sat 9-11" }, orders.slice(0, 1), menu);
    expect(m.subject).toBe("orders · fall bake · 1 order · a flaky good.");
    expect(m.text).toContain("sat 9-11");
  });
});
