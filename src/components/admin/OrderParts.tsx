import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { functionError, paymentLabel, sourceLabel } from "@/lib/manualOrder";

type Tagged = { is_test: boolean; status: string; source?: string; payment_method?: string | null };
const tag = "mr-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-normal";

// Small labels in front of an order's name: test, where it came from, unpaid, and how it was paid.
export function OrderTags({ order }: { order: Tagged }) {
  const from = order.source && order.source !== "website" ? sourceLabel[order.source] ?? order.source : "";
  const method = order.payment_method ? paymentLabel[order.payment_method] ?? order.payment_method : "";
  return (
    <>
      {order.is_test && <span className={tag}>test</span>}
      {from && <span className={tag}>{from}</span>}
      {order.status === "unpaid" && <span className={`${tag} !bg-destructive/10 text-destructive`}>not paid yet</span>}
      {method && order.status !== "unpaid" && <span className={tag}>paid · {method}</span>}
    </>
  );
}

// Marks an unpaid manual order paid. Goes through the owner-checked edge function, never a direct table update.
export function MarkPaid({ orderId, customer, onPaid }: { orderId: string; customer: string; onPaid: (method: string) => void }) {
  const [method, setMethod] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true);
    setError("");
    const { error: fnError } = await supabase.functions.invoke("manual-order", { body: { action: "mark_paid", order_id: orderId, payment_method: method } });
    setBusy(false);
    if (fnError) return setError(await functionError(fnError));
    onPaid(method);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <select aria-label={`how ${customer} paid`} value={method} onChange={(e) => setMethod(e.target.value)}
          className="rounded-sm border border-primary/15 bg-background px-2 py-1 font-mono text-[12px] text-primary">
          <option value="">how paid?</option>
          {Object.entries(paymentLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button onClick={() => void submit()} disabled={!method || busy} aria-label={`mark ${customer} paid`} className="underline disabled:opacity-40 disabled:no-underline">
          {busy ? "saving…" : "mark paid"}
        </button>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  );
}

// Emails the owner every order in a drop plus the combined quantity of each item to make.
// The recipient is fixed in the edge function; only the drop is sent.
export function EmailOrders({ dropId, disabled }: { dropId: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async () => {
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.functions.invoke("email-orders", { body: { drop_id: dropId } });
    setBusy(false);
    if (error) return setNotice({ ok: false, text: await functionError(error) });
    const count: number = data?.count ?? 0;
    setNotice({ ok: true, text: `sent ${count} ${count === 1 ? "order" : "orders"} to ${data?.to ?? "your inbox"}.` });
  };

  return (
    <div className="flex flex-col items-end gap-1 font-mono text-[12px] text-primary">
      <button onClick={() => void send()} disabled={disabled || busy} className="underline disabled:opacity-40 disabled:no-underline">
        {busy ? "sending…" : "email all orders"}
      </button>
      {notice && <p role={notice.ok ? "status" : "alert"} className={notice.ok ? "text-primary/70" : "text-destructive"}>{notice.text}</p>}
    </div>
  );
}
