import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { EmailOrders, MarkPaid, OrderTags } from "@/components/admin/OrderParts";
import { discountNote, lineSummary } from "@/lib/manualOrder";
import { pastDropTitle } from "@/lib/drop";
import { itemImage } from "@/lib/itemImage";
import { lowestPrice, money as menuPrice, parseVariants } from "@/lib/variants";

type PastDrop = { id: string; title: string; pickup_date: string | null; created_at: string };
type PastItem = { id: string; drop_id: string; name: string; price_cents: number; variants?: unknown; description?: string | null; ingredients?: string | null; total_qty: number; min_per_order?: number; max_per_order?: number; sort: number; image_url: string | null; archived: boolean };
type PastOrder = {
  id: string; drop_id: string; customer_name: string; email: string; phone: string; sms_opt_in: boolean;
  items: { item_id?: string; name: string; qty: number; price_cents?: number; custom?: boolean }[]; total_cents: number; discount_code: string | null; discount_percent: number | null;
  status: string; source?: string; payment_method?: string | null; is_test: boolean;
};

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default function PreviousDrops() {
  const [drops, setDrops] = useState<PastDrop[] | null>(null);
  const [orders, setOrders] = useState<PastOrder[]>([]);
  const [menu, setMenu] = useState<PastItem[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: allDrops, error: dropsError } = await supabase.from("drops").select("*").eq("is_draft", false).order("created_at", { ascending: false });
      if (cancelled) return;
      if (dropsError) return setError(dropsError.message);
      // Newest first, so the first one is the current drop.
      const past = ((allDrops ?? []) as PastDrop[]).slice(1);
      if (past.length) {
        const { data: paid, error: ordersError } = await supabase.from("orders").select("*")
          .in("drop_id", past.map((d) => d.id)).in("status", ["paid", "unpaid", "picked_up"]).order("created_at");
        if (cancelled) return;
        if (ordersError) return setError(ordersError.message);
        setOrders((paid ?? []) as unknown as PastOrder[]);
        const { data: menuItems, error: menuError } = await supabase.from("drop_items").select("*").in("drop_id", past.map((d) => d.id)).order("sort");
        if (cancelled) return;
        if (menuError) return setError(menuError.message);
        setMenu(((menuItems ?? []) as PastItem[]).filter((i) => !i.archived));
      }
      setDrops(past);
    })();
    return () => { cancelled = true; };
  }, []);

  if (error) return <p role="alert" className="font-mono text-[13px] text-destructive">couldn't load previous drops: {error}</p>;
  if (!drops) return <p className="font-mono text-[13px] text-primary/60">loading…</p>;
  if (!drops.length) return <p className="font-mono text-[13px] text-primary/60">no previous drops yet. a drop shows up here after you start the next one.</p>;

  return (
    <ul className="space-y-3">
      {drops.map((drop) => {
        const dropOrders = orders.filter((o) => o.drop_id === drop.id);
        const real = dropOrders.filter((o) => !o.is_test);
        const unpaid = dropOrders.filter((o) => o.status === "unpaid");
        // Revenue counts money received; unpaid manual orders are listed separately until marked paid.
        const revenue = real.filter((o) => o.status !== "unpaid").reduce((sum, o) => sum + o.total_cents, 0);
        const unpaidTotal = unpaid.filter((o) => !o.is_test).reduce((sum, o) => sum + o.total_cents, 0);
        const paidCount = dropOrders.length - unpaid.length;
        const dropMenu = menu.filter((i) => i.drop_id === drop.id);
        const soldOf = (item: PastItem) => real.reduce((n, o) => n + o.items
          .filter((line) => !line.custom && (line.item_id ? line.item_id === item.id : line.name === item.name))
          .reduce((m, line) => m + line.qty, 0), 0);
        const open = openId === drop.id;
        const selected = dropMenu.find((i) => i.id === itemId);
        const selectedVariants = selected ? parseVariants(selected.variants) : [];
        const title = pastDropTitle(drop);
        return (
          <li key={drop.id} className="rounded-md bg-secondary p-5 md:p-6">
            <button onClick={() => setOpenId(open ? null : drop.id)} aria-expanded={open}
              className="flex w-full flex-wrap items-start justify-between gap-2 text-left">
              <span>
                <span className="block font-display text-xl font-black tracking-brand text-primary">{title}</span>
                <span className="block font-mono text-[12px] text-primary/70">{paidCount} paid {paidCount === 1 ? "order" : "orders"} · {money(revenue)}{unpaid.length ? ` · ${unpaid.length} not paid yet · ${money(unpaidTotal)}` : ""}</span>
              </span>
              <span className="font-mono text-[12px] text-primary underline">{open ? "hide orders" : "view orders"}</span>
            </button>
            {open && (
              <div className="mt-4">
                <p className="font-mono text-[11px] text-primary/60">menu</p>
                {dropMenu.length === 0 && <p className="font-mono text-[13px] text-primary/60">no menu items saved for this drop.</p>}
                <ul className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {dropMenu.map((item) => (
                    <li key={item.id}>
                      <button onClick={() => setItemId(itemId === item.id ? null : item.id)} aria-expanded={itemId === item.id} aria-label={`details for ${item.name}`}
                        className={`block w-full rounded-sm text-left ${itemId === item.id ? "outline outline-2 outline-primary" : ""}`}>
                        <img src={itemImage(item.name, item.image_url).src} alt={item.name} loading="lazy" className="aspect-[4/5] w-full rounded-sm bg-background object-cover" />
                        <span className="mt-1 block font-mono text-[12px] font-bold text-primary">{item.name}</span>
                        <span className="block font-mono text-[11px] text-primary/70">
                          {parseVariants(item.variants).length ? "from " : ""}{menuPrice(lowestPrice(item.price_cents, parseVariants(item.variants)))} · sold {soldOf(item)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {selected && (
                  <section aria-label={`${selected.name} details`} className="mt-3 rounded-md bg-background p-4 font-mono text-[12px] text-primary">
                    <p className="font-bold">{selected.name}</p>
                    <p className="text-primary/70">
                      sold {soldOf(selected)} / {selected.total_qty} spots · {selected.min_per_order ?? 1}–{selected.max_per_order ?? 1} per order
                    </p>
                    {selectedVariants.length ? (
                      <ul className="mt-2">
                        {selectedVariants.map((v) => <li key={v.id}>{v.label} · {menuPrice(v.price_cents)}</li>)}
                      </ul>
                    ) : <p className="mt-2">{menuPrice(selected.price_cents)}</p>}
                    <p className="mt-3 text-[11px] text-primary/60">description</p>
                    <p className="whitespace-pre-wrap">{selected.description?.trim() || "none"}</p>
                    <p className="mt-3 text-[11px] text-primary/60">ingredients</p>
                    <p className="whitespace-pre-wrap">{selected.ingredients?.trim() || "none"}</p>
                  </section>
                )}
                <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
                  <p className="font-mono text-[11px] text-primary/60">orders</p>
                  <EmailOrders dropId={drop.id} disabled={real.length === 0} />
                </div>
                {dropOrders.length === 0 && <p className="font-mono text-[13px] text-primary/60">no orders for this drop.</p>}
                <ul className="mt-2 divide-y divide-primary/10">
                  {dropOrders.map((order) => (
                    <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 py-3 font-mono text-[12px] text-primary">
                      <div>
                        <p className="font-bold">
                          <OrderTags order={order} />
                          {order.customer_name} · {money(order.total_cents)}{discountNote(order)}
                        </p>
                        <p className="text-primary/70"><span className="normal-case">{[order.email, order.phone].filter(Boolean).join(" · ")}</span>{order.sms_opt_in ? " · opted in to phone updates" : ""}</p>
                        <p className="text-primary/70">{lineSummary(order)}</p>
                      </div>
                      {order.status === "unpaid"
                        ? <MarkPaid orderId={order.id} customer={order.customer_name}
                            onPaid={(method) => setOrders((all) => all.map((o) => o.id === order.id ? { ...o, status: "paid", payment_method: method } : o))} />
                        : <span className="text-primary/50">{order.status === "picked_up" ? "picked up" : "not picked up"}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
