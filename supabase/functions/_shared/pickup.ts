export type PickupFields = {
  pickup_info: string;
  pickup_date: string | null;
  pickup_start: string | null;
  pickup_end: string | null;
  pickup_location: string;
};

const parseTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return { h, m, pm: h >= 12, h12: h % 12 || 12 };
};

const clock = ({ h12, m }: ReturnType<typeof parseTime>) => (m ? `${h12}:${String(m).padStart(2, "0")}` : `${h12}`);
// Non-breaking space keeps "am"/"pm" on the same line as the time.
const suffix = (t: ReturnType<typeof parseTime>) => `\u00a0${t.pm ? "pm" : "am"}`;

// "09:00:00", "11:00:00" -> "9-11 am"; "11:00", "13:30" -> "11 am-1:30 pm"
export function formatTimeRange(start: string | null, end: string | null) {
  if (!start) return "";
  const s = parseTime(start);
  if (!end) return `${clock(s)}${suffix(s)}`;
  const e = parseTime(end);
  return s.pm === e.pm
    ? `${clock(s)}-${clock(e)}${suffix(e)}`
    : `${clock(s)}${suffix(s)}-${clock(e)}${suffix(e)}`;
}

// "2026-10-24" -> "Saturday Oct 24" (parsed as a local date so it never shifts a day)
export function formatPickupDate(date: string | null) {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${dt.toLocaleDateString("en-US", { weekday: "long" })} ${dt.toLocaleDateString("en-US", { month: "short" })} ${d}`;
}

// Falls back to the free-text pickup_info for drops created before the date/time fields existed.
export function pickupWhen(drop: PickupFields) {
  if (!drop.pickup_date) return drop.pickup_info;
  return ["pickup", formatTimeRange(drop.pickup_start, drop.pickup_end), formatPickupDate(drop.pickup_date)].filter(Boolean).join(" ");
}

// Pickup time choices the owner offers for one drop (e.g. "Friday Dec 25th 10am - 12pm pickup").
// Empty = customers get no choice and the drop's single pickup time applies. The first option is the default.
export const MAX_PICKUP_OPTIONS = 6;
export const MAX_PICKUP_OPTION_LENGTH = 100;

export function parsePickupOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
}

// The slot to store on an order. No options -> no slot; no choice made -> the default (first) option.
export function resolvePickupSlot(options: string[], requested: string | null | undefined): { slot: string | null } | { error: string } {
  if (!options.length) return { slot: null };
  const slot = requested?.trim() || options[0];
  return options.includes(slot) ? { slot } : { error: "The pickup times changed. Please refresh the page and choose again." };
}

// What to show as the pickup time: the customer's chosen option, else the drop's own date and time.
export const pickupWhenFor = (drop: PickupFields, slot: string | null | undefined) => slot?.trim() || pickupWhen(drop);
