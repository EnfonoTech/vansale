import { apiCall } from "./client";

export interface TodaySales { amount: number; count: number; returned: number }
export interface TodayCollection {
  amount: number;
  /** Collected today but still draft Payment Entries (awaiting office). */
  pending?: number;
  /** All the user's draft collections, any date (awaiting office). */
  awaiting?: { amount: number; count: number; oldest: string | null };
  by_mode: Array<{ mode: string; amount: number; count: number }>;
}
/** Home screen customer card: the user's customers, ledger balances. */
export interface CustomerOverview {
  customers: number;
  with_outstanding: number;
  outstanding: number;
  /** "van": a salesman's own van's invoices; "all": whole balances. */
  scope?: "van" | "all";
}
export interface MonthSummary { from: string; to: string; sales: number; collections: number }
export interface ActivityRow {
  kind: "invoice" | "payment";
  name: string;
  party: string;
  /** The customer's title (Badria: English name). */
  party_title?: string;
  amount: number;
  posting_date: string;
  modified: string;
}

export function todaySales() {
  return apiCall<TodaySales>("GET", "vansale.api.dashboard.today_sales");
}

export function todayCollection() {
  return apiCall<TodayCollection>("GET", "vansale.api.dashboard.today_collection");
}

export function customerOverview() {
  return apiCall<CustomerOverview>("GET", "vansale.api.dashboard.customer_overview");
}

export function monthSummary(offset = 0) {
  return apiCall<MonthSummary>("GET", `vansale.api.dashboard.month_summary?offset=${offset}`);
}

export function recentActivity(limit = 10) {
  return apiCall<ActivityRow[]>("GET", `vansale.api.dashboard.recent_activity?limit=${limit}`);
}

export function warehouses() {
  return apiCall<Array<{ name: string; warehouse_name: string }>>("GET", "vansale.api.dashboard.warehouses");
}
