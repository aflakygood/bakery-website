import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrderMenu from "@/components/OrderMenu";
import { countdownLabel } from "@/lib/drop";

const db = vi.hoisted(() => ({ filters: vi.fn(), error: false, title: "Sunday Layer Drop", map: null as string | null, note: { text: null as string | null, enabled: false }, closes: null as string | null, remaining: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: db.remaining,
    from: (table: string) => {
      let activeOnly = false;
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          db.filters(table, column, value);
          if (column === "archived" && value === false) activeOnly = true;
          return query;
        },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: {
          id: "drop", title: db.title, is_open: true,
          opens_at: "2020-01-01T00:00:00Z", closes_at: db.closes,
          pickup_date: null, pickup_start: null, pickup_end: null, pickup_location: "summit park", pickup_map_url: db.map,
          extra_note: db.note.text, extra_note_enabled: db.note.enabled,
        } }),
        then: (resolve: (value: object) => unknown) => {
          const items = [
            { id: "bread", name: "sourdough", archived: true },
            { id: "seeds", name: "multigrain", archived: false },
          ].map((item) => ({
            ...item, description: "", ingredients: "", price_cents: 1200,
            min_per_order: 1, max_per_order: 2, image_url: null, group_id: null,
          }));
          return Promise.resolve({
            data: db.error ? null : items.filter((item) => !activeOnly || !item.archived),
            error: db.error ? { message: "column archived does not exist" } : null,
          }).then(resolve);
        },
      };
      return query;
    },
  },
}));

beforeEach(() => {
  const Observer = class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  };
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("ResizeObserver", Observer);
  db.filters.mockClear();
  db.error = false;
  db.title = "Sunday Layer Drop";
  db.map = null;
  db.note = { text: null, enabled: false };
  db.closes = null;
  db.remaining.mockReset().mockResolvedValue({ data: 4 });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("archived public menu items", () => {
  it("queries only active items and does not offer archived items or fetch their stock", async () => {
    render(<OrderMenu />);
    expect(await screen.findByRole("button", { name: "view multigrain" })).toBeInTheDocument();
    expect(db.filters).toHaveBeenCalledWith("drop_items", "archived", false);
    expect(screen.queryByRole("button", { name: "view sourdough" })).not.toBeInTheDocument();
    expect(db.remaining).toHaveBeenCalledExactlyOnceWith("item_remaining", { _item_id: "seeds" });
  });

  it("surfaces menu load errors instead of showing an empty or upcoming menu", async () => {
    db.error = true;
    render(<OrderMenu />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the menu. Please refresh and try again.");
    expect(screen.queryByText("next drop coming soon.")).not.toBeInTheDocument();
    expect(db.remaining).not.toHaveBeenCalled();
  });

  it("titles the menu with the drop's name, falling back to this week's drop", async () => {
    const { unmount } = render(<OrderMenu />);
    expect(await screen.findByRole("heading", { name: "Sunday Layer Drop." })).toBeInTheDocument();
    unmount();
    db.title = " ";
    render(<OrderMenu />);
    expect(await screen.findByRole("heading", { name: "this week's drop." })).toBeInTheDocument();
  });

  it("links the pickup location to the drop's map link only when one is set", async () => {
    const { unmount } = render(<OrderMenu />);
    await screen.findByText("summit park");
    expect(screen.queryByRole("link", { name: "view in map" })).not.toBeInTheDocument();
    unmount();
    db.map = "https://maps.app.goo.gl/abc";
    render(<OrderMenu />);
    expect(await screen.findByRole("link", { name: "view in map" })).toHaveAttribute("href", "https://maps.app.goo.gl/abc");
  });

  it("shows the drop's extra line under the location only when it is switched on and has text", async () => {
    db.note = { text: "extra pickup: sunday 2-4 pm", enabled: false };
    const { unmount } = render(<OrderMenu />);
    await screen.findByText("summit park");
    expect(screen.queryByText("extra pickup: sunday 2-4 pm")).not.toBeInTheDocument();
    unmount();
    db.note = { text: "   ", enabled: true };
    const blank = render(<OrderMenu />);
    await screen.findByText("summit park");
    expect(blank.container.querySelector(".lucide-info")).toBeNull();
    blank.unmount();
    db.note = { text: "extra pickup: sunday 2-4 pm", enabled: true };
    render(<OrderMenu />);
    expect(await screen.findByText("extra pickup: sunday 2-4 pm")).toBeInTheDocument();
  });

  it("counts down to the closing time next to the closes badge", async () => {
    db.closes = new Date(Date.now() + (26 * 3600 + 5 * 60 + 30) * 1000).toISOString();
    render(<OrderMenu />);
    expect(await screen.findByRole("timer")).toHaveTextContent(/^closes in 1d 2h 5m \d+s$/);
  });

  it("shows no countdown when the drop has no closing time", async () => {
    render(<OrderMenu />);
    await screen.findByRole("button", { name: "view multigrain" });
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });
});

describe("countdownLabel", () => {
  it("drops leading zero units and is empty once time is up", () => {
    expect(countdownLabel((86400 + 3600 * 4 + 60 * 12 + 30) * 1000)).toBe("1d 4h 12m 30s");
    expect(countdownLabel((3600 * 2 + 5) * 1000)).toBe("2h 0m 5s");
    expect(countdownLabel(45 * 1000)).toBe("45s");
    expect(countdownLabel(0)).toBe("");
    expect(countdownLabel(-5)).toBe("");
  });
});
