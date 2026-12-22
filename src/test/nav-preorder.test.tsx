import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Nav from "@/components/sections/Nav";

const mocks = vi.hoisted(() => ({ drop: null as Record<string, unknown> | null }));

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => {
      const query = { select: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle: async () => ({ data: mocks.drop, error: null }) };
      return query;
    },
  },
}));

afterEach(cleanup);

const hour = 3_600_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
const renderNav = () => render(<MemoryRouter><Nav /></MemoryRouter>);

describe("nav preorder status", () => {
  it("shows an open pill with a pulsing dot before the preorder button while the drop is taking preorders", async () => {
    mocks.drop = { is_open: true, opens_at: iso(-hour), closes_at: iso(hour) };
    renderNav();
    const pill = await screen.findByText("open");
    expect(pill.firstElementChild).toHaveClass("animate-pulse");
    const button = screen.getByRole("link", { name: "preorder" });
    expect(button).toHaveAttribute("href", "/preorder");
    expect(pill.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a closed pill, with no pulse, once preorders have closed", async () => {
    mocks.drop = { is_open: false, opens_at: iso(-hour), closes_at: null };
    renderNav();
    const pill = await screen.findByText("closed");
    expect(pill.firstElementChild).not.toHaveClass("animate-pulse");
    expect(screen.getByRole("link", { name: "view menu" })).toBeInTheDocument();
    expect(screen.queryByText("open")).not.toBeInTheDocument();
  });

  it("shows no pill before the drop opens", async () => {
    mocks.drop = { is_open: true, opens_at: iso(hour), closes_at: null };
    renderNav();
    expect(await screen.findByRole("link", { name: "preorder" })).toBeInTheDocument();
    expect(screen.queryByText("open")).not.toBeInTheDocument();
    expect(screen.queryByText("closed")).not.toBeInTheDocument();
  });
});
