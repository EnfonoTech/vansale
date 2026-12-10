/**
 * The Vehicle screen: the driver's vehicle and their service requests, from
 * the fleet app (`sf_fleet.api.driver`). Shown only when the user's settings
 * say they drive a vehicle (`vehicle.enabled`), so these are never called on a
 * site without sf_fleet. Every call works for the signed-in user only.
 *
 * Requests need a connection: none of these calls is queued offline.
 */
import { apiCall } from "./client";

const BASE = "sf_fleet.api.driver";

/** One of the driver's vehicles, as the fleet app last saw it. */
export interface DriverVehicle {
  /** The plate (Vehicle name). */
  name: string;
  make: string;
  model: string;
  /** km; 0 when never read. */
  odometer: number;
  /** A GPS tracker is linked. */
  tracked: boolean;
  address: string;
  latitude: number | null;
  longitude: number | null;
  /** When the tracker last gave a position, "2026-12-10 09:15:00" in the site's clock; "" when never. */
  seen: string;
  /** "Moving", "Parked", "Stale", "No Position", "Sync Late", "Unknown IMEI"; "" when not tracked. */
  status: string;
  km_yesterday: number;
  km_week: number;
}

export type RequestStatus = "Open" | "Approved" | "In Progress" | "Completed" | "Rejected" | "Cancelled";

/** One of the driver's service requests (the 30 latest). */
export interface ServiceRequest {
  name: string;
  vehicle: string;
  request_type: string;
  type_label: string;
  priority: string;
  status: RequestStatus;
  status_label: string;
  description: string;
  odometer: number | null;
  /** Site-clock stamps; "" when not set. */
  requested_on: string;
  scheduled_on: string;
  completed_on: string;
  manager_remarks: string | null;
  /** Photos attached. */
  photos: number;
  /** Still Open: the driver may take it back. */
  can_cancel: boolean;
}

/** A choice with the server's translation of it. */
export interface Choice {
  value: string;
  label: string;
}

export interface DriverHome {
  /** null: the user is nobody's driver. */
  employee: string | null;
  employee_name: string;
  user_name: string;
  is_manager: boolean;
  vehicles: DriverVehicle[];
  requests: ServiceRequest[];
  request_types: Choice[];
  priorities: Choice[];
}

export interface NewRequest {
  vehicle: string;
  request_type: string;
  priority: string;
  description: string;
  /** "" to let the server take the vehicle's own odometer. */
  odometer: string;
}

export function home(): Promise<DriverHome> {
  return apiCall("GET", `${BASE}.get_home`);
}

export function createRequest(request: NewRequest): Promise<{ name: string; message: string }> {
  return apiCall("POST", `${BASE}.create_request`, request);
}

export function cancelRequest(name: string): Promise<{ name: string; message: string }> {
  return apiCall("POST", `${BASE}.cancel_request`, { name });
}

/** One photo on an Open request: `data` is base64 with no data-URL prefix. Photos are larger: a longer wait. */
export function attachPhoto(name: string, filename: string, data: string): Promise<{ name: string }> {
  return apiCall("POST", `${BASE}.attach_photo`, { name, filename, data }, 60_000);
}
