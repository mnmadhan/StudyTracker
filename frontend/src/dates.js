// src/dates.js
// Local-calendar dates. `new Date().toISOString().slice(0, 10)` returns the UTC
// date, which is "yesterday" for users east of UTC (e.g. India) in the early hours.
import { format } from "date-fns";

export const todayStr = () => format(new Date(), "yyyy-MM-dd");

export function offsetToDate(dayOffset) {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, (dayOffset || 1) - 1));
  return format(d, "yyyy-MM-dd");
}

// "27 Nov" style, local-time safe (no UTC shift on ISO date strings).
export function prettyDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return format(new Date(y, m - 1, d), "d MMM");
}
