/**
 * The Vehicle screen's rules, apart from the screen: how a status looks, what
 * a new request needs before it is sent, how a site-clock stamp is shown.
 */
import type { NewRequest, RequestStatus } from "@/api/vehicle";

/** Photos on one request: the fleet app takes at most 5. */
export const MAX_PHOTOS = 5;

/** The `data-tone` of the pill (base.css); undefined is the plain grey one. */
export type Tone = "success" | "warning" | "danger" | "info" | "primary" | undefined;

const REQUEST_TONE: Record<RequestStatus, Tone> = {
  Open: "info",
  Approved: "primary",
  "In Progress": "warning",
  Completed: "success",
  Rejected: "danger",
  Cancelled: undefined,
};

/** How a request's status looks. */
export function requestTone(status: string): Tone {
  return REQUEST_TONE[status as RequestStatus];
}

/** The tracker statuses the fleet app gives, with the key of their wording (`vehicle.tracker.*`). */
const TRACKER: Record<string, { key: string; tone: Tone }> = {
  Moving: { key: "moving", tone: "success" },
  Parked: { key: "parked", tone: "info" },
  Stale: { key: "stale", tone: "warning" },
  "No Position": { key: "noPosition", tone: "warning" },
  "Sync Late": { key: "syncLate", tone: "warning" },
  "Unknown IMEI": { key: "unknownTracker", tone: "danger" },
};

/** The tracker's status as the screen shows it; null when there is nothing to show (no tracker). */
export function trackerStatus(status: string): { key: string | null; text: string; tone: Tone } | null {
  if (!status) return null;
  const known = TRACKER[status];
  if (!known) return { key: null, text: status, tone: undefined };
  return { key: `vehicle.tracker.${known.key}`, text: status, tone: known.tone };
}

/** What stops a new request being sent (the key under `vehicle.form.problem`), or null when it can go. */
export function requestProblem(request: NewRequest, photos: number): string | null {
  if (!request.vehicle) return "vehicle";
  if (!request.request_type) return "type";
  if (!request.description.trim()) return "description";
  const odometer = request.odometer.trim();
  if (odometer && !/^\d{1,9}$/.test(odometer)) return "odometer";
  if (photos > MAX_PHOTOS) return "photos";
  return null;
}

/** A site-clock stamp ("2026-12-10 09:15:00") in the app's language; "" when there is none or it is unreadable. */
export function stampText(stamp: string | null | undefined, locale?: string, withTime = true): string {
  if (!stamp) return "";
  const iso = stamp.trim().replace(" ", "T");
  // A bare date would be read as UTC midnight: read it in the phone's clock, like the stamps.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(date.getTime())) return "";
  const style: Intl.DateTimeFormatOptions = withTime
    ? { dateStyle: "medium", timeStyle: "short" }
    : { dateStyle: "medium" };
  return date.toLocaleString(locale, style);
}

/** Kilometres with at most one decimal, grouped the way the language groups digits. */
export function kmText(value: number | null | undefined, locale?: string): string {
  return (Number(value) || 0).toLocaleString(locale, { maximumFractionDigits: 1 });
}
