import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ManualOrder from "@/components/admin/ManualOrder";
import { parseDollars, parseQty } from "@/lib/manualOrder";
import { buildManualLines } from "../../supabase/functions/_shared/manualOrder";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  left: {} as Record<string, number>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: async (_fn: string, args: { _item_id: string }) => ({ data: mocks.left[args._item_id] ?? 0 }),
    functions: { invoke: mocks.invoke },
  },
}));

const items = [
  { id: "sourdough", name: "sourdough", price_cents: 1200, variants: [], group_id: null, image_url: null, archived: false },
  {
    id: "focaccia", name: "focaccia", price_cents: 800, group_id: null, image_url: null, archived: false,
    variants: [{ id: "mini", label: "mini", price_cents: 800 }, { id: "big", label: "big", price_cents: 2400 }],
  },
  { id: "old", name: "retired loaf", price_cents: 500, variants: [], group_id: null, image_url: null, archived: true },
];

const fillContact = () => {
  fireEvent.change(screen.getByLabelText("customer name"), { target: { value: "Priya" } });
  fireEvent.change(screen.getByLabelText("email"), { target: { value: "priya@example.com" } });
};

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.invoke.mockResolvedValue({ data: { ok: true, email_sent: true }, error: null });
  mocks.left = { sourdough: 2, focaccia: 5 };
});
afterEach(cleanup);

describe("manual order form", () => {
  it("sends menu, variation and custom lines with the owner's overridden prices", async () => {
    const onAdded = vi.fn();
    render(<ManualOrder dropId="drop1" items={items} onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    expect(screen.queryByLabelText("quantity of retired loaf")).not.toBeInTheDocument();

    fillContact();
    fireEvent.change(screen.getByLabelText("phone (optional)"), { target: { value: "555-123-4567" } });
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("price of sourdough"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("quantity of focaccia — big"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "+ add custom item (not on the menu)" }));
    fireEvent.change(screen.getByLabelText("custom item 1 name"), { target: { value: "birthday cake" } });
    fireEvent.change(screen.getByLabelText("custom item 1 quantity"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("custom item 1 price"), { target: { value: "45.50" } });
    expect(screen.getByText("total $89.50")).toBeInTheDocument();

    expect(screen.getByLabelText("payment")).toHaveValue("unpaid");
    fireEvent.change(screen.getByLabelText("came in by"), { target: { value: "phone" } });
    fireEvent.click(screen.getByRole("button", { name: "add order" }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: {
      action: "create", drop_id: "drop1", customer_name: "Priya", email: "priya@example.com", phone: "555-123-4567",
      source: "phone", payment: "unpaid",
      lines: [
        { item_id: "sourdough", qty: 2, price_cents: 1000 },
        { item_id: "focaccia", variant_id: "big", qty: 1, price_cents: 2400 },
        { name: "birthday cake", qty: 1, price_cents: 4550 },
      ],
    } });
    expect(await screen.findByRole("status")).toHaveTextContent("order added for Priya");
    expect(onAdded).toHaveBeenCalled();
  });

  it("records how an order was paid when it is entered as paid", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("payment"), { target: { value: "zelle" } });
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: expect.objectContaining({ action: "create", payment: "zelle" }) }));
  });

  it("warns when an item goes over its remaining stock but still lets the order through", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    expect(await screen.findByText(/2 left/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "5" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("only 2 left; this puts sourdough 3 over");
    fillContact();
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  });

  it("requires a name, a valid email and at least one item before saving", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    await screen.findByText(/2 left/);
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("enter the customer's name.");
    fireEvent.change(screen.getByLabelText("customer name"), { target: { value: "Priya" } });
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("enter a valid email address.");
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "priya@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("add at least one item with a quantity.");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("keeps the form open and shows the server's message when saving fails", async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error("boom") });
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "add order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.getByLabelText("customer name")).toHaveValue("Priya");
  });
});

describe("manual order helpers", () => {
  it("parses quantities and dollar amounts", () => {
    expect(parseQty("")).toBe(0);
    expect(parseQty(" 3 ")).toBe(3);
    expect(parseQty("1.5")).toBeNull();
    expect(parseQty("501")).toBeNull();
    expect(parseDollars("12")).toBe(1200);
    expect(parseDollars("12.5")).toBe(1250);
    expect(parseDollars(".99")).toBe(99);
    expect(parseDollars("0")).toBe(0);
    expect(parseDollars("1.234")).toBeNull();
    expect(parseDollars("-1")).toBeNull();
    expect(parseDollars("10001")).toBeNull();
  });

  it("names lines from the menu, flags custom lines and totals the owner's prices", () => {
    const menu = [
      { id: "s", name: "sourdough", variants: [] },
      { id: "f", name: "focaccia", variants: [{ id: "big", label: "big", price_cents: 2400 }] },
    ];
    const built = buildManualLines(menu, [
      { item_id: "s", qty: 2, price_cents: 1000 },
      { item_id: "f", variant_id: "big", qty: 1, price_cents: 0 },
      { name: " cake ", qty: 1, price_cents: 4550 },
    ]);
    expect(built).toEqual({
      lines: [
        { item_id: "s", name: "sourdough", qty: 2, price_cents: 1000 },
        { item_id: "f", variant_id: "big", name: expect.stringContaining("focaccia"), qty: 1, price_cents: 0 },
        { name: "cake", qty: 1, price_cents: 4550, custom: true },
      ],
      total_cents: 6550,
    });
    expect(buildManualLines(menu, [{ item_id: "gone", qty: 1, price_cents: 100 }])).toHaveProperty("error");
    expect(buildManualLines(menu, [{ item_id: "f", qty: 1, price_cents: 100 }])).toHaveProperty("error");
    expect(buildManualLines(menu, [{ qty: 1, price_cents: 100 }])).toHaveProperty("error");
  });
});
