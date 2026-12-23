import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Admin from "@/pages/Admin";

const db = vi.hoisted(() => ({ cover_url: null as string | null, map: null as string | null, note: null as string | null, noteOn: false, pickupOptions: [] as string[], dropUpdates: vi.fn(), upload: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      getSession: async () => ({ data: { session: { user: { id: "owner" } } } }),
    },
    rpc: async () => ({ data: true }),
    storage: {
      from: () => ({
        upload: async (path: string) => { db.upload(path); return { error: null }; },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/${path}` } }),
      }),
    },
    from: (table: string) => {
      let patch: Record<string, unknown> | null = null;
      const result = () => table === "drops"
        ? { data: {
          id: "drop", title: "this week", is_open: true, opens_at: null, closes_at: null, cover_url: db.cover_url, pickup_map_url: db.map,
          extra_note: db.note, extra_note_enabled: db.noteOn, pickup_options: db.pickupOptions,
          pickup_date: null, pickup_start: null, pickup_end: null, pickup_location: "",
        }, error: null }
        : { data: [], error: null };
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn(() => query),
        in: vi.fn(() => query),
        limit: vi.fn(() => query),
        order: vi.fn(() => query),
        update: vi.fn((values: Record<string, unknown>) => { patch = values; return query; }),
        then: (resolve: (value: unknown) => unknown) => {
          if (patch && table === "drops") {
            db.dropUpdates(patch);
            if ("cover_url" in patch) db.cover_url = patch.cover_url as string | null;
            if ("extra_note" in patch) db.note = patch.extra_note as string | null;
            if ("extra_note_enabled" in patch) db.noteOn = patch.extra_note_enabled as boolean;
            if ("pickup_options" in patch) db.pickupOptions = patch.pickup_options as string[];
          }
          return Promise.resolve(result()).then(resolve);
        },
        maybeSingle: vi.fn(async () => result()),
      };
      return query;
    },
  },
}));

beforeEach(() => {
  db.cover_url = null;
  db.map = null;
  db.note = null;
  db.noteOn = false;
  db.pickupOptions = [];
  db.dropUpdates.mockClear();
  db.upload.mockClear();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: vi.fn() }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const photo = new File(["x"], "cover.jpg", { type: "image/jpeg" });

describe("admin drop cover image", () => {
  it("uploads a new cover and saves its url on the drop", async () => {
    render(<Admin />);
    fireEvent.change(await screen.findByLabelText("change cover image"), { target: { files: [photo] } });
    expect(screen.getByText("unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ cover_url: expect.stringMatching(/^https:\/\/cdn\.test\/.+\.jpg$/) }));
    expect(db.upload).toHaveBeenCalledOnce();
  });

  it("goes back to the default cover with 'use default'", async () => {
    db.cover_url = "https://cdn.test/old.jpg";
    render(<Admin />);
    fireEvent.click(await screen.findByRole("button", { name: "use default" }));
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ cover_url: null }));
    expect(db.upload).not.toHaveBeenCalled();
  });

  it("rejects files that aren't png, jpg or webp", async () => {
    render(<Admin />);
    fireEvent.change(await screen.findByLabelText("change cover image"), { target: { files: [new File(["x"], "a.gif", { type: "image/gif" })] } });
    expect(await screen.findByRole("status")).toHaveTextContent("photos must be png, jpg or webp.");
    expect(screen.queryByText("unsaved changes")).not.toBeInTheDocument();
  });
});

describe("admin pickup map link", () => {
  it("saves an edited google maps link and clears it when emptied", async () => {
    db.map = "https://maps.app.goo.gl/old";
    render(<Admin />);
    const input = await screen.findByLabelText(/google maps link/);
    expect(input).toHaveValue("https://maps.app.goo.gl/old");
    fireEvent.change(input, { target: { value: " https://maps.app.goo.gl/new " } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ pickup_map_url: "https://maps.app.goo.gl/new" }));
    fireEvent.change(await screen.findByLabelText(/google maps link/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ pickup_map_url: null }));
  });

  it("rejects a link that isn't a web address", async () => {
    render(<Admin />);
    fireEvent.change(await screen.findByLabelText(/google maps link/), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("the google maps link must start with https://.");
    expect(db.dropUpdates).not.toHaveBeenCalled();
  });
});

describe("admin extra pickup line", () => {
  it("saves the text and the checkbox, trimming the text and clearing it when emptied", async () => {
    render(<Admin />);
    fireEvent.click(await screen.findByLabelText(/show an extra line/));
    fireEvent.change(screen.getByLabelText("extra line"), { target: { value: "  extra pickup: sunday 2-4 pm " } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ extra_note: "extra pickup: sunday 2-4 pm", extra_note_enabled: true }));
    fireEvent.change(await screen.findByLabelText("extra line"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ extra_note: null }));
  });

  it("starts from what is saved, and only unchecking turns the line off", async () => {
    db.note = "bring a bag";
    db.noteOn = true;
    render(<Admin />);
    const box = await screen.findByLabelText(/show an extra line/);
    expect(box).toBeChecked();
    expect(screen.getByLabelText("extra line")).toHaveValue("bring a bag");
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ extra_note_enabled: false }));
  });
});

describe("admin pickup time choices", () => {
  const FRI = "Friday Dec 25th 10am - 12pm pickup";
  const THU = "Thursday Dec 24th 2pm - 4pm pickup";

  it("saves the typed times in order (dropping blank rows), and removing one saves the rest", async () => {
    render(<Admin />);
    fireEvent.click(await screen.findByRole("button", { name: "+ add pickup time" }));
    fireEvent.click(screen.getByRole("button", { name: "+ add pickup time" }));
    fireEvent.click(screen.getByRole("button", { name: "+ add pickup time" }));
    fireEvent.change(screen.getByLabelText("pickup time 1"), { target: { value: `  ${FRI} ` } });
    fireEvent.change(screen.getByLabelText("pickup time 2"), { target: { value: THU } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenCalledWith({ pickup_options: [FRI, THU] }));
    fireEvent.click(await screen.findByRole("button", { name: `remove pickup time ${FRI}` }));
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    await waitFor(() => expect(db.dropUpdates).toHaveBeenLastCalledWith({ pickup_options: [THU] }));
  });

  it("starts from what is saved and refuses two identical times", async () => {
    db.pickupOptions = [FRI];
    render(<Admin />);
    expect(await screen.findByLabelText("pickup time 1")).toHaveValue(FRI);
    fireEvent.click(screen.getByRole("button", { name: "+ add pickup time" }));
    fireEvent.change(screen.getByLabelText("pickup time 2"), { target: { value: FRI.toUpperCase() } });
    fireEvent.click(screen.getByRole("button", { name: "save changes" }));
    expect(await screen.findByText("two pickup times are the same.")).toBeInTheDocument();
    expect(db.dropUpdates).not.toHaveBeenCalled();
  });
});
