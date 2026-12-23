import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ManualOrder from "@/components/admin/ManualOrder";
import { parseDollars, parsePercent, parseQty } from "@/lib/manualOrder";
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
  it("previews the whole order, then sends menu, variation and custom lines with the owner's prices and discount", async () => {
    const onAdded = vi.fn();
    render(<ManualOrder dropId="drop1" items={items} onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    expect(screen.queryByLabelText("quantity of retired loaf")).not.toBeInTheDocument();
    expect(within(screen.getByLabelText("came in by")).getAllByRole("option").map((o) => o.textContent)).toEqual(["whatsapp", "instagram", "phone call", "other"]);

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
    fireEvent.change(screen.getByLabelText("discount % on the whole order (optional)"), { target: { value: "10" } });
    expect(screen.getByText("subtotal $89.50 · 10% off −$8.95")).toBeInTheDocument();
    expect(screen.getByText("total $80.55")).toBeInTheDocument();

    expect(screen.getByLabelText("payment")).toHaveValue("unpaid");
    fireEvent.change(screen.getByLabelText("came in by"), { target: { value: "instagram" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));

    const dialog = await screen.findByRole("dialog");
    expect(mocks.invoke).not.toHaveBeenCalled();
    const preview = within(dialog);
    expect(preview.getByText("Priya")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("priya@example.com · 555-123-4567");
    expect(dialog).toHaveTextContent("came in by instagram · not paid yet");
    const lines = preview.getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toEqual(["2× sourdough @ $10.00$20.00", "1× focaccia — big @ $24.00$24.00", "1× birthday cake @ $45.50$45.50"]);
    expect(dialog).toHaveTextContent("subtotal$89.50");
    expect(dialog).toHaveTextContent("10% discount−$8.95");
    expect(dialog).toHaveTextContent("total due$80.55");
    expect(dialog).toHaveTextContent("a confirmation email goes to priya@example.com");

    fireEvent.click(preview.getByRole("button", { name: "confirm order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: {
      action: "create", drop_id: "drop1", customer_name: "Priya", email: "priya@example.com", phone: "555-123-4567",
      source: "instagram", payment: "unpaid", discount_percent: 10,
      lines: [
        { item_id: "sourdough", qty: 2, price_cents: 1000 },
        { item_id: "focaccia", variant_id: "big", qty: 1, price_cents: 2400 },
        { name: "birthday cake", qty: 1, price_cents: 4550 },
      ],
    } });
    expect(await screen.findByRole("status")).toHaveTextContent("order added for Priya");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onAdded).toHaveBeenCalled();
  });

  it("goes back to the form from the preview without saving or losing anything", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "back to edit" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByLabelText("customer name")).toHaveValue("Priya");
    expect(screen.getByLabelText("quantity of sourdough")).toHaveValue("1");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("records how an order was paid when it is entered as paid", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("payment"), { target: { value: "zelle" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("paid · zelle");
    expect(dialog).toHaveTextContent("total$12.00");
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: expect.objectContaining({ action: "create", payment: "zelle", discount_percent: 0 }) }));
  });

  it("lets the owner pick one of the drop's pickup times, defaulting to the first, and records it", async () => {
    const times = ["Friday Dec 25th 10am - 12pm pickup", "Thursday Dec 24th 2pm - 4pm pickup"];
    render(<ManualOrder dropId="drop1" items={items} pickupOptions={times} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    expect(screen.getByLabelText("pickup time")).toHaveValue(times[0]);
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("pickup time"), { target: { value: times[1] } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(`pickup: ${times[1]}`);
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("manual-order", { body: expect.objectContaining({ action: "create", pickup_slot: times[1] }) }));
  });

  it("warns when an item goes over its remaining stock, in the form and the preview, but still lets the order through", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    expect(await screen.findByText(/2 left/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "5" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("only 2 left; this puts sourdough 3 over");
    fillContact();
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("heads up: sourdough is 3 over its remaining spots");
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm order" }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  });

  it("requires a name, a valid email, a sensible discount and at least one item before previewing", async () => {
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    await screen.findByText(/2 left/);
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("enter the customer's name.");
    fireEvent.change(screen.getByLabelText("customer name"), { target: { value: "Priya" } });
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("enter a valid email address.");
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "priya@example.com" } });
    fireEvent.change(screen.getByLabelText("discount % on the whole order (optional)"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("enter a discount from 0 to 100");
    fireEvent.change(screen.getByLabelText("discount % on the whole order (optional)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    expect(screen.getByRole("alert")).toHaveTextContent("add at least one item with a quantity.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("keeps the preview open and shows the error when saving fails, so the owner can go back and fix it", async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error("boom") });
    render(<ManualOrder dropId="drop1" items={items} onAdded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ add order" }));
    fillContact();
    fireEvent.change(screen.getByLabelText("quantity of sourdough"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "preview order" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm order" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Something went wrong");
    fireEvent.click(within(dialog).getByRole("button", { name: "back to edit" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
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
    expect(parsePercent("")).toBe(0);
    expect(parsePercent(" 15% ")).toBe(15);
    expect(parsePercent("100")).toBe(100);
    expect(parsePercent("101")).toBeNull();
    expect(parsePercent("7.5")).toBeNull();
    expect(parsePercent("-5")).toBeNull();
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
