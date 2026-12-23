import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { EMAIL_RE } from "@/lib/contact";
import { itemImage } from "@/lib/itemImage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { discountCents, functionError, parseDollars, parsePercent, parseQty, paymentLabel, sourceLabel } from "@/lib/manualOrder";
import { lineKey, lineName, money, parseVariants } from "@/lib/variants";

type MenuItem = { id: string; name: string; price_cents: number; variants?: unknown; group_id: string | null; image_url: string | null; archived: boolean };
type Entry = { qty?: string; price?: string };
type Custom = { key: number; name: string; qty: string; price: string };
// One orderable line on the form: a plain item, or one variation of an item.
type MenuLine = { key: string; item_id: string; variant_id?: string; name: string; label: string; defaultCents: number };
type Payload = { item_id?: string; variant_id?: string; name?: string; qty: number; price_cents: number };
// A valid line plus the name to show for it in the preview.
type Entered = { payload: Payload; label: string };
// Everything the owner reviews in the preview, fixed at the moment they press "preview order".
type Draft = { name: string; email: string; phone: string; source: string; payment: string; pickup: string; lines: Entered[]; subtotal: number; percent: number; discount: number; total: number; over: string[] };

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const paymentText = (payment: string) => (payment === "unpaid" ? "not paid yet" : `paid · ${paymentLabel[payment]}`);

const box = "rounded-md bg-secondary p-5 md:p-6";
const field = "w-full rounded-sm border border-primary/15 bg-background px-3 py-2 font-mono text-[13px] text-primary";
const small = "w-full rounded-sm border border-primary/15 bg-background px-2 py-1.5 font-mono text-[13px] text-primary";

const linesOf = (item: MenuItem): MenuLine[] => {
  const variants = parseVariants(item.variants);
  if (!variants.length) return [{ key: item.id, item_id: item.id, name: item.name, label: "", defaultCents: item.price_cents }];
  return variants.map((v) => ({ key: lineKey(item.id, v.id), item_id: item.id, variant_id: v.id, name: lineName(item.name, v.label), label: v.label, defaultCents: v.price_cents }));
};

// Lets the owner enter an order taken over WhatsApp or the phone. Prices, quantities and limits
// are the owner's call; the manual-order edge function re-checks the owner role before saving.
export default function ManualOrder({ dropId, items, pickupOptions = [], onAdded }: { dropId: string; items: MenuItem[]; pickupOptions?: string[]; onAdded: () => void }) {
  const menu = useMemo(() => items.filter((item) => !item.archived), [items]);
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [source, setSource] = useState("whatsapp");
  const [payment, setPayment] = useState("unpaid");
  const [pickupChoice, setPickupChoice] = useState("");
  // The first option is the default, like at the customer checkout.
  const pickup = pickupOptions.includes(pickupChoice) ? pickupChoice : pickupOptions[0] ?? "";
  const [discountText, setDiscountText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [customs, setCustoms] = useState<Custom[]>([]);
  const [left, setLeft] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [done, setDone] = useState("");

  // Spots left per item (a stock group reports the group's spots), so over-selling can be flagged.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all(menu.map(async (item) => {
      const { data } = await supabase.rpc("item_remaining", { _item_id: item.id });
      return [item.id, typeof data === "number" ? data : null] as const;
    })).then((pairs) => { if (!cancelled) setLeft(Object.fromEntries(pairs)); });
    return () => { cancelled = true; };
  }, [open, menu]);

  const edit = (key: string, patch: Partial<Entry>) => setEntries((all) => ({ ...all, [key]: { ...all[key], ...patch } }));
  const priceText = (line: MenuLine) => entries[line.key]?.price ?? (line.defaultCents / 100).toFixed(2);
  const qtyText = (line: MenuLine) => entries[line.key]?.qty ?? "";
  const editCustom = (key: number, patch: Partial<Custom>) => setCustoms((all) => all.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  // Valid lines for the order so far, plus the first problem found (if any).
  const collect = () => {
    const lines: Entered[] = [];
    let problem = "";
    for (const item of menu) {
      for (const line of linesOf(item)) {
        const qty = parseQty(qtyText(line));
        if (qty === null) { problem ||= `enter a whole number of ${line.name}.`; continue; }
        if (!qty) continue;
        const price_cents = parseDollars(priceText(line));
        if (price_cents === null) { problem ||= `enter a price for ${line.name}.`; continue; }
        lines.push({ label: line.name, payload: { item_id: line.item_id, ...(line.variant_id ? { variant_id: line.variant_id } : {}), qty, price_cents } });
      }
    }
    customs.forEach((c, index) => {
      if (!c.name.trim() && !c.qty.trim() && !c.price.trim()) return;
      const qty = parseQty(c.qty);
      const price_cents = parseDollars(c.price);
      if (!c.name.trim()) problem ||= `custom item ${index + 1} needs a name.`;
      else if (!qty) problem ||= `enter a quantity for ${c.name.trim()}.`;
      else if (price_cents === null) problem ||= `enter a price for ${c.name.trim()}.`;
      else lines.push({ label: c.name.trim(), payload: { name: c.name.trim(), qty, price_cents } });
    });
    return { lines, problem };
  };
  const { lines: current } = collect();
  const subtotal = current.reduce((sum, { payload }) => sum + payload.qty * payload.price_cents, 0);
  const percent = parsePercent(discountText) ?? 0;
  const discount = discountCents(subtotal, percent);

  const overBy = (item: MenuItem) => {
    const spots = left[item.id];
    if (spots == null) return 0;
    const members = item.group_id ? menu.filter((m) => m.group_id === item.group_id) : [item];
    const wanted = members.reduce((n, m) => n + linesOf(m).reduce((sum, line) => sum + (parseQty(qtyText(line)) ?? 0), 0), 0);
    return wanted - spots;
  };

  const reset = () => { setContact({ name: "", email: "", phone: "" }); setEntries({}); setCustoms([]); setSource("whatsapp"); setPayment("unpaid"); setPickupChoice(""); setDiscountText(""); };

  // Checks the form and opens the preview; nothing is saved until the owner confirms there.
  const review = () => {
    setError("");
    setDone("");
    const name = contact.name.trim();
    const email = contact.email.trim();
    const phone = contact.phone.trim();
    const { lines, problem } = collect();
    const pct = parsePercent(discountText);
    const message = !name ? "enter the customer's name."
      : !EMAIL_RE.test(email) ? "enter a valid email address."
      : !/^[0-9+()\-.\s]*$/.test(phone) ? "enter a valid phone number."
      : pct === null ? "enter a discount from 0 to 100 (whole number), or leave it empty."
      : problem || (!lines.length ? "add at least one item with a quantity." : "");
    if (message || pct === null) return setError(message);
    const sum = lines.reduce((n, { payload }) => n + payload.qty * payload.price_cents, 0);
    const off = discountCents(sum, pct);
    setSaveError("");
    setDraft({
      name, email, phone, source, payment, pickup, lines, subtotal: sum, percent: pct, discount: off, total: sum - off,
      over: menu.filter((item) => overBy(item) > 0).map((item) => `${item.name} is ${overBy(item)} over its remaining spots`),
    });
  };

  const confirm = async () => {
    if (!draft) return;
    setBusy(true);
    setSaveError("");
    const { data, error: fnError } = await supabase.functions.invoke("manual-order", {
      body: {
        action: "create", drop_id: dropId, customer_name: draft.name, email: draft.email, phone: draft.phone, source: draft.source,
        payment: draft.payment, discount_percent: draft.percent, lines: draft.lines.map((line) => line.payload),
        ...(draft.pickup ? { pickup_slot: draft.pickup } : {}),
      },
    });
    setBusy(false);
    if (fnError) return setSaveError(await functionError(fnError));
    setDone(`order added for ${draft.name}. ${data?.email_sent ? "the customer was emailed a confirmation." : "the confirmation email couldn't be sent, so let them know yourself."}`);
    setDraft(null);
    reset();
    setOpen(false);
    onAdded();
  };

  return (
    <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-black tracking-brand text-primary">add a manual order.</h2>
          <p className="font-mono text-[12px] text-primary/70">for orders that come in by whatsapp or phone call. it joins the orders list below.</p>
        </div>
        <button onClick={() => { setDone(""); setOpen(!open); }} aria-expanded={open}
          className="rounded-sm border border-primary px-4 py-2 font-mono text-[12px] text-primary">
          {open ? "close form" : "+ add order"}
        </button>
      </div>
      {done && <p role="status" className="mt-3 font-mono text-[12px] text-primary/70">{done}</p>}

      {open && (
        <form noValidate className="mt-4 space-y-4 font-mono text-[12px] text-primary" onSubmit={(event) => { event.preventDefault(); review(); }}>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block">customer name
              <input className={`${field} mt-1`} value={contact.name} maxLength={100} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
            </label>
            <label className="block">email
              <input className={`${field} mt-1`} type="email" value={contact.email} maxLength={254} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
            </label>
            <label className="block">phone (optional)
              <input className={`${field} mt-1`} type="tel" value={contact.phone} maxLength={30} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
            </label>
            <label className="block">came in by
              <select className={`${field} mt-1`} value={source} onChange={(e) => setSource(e.target.value)}>
                {Object.entries(sourceLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="block">payment
              <select className={`${field} mt-1`} value={payment} onChange={(e) => setPayment(e.target.value)}>
                <option value="unpaid">not paid yet</option>
                {Object.entries(paymentLabel).map(([value, label]) => <option key={value} value={value}>paid · {label}</option>)}
              </select>
            </label>
            {pickupOptions.length > 0 && (
              <label className="block md:col-span-3">pickup time
                <select className={`${field} mt-1`} value={pickup} onChange={(e) => setPickupChoice(e.target.value)}>
                  {pickupOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            )}
          </div>

          <div>
            <p className="text-[11px] text-primary/60">items. leave quantity empty for items not in this order. change a price to override the menu price. the menu's min/max per order don't apply here.</p>
            <ul className="mt-2 space-y-3">
              {menu.map((item) => {
                const spots = left[item.id];
                const over = overBy(item);
                return (
                  <li key={item.id} className="rounded-md bg-background p-3">
                    <div className="flex items-center gap-3">
                      <img src={itemImage(item.name, item.image_url).src} alt="" className="h-10 w-10 shrink-0 rounded-sm object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{item.name}</p>
                        <p className="text-primary/60">{[spots == null ? "" : `${Math.max(0, spots)} left${item.group_id ? " (shared stock)" : ""}`, linesOf(item)[0].variant_id ? "" : `menu ${money(item.price_cents)}`].filter(Boolean).join(" · ")}</p>
                      </div>
                    </div>
                    <div className="mt-2 space-y-2">
                      {linesOf(item).map((line) => (
                        <div key={line.key} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate">{line.label}</span>
                          <input className={`${small} !w-16`} inputMode="numeric" placeholder="qty" aria-label={`quantity of ${line.name}`}
                            value={qtyText(line)} onChange={(e) => edit(line.key, { qty: e.target.value })} />
                          <span>$</span>
                          <input className={`${small} !w-20`} inputMode="decimal" aria-label={`price of ${line.name}`}
                            value={priceText(line)} onChange={(e) => edit(line.key, { price: e.target.value })} />
                        </div>
                      ))}
                    </div>
                    {over > 0 && (
                      <p role="alert" className="mt-2 font-bold text-destructive">
                        only {Math.max(0, spots ?? 0)} left{item.group_id ? " in its shared stock" : ""}; this puts {item.name} {over} over. you can still add it.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>

            {customs.map((c, index) => (
              <div key={c.key} className="mt-2 flex items-center gap-2 rounded-md bg-background p-3">
                <input className={small} placeholder="custom item name" aria-label={`custom item ${index + 1} name`} maxLength={100}
                  value={c.name} onChange={(e) => editCustom(c.key, { name: e.target.value })} />
                <input className={`${small} !w-16`} inputMode="numeric" placeholder="qty" aria-label={`custom item ${index + 1} quantity`}
                  value={c.qty} onChange={(e) => editCustom(c.key, { qty: e.target.value })} />
                <span>$</span>
                <input className={`${small} !w-20`} inputMode="decimal" placeholder="price" aria-label={`custom item ${index + 1} price`}
                  value={c.price} onChange={(e) => editCustom(c.key, { price: e.target.value })} />
                <button type="button" className="underline" aria-label={`remove custom item ${index + 1}`}
                  onClick={() => setCustoms((all) => all.filter((x) => x.key !== c.key))}>remove</button>
              </div>
            ))}
            <button type="button" onClick={() => setCustoms((all) => [...all, { key: Date.now() + all.length, name: "", qty: "", price: "" }])}
              className="mt-2 w-full rounded-md border border-dashed border-primary/40 py-2 text-primary">
              + add custom item (not on the menu)
            </button>
          </div>

          <div className="space-y-3 rounded-md bg-background p-3">
            <label className="block sm:max-w-xs">discount % on the whole order (optional)
              <input className={`${field} mt-1`} inputMode="numeric" placeholder="0" value={discountText} maxLength={4} onChange={(e) => setDiscountText(e.target.value)} />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {discount > 0 && <p className="text-primary/70">subtotal {dollars(subtotal)} · {percent}% off −{dollars(discount)}</p>}
                <p className="text-[13px] font-bold">total {dollars(subtotal - discount)}</p>
              </div>
              <button type="submit" className="rounded-sm bg-primary px-4 py-2 text-primary-foreground">preview order</button>
            </div>
          </div>
          {error && <p role="alert" className="font-bold text-destructive">{error}</p>}
        </form>
      )}

      <Dialog open={!!draft} onOpenChange={(next) => { if (!next && !busy) setDraft(null); }}>
        <DialogContent className="max-h-[90vh] max-w-lg gap-0 overflow-y-auto rounded-[6px] border-primary/15 p-7 sm:rounded-[6px]">
          <DialogHeader className="mb-4 pr-6 text-left">
            <DialogTitle className="font-display text-2xl font-black leading-tight tracking-brand text-primary">review the order.</DialogTitle>
            <DialogDescription className="font-mono text-[13px] text-primary/70">check everything, then confirm. nothing is saved until you do.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4 font-mono text-[12px] text-primary">
              <div>
                <p className="font-bold">{draft.name}</p>
                <p className="normal-case text-primary/70">{[draft.email, draft.phone].filter(Boolean).join(" · ")}</p>
                <p className="text-primary/70">came in by {sourceLabel[draft.source] ?? draft.source} · {paymentText(draft.payment)}</p>
                {draft.pickup && <p className="font-bold">pickup: {draft.pickup}</p>}
              </div>
              <ul aria-label="order lines" className="divide-y divide-primary/10 border-y border-primary/10">
                {draft.lines.map(({ payload, label }, index) => (
                  <li key={index} className="flex items-start justify-between gap-3 py-2">
                    <span>{payload.qty}× {label} <span className="text-primary/60">@ {dollars(payload.price_cents)}</span></span>
                    <span className="whitespace-nowrap">{dollars(payload.qty * payload.price_cents)}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1">
                {draft.discount > 0 && (
                  <>
                    <p className="flex justify-between text-primary/70"><span>subtotal</span><span>{dollars(draft.subtotal)}</span></p>
                    <p className="flex justify-between text-primary/70"><span>{draft.percent}% discount</span><span>−{dollars(draft.discount)}</span></p>
                  </>
                )}
                <p className="flex justify-between text-[14px] font-bold"><span>{draft.payment === "unpaid" ? "total due" : "total"}</span><span>{dollars(draft.total)}</span></p>
              </div>
              {draft.over.length > 0 && <p className="font-bold text-destructive">heads up: {draft.over.join("; ")}.</p>}
              <p className="text-primary/70">a confirmation email goes to <span className="normal-case">{draft.email}</span> when you confirm.</p>
              {saveError && <p role="alert" className="font-bold text-destructive">{saveError}</p>}
              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" onClick={() => setDraft(null)} disabled={busy} className="rounded-sm border border-primary px-4 py-2 disabled:opacity-40">back to edit</button>
                <button type="button" onClick={() => void confirm()} disabled={busy} className="rounded-sm bg-primary px-4 py-2 text-primary-foreground disabled:opacity-40">
                  {busy ? "adding…" : "confirm order"}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
