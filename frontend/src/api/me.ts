import { apiCall } from "./client";

/** Print format per document: van → Vansale Settings → the app's own / desk default. */
export interface PrintFormats {
  invoice: string;
  receipt: string;
  /** Older cached defaults have no quotation / order entry. */
  quotation?: string;
  sales_order?: string;
}

export interface ConfigDefaults {
  user: string;
  full_name: string;
  language: string;
  is_van_user: boolean;
  is_van_manager: boolean;
  /** Administrator, or a user holding the System Manager role. Absent on a server older than this field. */
  is_system_manager?: boolean;
  roles: string[];
  company: string | null;
  branch: string | null;
  default_warehouse: string | null;
  warehouses: string[];
  default_cost_center: string | null;
  cost_centers: string[];
  van_code: string | null;
  currency: string | null;
  sales_person: string | null;
  sales_person_name: string | null;
  require_location?: boolean;
  selling_price_list?: string | null;
  /** Per-van route-planning toggle. Absent on sites older than v1.0.26. */
  enable_route?: boolean;
  /** Effective PIN requirement: user row -> van -> global master switch. */
  require_pin?: boolean;
  /** Effective UOM-change permission on invoice lines: van -> global. */
  allow_uom_change?: boolean;
  /** Customer-specific Item Prices used for pricing: van -> global. */
  use_customer_price?: boolean;
  /** Decimals for amounts and totals (System Settings currency precision). */
  currency_precision?: number;
  /** Decimals for rates (Sales Invoice Item.rate precision). */
  rate_precision?: number;
  /** "POS Invoice" | "Payment Entry": how a cash sale is posted. */
  cash_sale_posting?: string;
  /** Several payment modes on one cash sale (setting). */
  split_payment?: boolean;
  advance_payment?: boolean;
  /** Invoice screen options (Vansale Settings). Missing on older servers = old behaviour. */
  invoice_options?: { line_discount: boolean; apply_discount_on: "Grand Total" | "Net Total"; default_payment: "cash" | "credit" };
  /** Draft payments may be deleted from the app (setting; default on). */
  payment_delete?: boolean;
  /** Ask Yes / No before posting (Vansale Settings). */
  confirm_submit?: boolean;
  /** Returns without an original invoice allowed (setting). */
  return_without_invoice?: boolean;
  /** Print formats chosen in Vansale Settings / the van. */
  print_formats?: PrintFormats;
  /** Print button: direct or preview; print after submit; copies. */
  /** pdf_button: missing on sessions from older servers = shown. */
  print?: { direct: boolean; after_submit: boolean; copies: number; pdf_button?: boolean; share_button?: boolean };
  /** Optional customer fields the site has (customer create form). */
  customer_form?: {
    name_2: { field: string; label: string } | null;
    cr_number: boolean;
    additional_number: boolean;
    /** A VAT number needs the CR number and a document photo (Steel Force). */
    vat_needs_cr_and_document?: boolean;
    /** Mobile number mandatory (the site bills only customers with a phone). */
    mobile_required?: boolean;
    /** B2B (company) customers may be made; false = B2C only (Steel Force: B2B Creator role). */
    b2b?: boolean;
    /** Shortest mobile accepted (Steel Force: 10 for a Saudi company's customer; 0 = none).
     *  Missing on older servers: 10 when the mobile is required. */
    mobile_min_digits?: number;
    /** The company's country: the form's default country. */
    country?: string | null;
  };
  /** Selling-flow settings (Vansale Settings / van). Missing on older servers = old behaviour. */
  selling_flow?: SellingFlow;
  /** Approvals (Permission Manager) are installed on the site. Missing on older servers = off. */
  approvals?: { enabled: boolean };
  /** The Vehicle screen (sf_fleet): the user is the Employee on a Vehicle. Missing on older servers = off. */
  vehicle?: { enabled: boolean };
  /** Steel Force "Loyalty" written off at payment, up to `max`; null / missing = not offered.
   *  on_cash: a cash sale can carry it; on_collection: the collection screen can. A cheque always can. */
  loyalty?: { max: number; on_cash: boolean; on_collection: boolean } | null;
  /** sf_trading runs next to the app (Steel Force): its credit / approval rules are checked online. */
  steelforce?: boolean;
  /** Price lists a line may be priced from instead of the document's (Steel Force offer lists). */
  row_price_lists?: string[];
}

export interface SellingFlow {
  /** Invoice moves stock out of the salesman's warehouse (van sale); off = order taker. */
  update_stock: boolean;
  /** What a submitted quotation becomes in the app. */
  quotation_next_step: "Sales Order" | "Sales Invoice" | "Both";
  /** Return reasons the server accepts (the site's own list where it has one). */
  return_reasons: string[];
  /** A draft sale may be printed (some sites refuse it until submitted). */
  draft_sale_print?: boolean;
  /** Ask for the delivery person (driver) on cash sales. */
  ask_driver?: boolean;
  /** Sales Orders carry Cash / Credit on this site (chosen on the order form). */
  order_payment_type?: boolean;
}

export function configDefaults() {
  return apiCall<ConfigDefaults>("GET", "vansale.api.me.config_defaults");
}

export interface VanListRow {
  name: string;
  van_code: string;
  van_name: string | null;
  company: string | null;
  branch: string | null;
}

export function vans() {
  return apiCall<VanListRow[]>("GET", "vansale.api.me.vans");
}
