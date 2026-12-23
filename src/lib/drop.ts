import { useEffect, useState } from "react";
import { formatPickupDate } from "./pickup";

export type DropSchedule = { is_open: boolean; opens_at: string | null; closes_at: string | null };
// upcoming: not started (or not scheduled) · open: taking orders · ended: past closes_at · closed: admin closed it early
export type DropPhase = "upcoming" | "open" | "ended" | "closed";

export function dropPhase(d: DropSchedule, now = Date.now()): DropPhase {
  if (!d.opens_at || now < Date.parse(d.opens_at)) return "upcoming";
  if (d.closes_at && now >= Date.parse(d.closes_at)) return "ended";
  return d.is_open ? "open" : "closed";
}

export const EXTRA_NOTE_MAX = 200;

// The owner's optional extra line for a drop; only shown when it's switched on and has text.
export function extraNoteText(d: { extra_note?: string | null; extra_note_enabled?: boolean | null } | null | undefined): string | null {
  const text = d?.extra_note?.trim();
  return d?.extra_note_enabled && text ? text : null;
}

// "the drop's name · pickup date"; drops without a pickup date fall back to the day they were created.
export function pastDropTitle(drop: { title: string; pickup_date: string | null; created_at: string }) {
  const name = drop.title?.trim() || "this week's drop";
  const when = drop.pickup_date
    ? formatPickupDate(drop.pickup_date)
    : `created ${new Date(drop.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  return `${name} · ${when}`;
}

// Re-renders periodically so a page left open flips to open/sold out at the scheduled time.
export function useNow(intervalMs = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// e.g. "8pm friday oct 23" — always Maple Valley time so it reads the same for every visitor.
export function closesLabel(closesAt: string): string {
  const d = new Date(closesAt);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
      .formatToParts(d).map((p) => [p.type, p.value]),
  );
  const time = `${parts.hour}${parts.minute === "00" ? "" : `:${parts.minute}`}${String(parts.dayPeriod).toLowerCase()}`;
  return `${time} ${parts.weekday} ${parts.month} ${parts.day}`.toLowerCase();
}

// e.g. "1d 4h 12m 30s", dropping leading zero units. Returns "" once the time has passed.
export function countdownLabel(msLeft: number): string {
  if (!(msLeft > 0)) return "";
  const total = Math.ceil(msLeft / 1000);
  const d = Math.floor(total / 86400), h = Math.floor((total % 86400) / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return [d && `${d}d`, (d || h) && `${h}h`, (d || h || m) && `${m}m`, `${s}s`].filter(Boolean).join(" ");
}
