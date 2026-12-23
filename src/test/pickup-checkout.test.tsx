import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrderMenu from "@/components/OrderMenu";

const FRI = "Friday Dec 25th 10am - 12pm pickup";
const THU = "Thursday Dec 24th 2pm - 4pm pickup";

const db = vi.hoisted(() => ({ options: [] as string[], invoke: vi.fn(), checkouts: 0 }));
vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: async () => ({ data: 10 }),
    functions: { invoke: db.invoke },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: {
          id: "drop", title: "this week", is_open: true, opens_at: "2020-01-01T00:00:00Z", closes_at: null,
          pickup_date: null, pickup_start: null, pickup_end: null, pickup_location: "", pickup_info: "Fri 10-12", pickup_options: db.options,
        } }),
        then: (resolve: (value: object) => unknown) => Promise.resolve({
          error: null,
          data: [{ id: "bread", name: "sourdough", description: "", ingredients: "", price_cents: 1200, min_per_order: 1, max_per_order: 2, image_url: null, group_id: null }],
        }).then(resolve),
      };
      return query;
    },
  },
}));

beforeEach(() => {
  const Observer = class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); };
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("ResizeObserver", Observer);
  window.appendHelcimPayIframe = vi.fn();
  window.removeHelcimPayIframe = vi.fn();
  db.options = [];
  db.checkouts = 0;
  window.scrollTo = vi.fn();
  // A fresh token per checkout so a finished test's payment listener never answers the next one.
  db.invoke.mockReset().mockImplementation(async (name: string) => (name === "create-checkout" ? { data: { order_id: "o1", checkoutToken: `tok${++db.checkouts}` } } : { data: null }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const fillAndCheckout = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "more sourdough" }));
  fireEvent.change(screen.getByPlaceholderText("name (required)"), { target: { value: "Ann" } });
  fireEvent.change(screen.getByPlaceholderText("email (required)"), { target: { value: "ann@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: /checkout/ }));
  await waitFor(() => expect(db.invoke).toHaveBeenCalledWith("create-checkout", expect.anything()));
  return db.invoke.mock.calls.find(([name]) => name === "create-checkout")![1].body;
};

describe("pickup time choice at checkout", () => {
  it("shows no choice, and sends no pickup time, when the drop has no options", async () => {
    render(<OrderMenu />);
    const body = await fillAndCheckout();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(body).not.toHaveProperty("pickup_slot");
  });

  it("offers each option with the first selected by default, and sends it", async () => {
    db.options = [FRI, THU];
    render(<OrderMenu />);
    fireEvent.click(await screen.findByRole("button", { name: "more sourdough" }));
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(screen.getByRole("radio", { name: FRI })).toBeChecked();
    const body = await fillAndCheckout();
    expect(body).toMatchObject({ pickup_slot: FRI });
  });

  it("sends the option the customer picked and shows it on the confirmation", async () => {
    db.options = [FRI, THU];
    render(<OrderMenu />);
    fireEvent.click(await screen.findByRole("button", { name: "more sourdough" }));
    fireEvent.click(screen.getByRole("radio", { name: THU }));
    const body = await fillAndCheckout();
    expect(body).toMatchObject({ pickup_slot: THU });
    act(() => { window.dispatchEvent(new MessageEvent("message", { data: { eventName: `helcim-pay-js-tok${db.checkouts}`, eventStatus: "SUCCESS", eventMessage: "ok" } })); });
    await screen.findByText(/thank you for your order/);
    expect(screen.getByText(THU)).toBeInTheDocument();
    expect(screen.queryByText("Fri 10-12")).not.toBeInTheDocument();
  });
});
