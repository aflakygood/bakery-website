import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Admin from "@/pages/Admin";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(async (..._args: unknown[]) => ({ data: { ok: true } as Record<string, unknown> | null, error: null as Error | null })) }));

const orders = [
  {
    id: "web", customer_name: "web wendy", email: "w@example.com", phone: "", sms_opt_in: false, items: [{ item_id: "i1", name: "sourdough", qty: 1 }],
    total_cents: 1200, discount_code: "friends", discount_percent: 10, status: "paid", source: "website", is_test: false, created_at: "2026-01-01T10:00:00Z",
  },
  {
    id: "wa", customer_name: "walter", email: "walter@example.com", phone: "555-0100", sms_opt_in: false,
    items: [{ item_id: "i1", name: "sourdough", qty: 2, price_cents: 1000 }, { name: "sourdough", qty: 1, price_cents: 4550, custom: true }],
    total_cents: 6550, discount_code: null, discount_percent: 15, status: "unpaid", source: "instagram", is_test: false, created_at: "2026-01-01T11:00:00Z",
    pickup_slot: "Thursday Dec 24th 2pm - 4pm pickup",
  },
];

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      getSession: async () => ({ data: { session: { user: { id: "owner" } } } }),
    },
    rpc: async () => ({ data: true }),
    functions: { invoke: mocks.invoke },
    from: (table: string) => {
      const result = () => {
        if (table === "drops") return { data: {
          id: "drop", title: "this week", is_open: true, opens_at: null, closes_at: null,
          pickup_date: null, pickup_start: null, pickup_end: null, pickup_location: "",
        }, error: null };
        if (table === "orders") return { data: orders, error: null };
        if (table === "item_groups") return { data: [], error: null };
        return { data: [{
          id: "i1", name: "sourdough", description: "", ingredients: "", price_cents: 1200, variants: [],
          total_qty: 10, min_per_order: 1, max_per_order: 3, sort: 1, image_url: null, group_id: null, archived: false,
        }], error: null };
      };
      const query = {
        select: vi.fn(() => query), eq: vi.fn(() => query), in: vi.fn(() => query), limit: vi.fn(() => query), order: vi.fn(() => query),
        then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
        maybeSingle: vi.fn(async () => result()),
      };
      return query;
    },
  },
}));

afterEach(cleanup);

describe("admin orders list with manual orders", () => {
  it("labels manual orders by source, shows their discount, flags unpaid ones, and marks them paid through the edge function", async () => {
    render(<Admin />);
    expect(await screen.findByText("orders (2).")).toBeInTheDocument();
    expect(screen.getByText("instagram", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/web wendy · \$12\.00 \(10% off · friends\)/)).toBeInTheDocument();
    expect(screen.getByText(/walter · \$65\.50 \(15% off\)/)).toBeInTheDocument();
    expect(screen.getByText("not paid yet")).toBeInTheDocument();
    expect(screen.getByText(/2× sourdough @ \$10\.00, 1× sourdough @ \$45\.50/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "mark picked up" })).toHaveLength(1);
    const markPaid = screen.getByRole("button", { name: "mark walter paid" });
    expect(markPaid).toBeDisabled();
    fireEvent.change(screen.getByLabelText("how walter paid"), { target: { value: "cash" } });
    fireEvent.click(markPaid);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: { action: "mark_paid", order_id: "wa", payment_method: "cash" } }));
  });

  it("shows the pickup time each customer chose, only on orders that have one", async () => {
    render(<Admin />);
    await screen.findByText("orders (2).");
    expect(screen.getAllByText(/^pickup:/)).toHaveLength(1);
    expect(screen.getByText("pickup: Thursday Dec 24th 2pm - 4pm pickup")).toBeInTheDocument();
  });

  it("emails the whole drop to the owner with the drop id only, and reports the result", async () => {
    mocks.invoke.mockClear();
    mocks.invoke.mockResolvedValueOnce({ data: { ok: true, count: 2, to: "aflakygood@gmail.com" }, error: null });
    render(<Admin />);
    await screen.findByText("orders (2).");
    fireEvent.click(screen.getByRole("button", { name: "email all orders" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("email-orders", { body: { drop_id: "drop" } }));
    expect(await screen.findByRole("status")).toHaveTextContent("sent 2 orders to aflakygood@gmail.com.");
  });

  it("shows a message when the email can't be sent", async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: new Error("boom") });
    render(<Admin />);
    await screen.findByText("orders (2).");
    fireEvent.click(screen.getByRole("button", { name: "email all orders" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
  });

  it("does not count a free-form line named like a menu item toward that item's sold total", async () => {
    render(<Admin />);
    await screen.findByText("orders (2).");
    expect(screen.getByText(/sold 3\b/)).toBeInTheDocument();
  });
});
